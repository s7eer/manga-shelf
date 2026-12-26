/**
 * connector of its own): the works of a list with the chapters that are still sold, every chapter of a work where the
 * page itself shows 25, and the pages of a chapter with their sizes. Their API is closed to programs in robots.txt
 * (`Disallow: /api/`) and is not asked: the ordinary pages say all of it.
 */
import { comicKindIn, type WorkKind } from '../../shared/kinds'
import { latestTimes } from '../../shared/release-time'
import type { SourceChapter, SourceMangaDetails, SourceMangaStatus } from '../../shared/sources'
import { decodeHtmlEntities, isRealImageUrl, statedSize, stripTags } from './base'
import type { CardSays } from './cards'
import { splitNames, uniqueNames } from './other-names'
import { routerData, valuesOf } from './router-data'
import { decoded } from './structure'

type Json = Record<string, unknown>

/** A work of a list. */
export interface ListedWork extends CardSays {
  /** The last part of its address. */
  slug: string
  title: string
  cover: string | null
  /** Its place in the list of what is read most. */
  rank?: number
}

export type ToldWork = Pick<SourceMangaDetails, 'title' | 'description' | 'author' | 'artist' | 'genres' | 'status' | 'chapters'> & { cover: string | null; names: string[]; kind?: WorkKind }

export interface ToldChapter {
  images: string[]
  sizes: ReturnType<typeof statedSize>[]
  /** Sold, or only for some. */
  locked: boolean
}

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (value: unknown): string => (typeof value === 'string' ? decodeHtmlEntities(value).replace(/\s+/g, ' ').trim() : '')
const objects = (value: unknown): Json[] => (Array.isArray(value) ? value.filter(isObject) : [])
const numberOf = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)
const picture = (value: unknown): string | null => { const url = text(value); return isRealImageUrl(url) ? url : null }
const isOpen = (chapter: Json): boolean => chapter.isLocked !== true && chapter.isAccessible !== false
const namesIn = (list: unknown): string[] => [...new Set(objects(list).map(({ name }) => text(name)).filter(Boolean))]

/** The mark a reader of the site goes by says whether it is a novel; what kind of comic it is, its uploader chose. */
function kindOf(work: Json): { kind?: WorkKind } {
  const kind = isNovelMark(work.isNovel, work.seriesType) ? 'novel' : comicKindIn(text(work.seriesType))
  return kind ? { kind } : {}
}

/**
 * The newest chapter that is open. One that is sold can open at any time, so with one in front nobody can say that nothing came.
 * Where all of them are sold no chapter is named: what can be read is older than the oldest of these.
 */
function newestOf(listed: Json[], now: number): Pick<CardSays, 'latestChapter' | 'latestAt' | 'latestBy' | 'sold'> {
  const chapters = listed.filter((chapter) => numberOf(chapter.number) !== null).sort((a, b) => numberOf(b.number)! - numberOf(a.number)!)
  const open = chapters.find(isOpen)
  const known = open ?? chapters.at(-1)
  if (!known) return {}
  const times = latestTimes(text(known.becameFreeAt) || text(known.createdAt), now)
  const sold = !chapters.every(isOpen)
  return { ...(open ? { latestChapter: `Chapter ${numberOf(open.number)}` } : {}), ...times, ...(sold ? { sold: true as const } : {}), ...(sold && times.latestAt !== undefined ? { latestBy: now } : {}) }
}

function listed(work: Json, now: number): ListedWork {
  const genres = namesIn(work.genres ?? work.tags)
  return {
    slug: text(work.slug), title: text(work.postTitle ?? work.title), cover: picture(work.featuredImage ?? work.coverImage), ...kindOf(work),
    ...(genres.length ? { genres } : {}), ...newestOf(objects(work.chapters), now)
  }
}

const worksIn = (data: string, name: string): Json[] => valuesOf(data, name).flatMap(objects).filter((work) => text(work.slug) !== '' && text(work.postTitle ?? work.title) !== '')

/** The works of its catalog in the order of the page, or on its start page the ones with the newest chapters. Null for a page that has no such list in its data. */
export function vcomicsList(html: string, now: number): ListedWork[] | null {
  const data = routerData(html)
  if (!data) return null
  const catalog = worksIn(data, 'initialPosts')
  const works = catalog.length ? catalog : [...worksIn(data, 'latestMangaPosts'), ...worksIn(data, 'latestNovelPosts')]
  return works.length ? works.map((work) => listed(work, now)) : null
}

