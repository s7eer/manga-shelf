import { languageOf, type LanguageId } from '../../shared/languages/index'
import { AnswerStream } from '../answer-stream'
import { cleanNovel } from './clean'

/** The paragraphs of an answer that is still being written. */
export class NovelStream {
  private readonly answer = new AnswerStream()
  private next = 1

  constructor(private readonly asked: readonly string[], private readonly language: LanguageId = 'ar') {}

  /** The paragraphs that are there with this piece and were not there before it. */
  read(piece: string): [index: number, text: string][] {
    const found: [number, string][] = []
    const key = languageOf(this.language).key
    for (const entry of this.answer.read(piece)) {
      const n = entry.n
      // After a gap the numbers cannot be trusted any more: the end of the answer decides.
      if (n !== this.next || this.next > this.asked.length) continue
      const text = cleanNovel(entry[key], this.asked[this.next - 1], this.language)
      if (text) found.push([this.next++ - 1, text])
    }
    return found
  }
}
