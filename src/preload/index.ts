import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { AppSettings, CoverCandidate, Library, LoadResult, MangaShelfApi, PageList, ScanResult, UpscaleJob, UpscaleJobResult, UpscaleProgress, UpscalerStatus } from '../shared/types'
import type { ComicVineStatus, CoverDownloadProgress, CoverDownloadResult, LookupResult, OnlineSearch } from '../shared/online'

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
  setAutoLookupOnline: (on) => ipcRenderer.invoke('settings:set-auto-lookup', on) as Promise<AppSettings>,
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
  listPages: (kind, path) => ipcRenderer.invoke('pages:list', kind, path) as Promise<PageList>,
  pickAutoImportFolder: () => ipcRenderer.invoke('settings:pick-auto-import') as Promise<AppSettings | null>,
  setAutoImportFolder: (path) => ipcRenderer.invoke('settings:set-auto-import', path) as Promise<AppSettings>,
  onAutoImport: (listener) => {
    const handler = (_event: unknown, scan: ScanResult) => listener(scan)
    ipcRenderer.on('library:auto-import', handler)
    return () => ipcRenderer.removeListener('library:auto-import', handler)
  },
  autoImportReady: () => ipcRenderer.send('auto-import:ready'),
  getComicVineStatus: () => ipcRenderer.invoke('lookup:key-status') as Promise<ComicVineStatus>,
  saveComicVineKey: (key) => ipcRenderer.invoke('lookup:key-save', key) as Promise<LookupResult<ComicVineStatus>>,
  removeComicVineKey: () => ipcRenderer.invoke('lookup:key-remove') as Promise<ComicVineStatus>,
  testComicVineKey: (key) => ipcRenderer.invoke('lookup:key-test', key) as Promise<LookupResult<true>>,
  openComicVineSignup: () => ipcRenderer.send('lookup:open-signup'),
  searchOnline: (title) => ipcRenderer.invoke('lookup:search', title) as Promise<OnlineSearch>,
  listOnlineVolumes: (volumeId) => ipcRenderer.invoke('lookup:volumes', volumeId) as Promise<LookupResult<number[]>>,
  downloadCovers: (jobId, volumeId, seriesPrefix, volumes) =>
    ipcRenderer.invoke('lookup:download', jobId, volumeId, seriesPrefix, volumes) as Promise<LookupResult<CoverDownloadResult>>,
  cancelDownload: (jobId) => ipcRenderer.send('lookup:cancel', jobId),
  onDownloadProgress: (listener) => {
    const handler = (_event: unknown, progress: CoverDownloadProgress) => listener(progress)
    ipcRenderer.on('lookup:progress', handler)
    return () => ipcRenderer.removeListener('lookup:progress', handler)
  },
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
