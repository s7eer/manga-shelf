import type { NovelMark } from '../../../shared/novel'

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
