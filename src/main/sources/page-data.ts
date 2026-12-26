/**
 * What the data of a page says of the works on it. Sites made with Next.js send the objects
 * a page was made of along with it, and those say more than its cards: what kind a work is,
 * its genres, its rank among all, and the exact time of its chapters, where a page that is
 * made once and handed out for hours says "a few seconds ago" all that time.
 */
import { kindFromCountry, kindFromWords } from '../../shared/kinds'
import { latestTimes } from '../../shared/release-time'
import { nameKey } from '../../shared/title-key'
import type { CardSays } from './cards'

type Json = Record<string, unknown>
export interface DataSays extends CardSays {
  /** Its place among the works of the site by how much they are read, 1 for the first. */
  rank?: number
}

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')
const DEEPEST = 8
const FEWEST = 3

const isWork = (item: unknown): item is Json => isObject(item) && !!text(item.title) && ['type', 'categories', 'genres', 'chapters'].some((name) => name in item)

/** The lists of works in the data, wherever they lie in it. */
function worksIn(node: unknown, depth = 0): Json[] {
  if (depth > DEEPEST || typeof node !== 'object' || node === null) return []
  if (Array.isArray(node)) {
    const works = node.filter(isWork)
    if (works.length >= FEWEST) return works
  }
  return Object.values(node).flatMap((child) => worksIn(child, depth + 1))
}

/** "88.00" is chapter 88. A time is written as seconds, or as a date. */
function newestOf(chapters: unknown, now: number): Pick<CardSays, 'latestChapter' | 'latestAt' | 'latestBy'> {
  let newest: { name: string; times: ReturnType<typeof latestTimes> } | null = null
  for (const chapter of (Array.isArray(chapters) ? chapters : []).filter(isObject)) {
    const said = chapter.release_date ?? chapter.published_at ?? chapter.publishedAt ?? chapter.created_at ?? chapter.createdAt
    const times = typeof said === 'number' ? { latestAt: Math.min(said < 1e11 ? said * 1000 : said, now) } : latestTimes(text(said), now)
    const number = Number(chapter.chapter ?? chapter.number ?? Number.NaN)
    if (!Number.isFinite(number) || (newest && (times.latestAt ?? 0) <= (newest.times.latestAt ?? 0))) continue
    newest = { name: `Chapter ${number}`, times }
  }
  return newest ? { latestChapter: newest.name, ...newest.times } : {}
}

function says(work: Json, now: number): DataSays {
  const type = text(work.type)
  // "Russian" from no country it knows is a comic there; "Series" alone is nothing.
  const kind = kindFromWords(type) ?? kindFromCountry(text(work.country)) ?? (/^comics?$/i.test(type) ? 'comic' : null)
  const genres = [work.categories, work.genres, work.tags].find((list): list is unknown[] => Array.isArray(list) && list.length > 0) ?? []
  const words = genres.map((genre) => (isObject(genre) ? text(genre.name) : text(genre))).filter(Boolean)
  const rank = work.popularityRank ?? work.rank
  return {
    ...(kind ? { kind } : {}), ...(words.length ? { genres: words } : {}), ...(typeof rank === 'number' ? { rank } : {}), ...newestOf(work.chapters, now)
  }
}

/** What a page's own data says of a work, asked for by its address and its name: the numbers in two families of addresses can be the same. Null for a page without such data. */
export function readPageData(html: string, now: number): ((url: string, title: string) => DataSays | undefined) | null {
  const data = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(html)?.[1]
  if (!data) return null
  let works: Json[]
  try { works = worksIn(JSON.parse(data)) } catch { return null }
  if (!works.length) return null
  const byName = new Map<string, Json[]>()
  for (const work of works) byName.set(nameKey(text(work.title)), [...(byName.get(nameKey(text(work.title))) ?? []), work])
  return (url, title) => {
    const at = new URL(url).pathname.split('/').filter(Boolean).pop() ?? ''
    // "novel_id" and "series_id" count each for themselves.
    const work = (byName.get(nameKey(title)) ?? []).find((item) => Object.entries(item).some(([name, value]) => /^(?:id|slug|(?:series|manga|comic)_?id)$/i.test(name) && encodeURIComponent(String(value)) === at))
    return work && says(work, now)
  }
}
