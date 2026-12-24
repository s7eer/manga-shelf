/** Letters of a paragraph on the page: lighting them, and finding the one that was pressed. */

/** Letters `start` to `end` of a paragraph, however many runs it is drawn in. */
export function rangeIn(paragraph: Element, start: number, end: number): Range | null {
  const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  let at = 0
  let open = false
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const { length } = node.data
    if (!open && start < at + length) { range.setStart(node, start - at); open = true }
    if (open && end <= at + length) { range.setEnd(node, end - at); return range }
    at += length
  }
  return null
}

/** The paragraph and letter under a point of the window. */
export function letterAt(x: number, y: number): { paragraph: HTMLElement; letter: number } | null {
  const caret = document.caretPositionFromPoint(x, y)
  const node = caret?.offsetNode
  const paragraph = (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>('[data-n]')
  if (!caret || !node || !paragraph) return null
  const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT)
  let letter = 0
  for (let text = walker.nextNode() as Text | null; text && text !== node; text = walker.nextNode() as Text | null) letter += text.data.length
  return { paragraph, letter: letter + (node instanceof Text ? caret.offset : 0) }
}

/**
 * Lights ranges in the colours styles/novel.css gives this name. The text itself is not touched, so
 * lighting a sentence costs no work on the paragraphs around it.
 */
export function light(name: 'novel-found' | 'novel-here' | 'novel-spoken', ranges: readonly (Range | null)[]): void {
  const found = ranges.filter((range): range is Range => range !== null)
  if (found.length) CSS.highlights.set(name, new Highlight(...found))
  else CSS.highlights.delete(name)
}
