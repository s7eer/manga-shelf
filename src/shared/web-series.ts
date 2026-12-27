import { orderChapters, orderOf, seasonOf, unlocked, wordsOf, type OrderedChapter, type OrderOptions } from './chapter-order'
import { believable } from './last-read'
import { latinPart, searchWords } from './names-online'
import { bareTitle } from './online'
import { pairFacts } from './page-facts'
import type { SavedChapter, SavedWorkChapter, SourceChapter, SourceId, SourceMangaDetails } from './sources'
import { strayNumbers } from './stray-numbers'
import type { Chapter, Progress, Series } from './types'
import { folderNameOf } from './variants'

/**
 * A work read straight from a site, kept in the library like any other series.
 * Its chapters are pages on the web: `chapter.file` is the chapter's URL and
 * `rootPath` is the work's URL.
 */
export interface WebOrigin {
  sourceId: SourceId
  /** The work's page on its site. */
  url: string
  /** What its site calls it, where that is not the title here: "S2" in it says that the site counts this season alone. */
  title?: string
  /** The site's cover image, used where a volume has no cover of its own. */
  thumbnail: string | null
  /** On the shelf. False = only read so far: it shows under "Recently read". */
  shelved: boolean
  /** When the chapter list was last fetched (ms). */
  checkedAt: number
  /** The site says it is finished: looked at rarely. */
  completed?: boolean
  /** When it was taken off Home (ms). Its place, marks and bookmarks stay, and it is there again once it is read on. */
  offHomeAt?: number
  /** Where it was read before it moved here (see move-work.ts), for the way back. `shown`: a chapter that somebody showed then, and its address there. */
  before?: { sourceId: SourceId; url: string; at: number; shown?: { key: string; url: string } }
  /** The library learned of it by the notes in its folders (SavedWork): it has the chapters on disk, and never saw the site's list. */
  partial?: true
}

/** Series the reader put (or left) on the shelf: everything but works that were only opened. */
export const isShelved = (series: Pick<Series, 'web'>): boolean => !series.web || series.web.shelved

/** Taken off Home, and not read since. Only for works that are not on the shelf: those are removed in their settings. */
export const isOffHome = (series: Pick<Series, 'web'>, place: Pick<Progress, 'updatedAt'> | undefined): boolean =>
  !isShelved(series) && believable(series.web?.offHomeAt ?? 0) > believable(place?.updatedAt ?? 0)

/** The site's list as oldest-first (see chapter-order.ts). */
export const oldestFirst = (chapters: SourceChapter[]): SourceChapter[] => orderOf(chapters).map((entry) => entry.chapter)

/** How the library calls a site's chapter: by its number, or by the site's words where the number is not enough. */
const labelOf = ({ chapter, shared }: OrderedChapter, novel: boolean): string => {
  const title = chapter.title.trim()
  if (chapter.number === null) return title || 'Special chapter'
  return (shared || novel) && title ? title : `Chapter ${chapter.number}`
}

/** A site's chapters as library chapters, oldest first. A chapter listed twice (two uploads) counts once. */
export function webChapters(chapters: readonly SourceChapter[], options: OrderOptions = {}): Chapter[] {
  const { novel = false } = options
  return orderChapters(chapters, options).map((entry) => ({
    key: entry.key,
    number: entry.chapter.number ?? Number.NaN,
    label: labelOf(entry, novel),
    file: entry.chapter.url,
    ...(novel ? { kind: 'text' as const, ...(entry.chapter.volume ? { volume: entry.chapter.volume.slice(0, 80) } : {}) } : {}),
    variants: []
  }))
}

