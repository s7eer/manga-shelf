/**
 * What a site closes to programs in its robots.txt. Where it names this app its rules count, else the ones for everybody.
 * The longest rule that fits an address decides, and of two that are as long the one that opens (RFC 9309).
 */

/** The name a site can close itself to: "User-agent: MangaShelf". */
const OWN_NAME = 'mangashelf'
const MOST_LINES = 5000
const LONGEST = 300

export interface RobotsRule {
  open: boolean
  path: string
}

/** The same letters, however an address writes them. */
const plain = (path: string): string => { try { return decodeURI(path) } catch { return path } }

export function readRobots(text: string): RobotsRule[] {
  const groups = new Map<string, RobotsRule[]>()
  let names: string[] = []
  /** The names of a group stand on top of it: one behind a rule begins another. */
  let isOpen = false
  for (const line of text.slice(0, 500_000).split(/\r?\n/, MOST_LINES)) {
    const said = /^\s*([a-z-]+)\s*:\s*(.*)$/i.exec(line.replace(/#.*/, ''))
    if (!said) continue
    const [word, value] = [said[1].toLowerCase(), said[2].trim()]
    if (word === 'user-agent') {
      if (!isOpen) names = []
      names.push(value.toLowerCase())
      isOpen = true
      if (!groups.has(names.at(-1)!)) groups.set(names.at(-1)!, [])
    } else if (word === 'allow' || word === 'disallow') {
      isOpen = false
      if (value && value.length <= LONGEST) for (const name of names) groups.get(name)!.push({ open: word === 'allow', path: plain(value) })
    }
  }
  return groups.get(OWN_NAME) ?? groups.get('*') ?? []
}

/** Does this path begin as the rule says? "*" stands for any letters, "$" for the end. */
function fits(rule: string, path: string): boolean {
  const isWhole = rule.endsWith('$')
  const [first, ...parts] = (isWhole ? rule.slice(0, -1) : rule).split('*')
  if (!path.startsWith(first)) return false
  let at = first.length
  for (const [index, part] of parts.entries()) {
    const isLast = isWhole && index === parts.length - 1
    const found = isLast ? path.length - part.length : path.indexOf(part, at)
    if (found < at || (isLast && !path.endsWith(part))) return false
    at = found + part.length
  }
  return !isWhole || at === path.length
}

export function isClosed(rules: readonly RobotsRule[], url: string): boolean {
  const { pathname, search } = new URL(url)
  const path = plain(pathname + search)
  let best: RobotsRule | null = null
  for (const rule of rules) if (fits(rule.path, path) && (!best || rule.path.length > best.path.length || (rule.path.length === best.path.length && rule.open))) best = rule
  return best !== null && !best.open
}
