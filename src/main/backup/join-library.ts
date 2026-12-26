/**
 * Puts a library that is brought back together with the one that is there. It adds and never removes: works that are not
 * there, read marks, bookmarks, followed works, and what is missing of a work both know. Of the two places in a work the
 * further one counts. What was chosen here stays; what nobody chose here comes from the backup.
 *
 * Pure rules without the disk. The folders of the backup have been found before this (places.ts), so its paths are those
 * of this PC; `lost` names the works whose folder is not here.
 */
import { MOST_AWAY } from '../../shared/away-chapters'
import { placeOf, volumesOfBooks } from '../../shared/chapter-list'
import { normalizeAliases, workKey } from '../../shared/download-folders'
import { normalizeEditionFolders } from '../../shared/editions'
import { betterKind } from '../../shared/kinds'
import { isLoose } from '../../shared/loose-files'
import { MOST_FOLDERS } from '../../shared/more-folders'
import { liesIn } from '../../shared/moved-work'
import { addNews } from '../../shared/new-chapters'
import { isOfText } from '../../shared/novel'
import { pairFacts } from '../../shared/page-facts'
import { inReadingOrder } from '../../shared/scan-rules'
import { emptyLibrary, type Bookmark, type Chapter, type Library, type Progress, type Series } from '../../shared/types'
import { mergeVariantLists, variantSourcePath } from '../../shared/variants'
import { putBack } from '../../shared/web-series'
import type { CameAs } from '../library-carry'

export interface JoinedLibrary {
  library: Library
  /** Under which id each work of the backup stands in the library now. */
  ids: Map<string, string>
  /** Works that were not there before, by the id they have now. */
  added: string[]
  /** Works that were there, and whose place is further on now. */
  further: string[]
}

export interface JoinOptions {
  /** Works of the backup whose folder is not on this PC. */
  lost?: ReadonlySet<string>
  /** Files of the backup that are not on this PC: a chapter that is here gets no edition nobody could open. */
  gone?: ReadonlySet<string>
  now?: number
}

const clean = (path: string): string => path.replace(/[\\/]+/g, '\\').replace(/\\$/, '').toLowerCase()
/** An address without its host: sites move, their works keep their paths. */
const pathOf = (address: string): string => { try { const at = new URL(address); return `${at.pathname.replace(/\/$/, '')}${at.search}` } catch { return address } }

/* ---------- which work is which ---------- */

const onSite = ({ sourceId, url }: { sourceId: string; url: string }): string => `${sourceId} ${pathOf(url)}`
const siteOf = ({ web }: Series): string | null => (web ? onSite(web) : null)
const folderOf = (series: Series): string | null => (series.web || isLoose(series) ? null : clean(series.rootPath))
const filesOf = (series: Series): string[] =>
  (series.web || !isLoose(series) ? [] : series.chapters.map(({ file, absolutePath }) => clean(variantSourcePath(series.rootPath, file, absolutePath))))
const namesOf = ({ title, aliases = [] }: Series): string[] => [title, ...aliases].map(workKey).filter(Boolean)

/** Do they have at least half of the chapters of the shorter one in common? */
function haveSameChapters(one: Series, two: Series): boolean {
  const keys = new Set(one.chapters.map(({ key }) => key))
  const shared = two.chapters.filter(({ key }) => keys.has(key)).length
  return shared > 0 && shared * 2 >= Math.min(one.chapters.length, two.chapters.length)
}