/** Which page of its list this is, as it says itself: it need not be the one that was asked for. Null where it says nothing. */
export function vcomicsPage(html: string): number | null {
  const data = routerData(html)
  return numberOf((data ? valuesOf(data, 'initialQueryState') : []).find(isObject)?.page)
}

/** What its start page calls the most read: the ten of the month, then those of the day. */
export function vcomicsFamous(html: string, now: number): ListedWork[] | null {
  const data = routerData(html)
  if (!data) return null
  const top = worksIn(data, 'transformedTopSeries')
  if (!top.length) return null
  // The short list knows neither kind nor chapters: another list on the same page does.
  const more = new Map([...worksIn(data, 'monthlyPosts'), ...worksIn(data, 'posts'), ...worksIn(data, 'latestMangaPosts'), ...worksIn(data, 'latestNovelPosts')].reverse().map((work) => [text(work.slug), listed(work, now)]))
  const day = worksIn(data, 'posts').filter((work) => Array.isArray(work.chapters))
  const slugs = new Set<string>()
  return [...top, ...day].filter((work) => !slugs.has(text(work.slug)) && slugs.add(text(work.slug))).map((work, index) => ({ ...listed(work, now), ...more.get(text(work.slug)), rank: index + 1 }))
}

const STATES: Record<string, SourceMangaStatus> = { ONGOING: 'ongoing', MASS_RELEASED: 'ongoing', COMPLETED: 'completed' }

function chapterOf(chapter: Json, workUrl: string): SourceChapter[] {
  const slug = text(chapter.slug)
  if (!slug || (typeof chapter.chapterStatus === 'string' && chapter.chapterStatus !== 'PUBLIC')) return []
  const number = numberOf(chapter.number)
  const name = text(chapter.title)
  // Some of its makers write "Chapter 1" for a name.
  const called = number === null ? name || 'Chapter' : `Chapter ${number}${name && name.replace(/^(?:chapter|ch\.?|episode|ep\.?)\s*/i, '') !== String(number) ? ` - ${name}` : ''}`
  return [{
    url: `${workUrl.replace(/\/$/, '')}/${encodeURI(slug)}`, title: called, number,
    // For somebody who does not buy chapters it came out on the day it opened.
    dateText: text(chapter.becameFreeAt) || text(chapter.createdAt) || null,
    ...(isOpen(chapter) ? {} : { locked: true as const })
  }]
}

/** The page of a work: all it says, and every chapter there is. */
export function vcomicsWork(html: string, workUrl: string): ToldWork | null {
  const data = routerData(html)
  if (!data) return null
  const slug = decoded(new URL(workUrl).pathname.split('/').filter(Boolean).pop() ?? '')
  const work = valuesOf(data, 'post').filter(isObject).find((post) => text(post.slug) === slug && text(post.postTitle) !== '')
  const chapters = valuesOf(data, 'initialChapters').flatMap(objects)
  if (!work || !chapters.length) return null
  const title = text(work.postTitle)
  const names = uniqueNames(objects(isObject(work.seriesMetadata) ? work.seriesMetadata.altTitles : null).map((name) => text(name.title)), title)
  const story = typeof work.postContent === 'string' ? stripTags(work.postContent) : ''
  return {
    title, cover: picture(work.featuredImage), description: story || null, author: text(work.author) || null, artist: text(work.artist) || null, genres: namesIn(work.genres),
    status: STATES[text(work.seriesStatus)] ?? 'unknown', names: names.length ? names : splitNames(text(work.alternativeTitles), title), ...kindOf(work),
    chapters: chapters.flatMap((chapter) => chapterOf(chapter, workUrl))
  }
}

/** The page of a chapter: its pictures in their order. */
export function vcomicsChapter(html: string): ToldChapter | null {
  const data = routerData(html)
  const chapter = data ? valuesOf(data, 'chapter').filter(isObject).find((said) => Array.isArray(said.publicImages) || typeof said.isLocked === 'boolean') : undefined
  if (!chapter) return null
  const pages = objects(chapter.publicImages).map((page, index) => ({ url: picture(page.url), order: numberOf(page.order) ?? index, page }))
    .filter((entry): entry is typeof entry & { url: string } => entry.url !== null).sort((a, b) => a.order - b.order)
  return { images: pages.map(({ url }) => url), sizes: pages.map(({ page }) => statedSize(String(page.width), String(page.height))), locked: !isOpen(chapter) }
}
