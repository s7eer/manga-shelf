import { ipcRenderer } from 'electron'
import type { SiteListApi, TakingState } from '../shared/list-look'

/** Lists of sites, for the window (main/site-list-ipc.ts). */
export const siteLists: SiteListApi = {
  openSiteList: (address) => ipcRenderer.invoke('site-lists:open', address),
  openMissingSites: () => ipcRenderer.invoke('site-lists:missing'),
  takeListedSites: (turn, ids) => ipcRenderer.invoke('site-lists:take', turn, ids),
  stopListedSites: () => ipcRenderer.send('site-lists:stop'),
  onListedSite: (listener) => {
    const handler = (_event: unknown, id: string, state: TakingState, at?: string) => listener(id, state, at)
    ipcRenderer.on('site-lists:site', handler)
    return () => { ipcRenderer.removeListener('site-lists:site', handler) }
  },
  keptSiteLists: () => ipcRenderer.invoke('site-lists:kept'),
  keepSiteList: (address, on) => ipcRenderer.invoke('site-lists:keep', address, on),
  sawSiteList: (address) => ipcRenderer.invoke('site-lists:saw', address),
  onKeptSiteLists: (listener) => {
    const handler = () => listener()
    ipcRenderer.on('site-lists:changed', handler)
    return () => { ipcRenderer.removeListener('site-lists:changed', handler) }
  },
  sitesToSave: () => ipcRenderer.invoke('site-lists:to-save'),
  saveSites: (ids) => ipcRenderer.invoke('site-lists:save', ids),
  showSavedSites: () => ipcRenderer.send('site-lists:show')
}