/** Which work of `own` each work of the backup is. The surest signs come first, and no work is taken twice. */
function pairUp(own: Library, other: Library, lost: ReadonlySet<string>): Map<string, Series> {
  const free = new Map(own.series.map((series) => [series.id, series]))
  const pairs = new Map<string, Series>()
  const each = (find: (theirs: Series) => Series | undefined): void => {
    for (const theirs of other.series) {
      const mine = pairs.has(theirs.id) ? undefined : find(theirs)
      if (!mine || !free.delete(mine.id)) continue
      pairs.set(theirs.id, mine)
    }
  }
  const by = (keysOf: (series: Series) => (string | null)[]): void => {
    const known = new Map<string, Series>()
    for (const mine of free.values()) for (const key of keysOf(mine)) if (key !== null && !known.has(key)) known.set(key, mine)
    each((theirs) => { for (const key of keysOf(theirs)) if (key !== null && known.has(key)) return known.get(key); return undefined })
  }
  each(({ id, web }) => { const mine = free.get(id); return mine && !mine.web === !web ? mine : undefined })
  by((series) => [siteOf(series)])
  by((series) => [folderOf(series)])
  by(filesOf)
  // Two works can have one name. It only counts when the files of the backup are not here, so that nothing else can tell.
  each((theirs) => {
    if (theirs.web || !lost.has(theirs.id)) return undefined
    const names = new Set(namesOf(theirs))
    const alike = [...free.values()].filter((mine) => !mine.web && isOfText(mine) === isOfText(theirs) && namesOf(mine).some((name) => names.has(name)))
    return alike.length === 1 && haveSameChapters(alike[0], theirs) ? alike[0] : undefined
  })
  return pairs
}

/** Works of the backup that are in the library already, and which one each of them is. Whether folders were found does not count yet. */
export const worksHere = (own: Library, other: Library): Map<string, Series> => pairUp(own, other, new Set())

/* ---------- which chapter is which ---------- */

/** The key each chapter of `theirs` has in `mine`: by its file or address, then by its key, then by a number only one has. */
function chapterKeys(mine: Series, theirs: Series): Map<string, string> {
  const own = [...mine.chapters, ...(mine.away ?? [])]
  const others = [...theirs.chapters, ...(theirs.away ?? [])]
  const lieAt = (series: Series, chapter: Chapter): string => (series.web ? pathOf(chapter.file) : placeOf(series.rootPath, chapter))
  const keys = new Map<string, string>()
  const taken = new Set<string>()
  const by = (tellOwn: (chapter: Chapter) => string | null, tellOther: (chapter: Chapter) => string | null): void => {
    const known = new Map<string, string | null>()
    for (const chapter of own) {
      const sign = taken.has(chapter.key) ? null : tellOwn(chapter)
      if (sign !== null) known.set(sign, known.has(sign) ? null : chapter.key)
    }
    for (const chapter of others) {
      const sign = keys.has(chapter.key) ? null : tellOther(chapter)
      const key = sign === null ? undefined : known.get(sign)
      if (!key || taken.has(key)) continue
      keys.set(chapter.key, key)
      taken.add(key)
    }
  }
  by((chapter) => lieAt(mine, chapter), (chapter) => lieAt(theirs, chapter))
  const keyAndNumber = ({ key, number }: Chapter): string => `${key}|${number}`
  by(keyAndNumber, keyAndNumber)
  const times = new Map<number, number>()
  for (const { number } of others) times.set(number, (times.get(number) ?? 0) + 1)
  by(({ number }) => (Number.isFinite(number) ? String(number) : null), ({ number }) => (Number.isFinite(number) && times.get(number) === 1 ? String(number) : null))
  return keys
}

/** A chapter of the backup that has no file here. It waits like one whose file is gone for a while (away-chapters.ts). */
function waiting(theirs: Series, chapter: Chapter): Chapter | null {
  if (chapter.kind === 'text') return null
  if (!chapter.absolutePath) return chapter
  if (clean(chapter.absolutePath) !== clean(variantSourcePath(theirs.rootPath, chapter.file))) return null
  const { absolutePath: _path, ...own } = chapter
  return own
}

/** What the backup knows of a chapter and this library does not. */
function withKnown(mine: Series, own: Chapter, known: Chapter | undefined, gone: ReadonlySet<string>): Chapter {
  if (!known) return own
  const isHere = ({ absolutePath }: { absolutePath?: string }): boolean => !!absolutePath && !gone.has(absolutePath)
  const variants = mergeVariantLists(own.variants, known.variants.filter(isHere))
  return {
    ...own,
    ...(own.pageCount === undefined && known.pageCount !== undefined ? { pageCount: known.pageCount, ...(known.widePages ? { widePages: known.widePages } : {}), ...pairFacts(known) } : {}),
    // Pairs that somebody shifted in the same pages, and pages that somebody turned.
    ...(own.pageCount !== undefined && own.pageCount === known.pageCount && !own.pairedFrom && known.pairedFrom ? { pairedFrom: known.pairedFrom } : {}),
    ...(own.pageCount !== undefined && own.pageCount === known.pageCount && !own.turned && known.turned ? { turned: known.turned } : {}),
    // Saved on the disk, so it can be read without its site.
    ...(mine.web && !own.absolutePath && isHere(known) ? { absolutePath: known.absolutePath, kind: known.kind } : {}),
    ...(variants.length > own.variants.length ? { variants } : {})
  }
}

