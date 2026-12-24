import { cleanArabic } from './clean'

/**
 * Reads an answer while it is still being written. Its JSON as a whole cannot be read before the end, but
 * every paragraph is an object without another one inside, and can be read once it is closed.
 */
export class NovelStream {
  /** The object that is open, from its "{" on; empty between two of them. */
  private open = ''
  /** Between quotation marks a brace is only a letter of the book. */
  private quoted = false
  private escaped = false
  private next = 1

  constructor(private readonly asked: readonly string[]) {}

  /** The paragraphs that are there with this piece and were not there before it. */
  read(piece: string): [index: number, arabic: string][] {
    const found: [number, string][] = []
    for (const letter of piece) {
      if (letter === '{' && !this.quoted) this.open = ''
      if (this.open || letter === '{') this.open += letter
      if (this.escaped) { this.escaped = false; continue }
      if (letter === '\\') this.escaped = this.quoted
      else if (letter === '"') this.quoted = !this.quoted
      else if (letter === '}' && !this.quoted && this.open) {
        const arabic = this.paragraph(this.open)
        if (arabic) found.push([this.next++ - 1, arabic])
        this.open = ''
      }
    }
    return found
  }

  /** The next paragraph, when this is it. After a gap the numbers cannot be trusted any more: the end of the answer decides. */
  private paragraph(json: string): string {
    if (this.next > this.asked.length) return ''
    try {
      const entry = JSON.parse(json) as { n?: unknown; arabic?: unknown }
      return entry.n === this.next ? cleanArabic(entry.arabic, this.asked[this.next - 1]) : ''
    } catch {
      return ''
    }
  }
}