/** What the library learned about a chapter and the site does not know: it outlives a fresh list. */
const keepKnown = (chapter: Chapter, known: Chapter | undefined): Chapter => (!known ? chapter : {
  ...chapter,
  variants: known.variants,
  ...(known.pageCount ? { pageCount: known.pageCount } : {}),
  ...(known.widePages ? { widePages: known.widePages } : {}),
  ...(known.file === chapter.file ? pairFacts(known) : {}),
  // Saved on disk: the same address, so the same pages.
  ...(known.absolutePath && known.file === chapter.file ? { absolutePath: known.absolutePath, kind: known.kind } : {}),
  ...(known.kept && known.file === chapter.file ? { kept: true as const } : {})
})

/** A site that suddenly has more new chapters than old ones had shown only a part of its list. */
const TOO_MANY = 10

export interface MergeOptions {
  novel?: boolean
  /** The old list only had the chapters on disk (WebOrigin.partial): what the site has beside them is no news. */
  partial?: boolean
  /** Keys of the chapters that hold the reader's place or a bookmark. */
  held?: ReadonlySet<string>
  /** Keys of the chapters that were read. */
  read?: ReadonlySet<string>
  /** Chapters that wait for their site to bring them (Series.away). */
  waiting?: readonly Chapter[]
}

/**
 * The keys that chapters of a list have already. One that waited is known again by its number, or by its name when it has
 * none, and until then nobody else gets its key. Where the list has that number twice, only the key can tell.
 */
function keysFor(old: readonly Chapter[], fresh: readonly SourceChapter[], waiting: readonly Chapter[]): Pick<OrderOptions, 'known' | 'reserved'> {
  const known = new Map(old.map((chapter) => [chapter.file, chapter.key]))
  const reserved: string[] = []
  for (const { key, number, label } of waiting) {
    const same = fresh.filter((chapter) => (Number.isNaN(number) ? chapter.number === null && wordsOf(chapter.title) === wordsOf(label) : chapter.number === number))
    if (!same.length) reserved.push(key)
    else if (same.length === 1 && !known.has(same[0].url)) known.set(same[0].url, key)
  }
  return { known, reserved }
}

/** Chapters of the library that the site's list lacks and that stay all the same. */
function chaptersThatStay(old: readonly Chapter[], listed: ReadonlySet<string>, oneLanguage: boolean, { held, read }: MergeOptions): Chapter[] {
  let goesOn = false
  return old.filter((chapter) => {
    if (listed.has(chapter.key)) return (goesOn = false)
    // The list is in one language and lacks it: the site still has it in another one. What was read
    // there stays, and the way on from it, until the chosen language takes over.
    if (oneLanguage && (held?.has(chapter.key) || read?.has(chapter.key))) goesOn = true
    // Taken down by the site: on disk it can still be read, and nobody loses their place.
    return goesOn || !!chapter.absolutePath || chapter.kept === true || held?.has(chapter.key) === true
  })
}

/** Puts chapters back where they stood: after the chapter they followed, but behind lower numbers that came since. */
export function putBack(chapters: Chapter[], old: Chapter[], staying: Chapter[]): Chapter[] {
  if (!staying.length) return chapters
  const stays = new Set(staying)
  const listed = new Set(chapters.map((chapter) => chapter.key))
  const known = new Set(old.map((chapter) => chapter.key))
  const behind = new Map<string | null, Chapter[]>()
  let anchor: string | null = null
  for (const chapter of old) {
    if (listed.has(chapter.key)) anchor = chapter.key
    else if (stays.has(chapter)) behind.set(anchor, [...(behind.get(anchor) ?? []), chapter])
  }
  const all: Chapter[] = []
  const waiting = [...(behind.get(null) ?? [])]
  let last = Number.NEGATIVE_INFINITY
  for (const chapter of chapters) {
    // A chapter that was there before, or the first one of a new season, comes after everything that waits.
    const after = known.has(chapter.key) || chapter.number < last
    while (waiting.length && (after || Number.isNaN(waiting[0].number) || chapter.number > waiting[0].number)) all.push(waiting.shift()!)
    all.push(chapter)
    waiting.push(...(behind.get(chapter.key) ?? []))
    if (Number.isFinite(chapter.number)) last = chapter.number
  }
  return [...all, ...waiting]
}

