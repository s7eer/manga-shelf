import type { IpcRenderer } from 'electron'
import type { GivenFiles, OpenedApi } from '../shared/opened'

/** The bridge for files that are given to the program from outside. */
export const openedApi = (ipcRenderer: IpcRenderer): OpenedApi => ({
  givenName: () => ipcRenderer.sendSync('opened:name') as string | null,
  takeGiven: () => ipcRenderer.invoke('opened:take') as Promise<GivenFiles | null>,
  onGiven: (listener) => {
    const handler = () => listener()
    ipcRenderer.on('opened:given', handler)
    return () => ipcRenderer.removeListener('opened:given', handler)
  },
  lookAgain: () => ipcRenderer.invoke('opened:again') as Promise<void>,
  rememberOpened: (place) => ipcRenderer.send('opened:remember', place)
})
