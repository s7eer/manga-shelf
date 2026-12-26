import { NOVEL_LIMITS, type NovelBlock } from '../../shared/novel'
import { INVISIBLE, isText, joined, Line, pieces, type TextBlock } from './line'
import { localName, tokensOf } from './xhtml'

/**
 * Turns the XHTML of a book into the few blocks a novel is shown with. Nothing
 * else of it goes further: no styles, no scripts, no forms, no addresses.
 */
export interface BlockOptions {
  /** A picture in the text, or null to leave it out (a drawn line, a picture that is not there). */
  picture(src: string, alt: string): Extract<NovelBlock, { k: 'img' }> | null
  /** Only what stands between these two ids: a whole novel can lie on one page. Without the first one it begins with the page. */
  from?: string | null
  to?: string | null
}

/** A picture within a paragraph: the blank between it and what stands before and behind it there. Null where nothing does. */
export interface InLine {
  before: string | null
  after: string | null
}

export interface BookText {
  blocks: NovelBlock[]
  /** The block that each id in the page stands at: the contents of a book point to them. */
  anchors: Map<string, number>
  /** Footnotes the text points to, in order: "#fn1" or "notes.xhtml#fn1", with the mark it has in the text ("1"). */
  notes: { target: string; mark: string }[]
  /** The pictures that cut a paragraph in two. inline-pictures.ts puts together again what belongs together. */
  inline: Map<NovelBlock, InLine>
  /** The id it had to end at was there. */
  ended: boolean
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
const isPause = (text: string): boolean => PAUSE.test(text) && PAUSE_SIGNS.test(text)

/* ---------- tables ---------- */

/** A row that is open: where it and each of its cells begin, and the ids that stand in it. */
interface Row {
  from: number
  cells: number[]
  ids: string[]
  /** How many tables were open around it. */
  depth: number
}
const LONG_CELL = 120
const CELL_PARAGRAPHS = 3

/** "Level | 12": a row of short cells as one line. Null for a table that only sets the page, with whole paragraphs side by side. */
function rowLine(cells: NovelBlock[][]): TextBlock | null {
  const texts = cells.map((cell) => cell.filter((block): block is TextBlock => isText(block) && block.k !== 'h'))
  if (cells.length < 2 || texts.some((cell, index) => cell.length !== cells[index].length || cell.length > CELL_PARAGRAPHS)) return null
  const lines = texts.map((cell) => joined(cell, cell.slice(1).map(() => ' ')))
  return lines.filter(({ t }) => t.length > LONG_CELL).length > 1 ? null : joined(lines, lines.slice(1).map(() => ' | '))
}

/* ---------- footnotes ---------- */

/** A link that leads to an id, and may be one to a footnote. */
interface Link {
  target: string
  /** Where its words begin in the line. */
  from: number
  /** The book says that it is one. */
  sure: boolean
  /** It is set small and high, or its name is one that such links have. */
  raised: boolean
}
const NOTE_NAME = /(?:foot|end)-?note|note-?ref|\bfn(?:ref)?\b/i
const NOTE_MARK = /^\s*(?:\[\s*(?:\d{1,4}|[a-z]|[*†‡§]{1,4})\s*\]|\(\s*(?:\d{1,4}|[a-z]|[*†‡§]{1,4})\s*\)|\d{1,4}|[*†‡§]{1,4})\s*$/i
/** Letters of a writing without blanks: there every number stands close to its word. */
const UNSPACED = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uf900-\ufaff]/

/**
 * Most books do not say which of their links lead to a footnote. It is one with nothing in it but a small number, which is
 * raised, stands in brackets or close behind a word. "Chapter 3", "pages 12, 45" and the number in front of the note itself,
 * which leads back, are none.
 */
