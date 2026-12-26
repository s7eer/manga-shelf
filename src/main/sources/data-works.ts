/** The works in data that a site answers with: those of a list, and all it says of one of them. */
import { kindFromCountry, kindFromLanguage, kindFromWords, type WorkKind } from '../../shared/kinds'
import { latestTimes } from '../../shared/release-time'
import type { SourceMangaDetails, SourceMangaSummary } from '../../shared/sources'
import { nameKey } from '../../shared/title-key'
import { genresAmong } from './about-work'
import { address } from './addresses'
import { bestList, firstObject, isObject, namesAt, picture, stateOf, workAddress, type DataReader, type Json } from './data-answers'
import { byLanguage, isEmptyList, take, wordsAt, wordsOf } from './data-path'
import { uniqueNames } from './other-names'
import { stripTags } from './base'

const MOST_GENRES = 30
const LONGEST_NAME = 200

export type DataWork = Pick<SourceMangaSummary, 'url' | 'title' | 'latestAt' | 'latestBy' | 'kind' | 'names' | 'genres' | 'adult' | 'rating' | 'languages' | 'atLeast'> & {
  id: string
  cover: string | null
  latestChapter?: string
  /** The number of its newest chapter, on a site that names no more of it here. */
  latestId?: string
}

/* ---------- names ---------- */

/** The languages whose names are typed or stand on other sites, the likeliest first. Some sites have them in sixty. */
const SPOKEN = ['en', 'ar', 'ja-ro', 'ko-ro', 'zh-ro', 'ja', 'ko', 'zh', 'zh-hk']

/** The other names of a work. Where the data says their languages, the English ones stand first, and of those the one that other languages use as well. */
function otherNames(values: unknown[], title: string): string[] {
  const all = values.flatMap((value) => (Array.isArray(value) ? value : [value]))
  const said = all.flatMap((value) => Object.entries(byLanguage(value) ?? {}).map(([language, name]) => ({ language, name, key: nameKey(name) })))
  const used = (key: string): number => new Set(said.filter((entry) => entry.key === key).map((entry) => entry.language)).size
  const spoken = SPOKEN.flatMap((language) => said.filter((entry) => entry.language === language).sort((a, b) => (language === 'en' ? used(b.key) - used(a.key) : 0)).map(({ name }) => name))
  return uniqueNames([...all.filter((value) => !byLanguage(value)).map((value) => wordsOf(value) || wordsAt(value, 'title|name')[0] || ''), ...spoken], title)
}

/* ---------- an entry ---------- */

/** "Manhwa", "KR" or "ko", and a mark that says it is a novel. */
function kindIn(work: Json, { names }: DataReader): WorkKind | null {
  const [said = ''] = namesAt(work, names.kind)
  return kindFromWords(said) ?? (/^[A-Z]{2}$/.test(said) ? kindFromCountry(said) : /^[a-z]{2}(?:-[a-z]{2,4})?$/.test(said) ? kindFromLanguage(said) : /^(?:comics?|oel)$/i.test(said) ? 'comic' : null)
}

/** Two chapters a year, or all but the last ones of a work that has ended. A lower one is an old one that was put up anew. */
function atLeast(work: Json, { names, now }: DataReader): { atLeast?: number } {
  const [year, last] = [names.year, names.last].map((path) => Number(path && wordsAt(work, path)[0]) || 0)
  const far = last && stateOf(wordsAt(work, names.state)[0] ?? '') === 'completed' ? last - 1 : year ? 2 * (new Date(now).getFullYear() - year) : 0
  return far > 0 && !(names.anew && take(work, names.anew)[0] === true) ? { atLeast: far } : {}
}

const timesAt = (entry: unknown, { names, now }: DataReader): ReturnType<typeof latestTimes> => {
  const [said] = take(entry, names.at)
  return typeof said === 'number' ? { latestAt: Math.min(said < 1e11 ? said * 1000 : said, now) } : latestTimes(wordsOf(said), now)
}

