import { NOVEL_LIMITS, NOVEL_PART, type NovelMark, type NovelTranslation } from '../../../shared/novel'
import { textHash } from '../../../shared/text-hash'
import type { Laid } from './laid'

/** How a chapter and its translation belong together, paragraph by paragraph. */

/** Paragraph n at [n], with the chapter's name at 0 when it is not a paragraph of its own. */
export const numbered = (laid: Laid): string[] => [laid.titled ? '' : laid.title, ...laid.paragraphs]

/**
 * A paragraph as it is sent: the words that stand in italics inside it between <i> and </i>. Arabic has no
 * italics, so the translator has to say in words what they say. A whole paragraph in italics keeps its look
 * (wholeMarks in inline.ts) and is sent as it is.
 */
export function withItalics(text: string, marks: readonly NovelMark[] | undefined): string {
  let marked = ''
  let at = 0
  for (const [start, end, style] of marks ?? []) {
    if (style !== 'i' || start < at || end - start >= text.length * 0.9 || !/\p{L}/u.test(text.slice(start, end))) continue
    marked += `${text.slice(at, start)}<i>${text.slice(start, end)}</i>`
    at = end
  }
  return at && marked.length + text.length - at <= NOVEL_LIMITS.blockChars ? marked + text.slice(at) : text
}

/** The paragraphs of a chapter as they are sent, numbered like `numbered`. */
export function sent(laid: Laid): string[] {
  const texts = numbered(laid)
  for (const { blocks } of laid.chunks) for (const { block, n } of blocks) if (n && 'm' in block) texts[n] = withItalics(block.t, block.m)
  return texts
}

/** What is kept, held against the text as it is now: every paragraph finds its translation by its own words. */
export function match(kept: NovelTranslation, texts: readonly string[]): Record<number, string> {
  const lines: Record<number, string> = {}
  const { marks, paragraphs } = kept
  if (!marks || !Object.keys(marks).length) {
    // Without marks only an unchanged number of paragraphs says that the text is the same.
    if (kept.count === texts.length - 1) for (const [n, line] of Object.entries(paragraphs)) lines[Number(n)] = line
    return lines
  }
  const byMark = new Map(Object.entries(marks).flatMap(([n, mark]) => (paragraphs[n] ? [[mark, paragraphs[n]]] : [])))
  texts.forEach((text, n) => {
    if (!text) return
    const mark = textHash(text)
    const line = marks[n] === mark ? paragraphs[n] : byMark.get(mark)
    if (line) lines[n] = line
  })
  return lines
}

/** The translated paragraphs just before one, for the tone of what follows. */
export function before(lines: Readonly<Record<number, string>>, n: number): string[] {
  const found: string[] = []
  for (let at = n - 1; at > 0 && lines[at] !== undefined && found.length < NOVEL_PART.before; at--) found.unshift(lines[at])
  return found
}

/** What comes right after a paragraph, as it was written: who and what is meant at the end of a part may only be said there. */
export function after(texts: readonly string[], n: number): string {
  let found = ''
  for (let at = n + 1; at < texts.length && found.length < NOVEL_PART.after; at++) if (texts[at]) found += `${found ? '\n' : ''}${texts[at]}`
  return found.slice(0, NOVEL_PART.after)
}