/**
 * The chapter list after a fresh look at the site: page counts, saved files and
 * keys are kept, and so is the reader's place. `added` names what is new: what came
 * after the last chapter known before. Older ones that were missing are filled in
 * without calling them new. A list that lost most of its chapters is a site in
 * trouble, not news: the old one stays. A locked chapter comes on the day it opens.
 */
export function mergeWebChapters(old: Chapter[], fresh: SourceChapter[], options: MergeOptions = {}): { chapters: Chapter[]; added: string[] } {
  const open = unlocked(fresh)
  // Up to 1.9.5 a chapter with two translations stood there twice under one address: the key that holds the place, or was read, is the one that stays.
  const worth = ({ key }: Chapter): number => (options.held?.has(key) ? 2 : options.read?.has(key) ? 1 : 0)
  const next = webChapters(open, { novel: options.novel, ...keysFor([...old].sort((a, b) => worth(a) - worth(b)), open, options.waiting ?? []) })
  // A site with many languages is read in one of them now: its list is shorter for a good reason.
  const oneLanguage = fresh.some((chapter) => chapter.language)
  const listed = next.length + fresh.filter((chapter) => chapter.locked).length
  if (!next.length || (listed < old.length / 2 && !oneLanguage)) return { chapters: old, added: [] }
  const before = new Map(old.map((chapter) => [chapter.key, chapter]))
  // A chapter that waited in `away` and is listed again keeps what was known of it.
  const earlier = new Map([...(options.waiting ?? []), ...old].map((chapter) => [chapter.key, chapter]))
  const found = next.map((chapter) => keepKnown(chapter, earlier.get(chapter.key)))
  const chapters = putBack(found, old, chaptersThatStay(old, new Set(found.map((chapter) => chapter.key)), oneLanguage, options))
  // An extra can stand behind the newest chapter for good, and so can a notice called chapter 3000: the last known chapter with a number of its own counts, if there is one.
  const strays = new Set([...[...strayNumbers(fresh)].map((chapter) => chapter.url), ...[...strayNumbers(chapters)].map((chapter) => chapter.file)])
  const lastKnown = (test: (chapter: Chapter) => boolean): number => chapters.reduce((top, chapter, index) => (before.has(chapter.key) && test(chapter) ? index : top), -1)
  const counted = lastKnown((chapter) => Number.isFinite(chapter.number) && !strays.has(chapter.file))
  const last = counted < 0 ? lastKnown(() => true) : counted
  const added = old.length && !options.partial ? chapters.slice(last + 1).flatMap((chapter) => (before.has(chapter.key) ? [] : [chapter.key])) : []
  return { chapters, added: added.length > TOO_MANY && added.length > old.length ? [] : added }
}

/** Chapters that waited (see move-work.ts) and that the site lists again: they wait no longer. */
export function withoutReturned(series: Series): Series {
  if (!series.away) return series
  const here = new Set(series.chapters.map((chapter) => chapter.key))
  const { away, ...rest } = series
  const left = away.filter((chapter) => !here.has(chapter.key))
  return left.length === away.length ? series : left.length ? { ...rest, away: left } : rest
}

/** A site has another address now: a work that is read there, or was before it went to another one, is found at the new one. */
export function atNewAddress(series: Series, sourceId: string, move: (url: string) => string): Series {
  const { web } = series
  if (!web) return series
  const { before } = web
  const former = before?.sourceId === sourceId ? { before: { ...before, url: move(before.url), ...(before.shown ? { shown: { ...before.shown, url: move(before.shown.url) } } : {}) } } : null
  if (web.sourceId !== sourceId) return former ? { ...series, web: { ...web, ...former } } : series
  return { ...series, rootPath: move(series.rootPath), web: { ...web, ...former, url: move(web.url) }, chapters: series.chapters.map((chapter) => ({ ...chapter, file: move(chapter.file) })) }
}

