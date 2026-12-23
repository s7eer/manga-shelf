/**
 * A small, tolerant HTML tree for reading sites whose markup is not known in
 * advance. Not a browser: unclosed and misnested tags are closed at the nearest
 * matching parent, scripts keep their raw text, and nothing is executed.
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
/** Opening one of these closes an open sibling of the same kind. */
const SELF_CLOSING_SIBLINGS = new Set(['li', 'option', 'tr', 'td', 'th', 'p'])
const TOKEN = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<![^>]*>|<\/([a-zA-Z][\w:-]*)\s*>|<([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^"'>])*)>/g
const ATTRIBUTE = /([^\s=/"'<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>`]+)))?/g

function parseAttributes(text: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  for (const match of text.matchAll(ATTRIBUTE)) {
    const name = match[1].toLowerCase()
    if (!(name in attrs)) attrs[name] = decodeHtmlEntities((match[2] ?? match[3] ?? match[4] ?? '').trim())
  }
  return attrs
}

export function parseHtml(html: string): HtmlElement {
  const root: HtmlElement = { tag: '#root', attrs: {}, parent: null, children: [], index: 0 }
  let current = root
  let last = 0
  let count = 0
  const lower = html.toLowerCase()
  const text = (end: number) => {
    if (end > last) current.children.push(html.slice(last, end))
  }
  TOKEN.lastIndex = 0
  for (let match = TOKEN.exec(html); match; match = TOKEN.exec(html)) {
    text(match.index)
    last = TOKEN.lastIndex
    if (match[1]) {
      const name = match[1].toLowerCase()
      for (let node: HtmlElement | null = current; node && node !== root; node = node.parent) {
        if (node.tag === name) { current = node.parent ?? root; break }
      }
      continue
    }
    if (!match[2]) continue
    const tag = match[2].toLowerCase()
    if (SELF_CLOSING_SIBLINGS.has(tag) && current.tag === tag && current.parent) current = current.parent
    const element: HtmlElement = { tag, attrs: parseAttributes(match[3]), parent: current, children: [], index: ++count }
    current.children.push(element)
    if (RAW.has(tag)) {
      const close = lower.indexOf(`</${tag}`, last)
      const end = close < 0 ? html.length : close
      element.children.push(html.slice(last, end))
      const after = html.indexOf('>', end)
      last = after < 0 ? html.length : after + 1
      TOKEN.lastIndex = last
    } else if (!VOID.has(tag) && !/\/\s*$/.test(match[3])) {
      current = element
    }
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

/** Visible text: scripts and styles are left out, entities decoded, whitespace collapsed. */
export function textOf(node: HtmlElement): string {
  const parts: string[] = []
  const collect = (element: HtmlElement) => {
    for (const child of element.children) {
      if (typeof child === 'string') parts.push(child)
      else if (!RAW.has(child.tag)) { parts.push(' '); collect(child); parts.push(' ') }
    }
  }
  collect(node)
  return decodeHtmlEntities(parts.join('')).replace(/\s+/g, ' ').trim()
}

export function closest(node: HtmlElement | null, test: (element: HtmlElement) => boolean): HtmlElement | null {
  for (let at = node; at; at = at.parent) if (test(at)) return at
  return null
}
