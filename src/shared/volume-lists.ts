/**
 * What a site can say of the works of a library: every name of a work, which chapters are in which volume, and the covers of
 * its volumes. Finding the right work, making a split out of such lists and choosing a cover for each volume. Pure; who is
 * asked and what is kept: main/volume-lookup.ts.
 */
import { normalizeTitle } from './online'

/** Only an exact name, or the same number at AniList, counts as the same work. */
const MATCH = 80
/** Famous works have more than twenty names, and the Arabic one may stand at the end. */
export const MOST_NAMES = 60

/** A work as a site names it, with what tells it from others of that name. */
export interface NamedWork {
  /** Its page there. */
  url: string
  title: string
  /** Every name the site has for it, its title among them. */
  names: string[]
  /** Its name in English, where it has another one than `title`: that is often Japanese in Latin letters. */
  english?: string
  /** Its number at AniList, where the site says it. */
  aniList: number | null
  year: number | null
  /** The language it was written in ("ja", "ko", "zh-hk"). */
  language?: string
}

/** One of the covers a site has for a volume. */
export interface VolumeCover {
  volume: number
  /** Of the edition it is from: "ja", "en"; "unknown" where the site does not say. */
  language: string
  /** The cover as it was uploaded, and a smaller copy of it where the site has one. */
  url: string
  small?: string
}

/** One volume and every chapter number in it, extras like 31.5 included. */
export interface VolumeChapters {
  volume: number
  chapters: number[]
}

/** The work of the library that is meant. */
export interface WantedVolumes {
  title: string
  folderName?: string
  aliases?: readonly string[]
  /** Its number at AniList: the surest match. */
  anilistId?: number | null
}

/** What the window asks to fill: only the volumes without a cover. */
export interface CoverWish extends WantedVolumes {
  /** The id of the series, or the name covers get while a new one is added. */
  seriesId: string
  volumes: number[]
}

/** Swap small covers for the largest copies: the volumes, and the file each one has now. */
export interface SharpWish extends CoverWish {
  files: Record<string, string>
}

export interface SharpCovers {
  /** Volume → new cover file, for the ones that got better. */
  covers: Record<string, string>
  /** How many of the asked covers were small copies. */
  small: number
}

/** What the window asks for a chapter-to-volume split. */
export interface SplitWish extends WantedVolumes {
  /** Chapter numbers in the folder; extras such as 31.5 are allowed. */
  chapterNumbers: number[]
  /** Its volumes go by chapter number, whatever chapters are there (see numbersTell in volumes.ts). */
  numbered?: boolean
}

/** A split out of the list of a site, checked against the folder. */
export interface SplitOnSite {
  /** Whole-number library chapters per volume. */
  volumeMap: number[]
  /** The volumes in the list (for example 1 to 17). */
  volumes: number[]
  /** Whole library chapters the split covers. */
  chapters: number
  /** What the site calls the work, and the name of the site. */
  title: string
  site: string
  /** The language the work was written in, which tells its kind. */
  language?: string
}

export interface CoversOnSites {
  /** Volume → stored cover file. */
  covers: Record<string, string>
  /** Volumes nobody has a cover of. */
  failed: number
  language?: string
}

/* ---------- numbers ---------- */

/** The name of a volume as a number: "1" and "01" are 1, "1.5" is an extra of its own; null for anything else. */
export function volumeNumber(value: unknown): number | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null
  const text = String(value).trim().replace(/^0+(?=\d)/, '')
  if (!/^\d{1,4}(?:\.\d{1,2})?$/.test(text)) return null
  const volume = Number(text)
  return volume > 0 ? volume : null
}

/** The name of a chapter as a number ("12", "12.5"), or null for extras without one. */
export function chapterNumber(value: unknown): number | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null
  const text = String(value).trim().replace(/^0+(?=\d)/, '')
  return /^\d{1,5}(?:\.\d{1,3})?$/.test(text) ? Number(text) : null
}

/* ---------- which chapters are in which volume ---------- */

