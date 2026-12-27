/** What is said before a work goes to another site: a few short lines, each about one thing. Pure, no React. */
import { apart } from '../../../shared/apart'
import { latinDigits, orderOf } from '../../../shared/chapter-order'
import type { MoveFacts } from '../../../shared/move-work'
import type { SourceChapter } from '../../../shared/sources'
import type { Chapter } from '../../../shared/types'

/** Parts of a list that are named before "and 14 more". */
const MOST_NAMED = 6
/** What is new there is only counted where naming it takes more letters. */
const SHORT = 40

const plural = (count: number, one: string): string => `${count} ${one}${count === 1 ? '' : 's'}`
const joined = (parts: readonly string[]): string => (parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0] ?? '')

/** "10.5, 12 and 16–20". A chapter whose number says nothing, or that shares it with another one, goes by its name. */
export function spansOf(chapters: readonly Pick<Chapter, 'number' | 'label'>[]): string {
  const times = new Map<number, number>()
  for (const { number } of chapters) times.set(number, (times.get(number) ?? 0) + 1)
  const spans: { words: string; count: number; last: number }[] = []
  for (const { number, label } of chapters) {
    const before = spans.at(-1)
    if (Number.isNaN(number) || times.get(number)! > 1) spans.push({ words: apart(label), count: 1, last: Number.NaN })
    else if (before && Number.isInteger(number) && before.last === number - 1) { before.count++; before.last = number }
    else spans.push({ words: String(number), count: 1, last: Number.isInteger(number) ? number : Number.NaN })
  }
  const named = spans.flatMap(({ words, count, last }) => (count === 1 ? [{ words, count }] : count === 2 ? [{ words, count: 1 }, { words: String(last), count: 1 }] : [{ words: `${words}–${last}`, count }]))
  if (named.length <= MOST_NAMED + 1) return joined(named.map(({ words }) => words))
  const rest = named.slice(MOST_NAMED).reduce((sum, { count }) => sum + count, 0)
  return `${named.slice(0, MOST_NAMED).map(({ words }) => words).join(', ')} and ${rest} more`
}

/** The number somebody typed, also in Arabic digits; NaN when it is none. */
export const numberTyped = (text: string): number => (text.trim() ? Number(latinDigits(text.trim()).replace(/[,،٫]/, '.')) : Number.NaN)

/** The chapter with that number. Where every season has one, the one nearest to the chapter that is shown (`near`, its address). */
export function chapterTyped(chapters: readonly SourceChapter[], number: number, near?: string): SourceChapter | undefined {
  // Of a chapter that was uploaded twice the list goes by one of them, and the other one would say nothing.
  const listed = new Set(orderOf(chapters).map((entry) => entry.chapter))
  const at = Math.max(0, chapters.findIndex((chapter) => chapter.url === near))
  return chapters.map((chapter, index) => ({ chapter, far: Math.abs(index - at) })).filter(({ chapter }) => chapter.number === number && !chapter.locked && listed.has(chapter)).sort((a, b) => a.far - b.far)[0]?.chapter
}

export interface MoveWords {
  facts: MoveFacts
  /** It has covers or volumes that somebody chose or that were looked up. */
  looks?: boolean
  /** The library has it from the other site as well: up to which chapter, or null where it was not begun. */
  twin?: string | null
  /** The chapter reading goes on with when two works become one. */
  goesOn?: string
  /** The language there, when it is another one. */
  language?: string
  /** Chapters that still wait to be downloaded, and that are there. */
  waiting?: number
}

export interface MoveLine {
  id: 'along' | 'more' | 'gone' | 'locked' | 'twin' | 'language' | 'waiting'
  term: string
  text: string
}

export function moveLines({ facts, looks, twin, goesOn, language, waiting = 0 }: MoveWords): MoveLine[] {
  const { begun, read, bookmarks, saved, gone, goneRead, goneBookmarks, locked, more } = facts
  const lines: MoveLine[] = []
  const add = (id: MoveLine['id'], term: string, text: string): void => { lines.push({ id, term, text }) }
  const some = (count: number, one: string): string[] => (count ? [plural(count, one)] : [])

  const along = [...(begun ? ['your reading progress'] : []), ...some(read, 'read chapter'), ...some(bookmarks, 'bookmark'), ...some(saved, 'saved chapter'), ...(looks ? ['covers and volumes'] : [])].join(', ')
  if (along) add('along', 'Goes along', along[0].toUpperCase() + along.slice(1))
  if (more.length) {
    const names = spansOf(more.map(({ number, title }) => ({ number: number ?? Number.NaN, label: title })))
    add('more', 'More there', `${plural(more.length, 'chapter')}${names.length <= SHORT ? `: ${names}` : ''}`)
  }
  const kept = [...some(goneRead, 'read chapter'), ...some(goneBookmarks, 'bookmark')]
  const gap = [...(gone.length ? [spansOf(gone)] : []), ...(kept.length ? [`${joined(kept)} ${goneRead + goneBookmarks === 1 ? 'is' : 'are'} kept`] : [])]
  if (gap.length) add('gone', 'Not there', `${gap.join('. ')}${kept.length ? '.' : ''}`)
  if (locked.length) add('locked', 'Locked there', spansOf(locked))
  if (twin !== undefined) add('twin', 'Already there', `${twin === null ? 'It is in your library from there.' : `You read it there up to ${twin}.`} The two series become one${goesOn ? `, starting at ${goesOn}` : ''}.`)
  if (language) add('language', 'Language', language)
  if (waiting) add('waiting', 'Downloads', `${plural(waiting, 'waiting chapter')} ${waiting === 1 ? 'comes' : 'come'} from there`)
  return lines
}
