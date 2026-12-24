/** Puts the pictures of sites (web-pictures.ts) into the app: where they are kept, who asks the sites, and what the window may say. */
import { join } from 'node:path'
import { net, type IpcMain } from 'electron'
import type { PictureSize } from '../shared/sources'
import { shrinkPicture } from './cover-image'
import { PageLists } from './page-lists'
import { PictureStore } from './picture-store'
import type { SourceService } from './sources/service'
import { WebPictures } from './web-pictures'

/** Pages of a chapter the window may name at once. */
const MOST_WANTED = 400

const addresses = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((url): url is string => typeof url === 'string' && /^https?:\/\//i.test(url) && url.length < 4096).slice(0, MOST_WANTED) : []

export function registerWebPictures(ipcMain: IpcMain, options: { userData: string; service: SourceService; backoffMs: number; tellSize(size: PictureSize): void }): void {
  const { service } = options
  const store = new PictureStore({ directory: join(options.userData, 'web-pictures') })
  const pictures = new WebPictures({
    store,
    open: (url, request) => service.openImage(url, request),
    nameOf: (url) => service.pictureName(url),
    onSize: options.tellSize,
    shrink: shrinkPicture,
    backoffMs: options.backoffMs,
    online: () => net.isOnline()
  })
  service.pictures = pictures
  service.lists = new PageLists(join(options.userData, 'web-chapters'))

  ipcMain.on('sources:want-pictures', (_event, now: unknown, next: unknown) => pictures.want(addresses(now), addresses(next)))
  ipcMain.handle('sources:picture-sizes', (_event, urls: unknown) => service.pictureSizes(addresses(urls)))
  ipcMain.handle('sources:picture-stats', () => store.stats())
  ipcMain.handle('sources:clear-pictures', () => store.clear())
}
