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
 * Volumes of a web work, by chapter number instead of by position: sites miss
 * chapters or start in the middle, and chapter 596 still belongs to its own volume.
 */
export function buildNumberedVolumes(chapters: Chapter[], volumeMap: number[] | null): Volume[] {
  // A volume may count 0 here: a prologue whose chapters have no whole number.
  const sizes = (volumeMap ?? []).filter((n) => Number.isFinite(n) && n >= 0)
  const volumeAt = (number: number): number => {
    // Splits count from chapter 1; what comes before it opens the first volume.
    if (number < 1) return 1
    let left = Math.floor(number) - 1
    for (let index = 0; index < sizes.length; index++) {
      if (left < sizes[index]) return index + 1
      left -= sizes[index]
    }
    return sizes.length + Math.floor(Math.max(0, left) / DEFAULT_VOLUME_SIZE) + 1
  }
  const volumes: Volume[] = []
  /** Volumes of the seasons before this one: a webtoon counts its chapters anew in each. */
  let before = 0
  let previous = Number.NEGATIVE_INFINITY
  for (const chapter of chapters) {
    const last = volumes[volumes.length - 1]
    if (last && chapter.number < previous) before = last.number
    if (Number.isFinite(chapter.number)) previous = chapter.number
    // A special without a number stays with the chapter before it.
    const number = Number.isFinite(chapter.number) ? before + volumeAt(chapter.number) : last?.number ?? 1
    if (last?.number === number) last.chapters.push(chapter)
    else volumes.push({ number, chapters: [chapter] })
  }
  return volumes
}

/** A series' volumes, with its own split or another one. */
export const seriesVolumes = (series: Pick<Series, 'chapters' | 'web'> & { volumeMap?: number[] | null }, volumeMap = series.volumeMap ?? null): Volume[] =>
  series.web ? buildNumberedVolumes(series.chapters, volumeMap) : buildVolumes(series.chapters, volumeMap)

export const volumeOfChapter = (volumes: Volume[], key: string): Volume | undefined =>
  volumes.find((volume) => volume.chapters.some((chapter) => chapter.key === key))

/** Volumes that have no cover yet (no custom/official image for that volume number). */
export function volumesWithoutCover(series: {
  chapters: Chapter[]
  volumeMap?: number[] | null
  customCovers?: Record<string, string>
  web?: Series['web']
}): Volume[] {
  const covered = new Set(Object.keys(series.customCovers ?? {}).map(Number))
  return seriesVolumes(series).filter((volume) => !covered.has(volume.number))
}

/** "Chapters 23–34" / "Chapter 7". Where one number stands for many ("0A" to "0P") only their count says something. */
export function chapterRangeLabel(volume: Volume): string {
  const { chapters } = volume
  if (!chapters.length) return ''
  const numbers = chapters.map((chapter) => chapter.number).filter((number) => !Number.isNaN(number))
  if (chapters.length === 1) return numbers.length ? `Chapter ${numbers[0]}` : chapters[0].label
  const [first, last] = [numbers[0], numbers[numbers.length - 1]]
  return numbers.length > 1 && first < last ? `Chapters ${first}–${last}` : `${chapters.length} chapters`
}

/** Parse "10, 12, 12" into [10, 12, 12]; returns null for empty input. */
export function parseVolumeMap(text: string, allowZero = false): number[] | null {
  const parts = text.split(/[\s,;]+/).filter(Boolean)
  if (!parts.length) return null
  const numbers = parts.map((part) => Number(part))
  if (numbers.some((n) => !Number.isInteger(n) || n < 0 || (n === 0 && !allowZero))) throw new Error('Use whole numbers above zero, separated by commas.')
  return numbers
}