/* ---------- one work, known to both ---------- */

/** Typed by the person. Older libraries did not say where a split came from: it counts as typed (see Series.volumeMapSource). */
const isTyped = ({ volumeMap, volumeMapSource }: Series): boolean => !!volumeMap?.length && (volumeMapSource === undefined || volumeMapSource === 'manual')

/** More folders of the work that only the backup knows, as far as something of it lies in them here. */
function moreFolders(mine: Series, theirs: Series, gone: ReadonlySet<string>): string[] {
  const known = [mine.rootPath, ...(mine.folders ?? [])]
  return mine.web || isLoose(mine) ? [] : (theirs.folders ?? []).filter((folder) => !known.some((path) => liesIn(path, folder))
    && theirs.chapters.some(({ absolutePath }) => absolutePath && !gone.has(absolutePath) && liesIn(folder, absolutePath)))
}

function choicesOf(mine: Series, theirs: Series, keys: ReadonlyMap<string, string>, gone: ReadonlySet<string>): Partial<Series> {
  const choices: Partial<Series> = {}
  const { volumeMap, volumeMapSource, volumesByNumber } = theirs
  if (volumeMap?.length && (!mine.volumeMap?.length || (isTyped(theirs) && !isTyped(mine)))) Object.assign(choices, { volumeMap, volumeMapSource, volumesByNumber })
  // The very same entry, only older: how it stands here is how the person left it. Another entry of the same work may just have been made.
  if (mine.id !== theirs.id) {
    if (mine.readingDirection === 'rtl' && theirs.readingDirection === 'ltr') choices.readingDirection = 'ltr'
    if (theirs.spreadOffset) choices.spreadOffset = true
  }
  const aliases = normalizeAliases([...(mine.aliases ?? []), ...(theirs.aliases ?? [])])
  if (aliases.length > (mine.aliases?.length ?? 0)) choices.aliases = aliases
  const editions = normalizeEditionFolders([...(mine.editions ?? []), ...(theirs.editions ?? [])])
  if (editions.length > (mine.editions?.length ?? 0)) choices.editions = editions
  const folders = moreFolders(mine, theirs, gone)
  if (folders.length) choices.folders = [...(mine.folders ?? []), ...folders].slice(0, MOST_FOLDERS)
  if (theirs.askedEarlier) choices.askedEarlier = true
  const preferred = Object.fromEntries(Object.entries(theirs.preferredVariants ?? {}).flatMap(([key, name]) => { const own = keys.get(key); return own === undefined ? [] : [[own, name]] }))
  if (Object.keys(preferred).length) choices.preferredVariants = { ...preferred, ...mine.preferredVariants }
  if (theirs.customCovers) choices.customCovers = { ...theirs.customCovers, ...mine.customCovers }
  if (theirs.anilist && (!mine.anilist || (theirs.anilist.manual && !mine.anilist.manual))) choices.anilist = theirs.anilist
  if (theirs.view && !mine.view) choices.view = theirs.view
  const workKind = betterKind(theirs.workKind, mine.workKind)
  if (workKind) choices.workKind = workKind
  if (mine.web && theirs.web) {
    const shelve = theirs.web.shelved && !mine.web.shelved
    if (shelve || (!mine.web.thumbnail && theirs.web.thumbnail)) choices.web = { ...mine.web, shelved: mine.web.shelved || shelve, thumbnail: mine.web.thumbnail ?? theirs.web.thumbnail }
    if (shelve) choices.addedAt = theirs.addedAt
  }
  return choices
}

