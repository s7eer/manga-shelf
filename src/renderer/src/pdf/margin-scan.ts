import type { Chapter, Series } from '../../../shared/types'
import type { PageFacts } from '../../../shared/page-facts'
import { wasSeen, withSides, type PageSays } from '../../../shared/page-sides'
import { hasDoublePage } from '../../../shared/spreads'
import { isLight } from '../state/light'
import { openDocument } from './documents'
import type { MetadataSave } from './metadataScanner'
import { LOOK_HEIGHT, LOOK_WIDTH, saysOf } from './page-sides'
import { drawPdfPage, forgetScans } from './pdf-page'
import { chapterSourceUrl, fetchPageList, isImageSource, renderImagePage } from './sources'

/**
 * Where no double page tells which pages lay side by side, their margins do (shared/page-sides.ts). They are looked at in the
 * background, before somebody opens the chapter, in the edition it opens in.
 */

/** So many pages of a chapter are looked at; the others tell when they are read. */
const MOST_PAGES = 60
/** On a slow PC fewer of them, and of so many chapters. */
const MOST_PAGES_LIGHT = 12
export const CHAPTERS_LIGHT = 2

interface MarginJob {
  series: Series
  chapter: Chapter
  save: MetadataSave
  /** It is read next. A page that was put in behind its last double page is only told by the margins, so they are looked at in any case. */
  isNext: boolean
  /** What was counted of a file since the window opened, by its address. */
  counted: ReadonlyMap<string, PageFacts>
  /** Waits while pages are drawn for the reader; false when nobody wants to know it any more. */
  goesOn(): Promise<boolean>
}

/** Is it worth to look? What is not known yet is found out when its turn comes. */
export const marginsTell = ({ pageCount, widePages }: PageFacts): boolean => !pageCount || !widePages || !hasDoublePage(pageCount, widePages)

/** Draws these pages small, one after another. False when not all of them were looked at. */
async function eachSmall(url: string, pages: readonly number[], { goesOn }: MarginJob, see: (page: number, says: PageSays) => void): Promise<boolean> {
  const look = async (page: number, drawing: Promise<HTMLCanvasElement>): Promise<void> => {
    const canvas = await drawing.catch(() => null)
    const says = canvas && saysOf(canvas)
    if (says) see(page, says)
    if (canvas) canvas.width = 0
    // A timer, for frames are held back in a hidden window.
    await new Promise((done) => { window.setTimeout(done, 0) })
  }
  if (isImageSource(url)) {
    const { pages: list, packed } = await fetchPageList(url, true)
    // Nothing is unpacked before somebody opens it.
    if (packed) return false
    for (const page of pages) {
      if (!(await goesOn())) return false
      await look(page, renderImagePage(url, page, { width: LOOK_WIDTH }, { maxEdge: LOOK_HEIGHT, placeholderOnError: false, pages: list }))
    }
    return true
  }
  const { doc } = await openDocument(url)
  try {
    for (const page of pages) {
      if (!(await goesOn())) return false
      const pdfPage = await doc.getPage(page)
      await look(page, drawPdfPage(url, pdfPage, { width: LOOK_WIDTH }, { index: 0, of: 1 }, LOOK_HEIGHT))
      pdfPage.cleanup()
    }
    return true
  } finally {
    forgetScans(url)
    await doc.loadingTask.destroy().catch(() => {})
  }
}

/** Every change of the library is drawn and written to the disk, so what was seen of several chapters is told together. */
const news: (() => void)[] = []
const TOGETHER_MS = 4000
let toldAt = 0

export function tellMargins(): void {
  toldAt = performance.now()
  for (const tell of news.splice(0)) tell()
}

/** Looks at the margins of one chapter. Never throws. */
export async function scanMargins(job: MarginJob): Promise<void> {
  const { series, chapter, save, isNext, counted } = job
  const edition = chapter.variants.find(({ name }) => name === series.preferredVariants?.[chapter.key])
  const file = edition ?? chapter
  try {
    const url = chapterSourceUrl(series.rootPath, file.file, file.kind, file.absolutePath)
    const facts = file.widePages ? file : counted.get(url) ?? file
    const { pageCount, widePages } = facts
    if (!pageCount || !widePages || (!isNext && !marginsTell(facts))) return
    const known = file.pageCount === pageCount ? file.sides : undefined
    const pages = Array.from({ length: Math.min(pageCount, isLight() ? MOST_PAGES_LIGHT : MOST_PAGES) }, (_, index) => index + 1)
      .filter((page) => !wasSeen(known, page) && !widePages.includes(page))
    const seen = new Map<number, PageSays>()
    const isWhole = pages.length > 0 && await eachSmall(url, pages, job, (page, says) => seen.set(page, says))
    if (isWhole && seen.size) news.push(() => save(chapter.key, edition?.name ?? null, { sides: withSides(known, pageCount, seen) }))
    if (isNext || performance.now() - toldAt > TOGETHER_MS) tellMargins()
  } catch (error) {
    console.warn('The margins of a chapter could not be looked at', chapter.file, error)
  }
}
