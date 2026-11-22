import { app, BrowserWindow, dialog, ipcMain, Menu, screen, session, shell } from 'electron'
import { watch, type FSWatcher } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { installProtocol, registerScheme } from './protocol'
import { LibraryStore, normalizeLibrary } from './library-store'
import { mostlyVisible, SettingsStore } from './settings-store'
import { scanFolder } from './scanner'
import { ThumbnailStore } from './thumbnails'
import { CoverStore } from './covers'
import { resolveUpscalerLocation, UpscalerEngine } from './upscaler'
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
let upscaler: UpscalerEngine
let mainWindow: BrowserWindow | null = null
const allowedRoots = new Set<string>()
const rootWatchers = new Map<string, { watcher: FSWatcher; rootPath: string; timer?: NodeJS.Timeout }>()

const rootKey = (path: string) => {
  const full = resolve(path).toLowerCase()
  return full.endsWith(sep) ? full : full + sep
}
const trackRoots = (library: Library) => {
  const roots = new Map<string, string>()
  allowedRoots.clear()
  for (const series of library.series) {
    const key = rootKey(series.rootPath)
    allowedRoots.add(key)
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

  ipcMain.handle('upscaler:status', () => upscaler.detectUpscaler())
  ipcMain.handle('upscale:start', (_event, job: unknown) => upscaler.start(job))
  ipcMain.handle('upscale:cancel', (_event, id: unknown) => (typeof id === 'string' ? upscaler.cancel(id) : false))
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null)
  const userData = app.getPath('userData')
  store = new LibraryStore(userData)
  thumbnails = new ThumbnailStore(join(userData, 'thumbnails'))
  covers = new CoverStore(join(userData, 'covers'))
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

app.on('before-quit', () => upscaler?.cancelAll())
app.on('window-all-closed', () => app.quit())
