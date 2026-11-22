import { contextBridge, ipcRenderer } from 'electron'
import type { Library, LoadResult, MangaShelfApi, ScanResult } from '../shared/types'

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
  }
}

contextBridge.exposeInMainWorld('mangaShelf', api)
