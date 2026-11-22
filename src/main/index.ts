import { app, BrowserWindow, dialog, ipcMain, Menu, net, safeStorage, screen, session, shell } from 'electron'
import { promises as fsp, watch, type FSWatcher } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { installProtocol, registerScheme } from './protocol'
import { LibraryStore, normalizeLibrary, directoryExists } from './library-store'
import { mostlyVisible, SettingsStore } from './settings-store'
import { scanFolder } from './scanner'
import { ThumbnailStore } from './thumbnails'
import { CoverStore } from './covers'
import { listPages } from './pages'
import { AutoImporter } from './auto-import'
import { OnlineLookup } from './lookup'
import { fixtureFetcher } from './lookup-fixtures'
import { lookupFailure, plausibleComicVineKey, type ComicVineStatus, type LookupResult, type OnlineSearch } from '../shared/online'
import { resolveUpscalerLocation, UpscalerEngine } from './upscaler'
import { describeError } from '../shared/errors'
import type { Library } from '../shared/types'

// Test/dev hook: isolate user data (library.json, settings.json, thumbnails).
if (process.env.MANGA_SHELF_USER_DATA) app.setPath('userData', resolve(process.env.MANGA_SHELF_USER_DATA))

const settings = new SettingsStore(app.getPath('userData'))
const startupSettings = settings.load()

registerScheme()

// Software compositing by default. Measured on a 2560x1440 screen, flipping all of
// ch1 in fullscreen: GPU compositing peaked at ~1.5 GB (Chromium's GPU process keeps
// large raster caches for big screens), software at ~0.8 GB with a steady 60 fps flip.
// Settings or MANGA_SHELF_GPU can enable GPU compositing on the next launch.
if (!startupSettings.gpuAcceleration && !process.env.MANGA_SHELF_GPU) app.disableHardwareAcceleration()

// Diagnostics only.
if (process.env.MANGA_SHELF_EXPOSE_GC) app.commandLine.appendSwitch('js-flags', '--expose-gc')
for (const flag of (process.env.MANGA_SHELF_FLAGS ?? '').split(' ').filter(Boolean)) {
  const [name, value] = flag.split('=')
  app.commandLine.appendSwitch(name, value)
}

const isDev = !app.isPackaged && !!process.env.ELECTRON_RENDERER_URL
/** E2E switch: keep folder watching out of the mid-read deletion test (ignored in packaged builds). */
const watchFolders = !(process.env.MANGA_SHELF_WATCH === 'off' && !app.isPackaged)

const CSP = [
  "default-src 'self'",
  isDev ? "script-src 'self' 'unsafe-inline'" : "script-src 'self'",
  isDev ? "style-src 'self' 'unsafe-inline'" : "style-src 'self'",
  "img-src 'self' manga: data: blob:",
  "font-src 'self' data:",
  isDev ? "connect-src 'self' manga: ws://localhost:* http://localhost:*" : "connect-src 'self' manga:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-src 'none'"
].join('; ')

let store: LibraryStore
let thumbnails: ThumbnailStore
let covers: CoverStore
let lookup: OnlineLookup
const downloads = new Map<string, AbortController>()
let upscaler: UpscalerEngine
let mainWindow: BrowserWindow | null = null
const allowedRoots = new Set<string>()
/** Root folders of the series in the library (allowedRoots also holds folders scanned but not added). */
const libraryRoots = new Set<string>()
const rootWatchers = new Map<string, { watcher: FSWatcher; rootPath: string; timer?: NodeJS.Timeout }>()

