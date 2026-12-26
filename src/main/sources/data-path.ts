/**
 * Where something stands in data that a site answers with. A recipe names it in a few signs:
 *
 *   attributes.title          into an object; a list on the way is gone through, entry by entry
 *   relations[type=cover]     only the entries that say this
 *   arabic|english            the first that is there, and "genre.(arabic|english)" for each entry by itself
 *   ranked,finished           one after the other
 */

const LONGEST = 200
/** More of one thing no page has. */
const MOST = 20_000

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isEmpty = (value: unknown): boolean => value === undefined || value === null || value === ''
/** What an object has of its own: never what every object has. */
const own = (value: Record<string, unknown>, name: string): unknown => (Object.prototype.hasOwnProperty.call(value, name) && name !== '__proto__' ? value[name] : undefined)

type Step = { name: string; where?: { path: Path; is: string } } | { any: Path[] }
type Path = Step[]
/** The outer list stands one after the other, the inner one names the ways to try. */
type Ways = Path[][]

const NAME = /[\w$-]+/y
const known = new Map<string, Ways | null>()

class Reader {
  private at = 0
  constructor(private readonly text: string) {}

  private is(sign: string): boolean {
    if (this.text[this.at] !== sign) return false
    this.at++
    return true
  }

  whole(): Ways | null {
    const ways: Ways = []
    do {
      const paths = this.ways()
      if (!paths) return null
      ways.push(paths)
    } while (this.is(','))
    return this.at === this.text.length ? ways : null
  }

  private ways(): Path[] | null {
    const paths: Path[] = []
    do {
      const path = this.path()
      if (!path) return null
      paths.push(path)
    } while (this.is('|'))
    return paths
  }

  private path(): Path | null {
    const steps: Path = []
    do {
      if (this.is('(')) {
        const any = this.ways()
        if (!any || !this.is(')')) return null
        steps.push({ any })
        continue
      }
      NAME.lastIndex = this.at
      const name = NAME.exec(this.text)?.[0]
      if (!name || /^(?:__proto__|constructor|prototype)$/.test(name)) return null
      this.at = NAME.lastIndex
      if (!this.is('[')) { steps.push({ name }); continue }
      const path = this.path()
      const end = this.text.indexOf(']', this.at)
      if (!path || !this.is('=') || end < 0) return null
      steps.push({ name, where: { path, is: this.text.slice(this.at, end) } })
      this.at = end + 1
    } while (this.is('.'))
    return steps
  }
}

function waysOf(text: string): Ways | null {
  if (!known.has(text)) known.set(text, text.length <= LONGEST ? new Reader(text).whole() : null)
  return known.get(text)!
}

export const isPath = (text: string): boolean => waysOf(text) !== null

const entries = (value: unknown): unknown[] => (Array.isArray(value) ? value.flat(4) : [value])

function follow(value: unknown, path: Path): unknown[] {
  let here = [value]
  for (const step of path) {
    here = here.flatMap((from) => entries(from).flatMap((entry) => {
      if ('any' in step) return firstOf(entry, step.any)
      const next = isObject(entry) ? own(entry, step.name) : undefined
      if (!step.where) return isEmpty(next) ? [] : [next]
      const { path: said, is } = step.where
      return entries(next).filter((one) => follow(one, said).some((words) => String(words) === is))
    })).slice(0, MOST)
  }
  return here
}

function firstOf(value: unknown, ways: Path[]): unknown[] {
  for (const path of ways) {
    const found = follow(value, path).filter((one) => !isEmpty(one) && !(Array.isArray(one) && !one.length))
    if (found.length) return found
  }
  return []
}

/** Everything that stands there. */
export function take(value: unknown, path: string): unknown[] {
  return (waysOf(path) ?? []).flatMap((ways) => firstOf(value, ways))
}

/** A list stands there, and nothing is in it. */
export const isEmptyList = (value: unknown, path: string): boolean => (waysOf(path) ?? []).flat().flatMap((way) => follow(value, way)).some((one) => Array.isArray(one) && !one.length)

const LANGUAGE = /^[a-z]{2,3}(?:-[a-z\d]{2,8})?$/i
/** A text by the languages it is there in: `{ "en": "A Quiet Road", "ja-ro": "Shizuka na Michi" }`. */
export const byLanguage = (value: unknown): Record<string, string> | null => {
  if (!isObject(value)) return null
  const all = Object.entries(value)
  return all.length > 0 && all.every(([name, text]) => LANGUAGE.test(name) && (typeof text === 'string' || text === null)) ? Object.fromEntries(all.filter((entry): entry is [string, string] => typeof entry[1] === 'string')) : null
}

/** The words of a value: a text, a number, or a text in several languages, in English where it is there. */
export function wordsOf(value: unknown): string {
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  const languages = byLanguage(value)
  return languages ? (languages.en?.trim() || Object.values(languages).map((text) => text.trim()).find(Boolean)) ?? '' : ''
}

export const wordsAt = (value: unknown, path: string): string[] => take(value, path).flatMap(entries).map(wordsOf).filter(Boolean)
