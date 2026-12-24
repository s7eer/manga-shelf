import { splitNovelFile } from '../../../shared/novel'
import type { Chapter, Series } from '../../../shared/types'
import { seriesVolumes } from '../../../shared/volumes'
import { fold } from './search'

/** The contents of a novel: its chapters by volume, or by hundreds where there are no volumes. */
export interface Section {
  id: string
  /** Null when everything is in one section: then it needs no name. */
  name: string | null
  chapters: Chapter[]
}

const HUNDRED = 100
/** More chapters than this in one go are cut into hundreds. */
const MOST_ROWS = 150

const bookOf = (chapter: Chapter): string => splitNovelFile(chapter.file)?.name ?? ''
/** "Mushoku Tensei - Volume 03.epub" says which volume it is; any other book goes by its file's name. */
function bookName(file: string): string {
  const name = file.replace(/\.(epub|txt)$/i, '').split(/[\\/]/).pop()!.trim()
  const volume = /(?:\bvol(?:ume)?|\bv|المجلد|الجزء)[\s._-]*0*(\d{1,3})(?!\d)/i.exec(name)
  return volume ? `Volume ${volume[1]}` : name
}

const numberName = (chapter: Chapter): string => (Number.isFinite(chapter.number) ? String(chapter.number) : chapter.label)
const rangeName = (chapters: Chapter[]): string => `Chapters ${numberName(chapters[0])}–${numberName(chapters[chapters.length - 1])}`

export function novelSections(series: Pick<Series, 'chapters' | 'web' | 'volumeMap'>): Section[] {
  const { chapters } = series
  if (!chapters.length) return []
  const books = new Set(series.web ? [] : chapters.map(bookOf))
  let sections: { name: string | null; chapters: Chapter[] }[]
  if (books.size > 1) {
    // One file for each volume. A book keeps its chapters together, whatever their numbers are.
    const byBook = new Map<string, Chapter[]>()
    for (const chapter of chapters) {
      const list = byBook.get(bookOf(chapter))
      if (list) list.push(chapter)
      else byBook.set(bookOf(chapter), [chapter])
    }
    sections = [...byBook].map(([file, list]) => ({ name: bookName(file), chapters: list }))
  } else if (series.volumeMap?.length) {
    sections = seriesVolumes(series).map((volume) => ({ name: `Volume ${volume.number}`, chapters: volume.chapters }))
  } else sections = [{ name: null, chapters }]
  return sections.flatMap(({ name, chapters: list }) => {
    if (list.length <= MOST_ROWS) return [{ name, chapters: list }]
    return Array.from({ length: Math.ceil(list.length / HUNDRED) }, (_, index) => {
      const part = list.slice(index * HUNDRED, (index + 1) * HUNDRED)
      return { name: name ? `${name} · ${rangeName(part)}` : rangeName(part), chapters: part }
    })
  }).map((section, index) => ({ ...section, id: String(index) }))
}

/** Chapters whose name or number has the words that were typed. */
export function findChapters(chapters: readonly Chapter[], query: string): Chapter[] {
  const wanted = fold(query).trim()
  if (!wanted) return []
  const number = /^\d+(\.\d+)?$/.test(wanted) ? Number(wanted) : null
  const found = chapters.filter((chapter) => fold(chapter.label).includes(wanted) || (number !== null && chapter.number === number))
  // The very number that was typed comes before the chapters that only have it in them.
  return number === null ? found : [...found.filter((chapter) => chapter.number === number), ...found.filter((chapter) => chapter.number !== number)]
}