const rootKey = (path: string) => {
  const full = resolve(path).toLowerCase()
  return full.endsWith(sep) ? full : full + sep
}
const trackRoots = (library: Library) => {
  const roots = new Map<string, string>()
  allowedRoots.clear()
  libraryRoots.clear()
  for (const series of library.series) {
    const key = rootKey(series.rootPath)
    allowedRoots.add(key)
    libraryRoots.add(key)
    roots.set(key, series.rootPath)
  }
  for (const [key, tracked] of rootWatchers) {
    if (roots.has(key)) continue
    clearTimeout(tracked.timer)
    tracked.watcher.close()
    rootWatchers.delete(key)
  }
  if (!watchFolders) return
  for (const [key, rootPath] of roots) {
    if (rootWatchers.has(key)) continue
    try {
      const watcher = watch(rootPath, { recursive: false, persistent: false }, () => {
        const tracked = rootWatchers.get(key)
        if (!tracked) return
        clearTimeout(tracked.timer)
        tracked.timer = setTimeout(() => {
          tracked.timer = undefined
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('library:folder-changed', tracked.rootPath)
          }
        }, 1500)
      })
      watcher.on('error', (error) => {
        const tracked = rootWatchers.get(key)
        if (tracked?.watcher === watcher) {
          clearTimeout(tracked.timer)
          rootWatchers.delete(key)
        }
        watcher.close()
        console.error('Folder watch failed', rootPath, error)
      })
      rootWatchers.set(key, { watcher, rootPath })
    } catch (error) {
      console.error('Could not watch folder', rootPath, error)
    }
  }
}
const isAllowedFile = (path: string) => {
  const full = resolve(path).toLowerCase()
  for (const root of allowedRoots) if (full.startsWith(root)) return true
  return false
}

const autoImporter = new AutoImporter({
  isInLibrary: (path) => libraryRoots.has(rootKey(path)),
  scan: scanFolder,
  known: () => settings.get().autoImportKnown ?? [],
  saveKnown: (names) => {
    try { settings.setAutoImportKnown(names) } catch (error) { console.error('Saving auto-import state failed', error) }
  },
  onImport: (scan) => {
    allowedRoots.add(rootKey(scan.rootPath))
    libraryRoots.add(rootKey(scan.rootPath))
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('library:auto-import', scan)
  },
  debounceMs: process.env.MANGA_SHELF_AUTO_IMPORT_DEBOUNCE ? Number(process.env.MANGA_SHELF_AUTO_IMPORT_DEBOUNCE) : undefined
})

async function setAutoImportFolder(folder: string | null) {
  if (folder) {
    const full = resolve(folder)
    const stat = await fsp.stat(full).catch(() => null)
    if (!stat?.isDirectory()) throw new Error('That folder could not be found.')
    folder = full
  }
  const saved = settings.setAutoImportFolder(folder)
  autoImporter.start(saved.autoImportFolder ?? null)
  return saved
}

function persistWindowBounds(win: BrowserWindow): void {
  try {
    settings.setWindow({ ...win.getNormalBounds(), maximized: win.isMaximized() })
  } catch (error) {
    console.error('Saving window bounds failed', error)
  }
}

function focusMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  if (!mainWindow.isVisible()) mainWindow.show()
  mainWindow.moveTop()
  mainWindow.focus()
}

/** Root paths that are missing now; the shelf marks those series instead of showing a raw 404. */
async function missingSeriesFor(library: Library): Promise<string[]> {
  const checks = await Promise.all(library.series.map(async (series) =>
    (await directoryExists(series.rootPath)) ? null : series.id))
  return checks.filter((id): id is string => id !== null)
}

/** A disconnected network share must return control to the dialog instead of freezing it. */
function withTimeout<T>(work: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  return Promise.race([
    work,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), ms)
    })
  ]).finally(() => clearTimeout(timer))
}

