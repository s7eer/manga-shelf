/** Which chapters "Download" offers on a work's page. Pure, so the counts can be tested. */
import { orderOf } from '../../../shared/chapter-order'
import type { SourceChapter, SourceDownloadRequest, SourceMangaDetails } from '../../../shared/sources'
import type { Series } from '../../../shared/types'

const NEXT = 10
const NONE: ReadonlySet<string> = new Set()

/**
 * Addresses of the chapters that a folder series has already. A folder knows its
 * chapters by number, so one counts only where the number names a single chapter.
 */
export function chaptersHere(chapters: readonly SourceChapter[], folder: Pick<Series, 'chapters'>): Set<string> {
  const times = new Map<number, number>()
  for (const { number } of folder.chapters) times.set(number, (times.get(number) ?? 0) + 1)
  return new Set(orderOf(chapters).flatMap(({ chapter, shared }) => (!shared && chapter.number !== null && times.get(chapter.number) === 1 ? [chapter.url] : [])))
}

export interface DownloadChoice {
  id: 'next' | 'here' | 'all' | 'again'
  label: string
  chapters: SourceChapter[]
}

/** What the download queue is asked for: these chapters of a work, with all that names their folders. `joins`: they become part of a folder series. */
export function downloadRequests(work: Pick<SourceMangaDetails, 'sourceId' | 'url' | 'title' | 'kind' | 'chapters'>, chapters: readonly SourceChapter[], joins = false): SourceDownloadRequest[] {
  const order = orderOf(work.chapters).map((entry) => entry.chapter)
  const maxRealNumber = order.reduce((max, chapter) => Math.max(max, chapter.number ?? 0), 0)
  const before = new Map<string, number>()
  let last = 0
  for (const chapter of order) {
    if (chapter.number === null) before.set(chapter.url, last)
    else last = chapter.number
  }
  return chapters.map((chapter) => ({
    sourceId: work.sourceId, seriesTitle: work.title, chapterTitle: chapter.title, chapterUrl: chapter.url,
    number: chapter.number, maxRealNumber, workUrl: work.url, ...(joins ? { joins: true as const } : {}), ...(work.kind === 'novel' ? { novel: true as const } : {}),
    ...(before.has(chapter.url) ? { after: before.get(chapter.url) } : {})
  }))
}

const named = (chapter: SourceChapter): string => (chapter.number !== null ? `chapter ${chapter.number}` : 'here')

/**
 * @param ascending every chapter, oldest first
 * @param start address of the first chapter that is still to be read; null = nothing was read
 * @param has true for a chapter that is saved, or on its way
 * @param elsewhere chapters the library has in a folder, from wherever: not missing, but another scan or language may be wanted
 */
export function downloadChoices(ascending: readonly SourceChapter[], start: string | null, has: (url: string) => boolean, elsewhere = NONE): DownloadChoice[] {
  const at = Math.max(0, start ? ascending.findIndex((chapter) => chapter.url === start) : 0)
  const missing = (chapters: readonly SourceChapter[]): SourceChapter[] => chapters.filter((chapter) => !has(chapter.url) && !elsewhere.has(chapter.url))
  const all = missing(ascending)
  const here = missing(ascending.slice(at))
  const choices: DownloadChoice[] = []
  if (here.length > NEXT) choices.push({ id: 'next', label: `${at === 0 && here.length === ascending.length ? 'First' : 'Next'} ${NEXT} chapters`, chapters: here.slice(0, NEXT) })
  if (at > 0 && here.length > 0 && here.length < all.length) {
    choices.push({ id: 'here', label: here.length === 1 ? 'Only the last chapter' : `From ${named(here[0])} on (${here.length})`, chapters: here })
  }
  if (all.length > 0) {
    choices.push({ id: 'all', label: all.length === ascending.length ? `All ${all.length} chapters` : `All that are missing (${all.length})`, chapters: all })
  }
  const again = ascending.filter((chapter) => !has(chapter.url))
  if (again.length > all.length) choices.push({ id: 'again', label: `All ${ascending.length}, also those you have`, chapters: again })
  return choices
}
