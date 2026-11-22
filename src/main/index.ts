import { app, BrowserWindow, dialog, ipcMain, Menu, screen, session, shell } from 'electron'
import { promises as fsp, watch, type FSWatcher } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { installProtocol, registerScheme } from './protocol'
import { LibraryStore, normalizeLibrary } from './library-store'
import { mostlyVisible, SettingsStore } from './settings-store'
import { scanFolder } from './scanner'
import { ThumbnailStore } from './thumbnails'
import { CoverStore } from './covers'
import { listPages } from './pages'
import { AutoImporter } from './auto-import'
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
  win.once('ready-to-show', () => win.show())
  win.on('enter-full-screen', () => win.webContents.send('window:fullscreen-changed', true))
  win.on('leave-full-screen', () => win.webContents.send('window:fullscreen-changed', false))
  win.on('closed', () => {
    clearTimeout(boundsTimer)
    if (mainWindow === win) mainWindow = null
  })

  // No navigation away from the app, no new windows.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    const allowed = isDev ? url.startsWith(process.env.ELECTRON_RENDERER_URL!) : url.startsWith('manga://app/')
    if (!allowed) event.preventDefault()
  })

  if (isDev) void win.loadURL(process.env.ELECTRON_RENDERER_URL!)
  else void win.loadURL('manga://app/index.html')
}

function registerIpc(): void {
  ipcMain.handle('settings:get', () => settings.get())
  ipcMain.handle('settings:set-gpu', (_event, on: unknown) => {
    if (typeof on !== 'boolean') throw new Error('Invalid GPU setting')
    return settings.setGpuAcceleration(on)
  })
  ipcMain.on('app:relaunch', () => {
    if (mainWindow && !mainWindow.isDestroyed()) persistWindowBounds(mainWindow)
    app.relaunch()
    app.exit(0)
  })

  ipcMain.handle('dialog:pick-folder', async () => {
    if (process.env.MANGA_SHELF_PICK) return process.env.MANGA_SHELF_PICK
    const options: Electron.OpenDialogOptions = { title: 'Choose a manga folder', properties: ['openDirectory'] }
    const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options)
    return result.canceled || !result.filePaths[0] ? null : result.filePaths[0]
  })

  ipcMain.handle('library:scan', async (_event, path: unknown) => {
    if (typeof path !== 'string' || !path) throw new Error('No folder given')
    const result = await scanFolder(path)
    allowedRoots.add(rootKey(result.rootPath))
    return result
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

  ipcMain.handle('library:load', () => {
    const library = store.load()
    trackRoots(library)
    return { library, thumbnails: thumbnails.list() }
  })

  ipcMain.handle('library:save', async (_event, raw: unknown) => {
    const library = normalizeLibrary(raw)
    trackRoots(library)
    await store.save(library)
  })

  ipcMain.on('library:save-sync', (event, raw: unknown) => {
    try {
      const library = normalizeLibrary(raw)
      trackRoots(library)
      store.saveSync(library)
      event.returnValue = true
    } catch (error) {
      console.error('saveSync failed', error)
      event.returnValue = false
    }
  })

  ipcMain.handle('cover:pick-image', async () => {
    if (process.env.MANGA_SHELF_PICK_IMAGE) return process.env.MANGA_SHELF_PICK_IMAGE
    const options: Electron.OpenDialogOptions = {
      title: 'Choose a cover image',
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif'] }]
    }
    const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options)
    return result.canceled || !result.filePaths[0] ? null : result.filePaths[0]
  })
  ipcMain.handle('cover:pick-folder', async () => {
    if (process.env.MANGA_SHELF_PICK_COVERS) return process.env.MANGA_SHELF_PICK_COVERS
    const options: Electron.OpenDialogOptions = { title: 'Choose a folder of cover images', properties: ['openDirectory'] }
    const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options)
    return result.canceled || !result.filePaths[0] ? null : result.filePaths[0]
  })
  ipcMain.handle('cover:import', (_event, seriesId: unknown, volume: unknown, path: unknown) => {
    if (typeof seriesId !== 'string' || typeof volume !== 'number' || typeof path !== 'string') throw new Error('Bad cover request')
    return covers.importImage(seriesId, volume, path)
  })
  ipcMain.handle('cover:scan-folder', (_event, path: unknown) => {
    if (typeof path !== 'string' || !path) throw new Error('No folder given')
    return covers.scanFolder(path)
  })
  ipcMain.handle('cover:remove', (_event, name: unknown) => (typeof name === 'string' ? covers.remove(name) : undefined))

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
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null)
  const userData = app.getPath('userData')
  store = new LibraryStore(userData)
  thumbnails = new ThumbnailStore(join(userData, 'thumbnails'))
  covers = new CoverStore(join(userData, 'covers'))
  trackRoots(store.load())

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
})

app.on('window-all-closed', () => app.quit())
