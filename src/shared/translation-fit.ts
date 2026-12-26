/**
 * Does a translation out of a file belong to a chapter that is here? On the same site its address says so. For everything
 * else it goes by the number of the chapter and by what is in it: how many pages it has and their shapes, or the marks of its
 * paragraphs. What does not fit is left alone: lines over the wrong pages would be worse than none.
 */
import { readChapterName } from './chapter-name'
import { NOVEL_LIMITS, type NovelTranslation } from './novel'
import type { SourceId } from './sources'
import { textHash } from './text-hash'
import { nameKey } from './title-key'
import type { ChapterTranslation, TranslatedLine } from './translate'
import type { FileChapter, PagesInFile, TextInFile, TranslationFile } from './translation-file'
import type { Chapter } from './types'

/** The same scan in another size has the same shape: only the last pixel was rounded. Two scans differ by more. */
const ALIKE = 0.01
/** So much of the pages has to be known on both sides. */
const ENOUGH = 0.5
/** In a chapter this long one page alone may be another one. */
const LONG = 5

export interface PagesHere {
  count: number
  /** Width by height of each page, the first at 0; 0 where it is not known. */
  shapes: readonly number[]
}

/** `count`: there are more pages here, or fewer. `shapes`: they are other pages. `unknown`: too little is known of them. */
export function pagesFit({ translation, shapes }: PagesInFile, here: PagesHere): 'fits' | 'count' | 'shapes' | 'unknown' {
  const { pageCount, pages } = translation
  if (pageCount !== here.count) return 'count'
  let known = 0
  const other: number[] = []
  for (let at = 0; at < pageCount; at++) {
    if (!shapes[at] || !here.shapes[at]) continue
    known++
    if (Math.abs(shapes[at] / here.shapes[at] - 1) > ALIKE) other.push(at + 1)
  }
  // Groups put a page of their own into a chapter. With one at the beginning in place of one at the end two pages differ, and all others are off by one.
  const isTheirs = other.length === 1 && pageCount >= LONG && !pages[other[0]]?.length
  if (other.length && !isTheirs) return 'shapes'
  return known < pageCount * ENOUGH ? 'unknown' : 'fits'
}

/** A text that is here, as far as it matters: how many paragraphs it has, and their marks. */
export interface TextHere {
  count: number
  marks: ReadonlySet<string>
}
/** `texts`: the paragraphs, with the name of the chapter at 0. */
export const textHere = (texts: readonly string[]): TextHere => ({ count: texts.length - 1, marks: new Set(texts.filter(Boolean).map(textHash)) })

/** How much of the translation belongs to this text, 0 to 1. */
export function textShare({ translation: { count, paragraphs, marks = {} } }: TextInFile, here: TextHere): number {
  const wanted = Object.keys(paragraphs).flatMap((n) => marks[n] ?? [])
  return wanted.length ? wanted.filter((mark) => here.marks.has(mark)).length / wanted.length : Number(count === here.count)
}
/** A site may have corrected some paragraphs since. */
export const textFits = (chapter: TextInFile, here: TextHere): boolean => textShare(chapter, here) >= ENOUGH

/** A page of a site without the name of the site: that is what changes when it moves. */
function pathOf(url: string): string | null {
  try {
    const { pathname, search } = new URL(url)
    return pathname.replace(/\/+$/, '') + search
  } catch {
    return null
  }
}

const hostOf = (url: string): string => { try { return new URL(url).hostname.replace(/^www\./, '') } catch { return '' } }
const isSameHost = (one: string, two: string): boolean => one !== '' && two !== '' && (one === two || one.endsWith(`.${two}`) || two.endsWith(`.${one}`))
/** Do both addresses lead to one site? Its pages and its lists may stand at hosts of their own. */
export const isSameSite = (one: string, two: string): boolean => isSameHost(hostOf(one), hostOf(two))
/** Is this a page of the site with this address, or of a part of it? */
export function isPageOf(url: string, baseUrl: string): boolean {
  const [host, base] = [hostOf(url), hostOf(baseUrl)]
  return base !== '' && (host === base || host.endsWith(`.${base}`))
}
/** What a site is called when only its address is known. */
export const siteAddress = hostOf