/** The work as it is from now on, and the key each chapter of the backup has in it. A chapter that has none keeps its own: a mark for it does no harm. */
function joinWork(mine: Series, theirs: Series, gone: ReadonlySet<string>): { series: Series; keys: Map<string, string> } {
  const keys = chapterKeys(mine, theirs)
  const known = new Map(theirs.chapters.concat(theirs.away ?? []).flatMap((chapter) => { const own = keys.get(chapter.key); return own === undefined ? [] : [[own, chapter]] }))
  const chapters = mine.chapters.map((chapter) => withKnown(mine, chapter, known.get(chapter.key), gone))
  const away = (mine.away ?? []).map((chapter) => withKnown(mine, chapter, known.get(chapter.key), gone))
  const choices = choicesOf(mine, theirs, keys, gone)

  const taken = new Set([...chapters, ...away].map(({ key }) => key))
  const extra = theirs.chapters.concat(theirs.away ?? []).filter(({ key }) => !keys.has(key)).map((chapter) => {
    let key = chapter.key
    for (let count = 2; taken.has(key); count++) key = `${chapter.key}~${count}`
    taken.add(key)
    keys.set(chapter.key, key)
    return { ...chapter, key }
  })
  if (mine.web) {
    // It is read on another site by now: addresses of the old one lead nowhere there. The marks stay all the same.
    if (mine.web.sourceId !== theirs.web?.sourceId) return { series: { ...mine, ...choices, chapters }, keys }
    const fresh = new Map(extra.map((chapter) => [chapter.key, chapter]))
    const list = theirs.chapters.map((chapter) => { const key = keys.get(chapter.key)!; return fresh.get(key) ?? { ...chapter, key } })
    return { series: { ...mine, ...choices, chapters: putBack(chapters, list, list.filter((chapter) => fresh.has(chapter.key))) }, keys }
  }
  if (theirs.awayCovers || (mine.awayCovers && theirs.customCovers)) {
    const remap = (chapter: Chapter): Chapter => ({ ...chapter, key: keys.get(chapter.key) ?? chapter.key })
    const covers = Object.entries(theirs.awayCovers ?? {}).map(([key, name]) => [keys.get(key) ?? key, name])
    const awayCovers = Object.fromEntries(covers)
    if (mine.volumeMapSource !== 'manual' && theirs.volumeMapSource !== 'manual' && isOfText(mine)) {
      // The books in the backup may have stood in another order.
      const row = volumesOfBooks({ ...theirs, chapters: theirs.chapters.map(remap), away: theirs.away?.map(remap), awayCovers }, chapters)
      choices.customCovers = { ...row.customCovers, ...mine.customCovers }
      if (row.awayCovers) choices.awayCovers = { ...row.awayCovers, ...mine.awayCovers }
    } else choices.awayCovers = { ...awayCovers, ...mine.awayCovers }
  }
  const absent = [...away, ...extra.flatMap((chapter) => waiting(theirs, chapter) ?? [])].slice(0, MOST_AWAY)
  return { series: { ...mine, ...choices, chapters, ...(absent.length ? { away: absent } : {}) }, keys }
}

/* ---------- how far somebody has come ---------- */

/** Somewhere in a work. */
type Spot = Pick<Progress, 'chapterKey' | 'page' | 'share' | 'variant'>
/**
 * A place with what may be noted beside it: another place where somebody has read, further on or behind, and that a chapter was
 * only opened. Whichever version writes them, bringing back a backup loses neither.
 */
type Place = Progress & { other?: Spot; glance?: true }

const withKeys = (place: Place, keyOf: (key: string) => string): Place => ({
  ...place, chapterKey: keyOf(place.chapterKey), ...(place.other ? { other: { ...place.other, chapterKey: keyOf(place.other.chapterKey) } } : {})
})

/** The chapters in the order they are read in, also those that are away. */
const orderOf = ({ chapters, away = [], title }: Series): Map<string, number> =>
  new Map((away.length ? inReadingOrder([...chapters, ...away], title) : chapters).map(({ key }, index) => [key, index]))