function createWindow(): void {
  const saved = settings.get().window
  const restored = saved && mostlyVisible(saved, screen.getAllDisplays().map(({ workArea }) => workArea)) ? saved : null
  const win = new BrowserWindow({
    width: 1320,
    height: 920,
    ...(restored && { x: restored.x, y: restored.y, width: restored.width, height: restored.height }),
    minWidth: 720,
    minHeight: 560,
    show: false,
    backgroundColor: '#131110',
    title: 'Manga Shelf',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      webSecurity: true
    }
  })
  mainWindow = win
  if (restored?.maximized) win.maximize()
  let boundsTimer: NodeJS.Timeout | undefined
  const scheduleBoundsSave = () => {
    clearTimeout(boundsTimer)
    boundsTimer = setTimeout(() => persistWindowBounds(win), 500)
  }
  win.on('resize', scheduleBoundsSave)
  win.on('move', scheduleBoundsSave)
  win.on('maximize', scheduleBoundsSave)
  win.on('unmaximize', scheduleBoundsSave)
  win.on('close', () => {
    clearTimeout(boundsTimer)
    persistWindowBounds(win)
  })

  // Never leave the friend with an invisible window if the first paint never happens.
  const showWindow = () => { if (!win.isDestroyed() && !win.isVisible()) win.show() }
  const showTimer = setTimeout(showWindow, 10000)
  win.once('ready-to-show', () => { clearTimeout(showTimer); win.show() })

  let loadFailureShown = false
  const showLoadFailure = (error: unknown) => {
    if (win.isDestroyed() || loadFailureShown) return
    loadFailureShown = true
    clearTimeout(showTimer)
    showWindow()
    void dialog.showMessageBox(win, {
      type: 'error',
      title: 'Manga Shelf could not start',
      message: 'Manga Shelf could not load its window.',
      detail: `${describeError(error)}\n\nClose Manga Shelf and open it again.`,
      buttons: ['Reload', 'Quit'],
      defaultId: 0,
      cancelId: 1
    }).then(({ response }) => {
      if (response === 0 && !win.isDestroyed()) win.webContents.reload()
      else app.quit()
    }).catch(() => app.quit())
  }

  let rendererReloads = 0
  win.webContents.on('render-process-gone', (_event, details) => {
    if (win.isDestroyed() || details.reason === 'clean-exit') return
    console.error('Renderer process gone:', details.reason)
    if (rendererReloads < 2) {
      rendererReloads++
      win.webContents.reload()
      return
    }
    showWindow()
    dialog.showErrorBox('Manga Shelf', 'The reader stopped unexpectedly. Please close and open Manga Shelf again.')
  })
  win.webContents.on('did-fail-load', (_event, code, description, validatedURL, isMainFrame) => {
    if (!isMainFrame || code === -3) return // -3 = user/renderer aborted a navigation
    showLoadFailure(new Error(`${description} (${code}) ${validatedURL}`))
  })
  let unresponsiveDialog = false
  win.on('unresponsive', () => {
    if (unresponsiveDialog || win.isDestroyed()) return
    unresponsiveDialog = true
    void dialog.showMessageBox(win, {
      type: 'warning',
      title: 'Manga Shelf',
      message: 'Manga Shelf is not responding.',
      detail: 'You can wait for it to finish, or reload the window. Your library is saved separately.',
      buttons: ['Wait', 'Reload'],
      defaultId: 0,
      cancelId: 0
    }).then(({ response }) => {
      unresponsiveDialog = false
      if (response === 1 && !win.isDestroyed()) win.webContents.reload()
    }).catch(() => { unresponsiveDialog = false })
  })

  win.on('enter-full-screen', () => win.webContents.send('window:fullscreen-changed', true))
  win.on('leave-full-screen', () => win.webContents.send('window:fullscreen-changed', false))
  win.on('closed', () => {
    clearTimeout(boundsTimer)
    clearTimeout(showTimer)
    if (mainWindow === win) mainWindow = null
  })

  // No navigation away from the app, no new windows.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url).catch((error) => console.error('openExternal failed', error))
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    const allowed = isDev ? url.startsWith(process.env.ELECTRON_RENDERER_URL!) : url.startsWith('manga://app/')
    if (!allowed) event.preventDefault()
  })

  const loading = isDev
    ? win.loadURL(process.env.ELECTRON_RENDERER_URL!)
    : win.loadURL('manga://app/index.html')
  void loading.catch(showLoadFailure)
}

