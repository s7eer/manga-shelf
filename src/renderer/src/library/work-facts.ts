/** What the library knows about each work: said on its card, sorted and filtered by. Pure, no React. */
import { apart } from '../../../shared/apart'
import { kindOf, type WorkKind } from '../../../shared/kinds'
import { newCount } from '../../../shared/news'
import { nextUp, partRead } from '../../../shared/next-up'
import { isOnlyOpened } from '../../../shared/opened'
import type { Library, Series } from '../../../shared/types'
import { chapterPageCount } from '../../../shared/variants'
import { chapterRangeLabel, isVolumeFile, seriesVolumes, type Volume } from '../../../shared/volumes'
import { nameFromUrl } from '../../../shared/web-series'

export type WorkState = 'waiting' | 'reading' | 'finished'

export interface WorkFacts {
  series: Series
  kind: WorkKind
  /** Somebody or something said so. A work nobody knows only counts as manga, and its card does not claim it. */
  kindKnown: boolean
  state: WorkState
  /** Chapters that arrived and were not opened yet. */
  news: number
  /** How far along the story its reader is, 0 to 1. */
  along: number
  /** One line for its card: "16 volumes · 180 chapters", "Chapter 23 of 180", "Volume 3 · 3 of 41", "All 180 chapters read". */
  line: string
  readAt: number
  newestAt: number
}

const count = (many: number, word: string): string => `${many} ${word}${many === 1 ? '' : 's'}`

/**
 * The last volume that is really known. The shelf puts what comes after it, or everything
 * when there is no split, in tens, and those say nothing about the books.
 */
function lastKnownVolume(series: Series): number | null {
  const sizes = (series.volumeMap ?? []).filter((size) => size > 0 || series.web || series.volumesByNumber)
  const covered = sizes.reduce((sum, size) => sum + size, 0)
  const whole = series.chapters.filter((chapter) => Number.isInteger(chapter.number)).length
  return covered > 0 && covered * 2 >= whole ? sizes.length : null
}

/**
 * What a part of the shelf is called. Webtoons come in chapters and not in books: without
 * a known split the shelf puts ten of them together, and calls them just that. The same
 * goes for the newest chapters of a manga, which no book holds yet, and for loose chapters
 * that stand beside files of whole volumes.
 */
export function partName(series: Series, volume: Volume): { short: string; long: string } {
  const { books, known } = lastingOf(series)
  const named = books ? volume.chapters.some(isVolumeFile) : known === null ? kindOf(series) === 'manga' : volume.number <= known
  if (named) return { short: String(volume.number), long: `Volume ${volume.number}` }
  const long = chapterRangeLabel(volume)
  return { short: long.replace(/^Chapters? /, ''), long }
}

/**
 * "Volume 3" beside a chapter's name. Null for a webtoon: "Chapters 11–20" next to "Chapter 12" would say nothing. Null too for
 * files that are only open: of ten chapters out of the middle nobody knows the volume.
 */
export const volumeWords = (series: Series, volume: Volume | undefined): string | null => {
  if (isOnlyOpened(series) && lastingOf(series).known === null) return null
  const { long } = volume ? partName(series, volume) : { long: '' }
  return long.startsWith('Volume') ? long : null
}

/** The volume a chapter is in, when it is really known. */
export function realVolume(series: Series, volume: Volume | undefined): number | null {
  const { known } = lastingOf(series)
  return volume && known !== null && volume.number <= known ? volume.number : null
}

interface Lasting {
  /** The last volume that is really known, and how many of the known ones are here. */
  known: number | null
  volumes: number | null
  /** How many of its files are whole volumes. */
  books: number
  /** The number of its last chapter, when chapters are counted through; a webtoon may begin again at 1 in each season. */
  last: number | null
}
/** What only changes with the series itself. A library of 60 works has tens of thousands of chapters: they are counted once. */
const lasting = new WeakMap<Series, Lasting>()
function lastingOf(series: Series): Lasting {
  let facts = lasting.get(series)
  if (!facts) {
    let last: number | null = 0
    for (const { number } of series.chapters) {
      if (Number.isNaN(number)) continue
      if (number < last) { last = null; break }
      last = number
    }
    const known = lastKnownVolume(series)
    facts = { known, volumes: known === null ? null : seriesVolumes(series).filter((volume) => volume.number <= known).length, books: series.chapters.filter(isVolumeFile).length, last }
    lasting.set(series, facts)
  }
  return facts
}

/** "16 volumes · 180 chapters": how large a work is. */
export function sizeOfWork(series: Series): string {
  const { volumes, books } = lastingOf(series)
  const loose = series.chapters.length - books
  return [books || volumes ? count(books || volumes!, 'volume') : '', loose || !books ? count(loose, 'chapter') : ''].filter(Boolean).join(' · ')
}

export function factsOf(series: Series, library: Pick<Library, 'progress' | 'read'>): WorkFacts {
  const place = library.progress[series.id]
  const read = new Set(library.read[series.id])
  const total = series.chapters.length
  const done = total > 0 && series.chapters.every((chapter) => read.has(chapter.key))
  const facts = {
    series, kind: kindOf(series), kindKnown: series.workKind !== undefined || series.chapters[0]?.kind === 'text', news: newCount(series),
    readAt: place?.updatedAt ?? 0, newestAt: series.chaptersAt ?? series.addedAt
  }
  const { last, books } = lastingOf(series)
  if (done) return { ...facts, state: 'finished', along: 1, line: total === 1 ? 'Read' : `All ${total} ${books === total ? 'volumes' : 'chapters'} read` }
  const next = nextUp(series, place, read)
  if (!next || next.step === 'start') return { ...facts, state: 'waiting', along: 0, line: sizeOfWork(series) }
  const { chapter, step } = next
  const at = series.chapters.indexOf(chapter)
  const inside = step === 'done' ? 1 : step === 'resume' ? partRead(next, chapterPageCount(chapter, next.variant)) : 0
  return {
    ...facts, state: 'reading',
    along: (at + inside) / total,
    line: last && chapter.label === `Chapter ${chapter.number}` ? `${chapter.label} of ${Math.floor(last)}` : `${apart(chapter.label)} · ${at + 1} of ${total}`
  }
}

/** Said before a work of a site leaves the library: the app deletes none of its saved chapters. */
export function savedStay({ chapters }: Pick<Series, 'chapters'>): string {
  const saved = chapters.filter((chapter) => chapter.absolutePath).length
  return saved ? ` Its ${saved === 1 ? 'saved chapter stays' : `${saved} saved chapters stay`} in your download folder.` : ''
}

const names = new WeakMap<Series, string[]>()
/** Every name a work goes by: its own, the ones AniList lists, a downloader's, the one in its address. */
export function namesOf(series: Series): string[] {
  let known = names.get(series)
  if (!known) {
    const { anilist } = series
    known = [...new Set([
      series.title, ...(series.aliases ?? []), series.downloadSource?.name, series.web?.title, series.web && nameFromUrl(series.web.url),
      anilist?.title, anilist?.english, anilist?.romaji, anilist?.native, ...(anilist?.synonyms ?? [])
    ].filter((name): name is string => !!name))]
    names.set(series, known)
  }
  return known
}