/**
 * The chapters of a work together with those that are saved here and not among them: its site took them down while their
 * drive was away, or the library is an older copy. Each stands where the site had it, under the key its marks go by. One that
 * is there under another address was uploaded anew, and the saved one does not stand beside it.
 */
export function withSavedChapters(chapters: Chapter[], saved: readonly SavedWorkChapter[], novel = false): Chapter[] {
  const files = new Set(chapters.map((chapter) => chapter.file))
  const nameOf = (number: number | null, words: string): string => (number === null ? wordsOf(words) : `${seasonOf(words) ?? ''}|${number}`)
  const there = new Set(chapters.map(({ number, label }) => nameOf(Number.isFinite(number) ? number : null, label)))
  const missing = saved.filter((chapter) => !files.has(chapter.url) && !there.has(nameOf(chapter.number, chapter.title)))
    .sort((a, b) => a.place - b.place)
  if (!missing.length) return chapters
  // By its number first; the order of all of them then finds the right season.
  const all = siteChapters({ chapters }).reverse()
  for (const chapter of missing) {
    let at = all.length
    while (at > 0 && !((all[at - 1].number ?? Number.POSITIVE_INFINITY) <= chapter.place)) at--
    // Behind the extras that stand there already.
    while (at > 0 && at < all.length && all[at].number === null) at++
    all.splice(at, 0, chapter)
  }
  const folders = new Map(missing.map((chapter) => [chapter.url, chapter.folder]))
  const result = [...chapters]
  let before: string | null = null
  for (const entry of orderChapters(all, { novel, known: new Map(chapters.map((chapter) => [chapter.file, chapter.key])) })) {
    const { url, number } = entry.chapter
    const folder = folders.get(url)
    if (folder) {
      const at = result.findIndex((chapter) => chapter.file === before) + 1
      result.splice(at, 0, { key: entry.key, number: number ?? Number.NaN, label: labelOf(entry, novel), file: url, absolutePath: folder, kind: 'images', variants: [] })
    }
    before = url
  }
  return result
}

/**
 * A work's chapters in step with the list of what is saved. One whose folder was deleted is read from its site again. One
 * whose drive is only away keeps its place: a site that took it down meanwhile would otherwise take it out of the library.
 */
export function inStepWithDisk(chapters: Chapter[], known: readonly Pick<SavedChapter, 'chapterUrl'>[]): Chapter[] {
  const saved = new Set(known.map((entry) => entry.chapterUrl))
  if (!chapters.some((chapter) => chapter.absolutePath && !saved.has(chapter.file))) return chapters
  return chapters.map((chapter) => {
    if (!chapter.absolutePath || saved.has(chapter.file)) return chapter
    const { absolutePath: _path, kind: _kind, ...rest } = chapter
    return rest
  })
}

/** A site's list (the newest first) with the chapters it does not have any more and that can be read here, each above the one it followed. */
export function withUnlisted(listed: SourceChapter[], series: Pick<Series, 'chapters'>, here: ReadonlySet<string>): SourceChapter[] {
  const known = new Set(listed.map((chapter) => chapter.url))
  if (!series.chapters.some((chapter) => here.has(chapter.file) && !known.has(chapter.file))) return listed
  const result = [...listed]
  let before = result.length
  for (const chapter of siteChapters(series).reverse()) {
    const at = result.findIndex((entry) => entry.url === chapter.url)
    if (at >= 0) before = at
    else if (here.has(chapter.url)) result.splice(before, 0, chapter)
  }
  return result
}

/** The library's chapters the way the site lists them (the newest first), for when it cannot be asked. */
export const siteChapters = (series: Pick<Series, 'chapters'>): SourceChapter[] =>
  series.chapters.map((chapter): SourceChapter => ({
    url: chapter.file, title: chapter.label, number: Number.isFinite(chapter.number) ? chapter.number : null, dateText: null
  })).reverse()

/**
 * What the reader goes through: the site's list, and the library's chapters where
 * those are more (saved before the site took them down, or read in another language
 * than its list). Without this such a chapter would have no next one and no place.
 */
