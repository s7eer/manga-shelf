import { promises as fsp } from 'node:fs'
import { join } from 'node:path'
import { app, clipboard, ClipboardItem, dialog, type BrowserWindow, type IpcMain } from 'electron'
import { describeError } from '../shared/errors'
import { imageSize } from '../shared/image-size'
import type { CoverStore } from './covers'
import { safeFolderName } from './upscale-jobs'

/**
 * What the reader's menu can do with the picture of a page: copy it, save it where the person says, or make
 * it a cover. The window hands over finished pictures; what kind they are is read from their bytes.
 */

/** A page as a PNG at twice its size stays far below this. */
const MAX_BYTES = 120 * 1024 * 1024
const ENDINGS = { png: '.png', jpeg: '.jpg', gif: '.gif', webp: '.webp', avif: '.avif' } as const

function pictureOf(raw: unknown): { bytes: Uint8Array; ending: string } {
  const kind = raw instanceof Uint8Array && raw.length <= MAX_BYTES ? imageSize(raw)?.type : undefined
  if (!kind) throw new Error('This page has no picture that can be used.')
  return { bytes: raw as Uint8Array, ending: ENDINGS[kind] }
}

/** Test hook (development builds only): a folder that stands in for the clipboard and the save window. */
const standIn = (): string | undefined => (app.isPackaged ? undefined : process.env.MANGA_SHELF_PICTURES_TO || undefined)

export function registerPagePictures(ipcMain: IpcMain, parts: { covers(): CoverStore; window(): BrowserWindow | null }): void {
  ipcMain.handle('picture:copy', async (_event, raw: unknown): Promise<void> => {
    const { bytes, ending } = pictureOf(raw)
    const folder = standIn()
    if (folder) return fsp.writeFile(join(folder, `copied${ending}`), bytes)
    if (ending !== ENDINGS.png) throw new Error('Only a PNG can be copied.')
    await clipboard.write([new ClipboardItem({ 'image/png': new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/png' }) })])
  })

  ipcMain.handle('picture:save', async (_event, name: unknown, raw: unknown): Promise<string | null> => {
    const { bytes, ending } = pictureOf(raw)
    const file = `${safeFolderName(typeof name === 'string' ? name : '', 'Page')}${ending}`
    const folder = standIn()
    try {
      let target: string | undefined = folder && join(folder, file)
      if (!target) {
        const options: Electron.SaveDialogOptions = {
          title: 'Save picture', defaultPath: join(app.getPath('pictures'), file), filters: [{ name: 'Picture', extensions: [ending.slice(1)] }]
        }
        const window = parts.window()
        const answer = window ? await dialog.showSaveDialog(window, options) : await dialog.showSaveDialog(options)
        target = answer.canceled ? undefined : answer.filePath
      }
      if (!target) return null
      await fsp.writeFile(target, bytes)
      return target
    } catch (error) {
      throw new Error(describeError(error))
    }
  })

  ipcMain.handle('cover:from-picture', async (_event, seriesId: unknown, volume: unknown, raw: unknown): Promise<string> => {
    if (typeof seriesId !== 'string' || typeof volume !== 'number') throw new Error('Bad cover request')
    return parts.covers().importBytes(seriesId, volume, pictureOf(raw).bytes)
  })
}
