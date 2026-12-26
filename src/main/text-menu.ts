/**
 * Cut, copy and paste. The app asks people to paste an address, a key or a token, and a page may not read the clipboard by
 * itself: what the right mouse button was pressed on is told to the window, which shows the app's own menu there, and what
 * is chosen in it is done here.
 */
import { clipboard, type BrowserWindow, type IpcMain } from 'electron'
import type { TextMenu } from '../shared/text-menu'

/** More than anybody marks. */
const MOST = 200_000

export function tellTextMenu({ webContents }: BrowserWindow): void {
  webContents.on('context-menu', (_event, { x, y, isEditable, selectionText, editFlags }) => {
    if (!isEditable && !selectionText.trim()) return
    const menu: TextMenu = { x, y, field: isEditable, cut: editFlags.canCut, copy: editFlags.canCopy, paste: editFlags.canPaste, all: editFlags.canSelectAll }
    webContents.send('text:menu', menu)
  })
}

export function registerTextMenu(ipcMain: IpcMain): void {
  ipcMain.handle('text:copy', async (_event, text: unknown): Promise<void> => {
    if (typeof text !== 'string' || !text || text.length > MOST) throw new Error('There is nothing to copy.')
    await clipboard.writeText(text)
  })
  // Both go to the field that has the focus.
  ipcMain.on('text:delete', ({ sender }) => sender.delete())
  ipcMain.on('text:paste', ({ sender }) => sender.paste())
}
