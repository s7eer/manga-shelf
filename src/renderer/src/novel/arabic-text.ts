import { NOVEL_PART, type NovelTranslation } from '../../../shared/novel'
import { textHash } from '../../../shared/text-hash'
import type { Laid } from './laid'

/** How a chapter and its Arabic belong together, paragraph by paragraph. */

/** Paragraph n at [n], with the chapter's name at 0 when it is not a paragraph of its own. */
export const numbered = (laid: Laid): string[] => [laid.titled ? '' : laid.title, ...laid.paragraphs]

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

/** The Arabic paragraphs just before one, for the tone of what follows. */
export function before(lines: Readonly<Record<number, string>>, n: number): string[] {
  const found: string[] = []
  for (let at = n - 1; at > 0 && lines[at] !== undefined && found.length < NOVEL_PART.before; at--) found.unshift(lines[at])
  return found
}
