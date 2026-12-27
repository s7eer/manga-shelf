/** The window's way to lists of sites (list-desk.ts): which file to open, where to save one, and how it goes with the sites that were chosen. */
import { basename, dirname, join } from 'node:path'
import { app, BrowserWindow, dialog, shell, type IpcMain, type IpcMainInvokeEvent } from 'electron'
import { describeError } from '../shared/errors'
import type { KeptSiteList, ListAnswer, SitesToSave, TakenSites, TakingState } from '../shared/list-look'
import type { ListDesk } from './list-desk'

const ENDING = '.json'
const KIND = { name: 'List of sites', extensions: [ENDING.slice(1)] }
/** Says nothing about whose sites they are. */
const FILE_NAME = `Manga Shelf sites${ENDING}`

/** Windows cannot name this folder when its drive is gone. The file window then begins where it likes. */
function downloads(): string {
  try { return app.getPath('downloads') } catch { return '' }
}

async function inWords<T>(work: () => T | Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (error) {
    console.error('A list of sites:', error)
    throw new Error(describeError(error))
  }
}
const text = (value: unknown): string => (typeof value === 'string' ? value.slice(0, 2000) : '')
const idsIn = (value: unknown): string[] => (Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string').slice(0, 1000) : [])

/** `changed`: other sites are here now, or the same ones otherwise. */
export function registerSiteLists(ipcMain: IpcMain, desk: () => ListDesk, changed: () => void, listsChanged: () => void): void {
  /** Where a file was saved or opened last: the next window begins there. */
  let folder: string | null = null
  let saved: string | null = null

  const askWhich = async ({ sender }: IpcMainInvokeEvent): Promise<string | null> => {
    const options: Electron.OpenDialogOptions = { title: 'Open a list of sites', defaultPath: folder ?? downloads(), properties: ['openFile'], filters: [KIND, { name: 'All files', extensions: ['*'] }] }
    const window = BrowserWindow.fromWebContents(sender)
    const { canceled, filePaths } = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options)
    return canceled ? null : filePaths[0] ?? null
  }
  const askWhere = async ({ sender }: IpcMainInvokeEvent): Promise<string | null> => {
    const options: Electron.SaveDialogOptions = { title: 'Save my sites', defaultPath: join(folder ?? downloads(), FILE_NAME), filters: [KIND] }
    const window = BrowserWindow.fromWebContents(sender)
    const { canceled, filePath } = window ? await dialog.showSaveDialog(window, options) : await dialog.showSaveDialog(options)
    return canceled || !filePath ? null : filePath.toLowerCase().endsWith(ENDING) ? filePath : `${filePath}${ENDING}`
  }

  ipcMain.handle('site-lists:open', (event, address: unknown): Promise<ListAnswer | null> => inWords(async () => {
    if (address !== undefined) return desk().openAddress(text(address))
    const path = await askWhich(event)
    if (!path) return null
    folder = dirname(path)
    return desk().openFile(path)
  }))
  ipcMain.handle('site-lists:take', (event, turn: unknown, ids: unknown): Promise<TakenSites> => inWords(async () => {
    const { sender } = event, states: Record<string, TakingState> = {}, places: Record<string, string> = {}
    try {
      const taken = await desk().take(Number(turn), idsIn(ids), (id, state, at) => {
        states[id] = state
        if (at) places[id] = at
        if (!sender.isDestroyed()) sender.send('site-lists:site', id, state, at)
      })
      return { ...taken, states, ...(Object.keys(places).length ? { places } : {}) }
    } finally {
      changed()
      listsChanged()
    }
  }))
  ipcMain.handle('site-lists:missing', (): ListAnswer => desk().openMissing())
  ipcMain.on('site-lists:stop', () => desk().stop())
  ipcMain.handle('site-lists:kept', (): KeptSiteList[] => desk().kept())
  ipcMain.handle('site-lists:keep', (_event, address: unknown, on: unknown) => inWords(() => { desk().keep(text(address), on === true); listsChanged() }))
  ipcMain.handle('site-lists:saw', (_event, address: unknown) => { desk().saw(text(address)); listsChanged() })
  ipcMain.handle('site-lists:to-save', (): SitesToSave => desk().toSave())
  ipcMain.handle('site-lists:save', (event, ids: unknown): Promise<string | null> => inWords(async () => {
    const path = await askWhere(event)
    if (!path) return null
    await desk().save(path, idsIn(ids))
    saved = path
    folder = dirname(path)
    return basename(path)
  }))
  ipcMain.on('site-lists:show', () => { if (saved) shell.showItemInFolder(saved) })
}
