/**
 * The text of a novel's chapter out of a page: paragraphs, headings, quotes,
 * pauses and pictures, and nothing else. No tag of a stranger gets further.
 *
 * Novel sites put more into a chapter than the story: adverts, share buttons, and
 * sentences that only a program sees, hidden with a class whose rule moves them
 * off the page. What a reader of the site would not see is left out here too.
 */
import { imageSize, MOST_PICTURE_DOTS } from '../../shared/image-size'
import { directionOf, isPictureInText, NOVEL_LIMITS, type NovelBlock, type NovelMark, type NovelText } from '../../shared/novel'
import { LONGEST_NAME, withoutFalseHeadings } from '../novel/headings'
import { withoutWalls } from '../novel/walls'
import { PICTURE_TYPES, pictureKind } from '../picture-kind'
import { decodeHtmlEntities, isRealImageUrl } from './base'
import { byTag, findAll, parseHtml, textOf, type HtmlElement } from './html-tree'

/* ---------- what the page hides ---------- */

const HIDING: RegExp[] = [
  /display\s*:\s*none/i,
  /visibility\s*:\s*hidden/i,
  /(?:^|[;\s])opacity\s*:\s*0(?:\.0+)?\s*(?:!important\s*)?(?:;|$)/i,
  /font-size\s*:\s*0(?:\.0+)?(?:px|em|rem|%)?\s*(?:!important\s*)?(?:;|$)/i,
  /(?:text-indent|left|right|top|bottom|margin-(?:left|top))\s*:\s*-\d{3,}/i,
  /clip-path\s*:\s*inset\(\s*(?:50|100)%/i,
  /(?:^|[;\s])clip\s*:\s*rect\(\s*0/i,
  /transform\s*:\s*scale\(\s*0\s*\)/i
]
/** A box without any height that also cuts off what sticks out. */
const FLAT = /(?:^|[;\s])(?:max-)?height\s*:\s*(?:0(?:\.\d+)?|\.\d+)(?:px)?\s*(?:!important\s*)?(?:;|$)/i
const hides = (rules: string): boolean => HIDING.some((rule) => rule.test(rules)) || (FLAT.test(rules) && /overflow\s*:\s*hidden/i.test(rules))

export interface HiddenNames {
  classes: Set<string>
  ids: Set<string>
}

/** Rules without their comments, in one pass: a comment that never ends hides the rest, as in a browser. */
function withoutComments(css: string): string {
  let kept = ''
  for (let at = 0; ;) {
    const from = css.indexOf('/*', at)
    if (from < 0) return kept + css.slice(at)
    kept += css.slice(at, from)
    const to = css.indexOf('*/', from + 2)
    if (to < 0) return kept
    at = to + 2
  }
}

/** Classes and ids that the page's own styles make invisible on a screen. */
export function hiddenNames(html: string): HiddenNames {
  const names: HiddenNames = { classes: new Set(), ids: new Set() }
  for (const style of byTag(parseHtml(html), 'style')) {
    if (/^\s*print/i.test(style.attrs.media ?? '')) continue
    const css = withoutComments(String(style.children[0] ?? ''))
    // Rules inside @media count for some windows only: those are left alone.
    let depth = 0
    let start = 0
    let selector = ''
    for (let at = 0; at < css.length; at++) {
      if (css[at] === '{') {
        if (depth === 0) selector = css.slice(start, at).trim()
        depth++
        start = at + 1
      } else if (css[at] === '}') {
        depth = Math.max(0, depth - 1)
        if (depth === 0 && !selector.startsWith('@') && hides(css.slice(start, at))) {
          for (const part of selector.split(',')) {
            // ".a .b" and "p.b" hide what is called b; ":hover" and the like are about a moment.
            const last = part.trim().split(/[\s>+~]+/).pop() ?? ''
            if (last.includes(':')) continue
            for (const [, name] of last.matchAll(/\.([\w-]+)/g)) names.classes.add(name)
            for (const [, name] of last.matchAll(/#([\w-]+)/g)) names.ids.add(name)
          }
        }
        start = at + 1
      }
    }
  }
  return names
}

function isHidden(element: HtmlElement, names: HiddenNames): boolean {
  const { attrs } = element
  if ('hidden' in attrs || attrs['aria-hidden'] === 'true' || (attrs.style && hides(attrs.style))) return true
  if (attrs.id && names.ids.has(attrs.id)) return true
  return (attrs.class ?? '').split(/\s+/).some((name) => names.classes.has(name))
}

/* ---------- blocks ---------- */

/** Never part of a story. */
const NOT_TEXT = new Set(['script', 'style', 'noscript', 'template', 'iframe', 'object', 'embed', 'form', 'button', 'input', 'select', 'textarea', 'nav', 'aside', 'footer', 'svg', 'ins', 'audio', 'video', 'canvas', 'title', 'link', 'meta'])
const AROUND = /(?:^|[\s_-])(?:ads?|advert\w*|adsbygoogle|sponsor\w*|share|sharing|social|related|comments?|donat\w*|rating|toolbar|breadcrumbs?|code-block)(?=$|[\s_-])/i
const STARTS_LINE = new Set(['p', 'div', 'section', 'article', 'main', 'header', 'figure', 'figcaption', 'center', 'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'table', 'tbody', 'thead', 'tr', 'td', 'th', 'pre', 'details', 'summary', 'address'])
const HEADING = /^h[1-6]$/
const NAME_LINES = 3
/** "***", "———", "•••", "◇◇◇", "* * *": a pause between scenes. */
const PAUSE = /^[\s*＊=\-–—―_~～•·●○◆◇◈■□★☆✦✧❖⁂#+.…]{3,}$/u
/** "─────", "ـــــ", "✧ ── ❈ ── ✧": the same, drawn with lines and small flowers. Never notes of music, nor signs between quotes or brackets. */
const DRAWN = /^(?=.*[\u0640\u2500-\u2668\u2670-\u2bff⋆⊹※⁂])[\s\p{M}\p{Cf}*＊=\-–—―_~～•·･#+.…\u0640\u2500-\u2668\u2670-\u2bff⋆⊹※⁂˚°₊｡ﾟ୨୧]{3,}$/u
/** One such flower on a line of its own, two stars, or a dot that only makes room. */
const FLOWER = /^(?:[◆◇◈✦✧❖❇❈❀✿★☆※⁂.•·]|[*＊]\s?[*＊])$/u
/** Any other sign three times or more; never silence, a shout, a question, a tune or a word that was blacked out in brackets. */
const REPEATED = /^([^\p{L}\p{N}\s.…!！?？؟،,"'“”‘’«»()[\]{}♩-♯])(?:\s*\1){2,}$/u
/** Some draw a circle in their line with a letter: "━O━O━". */
const CIRCLES = /(?<=[\u2500-\u257f])[Oo](?=[\u2500-\u257f])/gu
const isPause = (text: string): boolean => PAUSE.test(text) || DRAWN.test(text.replace(CIRCLES, '')) || FLOWER.test(text) || REPEATED.test(text)
// eslint-disable-next-line no-control-regex
const UNSEEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff\ufff9-\ufffb]/g

const clean = (text: string): string => decodeHtmlEntities(text).replace(UNSEEN, '').replace(/\s+/g, ' ')

interface Line {
  text: string
  marks: NovelMark[]
  /** Kept beside the text: a broken page makes one line of thousands of pieces, and searching it for each of them takes seconds. */
  atSpace: boolean
  last: { b?: NovelMark; i?: NovelMark }
}
const newLine = (): Line => ({ text: '', marks: [], atSpace: true, last: {} })

export interface TextOptions {
  /** Address of the page, for pictures with a short address. */
  url: string
  names?: HiddenNames
  /** Lines that are the site speaking about itself, not the story. */
  isNotice?: (line: string) => boolean
}

/** The blocks of the chapter inside `root`. */
export function blocksOf(root: HtmlElement, { url, names = { classes: new Set(), ids: new Set() }, isNotice = () => false }: TextOptions): NovelBlock[] {
  const blocks: NovelBlock[] = []
  let line = newLine()
  let quote = 0

  const flush = (heading = false): void => {
    const start = line.text.length - line.text.trimStart().length
    const text = line.text.trim()
    const marks = line.marks.map(([from, to, style]): NovelMark => [Math.max(0, from - start), Math.min(text.length, to - start), style]).filter(([from, to]) => to > from)
    line = newLine()
    if (!text || blocks.length >= NOVEL_LIMITS.blocksPerChapter) return
    if (isPause(text)) {
      if (blocks.length && blocks[blocks.length - 1].k !== 'break') blocks.push({ k: 'break' })
      return
    }
    if (isNotice(text)) return
    if (heading) { blocks.push({ k: 'h', t: text.slice(0, NOVEL_LIMITS.blockChars) }); return }
    // A line longer than any paragraph is cut into pieces, never dropped.
    for (let at = 0; at < text.length; at += NOVEL_LIMITS.blockChars) {
      const piece = text.slice(at, at + NOVEL_LIMITS.blockChars)
      const own = marks.map(([from, to, style]): NovelMark => [Math.max(0, from - at), Math.min(piece.length, to - at), style]).filter(([from, to]) => to > from)
      blocks.push({ k: quote ? 'quote' : 'p', t: piece, ...(own.length ? { m: own } : {}) })
    }
  }

  const add = (raw: string, styles: Set<'b' | 'i'>): void => {
    let text = clean(raw)
    if (line.atSpace) text = text.replace(/^ /, '')
    if (!text) return
    const from = line.text.length
    line.text += text
    line.atSpace = text.endsWith(' ')
    for (const style of styles) {
      const last = line.last[style]
      if (last && last[1] >= from) last[1] = line.text.length
      else line.marks.push((line.last[style] = [from, line.text.length, style]))
    }
  }

  const visit = (element: HtmlElement, styles: Set<'b' | 'i'>): void => {
    for (const child of element.children) {
      if (typeof child === 'string') { add(child, styles); continue }
      const { tag, attrs } = child
      if (NOT_TEXT.has(tag) || isHidden(child, names)) continue
      if (AROUND.test(`${attrs.class ?? ''} ${attrs.id ?? ''}`)) continue
      if (tag === 'br') { flush(); continue }
      if (tag === 'hr') {
        flush()
        if (blocks.length && blocks[blocks.length - 1].k !== 'break') blocks.push({ k: 'break' })
        continue
      }
      if (tag === 'img') {
        const picture = pictureOf(child, url)
        if (picture) { flush(); blocks.push(picture) }
        continue
      }
      if (HEADING.test(tag)) {
        flush()
        const from = blocks.length
        visit(child, styles)
        flush(true)
        // Several lines in one: a name in two lines, or a piece of the story that was only made large.
        const lines = blocks.splice(from)
        const isName = lines.length <= NAME_LINES && lettersIn(lines) <= LONGEST_NAME
        blocks.push(...lines.map((block): NovelBlock => (lines.length > 1 && (block.k === 'p' || block.k === 'h') ? { ...block, k: isName ? 'h' : 'p' } : block)))
        continue
      }
      if (tag === 'blockquote') { flush(); quote++; visit(child, styles); flush(); quote--; continue }
      const style = tag === 'b' || tag === 'strong' ? 'b' : tag === 'i' || tag === 'em' || tag === 'cite' ? 'i' : null
      if (STARTS_LINE.has(tag)) flush()
      visit(child, style ? new Set([...styles, style]) : styles)
      if (STARTS_LINE.has(tag)) flush()
    }
  }
  visit(root, new Set())
  flush()
  while (blocks[blocks.length - 1]?.k === 'break') blocks.pop()
  return blocks
}

/** Smaller than this in a direction is a smiley, a counter or a logo, and no illustration. */
const SMALL = 100

/** A picture that stands in the page itself, letter by letter ("data:image/jpeg;base64,…"). Only its own bytes say what it is. */
function pictureInPage(address: string, alt: string | undefined): NovelBlock | null {
  const at = address.indexOf(',')
  if (address.length > NOVEL_LIMITS.pictureChars || at > 100 || !/;base64$/i.test(address.slice(0, Math.max(0, at)))) return null
  const bytes = Buffer.from(address.slice(at + 1), 'base64')
  const kind = pictureKind(bytes)
  const size = kind && imageSize(bytes)
  if (!kind || !size || size.width < SMALL || size.height < SMALL || size.width * size.height > MOST_PICTURE_DOTS) return null
  const src = `data:${PICTURE_TYPES[kind]};base64,${bytes.toString('base64')}`
  return isPictureInText(src) ? { k: 'img', src, ...(alt ? { alt: clean(alt).trim().slice(0, 300) } : {}), w: size.width, h: size.height } : null
}

function pictureOf(image: HtmlElement, pageUrl: string): NovelBlock | null {
  const { attrs } = image
  const address = (attrs['data-src'] ?? attrs['data-lazy-src'] ?? attrs.src ?? '').trim()
  if (/^data:/i.test(address)) return pictureInPage(address, attrs.alt)
  let url: string
  try { url = new URL(address, pageUrl).href } catch { return null }
  const [w, h] = [Number(attrs.width) || 0, Number(attrs.height) || 0]
  if (!isRealImageUrl(url) || (w > 0 && w < SMALL) || (h > 0 && h < SMALL) || /emoji|smil|avatar|logo|banner|icon|spinner|loading/i.test(new URL(url).pathname + (attrs.class ?? ''))) return null
  return { k: 'img', src: `manga://web/${encodeURIComponent(url)}`, ...(attrs.alt ? { alt: clean(attrs.alt).trim().slice(0, 300) } : {}), ...(w && h ? { w, h } : {}) }
}

/** The pictures of a text by their address on the site. */
export const picturesIn = (text: NovelText): string[] =>
  text.blocks.flatMap((block) => (block.k === 'img' && block.src.startsWith('manga://web/') ? [decodeURIComponent(block.src.slice('manga://web/'.length))] : []))

/**
 * A long paragraph that begins three times with the same words is the site's notice
 * between the lines, not the story. Some carry a code that differs each time. When
 * hardly anything else is there, it is the story after all.
 */
function withoutNotices(blocks: NovelBlock[]): NovelBlock[] {
  const start = (block: NovelBlock): string => ('t' in block && block.t.length >= 80 ? block.t.slice(0, 60) : '')
  const times = new Map<string, number>()
  for (const block of blocks) times.set(start(block), (times.get(start(block)) ?? 0) + 1)
  const rest = blocks.filter((block) => !start(block) || times.get(start(block))! < 3)
  return lettersIn(rest) > lettersIn(blocks) / 2 ? rest : blocks
}

/** A pause before anything was said is a line under the name. */
export const withoutPause = (blocks: NovelBlock[]): NovelBlock[] => blocks.slice(Math.max(0, blocks.findIndex((block) => block.k !== 'break')))

const lettersIn = (blocks: NovelBlock[]): number => blocks.reduce((sum, block) => sum + ('t' in block ? block.t.length : 0), 0)

/** A chapter from the element that holds it. Null when there is no text in it. */
export function chapterText(html: string, holder: HtmlElement, title: string, options: TextOptions): NovelText | null {
  const names = options.names ?? hiddenNames(html)
  let blocks = blocksOf(holder, { ...options, names })
  // Rules that would hide nearly all of a chapter are about something else (a page that fades in).
  const all = blocksOf(holder, { ...options, names: undefined })
  if (lettersIn(blocks) < lettersIn(all) / 5) blocks = all
  blocks = withoutWalls(withoutFalseHeadings(withoutNotices(blocks)))
  // The title printed once more above the text.
  const same = (text: string): string => text.replace(/[^\p{L}\p{N}]+/gu, '').toLowerCase()
  const first = blocks[0]
  if (first && 't' in first && first.t.length < 200 && title && same(title).endsWith(same(first.t)) && same(first.t)) blocks = withoutPause(blocks.slice(1))
  if (!lettersIn(blocks) && !blocks.some((block) => block.k === 'img')) return null
  const sample = blocks.flatMap((block) => ('t' in block ? [block.t] : [])).slice(0, 40).join(' ')
  const dir = directionOf(sample)
  return { title, blocks, lang: dir === 'rtl' ? 'ar' : null, dir }
}

/** The chapter on a page of a site the app knows nothing about; null when there is no longer text on it. */
export function textOnPage(html: string, url: string): NovelText | null {
  const holder = findText(html)
  if (!holder) return null
  const heading = byTag(parseHtml(html), 'h1').map(textOf).find((text) => text.length > 1 && text.length < 200)
  const title = heading ?? decodeHtmlEntities(/<title[^>]*>([^<]{1,200})/i.exec(html)?.[1] ?? '').split(/\s+[|–—]\s+/)[0].trim()
  return chapterText(html, holder, title, { url })
}

/** Letters of a text, to tell a chapter from a few words about one. */
export const lengthOf = (text: NovelText): number => lettersIn(text.blocks)

/** The element of an unknown page that holds the most running text: paragraphs directly in it, not menus or comments. */
export function findText(html: string): HtmlElement | null {
  const root = parseHtml(html)
  let best: { element: HtmlElement; letters: number } | null = null
  // Some sites wrap the text in an element of their own ("<story-fold>").
  for (const element of findAll(root, (node) => /^(?:div|article|section|main|td|[a-z]+-[a-z-]+)$/.test(node.tag))) {
    if (AROUND.test(`${element.attrs.class ?? ''} ${element.attrs.id ?? ''}`)) continue
    // Text of its own paragraphs and lines, not of boxes further inside.
    const letters = element.children.reduce((sum, child) => sum + (typeof child === 'string' ? child.trim().length : /^(?:p|span|br|em|strong|i|b|blockquote)$/.test(child.tag) ? textOf(child).length : 0), 0)
    if (letters > (best?.letters ?? 0)) best = { element, letters }
  }
  return best && best.letters >= 600 && byTag(best.element, 'a').reduce((sum, link) => sum + textOf(link).length, 0) < best.letters / 3 ? best.element : null
}
