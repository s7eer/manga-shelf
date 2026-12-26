import { AnswerStream } from '../answer-stream'
import { cleanArabic } from './clean'

/** The paragraphs of an answer that is still being written. */
export class NovelStream {
  private readonly answer = new AnswerStream()
  private next = 1

  constructor(private readonly asked: readonly string[]) {}

  /** The paragraphs that are there with this piece and were not there before it. */
  read(piece: string): [index: number, arabic: string][] {
    const found: [number, string][] = []
    for (const { n, arabic } of this.answer.read(piece)) {
      // After a gap the numbers cannot be trusted any more: the end of the answer decides.
      if (n !== this.next || this.next > this.asked.length) continue
      const text = cleanArabic(arabic, this.asked[this.next - 1])
      if (text) found.push([this.next++ - 1, text])
    }
    return found
  }
}
