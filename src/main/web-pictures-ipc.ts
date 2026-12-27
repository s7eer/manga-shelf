/** Puts the pictures of sites (web-pictures.ts) into the app: where they are kept, who asks the sites, and what the window may say. */
import { join } from 'node:path'
import { net, type IpcMain } from 'electron'
import type { PictureSize, SourceChapterPages } from '../shared/sources'
import { shrinkPicture } from './cover-image'
import { PageLists } from './page-lists'
import { PictureStore } from './picture-store'
import type { SourceService } from './sources/service'
import { WebPictures } from './web-pictures'

/** Pages of a chapter the window may name at once. */
const MOST_WANTED = 400
/** A smaller copy of a cover is never larger than this. */
const MOST_SMALL = 2 * 1024 * 1024

const addresses = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((url): url is string => typeof url === 'string' && /^https?:\/\//i.test(url) && url.length < 4096).slice(0, MOST_WANTED) : []

export interface WebPictureOptions {
  userData: string
  service: SourceService
  backoffMs: number
  tellSize(size: PictureSize): void
  tellPages(pages: SourceChapterPages): void
  /** Everything was cleared by hand. */
  cleared(): void
  /** The addresses a chapter had before its site moved. */
  earlier(chapterUrl: string): string[]
}

/** Answers with the places where pictures and page lists are kept. Both let nothing go before they were told what is held (keep-ahead.ts). */
export function registerWebPictures(ipcMain: IpcMain, options: WebPictureOptions): { store: PictureStore; lists: PageLists } {
  const { service } = options
  const store = new PictureStore({ directory: join(options.userData, 'web-pictures'), holds: true })
  const pictures = new WebPictures({
    store,
    open: (url, request) => service.openImage(url, request),
    nameOf: (url) => service.pictureName(url),
    onSize: options.tellSize,
    shrink: shrinkPicture,
    backoffMs: options.backoffMs,
    online: () => net.isOnline(),
    busy: service.busy
  })
  service.pictures = pictures
  const lists = new PageLists(join(options.userData, 'web-chapters'), { holds: true, earlier: options.earlier })
  service.lists = lists
  service.onPagesChanged = options.tellPages

  ipcMain.on('sources:want-pictures', (_event, now: unknown, next: unknown) => pictures.want(service.notSaved(addresses(now)), service.notSaved(addresses(next))))
  // Answered as soon as the copy is here, not when it is on the disk: the window shows it next.
  ipcMain.handle('sources:keep-smaller', (_event, url: unknown, width: unknown, bytes: unknown) => {
    const [address] = addresses([url])
    if (address && typeof width === 'number' && width >= 100 && width <= 2000 && bytes instanceof Uint8Array && bytes.length <= MOST_SMALL) void pictures.keepSmaller(address, width, bytes)
  })
  ipcMain.handle('sources:picture-sizes', (_event, urls: unknown) => service.pictureSizes(addresses(urls)))
  ipcMain.handle('sources:picture-stats', () => store.stats())
  ipcMain.handle('sources:clear-pictures', async () => {
    options.cleared()
    await lists.clear()
    return store.clear()
  })
  return { store, lists }
}