function isReference(text: string, before: string, raised: boolean): boolean {
  if (!NOTE_MARK.test(text) || !/\p{L}/u.test(before)) return false
  return raised || /^\s*[[(]/.test(text) || before.endsWith('[')
    || (/[\p{L}.,;:!?…»”’)"'\]]$/u.test(before) && !/\d[.,;:]$/.test(before) && !UNSPACED.test(before[before.length - 1]))
}

/** A footnote may be marked as hidden, because readers show it at its place in the text. */
const isNote = (name: string, attrs: Record<string, string>): boolean =>
  name === 'aside' || /\b(?:foot|end|rear)?note\b/.test(attrs['epub:type'] ?? '')

/* ---------- the page ---------- */

export function blocksOf(html: string, options: BlockOptions): BookText {
  const blocks: NovelBlock[] = []
  const anchors = new Map<string, number>()
  const notes: BookText['notes'] = []
  const inline: BookText['inline'] = new Map()
  const line = new Line()
  /** Open tags that matter, innermost last, and how many there are of each: a page that closes none of its tags would be looked through again for every paragraph. */
  const inside: string[] = []
  const open = new Map<string, number>()
  const isIn = (name: string): boolean => (open.get(name) ?? 0) > 0
  const lists: { ordered: boolean; count: number }[] = []
  const rows: Row[] = []
  let hidden = 0
  let hiddenBy = ''
  /** "• " or "3. ", written before the first word of a list entry. */
  let bullet = ''
  let link: Link | null = null
  let raised = 0
  /** Something stands in this paragraph already. */
  let begun = false
  /** The last picture in it, and the blank since then. */
  let picked: { place: InLine; gap: string } | null = null
  let waiting = options.from ?? null
  /** What stood before the end, while the beginning has not come yet. */
  let cut = -1
  let ended = false

  const put = (block: NovelBlock): boolean => blocks.length < NOVEL_LIMITS.blocksPerChapter && blocks.push(block) > 0
  /** The words so far are a paragraph. `ends`: nothing more comes in it. */
  const flush = (ends = true): void => {
    const { text, marks } = line.take()
    link = null
    if (ends) { begun = false; picked = null; raised = 0 }
    if (!text) return
    // A dash in a cell says "nothing", and is no pause.
    if (isPause(text) && !rows[rows.length - 1]?.cells.length) {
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

  const endRow = (): void => {
    const row = rows.pop()
    if (!row?.cells.length) return
    const all = blocks.splice(row.from)
    const cells = row.cells.map((from, index) => all.slice(from - row.from, (row.cells[index + 1] ?? Infinity) - row.from)).filter((cell) => cell.length)
    const whole = cells.reduce((sum, cell) => sum + cell.length, 0) === all.length ? rowLine(cells) : null
    if (whole) {
      blocks.push(whole)
      for (const id of row.ids) anchors.set(id, row.from)
      return
    }
    const places = all.map((block) => {
      const pause = isText(block) && isPause(block.t)
      if (!pause) blocks.push(block)
      else if (blocks.length && blocks[blocks.length - 1].k !== 'break') blocks.push({ k: 'break' })
      return pause ? blocks.length : blocks.length - 1
    })
    for (const id of row.ids) anchors.set(id, places[anchors.get(id)! - row.from] ?? blocks.length)
  }

  const endLink = (): void => {
    if (!link) return
    const text = line.text.slice(link.from).normalize('NFKC')
    const before = line.text.slice(0, link.from)
    if (link.sure || isReference(text, before, link.raised)) {
      const mark = text.replace(/[[\]()]/g, '').trim() || String(notes.length + 1)
      notes.push({ target: link.target, mark })
      line.cut(link.from)
      // The brackets can stand around the link as well.
      line.add(before.endsWith('[') ? mark : `[${mark}]`)
    }
    link = null
  }

  for (const token of tokensOf(bodyOf(html))) {
    if (hidden) {
      // Everything up to the end of the hidden part, which may hold tags of its own name.
      if (token.type === 'open' && !token.closed && localName(token.name) === hiddenBy) hidden++
      else if (token.type === 'close' && localName(token.name) === hiddenBy) hidden--
      continue
    }
    if (token.type === 'text') {
      const words = token.text.replace(INVISIBLE, '')
      const says = words.trim() !== ''
      if (picked && picked.place.after === null) {
        if (/^\s/.test(words)) picked.gap = ' '
        if (says) picked.place.after = picked.gap
      }
      if (says) {
        begun = true
        if (bullet) { line.add(bullet); bullet = '' }
      }
      line.add(words)
      continue
    }
    const name = localName(token.name)
    if (token.type === 'close') {
      const style = STYLES[name]
      if (style) line.end(style)
      if (name === 'a') endLink()
      if (name === 'sup') raised = Math.max(0, raised - 1)
      if (PARAGRAPHS.has(name) || name === 'td' || name === 'th') flush()
      if (name === 'tr') endRow()
      if (name === 'table') while (rows.length && rows[rows.length - 1].depth >= (open.get(name) ?? 0)) endRow()
      if (isIn(name)) for (const gone of inside.splice(inside.lastIndexOf(name))) open.set(gone, open.get(gone)! - 1)
      if (name === 'ol' || name === 'ul') lists.pop()
      continue
    }

    const { attrs, closed } = token
    const id = attrs.id ?? (name === 'a' ? attrs.name : undefined)
    if (PARAGRAPHS.has(name) || name === 'td' || name === 'th') flush()
    // One that was never closed.
    if (name === 'tr') while (rows.length && rows[rows.length - 1].depth >= (open.get('table') ?? 0)) endRow()
    if (id && id === options.to) {
      if (waiting === null) { ended = true; break }
      if (cut < 0) cut = blocks.length
    }
    if (id && id === waiting) {
      waiting = null
      blocks.length = notes.length = rows.length = 0
      anchors.clear()
    }
    if (id && !anchors.has(id)) {
      anchors.set(id, blocks.length)
      for (const row of rows) row.ids.push(id)
    }
    if ((HIDDEN.has(name) || 'hidden' in attrs || /display\s*:\s*none/i.test(attrs.style ?? '')) && !isNote(name, attrs)) {
      if (!closed) { hidden = 1; hiddenBy = name }
      continue
    }
    if (name === 'br') flush()
    else if (name === 'hr') {
      flush()
      if (blocks.length && blocks[blocks.length - 1].k !== 'break') put({ k: 'break' })
    } else if (name === 'img' || name === 'image' || (name === 'object' && /^image\//i.test(attrs.type ?? ''))) {
      // A small picture as the sign of a footnote.
      if (link && (link.sure || link.raised || NOTE_NAME.test(attrs.class ?? ''))) { link.sure ||= begun; continue }
      const picture = options.picture(attrs.src ?? attrs['xlink:href'] ?? attrs.href ?? attrs.data ?? '', (attrs.alt ?? '').trim())
      if (!picture) continue
      const place: InLine = { before: !begun ? null : line.text ? (line.text.endsWith(' ') ? ' ' : '') : picked?.gap ?? '', after: null }
      if (picked && picked.place.after === null) picked.place.after = picked.gap
      flush(false)
      if (put(picture)) inline.set(picture, place)
      begun = true
      picked = { place, gap: '' }
    } else if (!closed) {
      const style = STYLES[name]
      if (style) line.begin(style)
      if (name === 'ul' || name === 'ol') lists.push({ ordered: name === 'ol', count: Number(attrs.start) > 0 ? Number(attrs.start) - 1 : 0 })
      if (name === 'li' && !isIn('nav')) {
        const list = lists[lists.length - 1]
        if (list) bullet = list.ordered ? `${++list.count}. ` : '• '
      }
      if (name === 'tr') rows.push({ from: blocks.length, cells: [], ids: [], depth: open.get('table') ?? 0 })
      if (name === 'td' || name === 'th') rows[rows.length - 1]?.cells.push(blocks.length)
      if (name === 'sup') { raised++; if (link) link.raised = true }
      if (name === 'a') link = attrs.href?.includes('#') ? { target: attrs.href, from: line.text.length, sure: /\bnoteref\b/.test(`${attrs['epub:type'] ?? ''} ${attrs.role ?? ''}`), raised: raised > 0 || NOTE_NAME.test(attrs.class ?? '') } : null
      if (PARAGRAPHS.has(name)) { inside.push(name); open.set(name, (open.get(name) ?? 0) + 1) }
    }
  }
  if (!ended) {
    flush()
    while (rows.length) endRow()
    if (waiting !== null && cut >= 0) { blocks.length = Math.min(blocks.length, cut); ended = true }
  }
  while (blocks.length && blocks[blocks.length - 1].k === 'break') blocks.pop()
  return { blocks, anchors, notes, inline, ended }
}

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
