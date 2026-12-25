/** What the calendar asks MangaUpdates: which entry a work is, what stands there, and the days its chapters came. */
import { isSameWork, readReleases, readSearch, readSeries, type SeriesRead } from '../../shared/calendar/mangaupdates'
import { newDays } from '../../shared/calendar/rhythm'
import type { Day } from '../../shared/calendar/days'
import { allNames, beganIn, type CalendarWork } from '../../shared/calendar/work'
import { nameKey } from '../../shared/title-key'
import { foldName, isInName, soundOfName } from '../../shared/typed-name'
import { LookupError } from '../lookup'
import type { PoliteAsker } from './asker'

const API = 'https://api.mangaupdates.com/v1'
export const UPDATES_HOST = new URL(API).host
/** Entries that are opened to find a work: the right one is nearly always the first with its name. */
const MOST_LOOKED_AT = 3
/** Rows of a work's releases. Several groups may bring one chapter, and seven different days are needed. */
const ROWS = 40
const KEPT_DAYS = 12

async function json(asker: PoliteAsker, path: string, body?: unknown): Promise<unknown> {
  const { status, text } = await asker.ask(`${API}${path}`, body)
  if (status === 404) return null
  if (status !== 200) throw new LookupError('server')
  try { return JSON.parse(text) } catch { throw new LookupError('server') }
}

/** What a list has in its rows. No list at all, or rows of another kind, is not "there are none": its answers were changed, or somebody else answered in its place. */
function isList(body: unknown, field: string): boolean {
  const rows: unknown = (body as { results?: unknown } | null)?.results
  return Array.isArray(rows) && (!rows.length || rows.some((row) => (row as { record?: Record<string, unknown> } | null)?.record?.[field] !== undefined))
}

export const entryOf = async (asker: PoliteAsker, id: number): Promise<SeriesRead | null> => readSeries(await json(asker, `/series/${id}`))

/** The entry that is surely this work, or null. */
export async function findEntry(asker: PoliteAsker, work: CalendarWork): Promise<SeriesRead | null> {
  const wanted = { names: allNames(work), native: work.native, country: work.country, year: beganIn(work) }
  const keys = new Set(wanted.names.map(nameKey).filter(Boolean))
  const seen = new Set<number>()
  for (const words of new Set([work.romaji ?? work.title, work.native ?? work.title])) {
    const answer = await json(asker, '/series/search', { search: words.slice(0, 150), perpage: 10 })
    if (!isList(answer, 'series_id')) throw new LookupError('server')
    const found = readSearch(answer).filter(({ id, type }) => !seen.has(id) && !/novel/i.test(type))
    // The ones that are called like the work come first.
    found.sort((a, b) => Number(keys.has(nameKey(b.title))) - Number(keys.has(nameKey(a.title))))
    for (const { id } of found.slice(0, MOST_LOOKED_AT)) {
      seen.add(id)
      const entry = await entryOf(asker, id)
      if (entry && isSameWork(wanted, entry)) return entry
    }
  }
  return null
}

/** The days on which its last chapters came, the newest first. Everything but manga is numbered by seasons. */
export async function chapterDays(asker: PoliteAsker, id: number, country: string | null, today: Day): Promise<Day[]> {
  const body = await json(asker, '/releases/search', { search: String(id), search_type: 'series', perpage: ROWS, orderby: 'date', asc: 'desc' })
  if (!isList(body, 'release_date')) throw new LookupError('server')
  return newDays(readReleases(body, !!country && country !== 'JP'), today).slice(0, KEPT_DAYS)
}

/** What stands in a title before the name of a film, a side work or a part: "Meitantei Conan: Zero no Shikkounin". */
const mainName = (title: string): string => title.split(/ ?[:(]| vs\.? | Gaiden\b/)[0].trim()

/** Names of works that go by these words there, at most two: it knows many in Arabic letters, and AniList few. */
export async function namesFor(asker: PoliteAsker, words: string): Promise<string[]> {
  const found = readSearch(await json(asker, '/series/search', { search: words.slice(0, 150), perpage: 5 })).filter(({ type }) => !/novel|doujin/i.test(type))
  const [wanted, sound] = [foldName(words), soundOfName(words)]
  // Everybody writes a foreign name a little differently. A short sound is shared by too many.
  const isHeard = (name: string): boolean => sound.length > 3 && soundOfName(name) === sound
  const called = found.filter(({ hit, title }) => foldName(hit) === wanted || isHeard(hit) || isHeard(title)).map(({ title }) => title)
  const sides = found.filter(({ hit }) => foldName(hit).startsWith(`${wanted} `)).map(({ title }) => mainName(title))
  // It always answers something: a name that only shares a word with what was typed is another work.
  const names = called.length ? called : sides.length ? sides : found.filter(({ hit }) => isInName(words, hit)).slice(0, 1).map(({ title }) => title)
  return [...new Set(names)].slice(0, 2)
}
