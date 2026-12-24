import type { Chapter, Series } from './types'

export interface Volume {
  number: number
  chapters: Chapter[]
}

export const DEFAULT_VOLUME_SIZE = 10

/**
 * Group ordered chapters into volumes.
 * The map counts whole-number chapters per volume. A fractional chapter (31.5)
 * goes in the same volume as the whole chapter before it. Chapters left over
 * after the map runs out are grouped in tens.
 */
export function buildVolumes(chapters: Chapter[], volumeMap: number[] | null): Volume[] {
  const sizes = (volumeMap ?? []).filter((n) => Number.isFinite(n) && n > 0)
  const volumes: Volume[] = []
  let current: Volume | null = null
  let remaining = 0

  for (const chapter of chapters) {
    const whole = Number.isInteger(chapter.number)
    if (whole || !current) {
      if (!current || remaining <= 0) {
        const index = volumes.length
        current = { number: index + 1, chapters: [] }
        volumes.push(current)
        remaining = sizes[index] ?? DEFAULT_VOLUME_SIZE
      }
      if (whole) remaining--
    }
    current.chapters.push(chapter)
  }
  return volumes
}

/**
 * Whether a chapter's number says which volume it is in: always on a site, and in a folder where no
 * number comes twice (a webtoon may count from 1 again in each season) and no file is a whole volume.
 */
export function numbersTell({ chapters, web }: Pick<Series, 'chapters' | 'web'>): boolean {
  if (web) return true
  const seen = new Set<number>()
  for (const { number, label } of chapters) {
    if (!Number.isInteger(number)) continue
    if (seen.has(number) || label === `Volume ${number}`) return false
    seen.add(number)
  }
  return seen.size > 0
}

/**
 * Volumes by chapter number instead of by position: sites miss chapters or start in the
 * middle, a downloader brings them one by one, and chapter 596 still belongs to its own volume.
 */
export function buildNumberedVolumes(chapters: Chapter[], volumeMap: number[] | null): Volume[] {
  // A volume may count 0 here: a prologue whose chapters have no whole number.
  const sizes = (volumeMap ?? []).filter((n) => Number.isFinite(n) && n >= 0)
  const volumeAt = (number: number): number => {
    // Splits count from chapter 1; a chapter 0 is an extra of the first volume.
    let left = Math.max(1, Math.floor(number)) - 1
    for (let index = 0; index < sizes.length; index++) {
      if (left < sizes[index]) return index + 1
      left -= sizes[index]
    }
    return sizes.length + Math.floor(Math.max(0, left) / DEFAULT_VOLUME_SIZE) + 1
  }
  const volumes: Volume[] = []
  for (const chapter of chapters) {
    const last = volumes[volumes.length - 1]
    // A special without a number stays with the chapter before it.
    const number = Number.isFinite(chapter.number) ? volumeAt(chapter.number) : last?.number ?? 1
    if (last?.number === number) last.chapters.push(chapter)
    else volumes.push({ number, chapters: [chapter] })
  }
  return volumes
}

/** A series' volumes, with its own split or another one. */
export const seriesVolumes = (series: Pick<Series, 'chapters' | 'web' | 'volumesByNumber'> & { volumeMap?: number[] | null }, volumeMap = series.volumeMap ?? null): Volume[] =>
  series.web || series.volumesByNumber ? buildNumberedVolumes(series.chapters, volumeMap) : buildVolumes(series.chapters, volumeMap)

export const volumeOfChapter = (volumes: Volume[], key: string): Volume | undefined =>
  volumes.find((volume) => volume.chapters.some((chapter) => chapter.key === key))

/** Volumes that have no cover yet (no custom/official image for that volume number). */
export function volumesWithoutCover(series: {
  chapters: Chapter[]
  volumeMap?: number[] | null
  customCovers?: Record<string, string>
  web?: Series['web']
  volumesByNumber?: boolean
}): Volume[] {
  const covered = new Set(Object.keys(series.customCovers ?? {}).map(Number))
  return seriesVolumes(series).filter((volume) => !covered.has(volume.number))
}

/** "Chapters 23–34" / "Chapter 7" */
export function chapterRangeLabel(volume: Volume): string {
  const first = volume.chapters[0]
  const last = volume.chapters[volume.chapters.length - 1]
  if (!first) return ''
  const name = (c: Chapter) => (Number.isNaN(c.number) ? c.label : c.key)
  return first === last ? `Chapter ${name(first)}` : `Chapters ${name(first)}–${name(last)}`
}

/** Parse "10, 12, 12" into [10, 12, 12]; returns null for empty input. */
export function parseVolumeMap(text: string, allowZero = false): number[] | null {
  const parts = text.split(/[\s,;]+/).filter(Boolean)
  if (!parts.length) return null
  const numbers = parts.map((part) => Number(part))
  if (numbers.some((n) => !Number.isInteger(n) || n < 0 || (n === 0 && !allowZero))) throw new Error('Use whole numbers above zero, separated by commas.')
  return numbers
}