/** "Chapter 12", or the name of one without a number. */
function chapterNamed(chapter: unknown, { names }: DataReader): string {
  const [number, name, volume] = [names.number, names.name, names.volume].map((path) => wordsAt(chapter, path)[0])
  return number !== undefined && Number.isFinite(Number(number)) ? `Chapter ${Number(number)}` : name ? name.slice(0, 60) : volume ? `Volume ${volume}` : 'Oneshot'
}

/** What an entry says of the newest chapter of its work. */
function newestIn(work: Json, reader: DataReader): Pick<DataWork, 'latestChapter' | 'latestAt' | 'latestBy' | 'latestId'> {
  const [latest] = take(work, reader.names.latest)
  if (isObject(latest)) return { latestChapter: chapterNamed(latest, reader), ...timesAt(latest, reader) }
  const words = wordsOf(latest)
  if (/^\d+(?:\.\d+)?$/.test(words)) return Number(words) > 0 ? { latestChapter: `Chapter ${Number(words)}` } : {}
  // Signs at random name a chapter, and say nothing of it.
  return !words ? {} : /^[\da-f-]{16,}$/i.test(words) ? { latestId: words } : { latestChapter: words.slice(0, 60) }
}

function read(work: Json, reader: DataReader): DataWork | null {
  const { names, home } = reader
  const url = workAddress(work, reader)
  const title = (wordsAt(work, names.title)[0] ?? '').replace(/\s+/g, ' ')
  if (!url || !title || title.length > LONGEST_NAME) return null
  // A work that is only listed there, and has no chapter in any language.
  if (names.languages && isEmptyList(work, names.languages)) return null
  const spoken = names.languages ? wordsAt(work, names.languages) : []
  const [cover] = wordsAt(work, names.cover)
  const own = wordsAt(work, names.slug)[0]
  const other = otherNames(take(work, names.names), title).filter((name) => name !== own)
  const kind = kindIn(work, reader)
  const genres = genresAmong([names.genres, names.tags].flatMap((path) => (path ? namesAt(work, path) : [])), home, MOST_GENRES)
  const rating = names.rating && wordsAt(work, names.rating)[0]
  return {
    id: wordsAt(work, names.id)[0] ?? own ?? '', url, title, cover: reader.coverAt && cover ? address(reader.coverAt, home, { url, said: (name) => (name === 'cover' ? cover : wordsAt(work, name)[0] ?? null) }) : picture(cover, home),
    ...(kind ? { kind } : {}), ...(genres.length ? { genres } : {}), ...(take(work, names.adult)[0] === true ? { adult: true as const } : {}), ...(rating ? { rating } : {}),
    ...(spoken.length ? { languages: spoken } : {}), ...atLeast(work, reader), ...(other.length ? { names: other } : {}), ...newestIn(work, reader)
  }
}

export interface ListOptions {
  /** The name of the list, or the names of several. */
  under?: string
  /** Its entries are chapters, and have only the number of their work. */
  ofChapters?: boolean
}

/** The works of a list, each once. Its entries are works, or chapters that name their work: then the first of them is the newest one. */
export function worksInData(data: unknown, reader: DataReader, { under, ofChapters }: ListOptions = {}): DataWork[] {
  const { names } = reader
  const inEntry = (entry: unknown): DataWork | null => {
    if (!isObject(entry)) return null
    const inner = take(entry, names.work).flat().find(isObject)
    // A link to another site is no chapter here.
    const isElsewhere = wordsAt(entry, names.elsewhere).length > 0
    const said = (): Pick<DataWork, 'latestChapter' | 'latestAt' | 'latestBy'> => ({ latestChapter: chapterNamed(entry, reader), ...timesAt(entry, reader) })
    if (ofChapters) {
      const id = inner && wordsAt(inner, names.id)[0]
      const url = inner && workAddress(inner, reader)
      return id && url && !isElsewhere ? { id, url, title: id.slice(0, LONGEST_NAME), cover: null, ...said() } : null
    }
    const work = inner && read(inner, reader)
    return work ? (isElsewhere ? null : { ...work, ...said() }) : read(entry, reader)
  }
  const found = under ? take(data, under).flat().flatMap((entry) => inEntry(entry) ?? []) : bestList(data, inEntry)
  const works = new Map<string, DataWork>()
  for (const work of found) if (!works.has(work.url)) works.set(work.url, work)
  return [...works.values()]
}

