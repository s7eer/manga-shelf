/**
 * The next chapter of a site, fetched while the last pages of this one are being read: it then opens on
 * its pages, where it used to show blank paper until the site had answered.
 */
import type { PageSays } from '../../../shared/page-sides'
import type { KnownSize, SourceId } from '../../../shared/sources'
import { saysOfPicture } from '../pdf/page-sides'
import { webImageSrc } from '../state/sources'
import { translationStore } from '../translate/store'

/** Its first pages: the first spread, and one more for a chapter that starts with a page on its own. */
const PAGES = 3
/** Of so many the margins are looked at, as far as they are on this computer: they say which pages lay side by side. */
const LOOKED_AT = 10
/** Some sites hand out picture addresses that stop working after a while. */
const KEEP_MS = 10 * 60_000

interface ChapterAhead {
  url: string
  at: number
  /** The page image addresses, once the site has answered. */
  list: string[] | null
  /** The first pages, loaded and decoded. */
  images: Map<number, HTMLImageElement>
  /** What was known of the size of its pages when the site had answered. */
  sizes: KnownSize[] | null
  /** What the margins of its first pages say. */
  sides: Map<number, PageSays>
}

/** Only ever one: the chapter after the one that is open. */
let ahead: ChapterAhead | null = null
const current = (): ChapterAhead | null => (ahead && Date.now() - ahead.at < KEEP_MS ? ahead : null)

/** `work` is the title the names of its translation are kept under. */
export function fetchChapterAhead(sourceId: SourceId, chapterUrl: string, work: string): void {
  if (current()?.url === chapterUrl) return
  const mine: ChapterAhead = { url: chapterUrl, at: Date.now(), list: null, images: new Map(), sizes: null, sides: new Map() }
  ahead = mine
  void (async () => {
    const reply = await window.mangaShelf.sourceChapterPages(sourceId, chapterUrl)
    if (!reply.ok || !reply.value.images.length) throw new Error('No pages.')
    const list = reply.value.images
    mine.list = list
    /** On which side of the book a page lay. It is on this computer: the site is not asked for it once more. */
    const look = async (index: number): Promise<void> => {
      const says = ahead === mine && await saysOfPicture(webImageSrc(list[index]))
      if (says) mine.sides.set(index + 1, says)
    }
    list.slice(0, PAGES).forEach((url, index) => {
      const image = new Image()
      image.decoding = 'async'
      image.onload = () => { void image.decode().catch(() => undefined).then(() => { mine.images.set(index + 1, image); return look(index) }) }
      image.src = webImageSrc(url)
    })
    mine.sizes = await window.mangaShelf.pictureSizes(list).catch(() => [])
    const reader = { sourceUrl: chapterUrl, pageCount: list.length, webImages: list }
    await translationStore.open(reader, work)
    for (let page = 1; page <= Math.min(PAGES, list.length); page++) translationStore.prepare(reader, page)
    // When the next chapters are kept ready, more of its pages are here.
    for (let index = PAGES; index < LOOKED_AT; index++) if (mine.sizes[index] && !mine.sizes[index]?.stated) await look(index)
  })().catch(() => {
    // The chapter is asked for again when it is opened, and says there what went wrong.
    if (ahead === mine) ahead = null
  })
}

/** What was known of the size of these pages when they were fetched ahead. */
export const sizesAhead = (list: string[] | null): KnownSize[] | null => (list && ahead?.list === list ? ahead.sizes : null)

/** What is known of the margins of this list of pages. */
export const sidesAhead = (list: string[] | null): ReadonlyMap<number, PageSays> =>
  (list && ahead?.list === list ? ahead.sides : new Map())

/** The pages of a chapter that was fetched ahead. */
export const pagesAhead = (chapterUrl: string): string[] | null => {
  const known = current()
  return known?.url === chapterUrl ? known.list : null
}

/** The page pictures already loaded for this list of pages. */
export const imagesAhead = (list: string[] | null): Map<number, HTMLImageElement> =>
  (list && ahead?.list === list ? ahead.images : new Map())