function registerIpc(): void {
  ipcMain.handle('settings:get', () => settings.get())
  ipcMain.handle('settings:set-gpu', (_event, on: unknown) => {
    if (typeof on !== 'boolean') throw new Error('Invalid GPU setting')
    return settings.setGpuAcceleration(on)
  })
  ipcMain.on('app:relaunch', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      persistWindowBounds(mainWindow)
      app.relaunch()
      // Close (not exit) so beforeunload can flush the last page turn.
      mainWindow.close()
    } else {
      app.relaunch()
      app.quit()
    }
  })

  ipcMain.handle('dialog:pick-folder', async () => {
    if (process.env.MANGA_SHELF_PICK) return process.env.MANGA_SHELF_PICK
    try {
      const options: Electron.OpenDialogOptions = { title: 'Choose a manga folder', properties: ['openDirectory'] }
      const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options)
      return result.canceled || !result.filePaths[0] ? null : result.filePaths[0]
    } catch (error) {
      throw new Error(describeError(error))
    }
  })

  ipcMain.handle('library:scan', async (_event, path: unknown) => {
    if (typeof path !== 'string' || !path) throw new Error('No folder given')
    try {
      const result = await withTimeout(
        scanFolder(path),
        30000,
        'That folder is taking too long to respond. Check that the drive is connected and try again.'
      )
      allowedRoots.add(rootKey(result.rootPath))
      return result
    } catch (error) {
      throw new Error(describeError(error))
    }
  })

  ipcMain.handle('pages:list', async (_event, kind: unknown, path: unknown) => {
    if ((kind !== 'zip' && kind !== 'images') || typeof path !== 'string' || !path) throw new Error('Bad page request')
    const full = resolve(path)
    if (!isAllowedFile(full)) throw new Error('This chapter is not in your library.')
    return listPages(kind, full)
  })

  ipcMain.handle('settings:pick-auto-import', async () => {
    let folder: string | null = process.env.MANGA_SHELF_PICK_AUTO_IMPORT || null
    if (!folder) {
      const options: Electron.OpenDialogOptions = { title: 'Choose an auto-import folder', properties: ['openDirectory'] }
      const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options)
      folder = result.canceled || !result.filePaths[0] ? null : result.filePaths[0]
    }
    return folder ? setAutoImportFolder(folder) : null
  })
  ipcMain.handle('settings:set-auto-import', (_event, folder: unknown) => {
    if (folder !== null && (typeof folder !== 'string' || !folder)) throw new Error('Bad auto-import folder')
    return setAutoImportFolder(folder)
  })
  // The renderer has its library loaded: start (or restart after a reload) the auto-import watch.
  ipcMain.on('auto-import:ready', () => {
    autoImporter.start(settings.get().autoImportFolder ?? null)
  })

  ipcMain.handle('library:load', async () => {
    try {
      const loaded = store.load()
      trackRoots(loaded.library)
      return {
        library: loaded.library,
        thumbnails: thumbnails.list(),
        missingSeries: await missingSeriesFor(loaded.library),
        notice: loaded.notice
      }
    } catch (error) {
      throw new Error(describeError(error))
    }
  })

  ipcMain.handle('library:save', async (_event, raw: unknown) => {
    try {
      const library = normalizeLibrary(raw)
      trackRoots(library)
      await store.save(library)
    } catch (error) {
      throw new Error(describeError(error))
    }
  })

  let syncSaveFailureShown = false
  ipcMain.on('library:save-sync', (event, raw: unknown) => {
    try {
      const library = normalizeLibrary(raw)
      trackRoots(library)
      store.saveSync(library)
      event.returnValue = true
    } catch (error) {
      console.error('saveSync failed', error)
      event.returnValue = false
      // The window is closing and the renderer cannot show anything now, so say it here.
      if (!syncSaveFailureShown && mainWindow && !mainWindow.isDestroyed()) {
        syncSaveFailureShown = true
        try {
          dialog.showMessageBoxSync(mainWindow, {
            type: 'error',
            title: 'Manga Shelf',
            message: 'Manga Shelf could not save your reading progress.',
            detail: `${describeError(error)}\n\nYour last page may not be remembered. Check that the disk is not full, then try again.`,
            buttons: ['Close anyway']
          })
        } catch { /* window already closing */ }
      }
    }
  })

  ipcMain.handle('cover:pick-image', async () => {
    if (process.env.MANGA_SHELF_PICK_IMAGE) return process.env.MANGA_SHELF_PICK_IMAGE
    try {
      const options: Electron.OpenDialogOptions = {
        title: 'Choose a cover image',
        properties: ['openFile'],
        filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif'] }]
      }
      const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options)
      return result.canceled || !result.filePaths[0] ? null : result.filePaths[0]
    } catch (error) {
      throw new Error(describeError(error))
    }
  })
  ipcMain.handle('cover:pick-folder', async () => {
    if (process.env.MANGA_SHELF_PICK_COVERS) return process.env.MANGA_SHELF_PICK_COVERS
    try {
      const options: Electron.OpenDialogOptions = { title: 'Choose a folder of cover images', properties: ['openDirectory'] }
      const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options)
      return result.canceled || !result.filePaths[0] ? null : result.filePaths[0]
    } catch (error) {
      throw new Error(describeError(error))
    }
  })
  ipcMain.handle('cover:import', async (_event, seriesId: unknown, volume: unknown, path: unknown) => {
    if (typeof seriesId !== 'string' || typeof volume !== 'number' || typeof path !== 'string') throw new Error('Bad cover request')
    try {
      return await covers.importImage(seriesId, volume, path)
    } catch (error) {
      throw new Error(describeError(error))
    }
  })
  ipcMain.handle('cover:scan-folder', async (_event, path: unknown) => {
    if (typeof path !== 'string' || !path) throw new Error('No folder given')
    try {
      return await withTimeout(
        covers.scanFolder(path),
        30000,
        'That folder is taking too long to respond. Check that the drive is connected and try again.'
      )
    } catch (error) {
      throw new Error(describeError(error))
    }
  })
  ipcMain.handle('cover:remove', (_event, name: unknown) => (typeof name === 'string' ? covers.remove(name) : undefined))

  registerLookupIpc()

  ipcMain.handle('thumb:save', (_event, name: unknown, bytes: unknown) => {
    if (typeof name !== 'string' || !(bytes instanceof Uint8Array)) throw new Error('Bad thumbnail')
    return thumbnails.save(name, bytes)
  })

  ipcMain.handle('window:set-fullscreen', (event, on: unknown) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return false
    win.setFullScreen(on === true)
    return win.isFullScreen()
  })

  ipcMain.handle('upscaler:status', () => upscaler.detectUpscaler())
  ipcMain.handle('upscale:start', (_event, job: unknown) => upscaler.start(job))
  ipcMain.handle('upscale:cancel', (_event, id: unknown) => (typeof id === 'string' ? upscaler.cancel(id) : false))
}

