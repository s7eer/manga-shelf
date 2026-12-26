import { calledNumber, isOfBook } from '../../../shared/chapter-name'
import { splitNovelFile, volumeOfBook } from '../../../shared/novel'
import type { Chapter, Series } from '../../../shared/types'
import { seriesVolumes } from '../../../shared/volumes'
import { fold } from './search'

/** The contents of a novel: its chapters by volume, or by hundreds where there are no volumes. */
export interface Section {
  id: string
  /** Null when everything is in one section: then it needs no name. */
  name: string | null
  /** The volume it is, or is a part of. */
  volume: string | null
  chapters: Chapter[]
}

const HUNDRED = 100
/** More chapters than this in one go are cut into hundreds. */
const MOST_ROWS = 150

const bookOf = (chapter: Chapter): string => splitNovelFile(chapter.file)?.name ?? ''
/** "Mushoku Tensei - Volume 03.epub" says which volume it is; any other book goes by its file's name. */
function ofBook(file: string): { name: string; volume: string | null } {
  const name = file.replace(/\.(epub|txt)$/i, '').split(/[\\/]/).pop()!.trim()
  const said = volumeOfBook(name)
  const volume = said ? `Volume ${said}` : null
  return { name: volume ?? name, volume }
}

/** Under the heading of its volume a chapter need not say it again: "Book 1: Volume 2 - Chapter 7" is "Chapter 7" there. */
const underItsVolume = (chapter: Chapter): Chapter =>
  (chapter.volume && chapter.label.startsWith(`${chapter.volume} - `) ? { ...chapter, label: chapter.label.slice(chapter.volume.length + 3) } : chapter)

/** By the volumes its site names. A chapter without one (an extra) stays with the chapters before it. */
function bySite(chapters: Chapter[]): Omit<Section, 'id'>[] {
  const sections: Omit<Section, 'id'>[] = []
  for (const chapter of chapters.map(underItsVolume)) {
    const last = sections[sections.length - 1]
    if (last && (!chapter.volume || chapter.volume === last.volume)) last.chapters.push(chapter)
    else sections.push({ name: chapter.volume ?? null, volume: chapter.volume ?? null, chapters: [chapter] })
  }
  // An extra before the first volume belongs to it.
  if (sections.length > 1 && !sections[0].volume) sections[1].chapters.unshift(...sections.shift()!.chapters)
  return sections
}

/** By the first and the last that count. A prologue in a book is 0.01 only to put it in its place. */
function rangeName(chapters: Chapter[]): string {
  const counted = chapters.filter((chapter) => (isOfBook(chapter) ? Number.isInteger(chapter.number) : Number.isFinite(chapter.number)))
  const [first, last] = counted.length ? [counted[0].number, counted[counted.length - 1].number] : [chapters[0].label, chapters[chapters.length - 1].label]
  return `Chapters ${first}–${last}`
}

export function novelSections(series: Pick<Series, 'chapters' | 'web' | 'volumeMap'>): Section[] {
  const { chapters } = series
  if (!chapters.length) return []
  const books = new Set(series.web ? [] : chapters.map(bookOf))
  let sections: Omit<Section, 'id'>[]
  // A file for each chapter says nothing of volumes.
  if (books.size > 1 && books.size < chapters.length) {
    // One file for each volume. A book keeps its chapters together, whatever their numbers are.
    const byBook = new Map<string, Chapter[]>()
    for (const chapter of chapters) {
      const list = byBook.get(bookOf(chapter))
      if (list) list.push(chapter)
      else byBook.set(bookOf(chapter), [chapter])
    }
    sections = [...byBook].map(([file, list]) => ({ ...ofBook(file), chapters: list }))
  } else if (new Set(chapters.flatMap((chapter) => chapter.volume ?? [])).size > 1) {
    sections = bySite(chapters)
  } else if (series.volumeMap?.length) {
    sections = seriesVolumes(series).map((volume) => ({ name: `Volume ${volume.number}`, volume: `Volume ${volume.number}`, chapters: volume.chapters }))
  } else sections = [{ name: null, volume: null, chapters }]
  return sections.flatMap(({ name, volume, chapters: list }) => {
    if (list.length <= MOST_ROWS) return [{ name, volume, chapters: list }]
    return Array.from({ length: Math.ceil(list.length / HUNDRED) }, (_, index) => {
      const part = list.slice(index * HUNDRED, (index + 1) * HUNDRED)
      return { name: name ? `${name} · ${rangeName(part)}` : rangeName(part), volume, chapters: part }
    })
  }).map((section, index) => ({ ...section, id: String(index) }))
}

/** Chapters whose name or number has the words that were typed. */
export function findChapters(chapters: readonly Chapter[], query: string): Chapter[] {
  const wanted = fold(query).trim()
  if (!wanted) return []
  const named = chapters.filter((chapter) => fold(chapter.label).includes(wanted))
  if (!/^\d+(\.\d+)?$/.test(wanted)) return named
  // The very number that was typed comes before the chapters that only have it in their name, and last the one at that place in the row.
  const number = Number(wanted)
  return [...new Set([...chapters.filter((chapter) => calledNumber(chapter) === number), ...named, ...chapters.filter((chapter) => chapter.number === number)])]
}