export function readingList(listed: SourceChapter[], series: Pick<Series, 'chapters'>): SourceChapter[] {
  const known = new Map(listed.map((chapter) => [chapter.url, chapter]))
  return series.chapters.every((chapter) => known.has(chapter.file)) ? listed : siteChapters(series).map((chapter) => known.get(chapter.url) ?? chapter)
}

/** Is there anything new to save about this work? (Chapter lists are compared by address.) */
export const sameChapters = (a: Chapter[], b: Chapter[]): boolean =>
  a.length === b.length && a.every((chapter, index) => chapter.key === b[index].key && chapter.file === b[index].file && chapter.label === b[index].label && chapter.volume === b[index].volume
    && (chapter.kind === 'text') === (b[index].kind === 'text'))

/**
 * A work that was kept as a comic, and that its site now calls a novel: what was looked up online for it belongs to the
 * comic of that name. A split made by hand stays, and so do its covers: nobody can tell any more who chose them.
 */
export function withoutComicFindings(series: Series): Series {
  const { anilist: _anilist, ...rest } = series
  if (!series.volumeMapSource || series.volumeMapSource === 'manual') return rest
  const { volumeMapSource: _source, volumesByNumber: _byNumber, ...plain } = rest
  return { ...plain, volumeMap: null }
}

/** The name in a work's address ("…/manga/one-piece/" → "one piece"): often Latin when the title is not. */
export function nameFromUrl(url: string): string | null {
  try {
    const last = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() ?? '')
    const words = last.replace(/\.\w+$/, '').replace(/[-_]+/g, ' ').trim()
    return /[a-z]{2}/i.test(words) && !/^[0-9a-f ]{24,}$/i.test(words) ? words : null
  } catch {
    return null
  }
}

/**
 * The title to look a series up by: its name in Latin letters, which every list online knows. A work titled in Arabic is
 * looked up by another name it has: one it is also known by, the one in its address, AniList's, or that of its folder.
 * "Berserk (Arabic)" or "[Group] Berserk (1989)" is looked up as Berserk.
 */
export function lookupTitle(series: Pick<Series, 'title'> & Partial<Pick<Series, 'web' | 'aliases' | 'anilist' | 'rootPath' | 'downloadSource'>>): string {
  const { title, web, aliases = [], anilist, rootPath, downloadSource } = series
  const own = web ? title : bareTitle(title)
  const inAddress = web && nameFromUrl(web.url)
  // What somebody typed counts before what was read off the address.
  const others = [...aliases.filter((name) => name !== inAddress), inAddress, anilist?.english, anilist?.romaji, downloadSource?.name ?? (web || !rootPath ? null : folderNameOf(rootPath))]
  return latinPart(own) ?? others.map((name) => name && latinPart(bareTitle(name))).find((name): name is string => !!name) ?? searchWords(own)
}

/**
 * Chapter numbers to judge a volume split by. Sites often miss chapters, so a
 * web work counts as complete up to its last one, and so does every work whose
 * volumes go by number.
 */
export function lookupNumbers(series: Pick<Series, 'chapters' | 'web'>, byNumber = !!series.web): number[] {
  const numbers = series.chapters.map((chapter) => chapter.number)
  if (!byNumber) return numbers
  const whole = numbers.filter((number) => Number.isInteger(number) && number >= 0)
  const last = whole.reduce((top, number) => Math.max(top, number), 0)
  return last >= 1 ? Array.from({ length: Math.min(last, 5000) }, (_, index) => index + 1) : numbers
}

/** What the library keeps of a work's page; `partial`: only its folders spoke of it, not its site. */
export type WebWorkInfo = Pick<SourceMangaDetails, 'sourceId' | 'url' | 'title' | 'thumbnail' | 'chapters' | 'kind' | 'sureKind' | 'status'> & Pick<WebOrigin, 'partial'>
