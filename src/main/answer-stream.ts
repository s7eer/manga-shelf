/**
 * Reads an answer while it is still being written. Its JSON as a whole cannot be read before the end, but every object in
 * its lists can be, once it is closed: a paragraph of a novel, or a page.
 */
export class AnswerStream {
  /** Objects that are open, the answer itself among them, and what is written of the one in a list. */
  private depth = 0
  private open = ''
  /** Between quotation marks a brace is only a letter of the book. */
  private quoted = false
  private escaped = false

  /** The objects that are there with this piece and were not there before it. */
  read(piece: string): Record<string, unknown>[] {
    const found: Record<string, unknown>[] = []
    for (const letter of piece) {
      if (letter === '{' && !this.quoted) this.depth++
      if (this.depth > 1) this.open += letter
      if (this.escaped) this.escaped = false
      else if (letter === '\\') this.escaped = this.quoted
      else if (letter === '"') this.quoted = !this.quoted
      else if (letter === '}' && !this.quoted && --this.depth === 1) {
        try { found.push(JSON.parse(this.open) as Record<string, unknown>) } catch { /* It cannot be read: the end of the answer decides. */ }
        this.open = ''
      }
    }
    return found
  }
}
