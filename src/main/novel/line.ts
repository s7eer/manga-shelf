import { NOVEL_LIMITS, type NovelBlock, type NovelMark } from '../../shared/novel'

export const INVISIBLE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u00ad\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g // eslint-disable-line no-control-regex

/** Japanese and Chinese: a writing without blanks between its words. */
export const EASTERN = /[\u3000-\u30ff\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/

/** One paragraph on its way: its text with single spaces, and where bold and italic begin. */
export class Line {
  text = ''
  marks: NovelMark[] = []
  private open: { style: 'b' | 'i'; from: number }[] = []
  /** Nothing yet, or a space at the end: the next one is left out. (Asking the text itself would be slow after every small piece.) */
  spaced = true

  add(raw: string): void {
    let text = raw.replace(INVISIBLE, '').replace(/\s+/g, ' ')
    if (this.spaced && text[0] === ' ') text = text.slice(1)
    if (!text) return
    this.text += text
    this.spaced = text[text.length - 1] === ' '
  }

  begin(style: 'b' | 'i'): void {
    this.open.push({ style, from: this.text.length })
  }

  end(style: 'b' | 'i'): void {
    const at = this.open.findLastIndex((entry) => entry.style === style)
    if (at < 0) return
    const [{ from }] = this.open.splice(at, 1)
    if (from < this.text.length) this.marks.push([from, this.text.length, style])
  }

  /** Everything from this letter on is taken back. */
  cut(at: number): void {
    this.text = this.text.slice(0, at)
    this.marks = this.marks.flatMap(([from, to, style]): NovelMark[] => (from < at ? [[from, Math.min(to, at), style]] : []))
    this.spaced = at === 0 || this.text[at - 1] === ' '
  }

  /** The line is finished; what is still bold or italic goes on in the next one. */
  take(): { text: string; marks: NovelMark[] } {
    const going = this.open.map((entry) => entry.style)
    for (const style of [...going].reverse()) this.end(style)
    const text = this.text.trimEnd()
    const marks = this.marks.flatMap(([from, to, style]): NovelMark[] => (from < text.length ? [[from, Math.min(to, text.length), style]] : [])).sort((a, b) => a[0] - b[0])
    this.text = ''
    this.spaced = true
    this.marks = []
    this.open = going.map((style) => ({ style, from: 0 }))
    return { text, marks }
  }
}

/** Cuts a paragraph that is longer than any page at the end of a sentence. */
export function* pieces(text: string, marks: NovelMark[]): Generator<{ text: string; marks: NovelMark[] }> {
  const most = NOVEL_LIMITS.blockChars
  for (let at = 0; at < text.length;) {
    let end = Math.min(text.length, at + most)
    if (end < text.length) {
      const sentence = Math.max(...['. ', '؟ ', '! ', '? ', '。', '، '].map((sign) => text.lastIndexOf(sign, end)))
      const space = text.lastIndexOf(' ', end)
      end = sentence > at + most / 2 ? sentence + 1 : space > at ? space : end
    }
    const from = at
    yield {
      text: text.slice(from, end).trim(),
      marks: marks.flatMap(([a, b, style]): NovelMark[] => (b > from && a < end ? [[Math.max(a, from) - from, Math.min(b, end) - from, style]] : []))
    }
    at = end
    while (text[at] === ' ') at++
  }
}

export type TextBlock = Extract<NovelBlock, { t: string }>
export const isText = (block: NovelBlock | undefined): block is TextBlock => !!block && 't' in block

/** Several pieces as one paragraph of the first one's kind, with what stands between them. */
export function joined(blocks: readonly TextBlock[], between: readonly string[]): TextBlock {
  const [first] = blocks
  let t = ''
  const m: NovelMark[] = []
  blocks.forEach((block, index) => {
    if (index) t += between[index - 1]
    if ('m' in block) for (const [from, to, style] of block.m ?? []) m.push([from + t.length, to + t.length, style])
    t += block.t
  })
  return first.k === 'h' ? { k: 'h', t } : { k: first.k, t, ...(m.length ? { m } : {}) }
}
