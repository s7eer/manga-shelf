/**
 * The next chapters of what is being read on sites, which the app has ready before anybody asks for them (main/keep-ahead.ts).
 * Which ones they are follows from the library alone, whenever it is saved: from the place, the read marks, and the
 * chapters in their order, without the ones a site keeps locked. So nothing about them has to be remembered.
 */
import { nextUp, partRead } from './next-up'
import type { SourceId } from './sources'
import type { Library, Progress, Series } from './types'
import { chapterPageCount } from './variants'
import { isOffHome, isShelved } from './web-series'

/** So many chapters after the one that is open: a quarter of an hour of manga. They are 60 MB in most works, and up to four times that where a site has very large pictures. */
export const KEEP_AHEAD = 3
/** Five weeks: a work of a monthly magazine still counts when its next chapter comes. */
const LATELY_MS = 35 * 24 * 60 * 60_000
const MOST_WORKS = 10
/** Whoever read this much of a chapter is reading, and not only looking. */
const HALF = 0.5

export interface AheadChapter {
  url: string
  /** The chapter of a novel. */
  text?: true
  /** It is open at this page: what comes before it was seen. A novel's place is a paragraph, which says nothing about its pictures. */
  from?: number
}

/** The chapters of one work, the nearest first. */
export interface AheadWork {
  sourceId: SourceId
  /** Its page on the site. */
  url: string
  chapters: AheadChapter[]
}

/** What the window shows of it. */
export interface AheadState {
  /** Addresses of the chapters that are here whole and that nobody saved. */
  ready: string[]
  bytes: number
  /** Something is missing still, and this is what it waits for. */
  waits?: 'metered' | 'offline' | 'site' | 'room'
}

const WAITS: Record<NonNullable<AheadState['waits']>, string> = {
  metered: 'paused on a metered connection',
  offline: 'waiting for a connection',
  site: 'waiting for a site to answer',
  room: 'the drive is nearly full'
}

/** "3 chapters ready · 48 MB", and what the others wait for. */
export function aheadWords({ ready: { length }, bytes, waits }: AheadState, size: (bytes: number) => string): string {
  const here = length ? [`${length} chapter${length === 1 ? '' : 's'} ready`, ...(bytes ? [size(bytes)] : [])] : ['None yet']
  return [...here, ...(waits ? [WAITS[waits]] : [])].join(' · ')
}

export interface AheadOptions {
  /** Chapters after the one that is open; 0 = none. */
  count: number
  /** Works that were read last before this moment do not count: it is when the app began to do this. */
  since: number
  now: number
}

/** Somebody reads on here: from the chapter before, or half of this one already. Whoever opens an old chapter once more, or one far ahead, may only look. */
function readsOn({ chapters }: Series, place: Progress, read: ReadonlySet<string>): boolean {
  const at = chapters.findIndex(({ key }) => key === place.chapterKey)
  if (at < 0) return read.size > 0
  return partRead(place, chapterPageCount(chapters[at], place.variant)) >= HALF || (at > 0 && read.has(chapters[at - 1].key) && !read.has(place.chapterKey))
}

/**
 * How many chapters after the open one somebody will want: none before they read on there, and of a work that they did not
 * put on the shelf or follow never more than they have read. So one that is dropped has fetched no more in vain than was
 * read of it. Null = not even the rest of the open one.
 */
function wantedOf(series: Series, place: Progress, read: ReadonlySet<string>, followed: ReadonlySet<string>, count: number): number | null {
  const goes = readsOn(series, place, read)
  if (isShelved(series) || followed.has(series.web!.url)) return goes ? count : 0
  return goes ? Math.min(count, read.size + 1) : null
}

/** The chapters to have ready, the work that was read last first. */
export function aheadPlan({ series, progress, read, followed }: Pick<Library, 'series' | 'progress' | 'read' | 'followed'>, { count, since, now }: AheadOptions): AheadWork[] {
  if (count <= 0) return []
  const watched = new Set(followed.map(({ url }) => url))
  const from = Math.max(since, now - LATELY_MS)
  return series
    .filter((work) => work.web && progress[work.id]?.updatedAt >= from && !isOffHome(work, progress[work.id]))
    .sort((a, b) => progress[b.id].updatedAt - progress[a.id].updatedAt)
    .slice(0, MOST_WORKS)
    .flatMap((work): AheadWork[] => {
      const place = progress[work.id]
      const done = new Set(read[work.id])
      const wanted = wantedOf(work, place, done, watched, count)
      const next = wanted === null ? null : nextUp(work, place, done)
      if (wanted === null || !next || (next.step !== 'resume' && next.step !== 'next')) return []
      const at = work.chapters.indexOf(next.chapter)
      const open = next.step === 'resume'
      const chapters = work.chapters.slice(at, at + wanted + (open ? 1 : 0)).map((chapter, index): AheadChapter => ({
        url: chapter.file, ...(chapter.kind === 'text' ? { text: true as const } : open && index === 0 ? { from: next.page } : {})
      }))
      return [{ sourceId: work.web!.sourceId, url: work.web!.url, chapters }]
    })
}
