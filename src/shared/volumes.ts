import type { Chapter } from './types'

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

export const volumeOfChapter = (volumes: Volume[], key: string): Volume | undefined =>
  volumes.find((volume) => volume.chapters.some((chapter) => chapter.key === key))

/** Volumes that have no cover yet (no custom/official image for that volume number). */
export function volumesWithoutCover(series: {
  chapters: Chapter[]
  volumeMap?: number[] | null
  customCovers?: Record<string, string>
}): Volume[] {
  const covered = new Set(Object.keys(series.customCovers ?? {}).map(Number))
  return buildVolumes(series.chapters, series.volumeMap ?? null).filter((volume) => !covered.has(volume.number))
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
export function parseVolumeMap(text: string): number[] | null {
  const parts = text.split(/[\s,;]+/).filter(Boolean)
  if (!parts.length) return null
  const numbers = parts.map((part) => Number(part))
  if (numbers.some((n) => !Number.isInteger(n) || n <= 0)) throw new Error('Use whole numbers above zero, separated by commas.')
  return numbers
}