/** The saved ComicVine key, decrypted, or null. */
function savedComicVineKey(): string | null {
  const blob = settings.comicVineKeyBlob()
  if (!blob || !safeStorage.isEncryptionAvailable()) return null
  try {
    return safeStorage.decryptString(Buffer.from(blob, 'base64'))
  } catch (error) {
    console.error('The saved ComicVine key could not be decrypted', error)
    return null
  }
}

const comicVineStatus = (): ComicVineStatus => ({
  keySet: settings.hasComicVineKey(),
  secureStorage: safeStorage.isEncryptionAvailable()
})

/** Online lookup: every handler answers with a result, never an exception. */
function registerLookupIpc(): void {
  const guard = <T>(work: () => Promise<LookupResult<T>>) => work().catch((error): LookupResult<T> => {
    console.error('Online lookup failed', error)
    return lookupFailure('server')
  })

  ipcMain.handle('lookup:key-status', () => comicVineStatus())
  ipcMain.handle('lookup:key-save', (_event, key: unknown) => guard(async () => {
    const trimmed = typeof key === 'string' ? key.trim() : ''
    if (!plausibleComicVineKey(trimmed)) return lookupFailure('invalid-key-format')
    if (!safeStorage.isEncryptionAvailable()) return lookupFailure('no-secure-storage')
    settings.setComicVineKeyBlob(safeStorage.encryptString(trimmed).toString('base64'))
    return { ok: true, value: comicVineStatus() }
  }))
  ipcMain.handle('lookup:key-remove', () => {
    settings.setComicVineKeyBlob(null)
    return comicVineStatus()
  })
  ipcMain.handle('lookup:key-test', (_event, key: unknown) => guard(async () => {
    const value = typeof key === 'string' && key.trim() ? key.trim() : savedComicVineKey()
    if (!value) return lookupFailure('no-key')
    if (!plausibleComicVineKey(value)) return lookupFailure('invalid-key-format')
    return lookup.testKey(value)
  }))
  ipcMain.on('lookup:open-signup', () => { void shell.openExternal('https://comicvine.gamespot.com/api/') })

  ipcMain.handle('lookup:search', async (_event, title: unknown): Promise<OnlineSearch> => {
    const text = typeof title === 'string' ? title.trim().slice(0, 120) : ''
    if (!text) return { hasKey: false, candidates: null, split: lookupFailure('not-found') }
    const key = savedComicVineKey()
    const [candidates, split] = await Promise.all([
      key ? guard(() => lookup.searchComicVine(key, text)) : Promise.resolve(null),
      guard(() => lookup.findVolumeSplit(text))
    ])
    return { hasKey: !!key, candidates, split }
  })
  ipcMain.handle('lookup:volumes', (_event, volumeId: unknown) => guard(async (): Promise<LookupResult<number[]>> => {
    const key = savedComicVineKey()
    if (!key) return lookupFailure('no-key')
    const result = await lookup.issueCovers(key, Number(volumeId))
    return result.ok ? { ok: true, value: result.value.map((issue) => issue.volume) } : result
  }))
  ipcMain.handle('lookup:download', (event, jobId: unknown, volumeId: unknown, prefix: unknown, volumes: unknown) => guard(async () => {
    if (typeof jobId !== 'string' || !/^[A-Za-z0-9-]{1,64}$/.test(jobId) || typeof prefix !== 'string'
      || !Array.isArray(volumes) || volumes.length > 2000 || !volumes.every((v) => Number.isInteger(v))) {
      return lookupFailure('server')
    }
    const controller = new AbortController()
    downloads.get(jobId)?.abort()
    downloads.set(jobId, controller)
    try {
      return await lookup.downloadCovers(Number(volumeId), prefix, volumes as number[], (done, total) => {
        if (!event.sender.isDestroyed()) event.sender.send('lookup:progress', { jobId, done, total })
      }, controller.signal)
    } finally {
      if (downloads.get(jobId) === controller) downloads.delete(jobId)
    }
  }))
  ipcMain.on('lookup:cancel', (_event, jobId: unknown) => {
    if (typeof jobId === 'string') downloads.get(jobId)?.abort()
  })
}

