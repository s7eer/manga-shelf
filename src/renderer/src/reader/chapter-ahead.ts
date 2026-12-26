/**
 * The next chapter of a site, fetched while the last pages of this one are being read: it then opens on
 * its pages, where it used to show blank paper until the site had answered.
 */
import type { SourceId } from '../../../shared/sources'
import { webImageSrc } from '../state/sources'
import { translationStore } from '../translate/store'

/** Its first pages: the first spread, and one more for a chapter that starts with a page on its own. */
const PAGES = 3
/** Some sites hand out picture addresses that stop working after a while. */
const KEEP_MS = 10 * 60_000

interface ChapterAhead {
  url: string
  at: number
  /** The page image addresses, once the site has answered. */
  list: string[] | null
  /** The first pages, loaded and decoded. */
  images: Map<number, HTMLImageElement>
}

/** Only ever one: the chapter after the one that is open. */
let ahead: ChapterAhead | null = null
const current = (): ChapterAhead | null => (ahead && Date.now() - ahead.at < KEEP_MS ? ahead : null)

/** `work` is the title the names of its translation are kept under. */
export function fetchChapterAhead(sourceId: SourceId, chapterUrl: string, work: string): void {
  if (current()?.url === chapterUrl) return
  const mine: ChapterAhead = { url: chapterUrl, at: Date.now(), list: null, images: new Map() }
  ahead = mine
  void (async () => {
    const reply = await window.mangaShelf.sourceChapterPages(sourceId, chapterUrl)
    if (!reply.ok || !reply.value.images.length) throw new Error('No pages.')
    const list = reply.value.images
    mine.list = list
    list.slice(0, PAGES).forEach((url, index) => {
      const image = new Image()
      image.decoding = 'async'
      image.onload = () => { void image.decode().catch(() => undefined).then(() => mine.images.set(index + 1, image)) }
      image.src = webImageSrc(url)
    })
    const reader = { sourceUrl: chapterUrl, pageCount: list.length, webImages: list }
    await translationStore.open(reader, work)
    for (let page = 1; page <= Math.min(PAGES, list.length); page++) translationStore.prepare(reader, page)
  })().catch(() => {
    // The chapter is asked for again when it is opened, and says there what went wrong.
    if (ahead === mine) ahead = null
  })
}

/** The pages of a chapter that was fetched ahead. */
export const pagesAhead = (chapterUrl: string): string[] | null => {
  const known = current()
  return known?.url === chapterUrl ? known.list : null
}

/** The page pictures already loaded for this list of pages. */
export const imagesAhead = (list: string[] | null): Map<number, HTMLImageElement> =>
  (list && ahead?.list === list ? ahead.images : new Map())