/** The newest chapters of several works, by the number of each. One in another language than Arabic or English is no news here, nor is a link to another site. */
export function newestById(data: unknown, reader: DataReader): Map<string | undefined, Pick<DataWork, 'latestChapter' | 'latestAt' | 'latestBy'>> {
  const { names } = reader
  const chapters = bestList(data, (chapter) => {
    const [id, language] = isObject(chapter) ? [names.id, names.language].map((path) => wordsAt(chapter, path)[0]) : []
    return id && !wordsAt(chapter, names.elsewhere).length ? { id, isRead: !language || /^(?:ar|en)(?:-|$)/i.test(language), said: { latestChapter: chapterNamed(chapter, reader), ...timesAt(chapter, reader) } } : null
  })
  return new Map(chapters.flatMap(({ id, isRead, said }) => (isRead ? [[id, said]] : [])))
}

export type ToldWork = Pick<SourceMangaDetails, 'title' | 'description' | 'author' | 'artist' | 'genres' | 'status'> & { cover: string | null; names: string[]; kind: WorkKind | null }

/** So much of a story is read. */
const LONGEST_STORY = 20_000
const LINE = /^(?:-{3,}|_{3,}|\*{3,})$/

/** Its texts can be written in Markdown or in HTML, and behind a line stand links to shops. A person reads the story, in plain words. */
function plainStory(text: string): string | null {
  const lines = text.slice(0, LONGEST_STORY).replace(/<\/p>|<br\s*\/?>/gi, '\n').split('\n').map((line) => line.trim())
  const end = lines.findIndex((line, index) => index > 0 && LINE.test(line)), before = end < 0 ? lines : lines.slice(0, end)
  const chosen = (end >= 0 && before.join('\n').trim().length < 40 ? lines : before).map((line) => (/[<&]/.test(line) ? stripTags(line) : line)).join('\n')
  // What stands in brackets has none of its own: otherwise each one that is open would be looked for to the very end.
  return chosen.replace(/!?\[([^[\]]*)\]\([^()\s]*\)/g, '$1').replace(/(\*{1,3}|__)(?=[^\s*_])([^*\n]*?[^\s*_])\1/g, '$2').replace(/\*\*/g, '').replace(/\n{3,}/g, '\n\n').trim() || null
}

/** All that data says of the work at this address; null when it says nothing. */
export function workInData(data: unknown, reader: DataReader, url: string): ToldWork | null {
  const { names, home } = reader
  return firstObject(data, (work): ToldWork | null => {
    const title = wordsAt(work, names.title)[0]?.replace(/\s+/g, ' ').slice(0, LONGEST_NAME)
    const known = title && [names.cover, names.story, names.genres, names.state].some((path) => take(work, path).length > 0)
    if (!known) return null
    const said = read(work, { ...reader, names: { ...names, languages: '' } })
    return {
      title, cover: said?.cover ?? null, description: plainStory(wordsAt(work, names.story)[0] ?? ''), author: namesAt(work, names.author)[0]?.slice(0, LONGEST_NAME) ?? null, artist: namesAt(work, names.artist)[0]?.slice(0, LONGEST_NAME) ?? null,
      genres: genresAmong(namesAt(work, names.genres), home, MOST_GENRES), status: stateOf(wordsAt(work, names.state)[0] ?? ''), kind: kindIn(work, reader), names: said?.names ?? otherNames(take(work, names.names), title).filter((name) => !url.endsWith(`/${name}`))
    }
  })
}