const hasInstanceLock = app.requestSingleInstanceLock()

if (!hasInstanceLock) {
  // A second shortcut click belongs to the window that is already open.
  app.quit()
} else {
  app.on('second-instance', () => focusMainWindow())

  void app.whenReady().then(async () => {
    try {
      Menu.setApplicationMenu(null)
      app.setAppUserModelId('app.mangashelf.reader')
      const userData = app.getPath('userData')
      store = new LibraryStore(userData)
      thumbnails = new ThumbnailStore(join(userData, 'thumbnails'))
      covers = new CoverStore(join(userData, 'covers'))
      // Test hook: answer online lookups from recorded files instead of the network.
      const fixtures = process.env.MANGA_SHELF_LOOKUP_FIXTURES
      lookup = new OnlineLookup(fixtures
        ? {
            fetch: fixtureFetcher(fixtures, { fail: process.env.MANGA_SHELF_LOOKUP_FAIL, delayMs: Number(process.env.MANGA_SHELF_LOOKUP_DELAY_MS) || 0 }),
            apiDelayMs: 0,
            imageDelayMs: 0
          }
        : { fetch: (url, init) => net.fetch(url, { ...init, cache: 'no-store' }) }, covers)
      const upscalerLocation = resolveUpscalerLocation({
        isPackaged: app.isPackaged,
        appPath: app.getAppPath(),
        resourcesPath: process.resourcesPath
      })
      upscaler = new UpscalerEngine({
        executable: upscalerLocation.executable,
        modelsDir: upscalerLocation.modelsDir,
        tempDir: join(app.getPath('temp'), 'manga-shelf-upscale'),
        onProgress: (progress) => {
          for (const win of BrowserWindow.getAllWindows()) {
            if (!win.isDestroyed()) win.webContents.send('upscale:progress', progress)
          }
        }
      })
      // The renderer loads the library (and registers its roots) through library:load,
      // so a temporarily locked library.json shows the retry screen instead of blocking startup.

      installProtocol({
        rendererDir: join(__dirname, '../renderer'),
        thumbnailDir: thumbnails.directory,
        coverDir: covers.directory,
        contentSecurityPolicy: CSP,
        isAllowedFile
      })

      // CSP for pages served over http (the Vite dev server).
      session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
        if (!details.url.startsWith('http')) return callback({})
        callback({ responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [CSP] } })
      })
      session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => callback(permission === 'fullscreen'))

      registerIpc()
      createWindow()
    } catch (error) {
      console.error('Manga Shelf failed to start', error)
      dialog.showErrorBox(
        'Manga Shelf could not start',
        `${describeError(error)}\n\nClose Manga Shelf and open it again.`
      )
      app.quit()
    }
  }).catch((error) => {
    console.error('Manga Shelf failed to start', error)
    dialog.showErrorBox('Manga Shelf could not start', describeError(error))
    app.quit()
  })

  app.on('before-quit', () => upscaler?.cancelAll())
  app.on('window-all-closed', () => app.quit())
}

process.on('uncaughtException', (error) => console.error('Uncaught exception in the main process', error))
process.on('unhandledRejection', (error) => console.error('Unhandled rejection in the main process', error))
