/**
 * A small, tolerant HTML tree for reading sites whose markup is not known in
 * advance. Not a browser: unclosed and misnested tags are closed at the nearest
 * matching parent, scripts keep their raw text, and nothing is executed.
 *
 * Everything here looks at each letter of a page a fixed number of times. A page
 * is written by strangers, and reading it holds up the whole app: a pattern whose
 * time grows with the square of a broken page would freeze it.
 */
import { decodeHtmlEntities } from './base'

export interface HtmlElement {
  tag: string
  attrs: Record<string, string>
  parent: HtmlElement | null
  children: Array<HtmlElement | string>
  /** Position in the document, for ordering. */
  index: number
}

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'])
const RAW = new Set(['script', 'style', 'noscript', 'template', 'textarea', 'title'])
const RAW_END = new Map([...RAW].map((tag) => [tag, new RegExp(`</${tag}`, 'gi')]))
/** Opening one of these closes an open sibling of the same kind. */
const SELF_CLOSING_SIBLINGS = new Set(['li', 'option', 'tr', 'td', 'th', 'p'])
/** Browsers stop nesting here too. What lies deeper stays in the page, side by side. */
const MAX_DEPTH = 512
const OPENING = /<([a-zA-Z][\w:-]*)/y
const CLOSING = /<\/([a-zA-Z][\w:-]*)\s*>/y
const ATTRIBUTE = /([^\s=/"'<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>`]+)))?/g

function parseAttributes(text: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  for (const match of text.matchAll(ATTRIBUTE)) {
    const name = match[1].toLowerCase()
    if (!(name in attrs)) attrs[name] = decodeHtmlEntities((match[2] ?? match[3] ?? match[4] ?? '').trim())
  }
  return attrs
}

interface Token {
  /** Where it starts, and where the page goes on after it. */
  from: number
  to: number
  closes?: string
  opens?: string
  attributes: string
}

/** The tags and comments of a page, one after the other. Broken ones count as text. */
class Tokens {
  /** Once the end of a comment (or any ">") is not found, there is none further on either. */
  private readonly missing = new Set<string>()

  constructor(private readonly html: string) {}

  private after(end: string, from: number): number {
    if (this.missing.has(end)) return -1
    const at = this.html.indexOf(end, from)
    if (at < 0) this.missing.add(end)
    return at < 0 ? -1 : at + end.length
  }

  next(from: number): Token | null {
    const { html } = this
    for (let at = html.indexOf('<', from); at >= 0; at = html.indexOf('<', at + 1)) {
      if (html[at + 1] === '!') {
        const comment = html.startsWith('<!--', at) ? this.after('-->', at + 4) : html.startsWith('<![CDATA[', at) ? this.after(']]>', at + 9) : -1
        const to = comment >= 0 ? comment : this.after('>', at + 2)
        if (to >= 0) return { from: at, to, attributes: '' }
        continue
      }
      CLOSING.lastIndex = at
      const closing = CLOSING.exec(html)
      if (closing) return { from: at, to: CLOSING.lastIndex, closes: closing[1].toLowerCase(), attributes: '' }
      OPENING.lastIndex = at
      const opening = OPENING.exec(html)
      if (!opening) continue
      const start = OPENING.lastIndex
      const end = this.tagEnd(start)
      if (end >= 0) return { from: at, to: end + 1, opens: opening[1].toLowerCase(), attributes: html.slice(start, end) }
    }
    return null
  }

  /** The ">" that closes a tag, quoted values stepped over. Another "<" before it: this one was never closed. */
  private tagEnd(from: number): number {
    const { html } = this
    for (let at = from; at >= from && at < html.length; at++) {
      const letter = html[at]
      if (letter === '>') return at
      if (letter === '<') break
      if (letter === '"' || letter === "'") {
        at = html.indexOf(letter, at + 1)
        if (at < 0) break
      }
    }
    // A stray quote ("title='You've read it'") takes the rest of the page with it: then the first ">" counts.
    for (let at = from; at < html.length; at++) {
      if (html[at] === '>') return at
      if (html[at] === '<') return -1
    }
    return -1
  }
}

/** How long the tree of a page is kept. */
const KEPT_MS = 1000
let kept: { html: string; root: HtmlElement } | null = null
let forget: NodeJS.Timeout | undefined

/** The tree of a page. Its works, its chapters and its details are looked for one after the other: the page is taken apart once for all of them. */
export function parseHtml(html: string): HtmlElement {
  if (kept?.html !== html) {
    kept = { html, root: treeOf(html) }
    clearTimeout(forget)
    forget = setTimeout(() => { kept = null }, KEPT_MS)
    forget.unref?.()
  }
  return kept.root
}

function treeOf(html: string): HtmlElement {
  const root: HtmlElement = { tag: '#root', attrs: {}, parent: null, children: [], index: 0 }
  const tokens = new Tokens(html)
  let current = root
  let depth = 0
  /** How many elements of each kind are open: a closing tag without one needs no search. */
  const open = new Map<string, number>()
  /** Open elements deeper than MAX_DEPTH, which `current` never enters. */
  const beyond: string[] = []
  let last = 0
  let count = 0
  const text = (end: number) => {
    if (end > last) current.children.push(html.slice(last, end))
  }
  const leave = () => {
    open.set(current.tag, (open.get(current.tag) ?? 1) - 1)
    depth--
    current = current.parent ?? root
  }
  for (let token = tokens.next(0); token; token = tokens.next(last)) {
    text(token.from)
    last = token.to
    const { closes, opens: tag, attributes } = token
    if (closes) {
      if (beyond.at(-1) === closes) beyond.pop()
      else if (open.get(closes)) {
        while (current.tag !== closes) leave()
        leave()
      }
      continue
    }
    if (!tag) continue
    if (SELF_CLOSING_SIBLINGS.has(tag) && current.tag === tag && current.parent) leave()
    const element: HtmlElement = { tag, attrs: parseAttributes(attributes), parent: current, children: [], index: ++count }
    current.children.push(element)
    const rawEnd = RAW_END.get(tag)
    if (rawEnd) {
      rawEnd.lastIndex = last
      const end = rawEnd.exec(html)?.index ?? html.length
      element.children.push(html.slice(last, end))
      const after = html.indexOf('>', end)
      last = after < 0 ? html.length : after + 1
    } else if (VOID.has(tag) || /\/\s*$/.test(attributes.slice(-20))) {
      continue
    } else if (depth < MAX_DEPTH) {
      open.set(tag, (open.get(tag) ?? 0) + 1)
      depth++
      current = element
    } else beyond.push(tag)
  }
  text(html.length)
  return root
}

/** Every element below `node` in document order; `visit` returns false to skip a subtree. */
export function walk(node: HtmlElement, visit: (element: HtmlElement) => boolean | void): void {
  for (const child of node.children) {
    if (typeof child === 'string') continue
    if (visit(child) !== false) walk(child, visit)
  }
}

export function findAll(node: HtmlElement, test: (element: HtmlElement) => boolean): HtmlElement[] {
  const found: HtmlElement[] = []
  walk(node, (element) => { if (test(element)) found.push(element) })
  return found
}

export const byTag = (node: HtmlElement, tag: string): HtmlElement[] => findAll(node, (element) => element.tag === tag)

/** So many elements of one link or row are looked at. Real ones have a few dozen; one that was never closed holds the rest of the page. */
const ENOUGH_ELEMENTS = 500

/** The first element below `node` that passes, in document order. */
export function firstBelow(node: HtmlElement, test: (element: HtmlElement) => boolean): HtmlElement | null {
  let left = ENOUGH_ELEMENTS
  const look = (at: HtmlElement): HtmlElement | null => {
    for (const child of at.children) {
      if (typeof child === 'string') continue
      if (--left < 0) return null
      const found = test(child) ? child : look(child)
      if (found) return found
    }
    return null
  }
  return look(node)
}

/** How many elements of one kind lie below each element that has any: counted once, for the whole page. */
export function countBelow(root: HtmlElement, tag: string): Map<HtmlElement, number> {
  const counts = new Map<HtmlElement, number>()
  const count = (node: HtmlElement): number => {
    let below = 0
    for (const child of node.children) if (typeof child !== 'string') below += count(child) + (child.tag === tag ? 1 : 0)
    if (below) counts.set(node, below)
    return below
  }
  count(root)
  return counts
}

/** Visible text: scripts and styles are left out, entities decoded, whitespace collapsed. */
export const textOf = (node: HtmlElement): string => firstText(node, Number.POSITIVE_INFINITY)

/**
 * The beginning of the text: reading stops after about `enough` letters. In a
 * page with tags that were never closed, one link can hold all that follows.
 */
export function firstText(node: HtmlElement, enough: number, isHidden: (element: HtmlElement) => boolean = () => false): string {
  const parts: string[] = []
  let length = 0
  let left = Math.max(ENOUGH_ELEMENTS, enough * 2)
  const collect = (element: HtmlElement) => {
    for (const child of element.children) {
      if (length > enough || --left < 0) return
      if (typeof child === 'string') {
        // Counted without the indentation: pages put hundreds of spaces before a chapter's name.
        const words = child.slice(0, enough * 20).replace(/\s+/g, ' ')
        parts.push(words.slice(0, enough + 1))
        length += words === ' ' ? 0 : words.length
      } else if (!RAW.has(child.tag) && !isHidden(child)) { parts.push(' '); collect(child); parts.push(' ') }
    }
  }
  collect(node)
  return decodeHtmlEntities(parts.join('')).replace(/\s+/g, ' ').trim()
}

export function closest(node: HtmlElement | null, test: (element: HtmlElement) => boolean): HtmlElement | null {
  for (let at = node; at; at = at.parent) if (test(at)) return at
  return null
}