const wholeNumbers = (numbers: readonly number[]): number[] => numbers.filter((number) => Number.isInteger(number) && number >= 0)
const inOrder = (volumes: readonly VolumeChapters[]): VolumeChapters[] => volumes.map(({ volume, chapters }) => ({ volume, chapters: [...chapters].sort((a, b) => a - b) })).sort((a, b) => a.volume - b.volume)

/** Several lists as one, volume by volume (used when they agree). */
export function mergeVolumes(lists: readonly (readonly VolumeChapters[])[]): VolumeChapters[] {
  const merged = new Map<number, Set<number>>()
  for (const { volume, chapters } of lists.flat()) merged.set(volume, new Set([...merged.get(volume) ?? [], ...chapters]))
  return inOrder([...merged].map(([volume, chapters]) => ({ volume, chapters: [...chapters] })))
}

/**
 * A list as whole chapters per volume, or null when it cannot be trusted:
 *  - the volumes must run 1, 2, 3… without a gap (a gap would shift every later one),
 *  - chapters must strictly increase from one volume to the next,
 *  - every volume in the middle of the library must hold at least one whole chapter of it (otherwise the numbers would shift
 *    without a word),
 *  - the split must cover at least half of the folder's whole chapters.
 * Extras never add to a size: buildVolumes joins them to the whole chapter before them, exactly like in a typed split.
 */
export function splitByList(volumes: readonly VolumeChapters[], chapterNumbers: readonly number[]): number[] | null {
  const library = new Set(wholeNumbers(chapterNumbers))
  if (!volumes.length || !library.size) return null
  let last = Number.NEGATIVE_INFINITY, covered = 0
  const counts: number[] = []
  for (const [index, { volume, chapters }] of inOrder(volumes).entries()) {
    if (volume !== index + 1 || !chapters.length) return null
    let whole = 0, here = 0
    for (const chapter of chapters) {
      if (chapter <= last) return null
      last = chapter
      if (!Number.isInteger(chapter)) continue
      whole++
      if (library.has(chapter)) { covered++; here++ }
    }
    if (!whole) return null
    counts.push(here)
  }
  // The folder must begin with volume 1 and cannot skip one in the middle: sizes in a row cannot say that a book is missing.
  const end = counts.reduce((found, count, index) => (count > 0 ? index : found), -1) + 1
  const split = counts.slice(0, end)
  return end > 0 && !split.includes(0) && covered / library.size >= 0.5 ? split : null
}

/**
 * The same for a work read from a site, whose volumes go by chapter number: every volume from 1 on must be known and in
 * order, and a volume ends where the next one begins. Prologue volumes numbered 0.01, 0.02… have no whole chapter and count 0.
 */
export function numberedSplit(volumes: readonly VolumeChapters[], lastChapter: number): number[] | null {
  if (!volumes.length || lastChapter < 1) return null
  const starts: (number | null)[] = []
  let previous = Number.NEGATIVE_INFINITY
  for (const [index, { volume, chapters }] of inOrder(volumes).entries()) {
    if (volume !== index + 1 || !chapters.length || chapters[0] <= previous) return null
    // A chapter may be there in halves only: 50.1 opens volume 10 as well as 50 would.
    const opening = Math.floor(chapters[0])
    starts.push(opening >= 1 && opening > Math.floor(previous) ? opening : chapters.find((chapter) => Number.isInteger(chapter) && chapter >= 1) ?? null)
    previous = chapters.at(-1)!
  }
  const end = Math.floor(previous), first = starts.find((start) => start !== null)
  // The numbering has to begin where a site's does, and reach most of what the site has.
  if (first === undefined || first === null || first > 1 || end < lastChapter * 0.5) return null
  return starts.map((start, index) => (start === null ? 0 : (starts.slice(index + 1).find((later) => later !== null) ?? end + 1) - start))
}

