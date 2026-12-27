/** The short sentences of the page of a work: why its site gives nothing, what is saved here, and what another site has. Pure, no React. */
import { apart } from '../../../shared/apart'
import { languageName } from '../../../shared/languages'
import { inSentence, nextUpWords, type NextUp } from '../../../shared/next-up'
import type { Chapter } from '../../../shared/types'
import { LANGUAGE_NAME } from '../sites/names'
import { hasNumber, type LineChapter, type Standing } from './chapter-line'
import { inOrder, type KnownPlace } from './places'

export const spokenLanguage = (language: string): string => (language === 'multi' ? LANGUAGE_NAME.multi : languageName(language))

/** Why there is no answer. `code` null = the site was asked and has not said anything yet, 'away' = this PC has no connection. */
export function silentWords(site: string, code: string | null, message: string): string {
  switch (code) {
    case null: return `${site} has not answered yet.`
    case 'away': return 'No connection. This page loads by itself once you are back online.'
    case 'offline': case 'timeout': case 'server': return `${site} does not answer right now.`
    case 'down': return `${site} is down or being repaired.`
    case 'certificate': return 'This site cannot prove that it is the real one (its certificate is not valid), so the app does not open it.'
    case 'rate-limited': return `${site} asked us to wait a few minutes.`
    case 'not-found': return `${site} has no page for this series any more.`
    case 'closed': return `${site} has closed.`
    case 'refused': return `${site} does not allow Manga Shelf.`
    case 'human-check': return `${site} asks visitors to prove they are human, so Manga Shelf cannot read it.`
    case 'moved': return `${site} has another address now.`
    case 'no-site': return `${site} is not one of your sites.`
    case 'other-page': return `Another page is at the address of ${site} now.`
    default: return message
  }
}

/** "Chapters 281 to 286 are on this PC.", "4 chapters are on this PC." */
export function hereWords(line: readonly LineChapter[], isHere: (url: string) => boolean): string | null {
  const own = line.filter(({ chapter }) => chapter !== null), here = own.filter(({ chapter }) => isHere(chapter!.url))
  if (!here.length) return null
  if (here.length === 1) return `Chapter ${here[0].name} is on this PC.`
  const from = own.indexOf(here[0]), whole = own.slice(from, from + here.length).every((entry, i) => entry === here[i])
  return whole ? `Chapters ${here[0].name} to ${here.at(-1)!.name} are on this PC.` : `${here.length} chapters are on this PC.`
}

/** The words of the white button. The number says it here: what a site calls the chapter stands in the list. */
export function goOnWords(next: NextUp, entry: LineChapter | null): string {
  if (!entry || !/^\d/.test(entry.name)) return nextUpWords(next)
  return `${next.step === 'resume' ? 'Resume' : 'Read'} chapter ${entry.name}${next.step === 'done' ? ' again' : ''}`
}

/** The words at the red line of the list. `there`: the chapter somebody is at on the site they read it on, `site`. */
export function placeWords(line: readonly LineChapter[], standing: Standing | null, there: { at: Chapter; site: string } | null): string {
  if (there) return `You read it on ${there.site}, up to ${Number.isFinite(there.at.number) ? `chapter ${there.at.number}` : apart(inSentence(there.at.label))}`
  const entry = standing?.place && line[standing.place.index]
  if (!entry) return 'You are here'
  const name = /^\d/.test(entry.name) || !entry.chapter ? entry.name : apart(entry.chapter.title.trim())
  return `You are at ${name}${standing.inside ? `, ${standing.inside.replace(/^Page/, 'page')}` : ''}`
}

/** "Northwind and Poplar", "Northwind, Poplar and 2 others" */
export function namesOfSites(names: readonly string[]): string {
  const shown = names.length > 3 ? [...names.slice(0, 2), `${names.length - 2} others`] : names
  return shown.length < 2 ? shown[0] ?? '' : `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}`
}

export interface MissingNote { title: string; small: string }
interface NoteFacts {
  line: readonly LineChapter[]
  /** What the site of the page is called, and the language there. */
  site: string
  language: string
  /** The other sites. */
  others: readonly KnownPlace[]
  nameOf(place: KnownPlace): string
}
/** Who has less than this much of what is missing is no help. */
const MOST_OF_IT = 0.8

/** About the longest stretch that is missing here: which one it is, and who has it. Null when nobody does. `part`: how much of the line it takes. */
export function missingNote({ line, site, language, others, nameOf }: NoteFacts): (MissingNote & { part: number }) | null {
  let best: { from: number; to: number } | null = null
  for (let from = 0; from < line.length; from++) {
    if (line[from].here) continue
    let to = from
    while (to < line.length && !line[to].here) to++
    if (!best || to - from > best.to - best.from) best = { from, to }
    from = to
  }
  if (!best) return null
  const { from, to } = best, numbers = line.slice(from, to).flatMap(({ number }) => number ?? [])
  const able = others.filter(({ has }) => has && numbers.filter((number) => hasNumber(has, number)).length >= numbers.length * MOST_OF_IT)
  if (!able.length) return null
  // One language is enough: the one of the page, or else the one most of them have.
  const count = (one: string): number => able.filter((place) => place.language === one).length
  const spokenThere = able.some((place) => place.language === language) ? language : [...able].sort((a, b) => count(b.language) - count(a.language))[0].language
  const names = namesOfSites(inOrder(able.filter((place) => place.language === spokenThere), { language: spokenThere, next: numbers[0] ?? null }).map(nameOf)), isOther = spokenThere !== language && spokenThere !== 'multi'
  const [first, last] = [line[from].name, line[to - 1].name], which = first === last ? `Chapter ${first} is` : `Chapters ${first} to ${last} are`
  const words = to === line.length && from > 0
    ? { title: isOther ? `After ${line[from - 1].name} it continues in ${spokenLanguage(spokenThere)}` : `After ${line[from - 1].name} it continues elsewhere`, small: names }
    : { title: `${which} not on ${site}`, small: `${isOther ? `In ${spokenLanguage(spokenThere)} they are` : 'They are'} on ${names}` }
  return { ...words, part: (to - from) / line.length }
}

/** Who has the chapters that are missing here, the best of them first; who has only a few of them is named when nobody has more. */
export function placesWith(others: readonly KnownPlace[], numbers: readonly number[], wish: { language: string; next: number | null }): KnownPlace[] {
  if (!numbers.length) return []
  const some = others.flatMap((place) => { const count = place.has ? numbers.filter((number) => hasNumber(place.has!, number)).length : 0; return count ? [{ place, count }] : [] })
  const most = some.filter(({ count }) => count >= numbers.length * MOST_OF_IT)
  return inOrder((most.length ? most : some).map(({ place }) => place), { ...wish, next: numbers[0] })
}