/** Is `place` further on than `than`? */
function isFurther(place: Spot, than: Spot, order: ReadonlyMap<string, number>): boolean {
  const [one, two] = [order.get(place.chapterKey), order.get(than.chapterKey)]
  if (one === undefined || two === undefined) {
    // A chapter nobody has any more is told by its number. Where that says nothing, the one that can be opened counts.
    const [a, b] = [Number.parseFloat(place.chapterKey), Number.parseFloat(than.chapterKey)]
    return Number.isFinite(a) && Number.isFinite(b) && a !== b ? a > b : two === undefined && one !== undefined
  }
  if (one !== two) return one > two
  return place.page !== than.page ? place.page > than.page : (place.share ?? 0) > (than.share ?? 0)
}

/** The further one of two places, as it was last read. Null when the backup says nothing that is not known here. */
function furtherPlace(series: Series, own: Place | undefined, read: readonly string[], theirs: Place | undefined): Place | null {
  if (!theirs) return null
  const order = orderOf(series)
  if (!own) {
    // Marked by hand and never opened here: reading goes on behind the last mark, and not in front of it.
    const marked = Math.max(-1, ...read.map((key) => order.get(key) ?? -1))
    return marked >= 0 && (order.get(theirs.chapterKey) ?? Infinity) <= marked ? null : theirs
  }
  // A chapter that was only opened gives way to one that was read, wherever it is.
  const isTheirs = !own.glance === !theirs.glance ? isFurther(theirs, own, order) : !!own.glance
  const { other: beside, ...place } = isTheirs ? theirs : own
  // One that lies further on is where somebody really is, whoever noted it. One that lies behind belongs to its own place.
  const [ahead] = [own.other, theirs.other].filter((spot): spot is Spot => !!spot && isFurther(spot, place, order)).sort((a, b) => (isFurther(a, b, order) ? -1 : 1))
  const other = ahead ?? beside
  const next: Place = { ...place, updatedAt: Math.max(own.updatedAt, theirs.updatedAt), ...(other ? { other } : {}) }
  return JSON.stringify(next) === JSON.stringify(own) ? null : next
}

/** All that a bookmark says of its place. Which copy of the chapter was open is no other place. */
const spotOf = ({ id: _id, createdAt: _at, variant: _variant, ...spot }: Bookmark): string => JSON.stringify(Object.entries(spot).sort())

const isUntouched = (prefs: Library['readerPrefs']): boolean => JSON.stringify(prefs) === JSON.stringify(emptyLibrary().readerPrefs)

/** Which work of the backup each work of a joined library is, by its id there. */
const cameAs = new WeakMap<Library, ReadonlyMap<string, CameAs>>()
/** For what the backup holds of its works and only a later version understands: the store that writes the joined library puts it back. */
export const worksOf = (joined: Library): ReadonlyMap<string, CameAs> | undefined => cameAs.get(joined)

