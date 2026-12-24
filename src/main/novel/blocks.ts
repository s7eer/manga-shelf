import { NOVEL_LIMITS, type NovelBlock, type NovelMark } from '../../shared/novel'
import { localName, tokensOf } from './xhtml'

/**
 * Turns the XHTML of a book into the few blocks a novel is shown with. Nothing
 * else of it goes further: no styles, no scripts, no forms, no addresses.
 */
export interface BlockOptions {
  /** A picture in the text, or null to leave it out (a drawn line, a picture that is not there). */
  picture(src: string, alt: string): Extract<NovelBlock, { k: 'img' }> | null
}

export interface BookText {
  blocks: NovelBlock[]
  /** The block that each id in the page stands at: the contents of a book point to them. */
  anchors: Map<string, number>
  /** Footnotes the text points to, in order: "#fn1" or "notes.xhtml#fn1", with the mark it has in the text ("1"). */
  notes: { target: string; mark: string }[]
}

const HEADINGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6'])
/** Text before and after these belongs to different paragraphs. */
const PARAGRAPHS = new Set(['p', 'div', 'section', 'article', 'main', 'header', 'footer', 'aside', 'blockquote', 'li', 'ul', 'ol', 'dl', 'dt', 'dd',
  'figure', 'figcaption', 'table', 'tr', 'caption', 'pre', 'address', 'nav', 'center', 'body', 'svg', ...HEADINGS])