/**
 * The file as somebody here would have written it. A site that has moved keeps its name in the app and has another address, and
 * whoever adds it only then knows it by another name: it is looked for by both.
 */
export function asWrittenHere(file: TranslationFile, sites: readonly { id: SourceId; baseUrl: string }[]): TranslationFile {
  const { site } = file
  if (!site) return file
  const here = sites.find(({ id }) => id === site.id) ?? sites.find(({ baseUrl }) => isSameSite(baseUrl, site.url))
  if (!here) return file
  const base = here.baseUrl.replace(/\/+$/, '')
  const hasMoved = !isSameSite(base, site.url)
  const now = (url: string): string => (hasMoved && isSameSite(url, site.url) ? url.replace(/^https?:\/\/[^/?#]+/i, base) : url)
  return { ...file, site: { id: here.id, url: now(site.url) }, chapters: file.chapters.map((chapter) => (chapter.url ? { ...chapter, url: now(chapter.url) } : chapter)) }
}

export interface KnownWork {
  names: readonly string[]
  anilist?: number
  web?: { sourceId: SourceId; url: string }
}

/** Is it the work this file is about? */
export function isSameWork({ title, also, anilist, site }: Pick<TranslationFile, 'title' | 'also' | 'anilist' | 'site'>, work: KnownWork): boolean {
  if (site && work.web?.sourceId === site.id && pathOf(work.web.url) === pathOf(site.url)) return true
  if (anilist && work.anilist === anilist) return true
  const names = new Set([title, ...also].map(nameKey).filter(Boolean))
  return work.names.some((name) => names.has(nameKey(name)))
}

/** A list of chapters by something each has, worked out once for a list: a file can hold thousands of chapters for a work that has as many. */
function sortedBy(keyOf: (chapter: Chapter) => string | null): (chapters: readonly Chapter[]) => ReadonlyMap<string, readonly Chapter[]> {
  const known = new WeakMap<readonly Chapter[], Map<string, Chapter[]>>()
  return (chapters) => {
    let found = known.get(chapters)
    if (found) return found
    known.set(chapters, (found = new Map()))
    for (const chapter of chapters) {
      const key = keyOf(chapter)
      if (key) found.set(key, [...(found.get(key) ?? []), chapter])
    }
    return found
  }
}
const byPath = sortedBy(({ file }) => pathOf(file))
const byName = sortedBy(({ label }) => nameKey(label))

/** The chapter of a work on a site that has this address. `site`: where the file says it is from. */
export function addressIn(url: string, site: SourceId | undefined, { web, chapters }: { web?: { sourceId: SourceId; url: string }; chapters: readonly Chapter[] }): Chapter | undefined {
  if (!web) return undefined
  const path = web.sourceId === site ? pathOf(url) : null
  return chapters.find(({ file }) => file === url) ?? (path ? byPath(chapters).get(path)?.[0] : undefined)
}

/** Works count anew in every season, and some in every volume. The first season is often not called one. */
const countOf = (name: string): string => { const { season, volume } = readChapterName(name); return `${season ?? 1}|${volume ?? ''}` }

/** The chapters of a work that can be meant, the likeliest first. The same number in another season is another chapter, as long as this season is here. */
export function candidatesFor({ number, name }: Pick<FileChapter, 'number' | 'name'>, chapters: readonly Chapter[]): readonly Chapter[] {
  const key = nameKey(name)
  if (number === null) return byName(chapters).get(key) ?? []
  const isNamed = (chapter: Chapter): boolean => key !== '' && nameKey(chapter.label) === key
  const all = chapters.filter((chapter) => chapter.number === number)
  const near = all.length > 1 ? all.filter(({ label }) => countOf(label) === countOf(name)) : []
  const found = near.length ? near : all
  return [...found.filter(isNamed), ...found.filter((chapter) => !isNamed(chapter))]
}

/* ---------- beside a translation that is here already ---------- */

type Kept = ChapterTranslation | NovelTranslation
/** new: there is none. same: it is this one. more: the file goes on where it ends. clash: both have the same page, in other words. */
export type Standing = 'new' | 'same' | 'more' | 'clash'

const isSameLine = (one: TranslatedLine, two: TranslatedLine | undefined): boolean => !!two && one.text === two.text && one.box.every((side, at) => Math.abs(side - two.box[at]) < 5e-4)
const isSamePart = (one: string | TranslatedLine[], two: string | TranslatedLine[]): boolean =>
  (typeof one === 'string' || typeof two === 'string' ? one === two : one.length === two.length && one.every((line, at) => isSameLine(line, two[at])))
/** What a translation is made of: its pages, or its paragraphs. */
export const partsOf = (kept: Kept): Record<string, string | TranslatedLine[]> => ('pages' in kept ? kept.pages : kept.paragraphs)

/**
 * A novel out of a file with its paragraphs counted like those of the translation that is here. A site adds a line, a book
 * leaves one out: then the same paragraph has another number, and is known by its mark. One that is not here gets a free number.
 */
function countedAsHere(theirs: NovelTranslation, own: NovelTranslation): NovelTranslation {
  const { marks: known = {} } = own
  const here = new Map(Object.entries(known).map(([number, mark]) => [mark, number]))
  const counted: NovelTranslation = { ...theirs, count: Math.max(theirs.count, own.count), paragraphs: {}, marks: {} }
  for (const [number, text] of Object.entries(theirs.paragraphs)) {
    const mark = theirs.marks?.[number]
    let at: string | undefined = !mark || known[number] === mark || !(here.has(mark) || own.paragraphs[number]) ? number : here.get(mark)
    if (at === undefined && counted.count < NOVEL_LIMITS.blocksPerChapter) at = String(++counted.count)
    if (at === undefined) continue
    counted.paragraphs[at] = text
    if (mark) counted.marks![at] = mark
  }
  return counted
}
const asHere = (theirs: Kept, own: Kept): Kept => ('pages' in theirs || 'pages' in own ? theirs : countedAsHere(theirs, own))

/** Do both say the same, page by page? */
export function isSameTranslation(one: Kept | null, two: Kept | null): boolean {
  const [first, second] = [one ? partsOf(one) : {}, two ? partsOf(two) : {}]
  const parts = Object.keys(first)
  return parts.length === Object.keys(second).length && parts.every((part) => second[part] !== undefined && isSamePart(first[part], second[part]))
}

export function standingOf({ translation }: FileChapter, own: Kept | null): Standing {
  const [here, there] = own ? [partsOf(own), partsOf(asHere(translation, own))] : [{}, partsOf(translation)]
  if (!Object.keys(here).length) return 'new'
  const both = Object.keys(there).filter((part) => here[part] !== undefined)
  if (both.some((part) => !isSamePart(there[part], here[part]))) return 'clash'
  return both.length === Object.keys(there).length ? 'same' : 'more'
}

/** Both together. Where they say something else, the one that is here counts, or the file when the person wants that (`replace`). */
export function joinTranslation({ kind, translation }: FileChapter, own: Kept | null, replace: boolean): Kept {
  if (!own) return translation
  const join = <T>(theirs: Record<string, T> = {}, mine: Record<string, T> = {}): Record<string, T> => (replace ? { ...mine, ...theirs } : { ...theirs, ...mine })
  if (kind === 'pages') return { ...translation as ChapterTranslation, pages: join((translation as ChapterTranslation).pages, (own as ChapterTranslation).pages) }
  const [theirs, mine] = [asHere(translation, own) as NovelTranslation, own as NovelTranslation]
  return { version: 1, count: theirs.count, paragraphs: join(theirs.paragraphs, mine.paragraphs), marks: join(theirs.marks, mine.marks), names: join(theirs.names, mine.names) }
}
