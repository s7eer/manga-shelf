/** Works as the strips of the page show them. */
import type { FeedWork } from '../../../shared/feed'
import { readChapterName } from '../../../shared/chapter-name'
import { webImageSrc } from '../state/web-image'
import type { StripWork } from '../strips/strip-rows'
import { newWords, placeIn, type OwnWork } from './own-works'
import { agoShort } from './words'

export interface StripFacts {
  now: number
  /** Only one site is shown: its name would stand under every work, so the time does. */
  alone: boolean
  /** No connection: what is not saved cannot be opened. */
  offline: boolean
  nameOf(site: string): string
  /** The site has comics as well: there a novel is called one. */
  isMixed(site: string): boolean
  /** Addresses of chapters that are on this computer. Only asked for without a connection. */
  saved: ReadonlySet<string>
  /** The page of a work that is on its way after a press. */
  opening: string | null
}

const cover = (url: string | null): string | null => (url ? webImageSrc(url, 480) : null)
const numbers = new Map<string, string | null>()
/** The number in what a site calls its newest chapter. Kept, because a wall of hundreds of works is made anew whenever something comes. */
export function chapterNo(latest: string | null): string | null {
  if (!latest) return null
  if (numbers.has(latest)) return numbers.get(latest)!
  if (numbers.size > 5000) numbers.clear()
  const { number } = readChapterName(latest), said = number === null ? null : String(number)
  numbers.set(latest, said)
  return said
}

/** `when`: in the first row the time stands before the site. `at`: the chapter the reader is in; on the wall it takes the place of the site, so that every row has one line. */
export function wallStrip(work: FeedWork, { now, alone, offline, nameOf, isMixed }: StripFacts, more: { seen?: boolean; when?: boolean; at?: string | null } = {}): StripWork {
  const ago = work.latestAt ? agoShort(work.latestAt, now) : null, site = alone ? null : nameOf(work.places[0]?.sourceId ?? ''), said = [work.kind === 'novel' && isMixed(work.places[0]?.sourceId ?? '') ? 'Novel' : null, alone || more.when ? ago : null, site].filter(Boolean).join(', ')
  return {
    key: work.id, workUrl: work.places[0]?.url, name: work.title, cover: cover(work.thumbnail), ...(work.art ? { art: webImageSrc(work.art) } : {}), number: chapterNo(work.latestChapter),
    lines: [...(more.at ? [{ text: `You are at ${more.at}`, mark: 'here' as const }] : []), ...(said && (more.when || !more.at) ? [{ text: said }] : [])], ...(more.seen ? { seen: true } : {}), ...(offline ? { away: true } : {})
  }
}

/** One of the reader's own: what is new in it, or where they are in it. `art`: its wide picture, as it was when the row was made. */
export function ownStrip(own: OwnWork, { now, alone, offline, nameOf, saved: here, opening }: StripFacts, art: string | null): StripWork {
  const { news, next, series } = own, chapter = next?.chapter, saved = offline && !!chapter && (!!chapter.absolutePath || here.has(chapter.file))
  const number = news?.number ?? (chapter && Number.isFinite(chapter.number) ? String(chapter.number) : own.at)
  const site = saved ? 'Saved' : alone ? null : nameOf(own.sourceId), when = [news && !offline ? agoShort(news.time, now) : null, site].filter(Boolean).join(', ')
  return {
    key: `own ${own.url}`, name: series?.title ?? own.title, cover: cover(own.thumbnail), ...(art ? { art: webImageSrc(art) } : {}), number,
    lines: opening === own.url ? [{ text: 'Opening' }] : [...(news ? [{ text: newWords(own), mark: 'new' as const }] : next ? [{ text: placeIn(next), mark: 'here' as const }] : []), ...(when ? [{ text: when }] : [])], ...(offline && !saved ? { away: true } : {})
  }
}
