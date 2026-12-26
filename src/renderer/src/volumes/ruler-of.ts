/** The chapters of a work of the library as its ruler wants them: which are missing in between, what was read, and the volumes. Pure, no React. */
import { partRead, type NextUp } from '../../../shared/next-up'
import type { Chapter, Series } from '../../../shared/types'
import { chapterPageCount } from '../../../shared/variants'
import { isVolumeFile, type Volume } from '../../../shared/volumes'
import { shortNumber } from '../home/day-page'
import { partName } from '../library/work-facts'
import type { RulerChapter, RulerPlace, RulerVolume } from '../strips/chapter-ruler'

export interface WorkRuler {
  chapters: RulerChapter[]
  /** The key of each chapter; null = it is missing. */
  keys: (string | null)[]
  place: RulerPlace | null
  volumes: RulerVolume[]
  /** The index of the volume a place of the ruler belongs to. */
  volumeAt(index: number): number
}

/** A jump over more chapters than this, and than the work has, is no gap: its site counts in another way, or by dates. */
const MOST_MISSING = 60

/** Do its chapters count through, so that one that is missing can be seen? A webtoon may begin again at 1 in each season. */
function countsThrough(chapters: readonly Chapter[]): boolean {
  let last = -Infinity
  return chapters.every((chapter) => {
    const { number } = chapter
    if (Number.isNaN(number)) return true
    const rises = number >= last && !isVolumeFile(chapter)
    last = number
    return rises
  })
}

export function rulerOf(series: Series, volumes: readonly Volume[], next: NextUp | null, read: ReadonlySet<string>): WorkRuler {
  const { chapters } = series, most = Math.max(MOST_MISSING, chapters.length)
  let through = countsThrough(chapters)
  const all: RulerChapter[] = [], keys: (string | null)[] = [], indexOf = new Map<string, number>()
  let last = 0
  for (const chapter of chapters) {
    const { number } = chapter
    if (through && Number.isFinite(number)) {
      // A chapter that is there in pieces (21.1, 21.2) is not missing. With 10.5 alone the 10 is.
      const whole = number % 1 < 0.45 ? Math.floor(number) : Math.ceil(number)
      if (whole - last - 1 > most) through = false
      else for (let n = last + 1; n < whole; n++) { all.push({ name: String(n), here: false }); keys.push(null) }
      last = Math.max(last, Math.floor(number))
    }
    indexOf.set(chapter.key, all.length)
    keys.push(chapter.key)
    const name = shortNumber(chapter)
    all.push({ name: name ?? chapter.label, ...(chapter.label === `Chapter ${name}` ? {} : { label: chapter.label }), here: true, read: read.has(chapter.key) })
  }
  // Whoever is at chapter 308 is past the ones before it, also where they were read elsewhere and nothing marked them.
  const place = placeOf(next, indexOf)
  if (place) for (let i = 0; i <= place.index; i++) if (all[i].here && (i < place.index || place.inside === 1)) all[i].read = true
  const starts = volumes.map((volume) => indexOf.get(volume.chapters[0].key)!)
  const volumeAt = (index: number): number => Math.max(0, starts.findLastIndex((start) => start <= index))
  return {
    chapters: all, keys, place, volumeAt,
    volumes: volumes.map((volume, i) => {
      const { short, long } = partName(series, volume), isPart = !long.startsWith('Volume')
      return { name: isPart ? /^\d+(\.\d+)?/.exec(short)?.[0] ?? long : short, from: starts[i], to: (starts[i + 1] ?? all.length) - 1, ...(isPart ? { isPart } : {}) }
    })
  }
}

/** The red line stands where reading stopped: inside a chapter, or behind the last one that was finished. */
function placeOf(next: NextUp | null, indexOf: ReadonlyMap<string, number>): RulerPlace | null {
  if (!next || next.step === 'start') return null
  const index = indexOf.get(next.chapter.key)!
  if (next.step === 'done') return { index, inside: 1 }
  if (next.step === 'resume') return { index, inside: partRead(next, chapterPageCount(next.chapter, next.variant)) }
  return index ? { index: index - 1, inside: 1 } : { index, inside: 0 }
}
