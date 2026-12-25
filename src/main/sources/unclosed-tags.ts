/**
 * The built-in sites are read by regular expressions that look for the end of whatever begins. On a broken page, where
 * thousands of tags or elements never end, each of them searches the whole rest, which can hold the app for many seconds.
 * So what never ends is taken out first, in one pass. A whole page comes back as it is, and in a broken one nothing moves.
 * An end inside JSON is "<\/a>".
 */

/** No page of a site that works has as many of one kind. */
const MOST_UNCLOSED = 100
/** Elements whose end a pattern looks for. A paragraph or a row of a list may be left open in good HTML. */
const ELEMENTS = new Set(['a', 'article', 'b', 'dd', 'div', 'h1', 'h5', 'span', 'strong'])

export function withoutUnclosedTags(html: string): string {
  /** Where they stand, by name: tags without a ">" before the next one, and elements without an end behind them. */
  const loose = new Map<string, number[]>()
  const open = new Map<string, number[]>()
  const note = (list: Map<string, number[]>, name: string, at: number): void => {
    const known = list.get(name)
    if (known) known.push(at)
    else list.set(name, [at])
  }
  let before: { name: string; at: number } | null = null
  /** The next ">" from there on, looked for once. */
  let end = -1
  for (const { 1: slash, 2: word, index } of html.matchAll(/<(\\?\/)?([a-z][a-z0-9]{0,15})/gi)) {
    if (before) {
      if (end < before.at) end = html.indexOf('>', before.at)
      if (end < 0) end = html.length
      if (end > index) note(loose, before.name, before.at)
    }
    const name = word.toLowerCase()
    before = slash ? null : { name, at: index }
    if (!ELEMENTS.has(name)) continue
    if (slash) open.delete(name)
    else note(open, name, index)
  }
  const gone = new Set([...loose.values(), ...open.values()].flatMap((places) => (places.length > MOST_UNCLOSED ? places : [])))
  if (!gone.size) return html
  const pieces: string[] = []
  let from = 0
  for (const at of [...gone].sort((a, b) => a - b)) {
    pieces.push(html.slice(from, at))
    from = at + 1
  }
  return [...pieces, html.slice(from)].join(' ')
}