/** Whole library chapters in a list. */
function coveredChapters(volumes: readonly VolumeChapters[], chapterNumbers: readonly number[]): number {
  const library = new Set(wholeNumbers(chapterNumbers))
  return volumes.reduce((sum, { chapters }) => sum + chapters.filter((chapter) => library.has(chapter)).length, 0)
}

/**
 * The best split out of several lists of one work: each of them and all of them together are tried, and the one with the most
 * library chapters wins; among as many, the one with more volumes, then the first list and the common one. Lists that disagree
 * make no common one, so the fullest single one is taken. `numbered`: volumes go by chapter number (see numberedSplit).
 */
export function fullestSplit(lists: readonly (readonly VolumeChapters[])[], chapterNumbers: readonly number[], numbered = false): Pick<SplitOnSite, 'volumeMap' | 'volumes' | 'chapters'> | null {
  const last = Math.max(0, ...wholeNumbers(chapterNumbers)), [first, ...others] = lists
  const found = (others.length ? [first, mergeVolumes(lists), ...others] : lists).flatMap((volumes) => {
    const volumeMap = numbered ? numberedSplit(volumes, last) : splitByList(volumes, chapterNumbers)
    return volumeMap ? [{ volumeMap, volumes: volumes.map(({ volume }) => volume), chapters: coveredChapters(volumes, chapterNumbers) }] : []
  })
  return found.length ? found.reduce((best, one) => (one.chapters > best.chapters || (one.chapters === best.chapters && one.volumeMap.length > best.volumeMap.length) ? one : best)) : null
}

/* ---------- a cover for each volume ---------- */

const rankOf = ({ language }: VolumeCover): number => (language === 'ja' ? 0 : language === 'en' ? 1 : 2)
const isBefore = (a: VolumeCover, b: VolumeCover): boolean =>
  (rankOf(a) !== rankOf(b) ? rankOf(a) < rankOf(b) : a.language !== b.language ? a.language < b.language : a.url < b.url)

/** The original in Japanese first, then the English one, then any other; among those the first by name, so that it is always the same one. */
export function coverPerVolume(covers: readonly VolumeCover[]): Map<number, VolumeCover> {
  const best = new Map<number, VolumeCover>()
  for (const cover of covers) {
    const now = best.get(cover.volume)
    if (!now || isBefore(cover, now)) best.set(cover.volume, cover)
  }
  return best
}

/* ---------- finding the work ---------- */

export const allNames = ({ title, names }: Pick<NamedWork, 'title' | 'names'>): string[] =>
  [title, ...names].filter((name, index, all) => !!normalizeTitle(name) && all.indexOf(name) === index)

/** How certainly a work of a site is this one, 0 to 100. Only the very name scores more than 80, so a look-alike never counts by itself. */
export function likeness(work: NamedWork, wanted: WantedVolumes): number {
  if (wanted.anilistId && work.aniList === wanted.anilistId) return 100
  const keys = [wanted.title, wanted.folderName ?? '', ...(wanted.aliases ?? [])].map(normalizeTitle).filter(Boolean)
  return Math.max(0, ...allNames(work).map(normalizeTitle).flatMap((key) => keys.map((one) => {
    if (key === one) return 100
    if (key.length < 5 || one.length < 5) return 0
    if (key.startsWith(one) || one.startsWith(key)) return Math.abs(key.length - one.length) <= 2 ? 75 : 55
    return key.includes(one) || one.includes(key) ? 45 : 0
  })))
}

/** The work that is meant: the one with the same number at AniList, else the very name, and of several the oldest. */
export function pickWork(works: readonly NamedWork[], wanted: WantedVolumes): NamedWork | null {
  const linked = wanted.anilistId ? works.filter(({ aniList }) => aniList === wanted.anilistId) : []
  const sure = (linked.length ? linked : works).map((work) => ({ work, sure: linked.length ? 100 : likeness(work, wanted) })).filter((one) => one.sure >= MATCH)
  return sure.length ? sure.reduce((best, one) => (one.sure > best.sure || (one.sure === best.sure && (one.work.year ?? Infinity) < (best.work.year ?? Infinity)) ? one : best)).work : null
}
