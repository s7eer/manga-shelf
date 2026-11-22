import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type {
  AppSettings,
  CoverCandidate,
  Library,
  LoadResult,
  MangaShelfApi,
  ScanResult,
  UpscaleJob,
  UpscaleJobResult,
  UpscaleProgress,
  UpscalerStatus
} from '../shared/types'

const api: MangaShelfApi = {
  pickFolder: () => ipcRenderer.invoke('dialog:pick-folder') as Promise<string | null>,
  scanFolder: (path) => ipcRenderer.invoke('library:scan', path) as Promise<ScanResult>,
  loadLibrary: () => ipcRenderer.invoke('library:load') as Promise<LoadResult>,
  saveLibrary: (library: Library) => ipcRenderer.invoke('library:save', library) as Promise<void>,
  saveLibrarySync: (library: Library) => {
    ipcRenderer.sendSync('library:save-sync', library)
  },
  saveThumbnail: (name, bytes) => ipcRenderer.invoke('thumb:save', name, bytes) as Promise<string>,
  setFullscreen: (on) => ipcRenderer.invoke('window:set-fullscreen', on) as Promise<boolean>,
  onFullscreenChange: (listener) => {
    const handler = (_event: unknown, on: boolean) => listener(on)
    ipcRenderer.on('window:fullscreen-changed', handler)
    return () => ipcRenderer.removeListener('window:fullscreen-changed', handler)
  },
  getSettings: () => ipcRenderer.invoke('settings:get') as Promise<AppSettings>,
  setGpuAcceleration: (on) => ipcRenderer.invoke('settings:set-gpu', on) as Promise<AppSettings>,
  relaunch: () => ipcRenderer.send('app:relaunch'),
  onFolderChanged: (listener) => {
    const handler = (_event: unknown, rootPath: string) => listener(rootPath)
    ipcRenderer.on('library:folder-changed', handler)
    return () => ipcRenderer.removeListener('library:folder-changed', handler)
  },
  pickCoverImage: () => ipcRenderer.invoke('cover:pick-image') as Promise<string | null>,
  pickCoverFolder: () => ipcRenderer.invoke('cover:pick-folder') as Promise<string | null>,
  importCover: (seriesId, volume, path) => ipcRenderer.invoke('cover:import', seriesId, volume, path) as Promise<string>,
  scanCoverFolder: (path) => ipcRenderer.invoke('cover:scan-folder', path) as Promise<CoverCandidate[]>,
  removeCover: (name) => ipcRenderer.invoke('cover:remove', name) as Promise<void>,
  pathForFile: (file) => webUtils.getPathForFile(file),
  getUpscalerStatus: () => ipcRenderer.invoke('upscaler:status') as Promise<UpscalerStatus>,
  startUpscale: (job: UpscaleJob) => ipcRenderer.invoke('upscale:start', job) as Promise<UpscaleJobResult>,
  cancelUpscale: (id: string) => ipcRenderer.invoke('upscale:cancel', id) as Promise<boolean>,
  onUpscaleProgress: (listener) => {
    const handler = (_event: unknown, progress: UpscaleProgress) => listener(progress)
    ipcRenderer.on('upscale:progress', handler)
    return () => ipcRenderer.removeListener('upscale:progress', handler)
  }
}

contextBridge.exposeInMainWorld('mangaShelf', api)