/** Shown by other means, or not at all: the reading of Japanese signs, forms, films. */
const HIDDEN = new Set(['head', 'title', 'rt', 'rp', 'form', 'button', 'select', 'textarea', 'audio', 'video', 'iframe', 'math', 'noscript', 'template'])
const STYLES: Record<string, 'b' | 'i'> = { b: 'b', strong: 'b', i: 'i', em: 'i', cite: 'i', dfn: 'i' }
/** A line of signs only is a pause between scenes: "***", "◇ ◇ ◇", "-----". */
const PAUSE = /^(?=.{1,40}$)[\s*•·◇◆○●□■☆★※⁂~\-–—_=#.]+$/u
const PAUSE_SIGNS = /[*•·◇◆○●□■☆★※⁂~\-–—_=#]/u
const INVISIBLE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u00ad\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g // eslint-disable-line no-control-regex

/** One paragraph on its way: its text with single spaces, and where bold and italic begin. */
class Line {
  text = ''
  marks: NovelMark[] = []
  private open: { style: 'b' | 'i'; from: number }[] = []
  /** Nothing yet, or a space at the end: the next one is left out. (Asking the text itself would be slow after every small piece.) */
  private spaced = true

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
function* pieces(text: string, marks: NovelMark[]): Generator<{ text: string; marks: NovelMark[] }> {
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

export function blocksOf(html: string, options: BlockOptions): BookText {
  const blocks: NovelBlock[] = []
  const anchors = new Map<string, number>()
  const notes: BookText['notes'] = []
  const line = new Line()
  /** Open tags that matter, innermost last, and how many there are of each: a page that closes none of its tags would be looked through again for every paragraph. */
  const inside: string[] = []
  const open = new Map<string, number>()
  const isIn = (name: string): boolean => (open.get(name) ?? 0) > 0
  const lists: { ordered: boolean; count: number }[] = []
  let hidden = 0
  let hiddenBy = ''
  let cells = 0
  /** "• " or "3. ", written before the first word of a list entry. */
  let bullet = ''
  /** Where the mark of a footnote begins in the line. */
  let noteFrom = -1

  const put = (block: NovelBlock): void => {
    if (blocks.length < NOVEL_LIMITS.blocksPerChapter) blocks.push(block)
  }
  const flush = (): void => {
    const { text, marks } = line.take()
    if (!text) return
    if (PAUSE.test(text) && PAUSE_SIGNS.test(text)) {
      if (blocks.length && blocks[blocks.length - 1].k !== 'break') put({ k: 'break' })
      return
    }
    if ([...HEADINGS].some(isIn)) {
      for (const piece of pieces(text, [])) put({ k: 'h', t: piece.text })
      return
    }
    const k = isIn('blockquote') || isIn('aside') ? 'quote' : 'p'
    for (const piece of pieces(text, marks)) if (piece.text) put({ k, t: piece.text, ...(piece.marks.length ? { m: piece.marks } : {}) })
  }

  for (const token of tokensOf(bodyOf(html))) {
    if (hidden) {
      // Everything up to the end of the hidden part, which may hold tags of its own name.
      if (token.type === 'open' && !token.closed && localName(token.name) === hiddenBy) hidden++
      else if (token.type === 'close' && localName(token.name) === hiddenBy) hidden--
      continue
    }
    if (token.type === 'text') {
      if (bullet && token.text.trim()) { line.add(bullet); bullet = '' }
      line.add(token.text)
      continue
    }
    const name = localName(token.name)
    if (token.type === 'close') {
      const style = STYLES[name]
      if (style) line.end(style)
      if (name === 'a' && noteFrom >= 0) {
        const mark = line.text.slice(noteFrom).replace(/[[\]()]/g, '').trim() || String(notes.length)
        notes[notes.length - 1].mark = mark
        line.text = line.text.slice(0, noteFrom)
        line.add(`[${mark}]`)
        noteFrom = -1
      }
      if (PARAGRAPHS.has(name)) flush()
      if (isIn(name)) for (const gone of inside.splice(inside.lastIndexOf(name))) open.set(gone, open.get(gone)! - 1)
      if (name === 'ol' || name === 'ul') lists.pop()
      continue
    }

    const { attrs, closed } = token
    const id = attrs.id ?? (name === 'a' ? attrs.name : undefined)
    if (PARAGRAPHS.has(name)) flush()
    if (id && !anchors.has(id)) anchors.set(id, blocks.length)
    if ((HIDDEN.has(name) || 'hidden' in attrs || /display\s*:\s*none/i.test(attrs.style ?? '')) && !isNote(name, attrs)) {
      if (!closed) { hidden = 1; hiddenBy = name }
      continue
    }
    if (name === 'br') flush()
    else if (name === 'hr') {
      flush()
      if (blocks.length && blocks[blocks.length - 1].k !== 'break') put({ k: 'break' })
    } else if (name === 'img' || name === 'image' || (name === 'object' && /^image\//i.test(attrs.type ?? ''))) {
      const picture = options.picture(attrs.src ?? attrs['xlink:href'] ?? attrs.href ?? attrs.data ?? '', (attrs.alt ?? '').trim())
      if (picture) { flush(); put(picture) }
    } else if (!closed) {
      const style = STYLES[name]
      if (style) line.begin(style)
      if (name === 'ul' || name === 'ol') lists.push({ ordered: name === 'ol', count: Number(attrs.start) > 0 ? Number(attrs.start) - 1 : 0 })
      if (name === 'li' && !isIn('nav')) {
        const list = lists[lists.length - 1]
        if (list) bullet = list.ordered ? `${++list.count}. ` : '• '
      }
      if (name === 'tr') cells = 0
      if ((name === 'td' || name === 'th') && cells++ > 0) line.add(' | ')
      if (name === 'a' && /\bnoteref\b/.test(attrs['epub:type'] ?? attrs.role ?? '') && attrs.href?.includes('#')) {
        notes.push({ target: attrs.href, mark: '' })
        noteFrom = line.text.length
      }
      if (PARAGRAPHS.has(name)) { inside.push(name); open.set(name, (open.get(name) ?? 0) + 1) }
    }
  }
  flush()
  while (blocks.length && blocks[blocks.length - 1].k === 'break') blocks.pop()
  return { blocks, anchors, notes }
}

/** A footnote may be marked as hidden, because readers show it at its place in the text. */
const isNote = (name: string, attrs: Record<string, string>): boolean =>
  name === 'aside' || /\b(?:foot|end|rear)?note\b/.test(attrs['epub:type'] ?? '')

/** What stands in <body>; the whole text when a page has none. */
function bodyOf(html: string): string {
  const open = /<body\b/i.exec(html)
  if (open) return html.slice(open.index)
  const head = /<\/head\s*>/i.exec(html)
  return head ? html.slice(head.index + head[0].length) : html
}

/** Only the words of a page, for headings and names. */
export function plainText(html: string): string {
  let text = ''
  for (const token of tokensOf(html)) text += token.type === 'text' ? token.text : ' '
  return text.replace(INVISIBLE, '').replace(/\s+/g, ' ').trim()
}
