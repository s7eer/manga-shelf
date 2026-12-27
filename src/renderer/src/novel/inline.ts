import { directionOf, type NovelMark, type TextDirection } from '../../../shared/novel'

/**
 * A paragraph cut into runs that look the same: bold, italic, and what is said
 * aloud, which is drawn brighter than the telling around it. The messages of a
 * "system" in brackets, common in web novels, are a voice as well.
 */

export interface Run {
  text: string
  bold: boolean
  italic: boolean
  /** Between quotation marks. */
  said: boolean
}

export interface Way {
  /** Undefined: as the chapter runs. */
  dir: TextDirection | undefined
  /** It stands on the side of the others all the same. */
  guest: boolean
}
/**
 * Which way a paragraph runs. A line in other letters ("LEVEL UP!" in an Arabic chapter, every second line of a book in two
 * languages) runs its own way, or its signs would stand on the wrong side. One that waits for its translation is on its own
 * side as well. A line of nothing but signs ("...") goes with the lines around it.
 */
export function wayOf(text: string, { chapter, translated, waits, direction = 'rtl' }: { chapter: TextDirection; translated: boolean; waits: boolean; direction?: TextDirection }): Way {
  const own = /\p{L}/u.test(text) ? directionOf(text) : undefined
  // Arabic lines wait for nothing.
  if (waits && own !== 'rtl') return { dir: chapter, guest: false }
  const guest = own !== undefined && own !== (translated ? direction : chapter)
  return { dir: translated || guest ? own : undefined, guest }
}

const QUOTES: Record<string, string> = { '«': '»', '“': '”', '„': '“', '「': '」', '『': '』', '‹': '›', '"': '"', '[': ']', '【': '】' }
const BRACKETS = '[【'

/** From each opening mark to the one that closes it. A speech that goes on in the next paragraph has no closing mark. */
export function speech(text: string): [start: number, end: number][] {
  const found: [number, number][] = []
  for (let at = 0; at < text.length; at++) {
    const close = QUOTES[text[at]]
    if (!close) continue
    const end = text.indexOf(close, at + 1)
    // An unclosed mark counts only at the start: elsewhere it is an inch, or a slip.
    const bracket = BRACKETS.includes(text[at])
    if (end < 0) {
      if (bracket) continue
      if (!found.length && at < 2 && text[at] !== '"') found.push([at, text.length])
      break
    }
    // "[1]" is a note, not a voice.
    if (!bracket || /\p{L}{2}/u.test(text.slice(at, end))) found.push([at, end + 1])
    at = end
  }
  return found
}

/** A translated paragraph with the italics the model kept between <i> and </i>: the tags taken out and their ranges marked. */
export function withItalicTags(text: string): { text: string; italic: NovelMark[] } {
  const italic: NovelMark[] = []
  let clean = '', at = 0, start = -1
  for (const match of text.matchAll(/<\/?i>/gi)) {
    clean += text.slice(at, match.index)
    at = match.index! + match[0].length
    if (/^<\//.test(match[0])) {
      if (start >= 0) { if (clean.length > start) italic.push([start, clean.length, 'i']); start = -1 }
    } else if (start < 0) start = clean.length
  }
  clean += text.slice(at)
  if (start >= 0 && clean.length > start) italic.push([start, clean.length, 'i'])
  return { text: clean, italic }
}

export function runs(text: string, marks: readonly NovelMark[] = []): Run[] {
  const spoken = speech(text)
  if (!marks.length && !spoken.length) return [{ text, bold: false, italic: false, said: false }]
  const edges = new Set([0, text.length])
  for (const [start, end] of [...marks, ...spoken]) { edges.add(Math.min(text.length, Math.max(0, start))); edges.add(Math.min(text.length, Math.max(0, end))) }
  const places = [...edges].sort((a, b) => a - b)
  const inside = (list: readonly (readonly [number, number, ...unknown[]])[], at: number): boolean => list.some(([start, end]) => start <= at && at < end)
  return places.slice(0, -1).map((at, index) => ({
    text: text.slice(at, places[index + 1]),
    bold: inside(marks.filter((mark) => mark[2] === 'b'), at),
    italic: inside(marks.filter((mark) => mark[2] === 'i'), at),
    said: inside(spoken, at)
  }))
}

/** A mark over (nearly) the whole paragraph is its character, a letter or a dream, and stays when it is translated. */
export function wholeMarks(text: string, marks: readonly NovelMark[] | undefined, translated: string): NovelMark[] {
  return (marks ?? []).filter(([start, end]) => end - start >= text.length * 0.9).map(([, , style]) => [0, translated.length, style])
}