export function joinLibraries(own: Library, other: Library, { lost = new Set(), gone = new Set(), now = Date.now() }: JoinOptions = {}): JoinedLibrary {
  const pairs = pairUp(own, other, lost)
  const ids = new Map<string, string>()
  const added: string[] = []
  const further: string[] = []
  const origins = new Map<string, CameAs>()
  const works = new Map(own.series.map((series) => [series.id, series]))
  const progress = { ...own.progress }
  const read = { ...own.read }
  const bookmarks = { ...own.bookmarks }

  for (const theirs of other.series) {
    const mine = pairs.get(theirs.id)
    if (!mine) {
      let id = theirs.id
      for (let count = 2; works.has(id); count++) id = `${theirs.id}-${count}`
      works.set(id, id === theirs.id ? theirs : { ...theirs, id })
      ids.set(theirs.id, id)
      added.push(id)
      origins.set(id, { id: theirs.id })
      if (other.progress[theirs.id]) progress[id] = other.progress[theirs.id]
      if (other.read[theirs.id]) read[id] = other.read[theirs.id]
      if (other.bookmarks[theirs.id]) bookmarks[id] = other.bookmarks[theirs.id]
      continue
    }
    const { id } = mine
    ids.set(theirs.id, id)
    const { series, keys } = joinWork(mine, theirs, gone)
    works.set(id, series)
    origins.set(id, { id: theirs.id, keys })
    const keyOf = (key: string): string => keys.get(key) ?? key
    const theirPlace = other.progress[theirs.id]
    const place = furtherPlace(series, progress[id], read[id] ?? [], theirPlace && withKeys(theirPlace, keyOf))
    if (place) {
      const { chapterKey, page, share } = progress[id] ?? {}
      if (place.chapterKey !== chapterKey || place.page !== page || place.share !== share) further.push(id)
      progress[id] = place
    }
    const marks = other.read[theirs.id]?.map(keyOf)
    if (marks) read[id] = [...new Set([...(read[id] ?? []), ...marks])]
    const known = new Set((bookmarks[id] ?? []).flatMap((bookmark) => [bookmark.id, spotOf(bookmark)]))
    const more = (other.bookmarks[theirs.id] ?? []).map((bookmark) => ({ ...bookmark, chapterKey: keyOf(bookmark.chapterKey) })).filter((bookmark) => !known.has(bookmark.id) && !known.has(spotOf(bookmark)))
    if (more.length) bookmarks[id] = [...(bookmarks[id] ?? []), ...more]
  }

  // What belongs to no work of the list is of no use, and no harm: it is as it was.
  for (const [mine, theirs] of [[progress, other.progress], [read, other.read], [bookmarks, other.bookmarks]] as [Record<string, unknown>, Record<string, unknown>][]) {
    for (const [id, value] of Object.entries(theirs)) if (!ids.has(id) && !(id in mine)) mine[id] = value
  }
  const followed = new Set(own.followed.map(onSite))
  const follows = other.followed.filter((work) => !followed.has(onSite(work)))
  const heard = new Set(own.news.map(({ url }) => url))
  const library: Library = {
    ...own, series: [...works.values()], progress, read, bookmarks,
    readerPrefs: isUntouched(own.readerPrefs) ? other.readerPrefs : own.readerPrefs,
    followed: !follows.length ? own.followed : own.followed.length ? [...own.followed, ...follows].sort((a, b) => b.followedAt - a.followedAt) : follows,
    news: other.news.some(({ url }) => !heard.has(url)) ? addNews(own.news, other.news, now) : own.news
  }
  cameAs.set(library, origins)
  return { library, ids, added, further }
}

/**
 * What of `before` is not in `after` any more, in a few words for the log; null when all of it is. The last look before
 * a library is replaced: whatever the rules above do, nobody loses something by bringing a backup back.
 */
export function lostBy(before: Library, after: Library): string | null {
  const works = new Map(after.series.map((series) => [series.id, series]))
  for (const series of before.series) {
    const now = works.get(series.id)
    if (!now) return `the work ${series.id}`
    const keys = new Set(now.chapters.map(({ key }) => key))
    const gone = series.chapters.find(({ key }) => !keys.has(key))
    if (gone) return `chapter ${gone.key} of ${series.id}`
    if (Object.keys(series.awayCovers ?? {}).some((key) => !now.awayCovers?.[key])) return `a cover of ${series.id}`
    if (Object.keys(series.customCovers ?? {}).some((volume) => !now.customCovers?.[volume])) return `a cover of ${series.id}`
  }
  for (const [id, place] of Object.entries<Place>(before.progress)) {
    const now: Place | undefined = after.progress[id]
    const series = works.get(id)
    if (!now) return `the place in ${id}`
    if (!series) continue
    const order = orderOf(series)
    const { other, glance } = place
    if ((!glance && isFurther(place, now, order)) || (other && [now, now.other].every((spot) => !spot || isFurther(other, spot, order)))) return `the place in ${id}`
  }
  for (const [id, keys] of Object.entries(before.read)) {
    const now = new Set(after.read[id])
    if (keys.some((key) => !now.has(key))) return `read marks of ${id}`
  }
  for (const [id, list] of Object.entries(before.bookmarks)) {
    const now = new Set(after.bookmarks[id]?.map((bookmark) => bookmark.id))
    if (list.some((bookmark) => !now.has(bookmark.id))) return `a bookmark of ${id}`
  }
  const urls = new Set(after.followed.map(({ url }) => url))
  const unfollowed = before.followed.find(({ url }) => !urls.has(url))
  return unfollowed ? `the followed work ${unfollowed.url}` : null
}
