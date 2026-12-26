/**
 * What else a work is called, as its site prints it beside the name: "Attack on
 * Titan, SNK", "鬼滅の刃 (Japanese); 鬼灭之刃 (Chinese)". Only for finding a work: the
 * same one is "Shingeki no Kyojin" on one site and "Attack on Titan" on another.
 */
import { nameKey } from '../../shared/title-key'
import { closest, findAll, firstText, type HtmlElement } from './html-tree'
import { workData } from './work-data'

/** No work needs more; some have sixty. */
const MOST = 30
const LONGEST = 200
/** The words over the names, where they are part of the text. */
const LABEL = /^\s*(?:(?:alternative|associated|other)(?:\s+(?:names?|titles?)(?:\(s\))?)?|أسماء أخرى|الأسماء الأخرى)\s*[:：]\s*/i
const IN_LANGUAGE = /\s*[([]\s*(?:japanese|chinese|korean|english|arabic|romaji|thai|vietnamese|indonesian|russian|french|spanish|portuguese|german|italian|turkish)\s*[)\]]\s*$/i

/** Names, each once, without the work's own. */
export function uniqueNames(names: readonly string[], own: string): string[] {
  const seen = new Set([nameKey(own), ''])
  return names.flatMap((name) => {
    const plain = name.replace(/\s+/g, ' ').replace(IN_LANGUAGE, '').trim()
    const key = nameKey(plain)
    if (plain.length > LONGEST || seen.has(key)) return []
    seen.add(key)
    return [plain]
  }).slice(0, MOST)
}

/**
 * The names in one line of text. A comma can belong to a name ("I, Alone, Level
 * Up!"), and so can a slash ("Fate/stay night"): they only part names where nothing
 * clearer does.
 */
export function splitNames(text: string, own: string): string[] {
  const line = text.slice(0, 6000).replace(LABEL, '')
  return uniqueNames(line.split(/[;؛|\n]/.test(line) ? /[;؛|\n]/ : /[,،、]|\s\/\s/), own)
}

/** For a summary or a work's page: nothing is said where there are none. */
export const named = (names: string[]): { names?: string[] } => (names.length ? { names } : {})

const hasClass = (element: HtmlElement, name: string): boolean => (element.attrs.class ?? '').split(/\s+/).includes(name)

/**
 * The other names in the cards of a search, by the link of their work. Every site
 * with the theme Madara prints them there (`mg_alternative`). `workOf` finds the
 * address of the work in the card around them.
 */
export function namesOnCards(root: HtmlElement, workOf: (card: HtmlElement) => string | null): Map<string, string> {
  const found = new Map<string, string>()
  for (const line of findAll(root, (element) => hasClass(element, 'mg_alternative'))) {
    let work: string | null = null
    closest(line.parent, (card) => (work = workOf(card)) !== null)
    const words = findAll(line, (element) => hasClass(element, 'summary-content'))[0]
    if (work && words) found.set(work, firstText(words, 6000))
  }
  return found
}

/** On the page of a work: a labelled line, the page's own data, or a list that is called by what it is. */
export function namesOnPage(root: HtmlElement, own: string): string[] {
  for (const { alternateName: said } of workData(root)) {
    const names = Array.isArray(said) ? uniqueNames(said.filter((name) => typeof name === 'string'), own) : typeof said === 'string' ? splitNames(said, own) : []
    if (names.length) return names
  }
  const label = findAll(root, (element) => /^h[1-6]$|^b$|^strong$/.test(element.tag) && /^(?:(?:alternative|associated)(?:\s+(?:names?|titles?)(?:\(s\))?)?|other\s+(?:names?|titles?))\s*:?$|^(?:ال)?أسماء (?:ال)?أخرى\s*:?$/i.test(firstText(element, 60)))[0]
  // One heading of several in a box: only what stands right behind it are names.
  const beside = label?.parent?.children.filter((child): child is HtmlElement => typeof child !== 'string') ?? []
  const next = label && beside.filter(({ tag }) => /^h[1-6]$/.test(tag)).length > 1 ? beside[beside.indexOf(label) + 1] : undefined
  if (next && !/^h[1-6]$/.test(next.tag)) return splitNames(firstText(next, 6000), own)
  // The label stands in a box of its own, or right before the names.
  const line = label && closest(label.parent, (element) => firstText(element, 200).length > firstText(label, 60).length + 1)
  if (line) {
    // Each in a row of its own needs nothing between them.
    const rows = findAll(line, (element) => element.tag === 'li').filter((row) => !findAll(row, (element) => element.tag === 'li' || element === label).length)
    if (rows.length > 1) return uniqueNames(rows.map((row) => firstText(row, LONGEST + 1)), own)
    const text = firstText(line, 6000).replace(firstText(label, 60), ' ')
    const names = splitNames(text, own)
    if (names.length) return names
  }
  // `<h3>أسماء أخرى : <div>مملكة ; キングダム</div></h3>`: the names are in the heading itself.
  const both = findAll(root, (element) => /^h[1-6]$/.test(element.tag) && element.children.some((child) => typeof child !== 'string') && LABEL.test(typeof element.children[0] === 'string' ? element.children[0] : ''))[0]
  if (both) return splitNames(firstText(both, 6000), own)
  const marked = findAll(root, (element) => /(?:^|[_\s-])alt(?:ernative)?-?(?:titles?|names?)(?:$|\s)/i.test(element.attrs.class ?? '') || /^alternative (?:titles?|names?)$/i.test(element.attrs['aria-label'] ?? ''))[0] ?? underHeading(root)
  return marked ? splitNames(firstText(marked, 6000), own) : []
}

/** The second line of the heading: `<h1>Shingeki no Kyojin</h1><div class="text-secondary">Attack on Titan</div>`, or a small heading right behind it. */
function underHeading(root: HtmlElement): HtmlElement | undefined {
  const heading = findAll(root, (element) => element.tag === 'h1')[0]
  const beside = heading?.parent?.children.filter((child): child is HtmlElement => typeof child !== 'string') ?? []
  const next = beside[beside.indexOf(heading) + 1]
  const isSecond = next && (/^h[56]$/.test(next.tag) || /(?:^|[\s-])(?:secondary|subtitle)(?:$|\s)/i.test(next.attrs.class ?? ''))
  return isSecond && !findAll(next, (element) => element.tag === 'a').length ? next : undefined
}
