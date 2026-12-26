/** The short sentences about lists of sites. Pure, no React. */
import { apart } from '../../../shared/apart'
import type { KeptSiteList, ListedRow, ListProblem, TakingState } from '../../../shared/list-look'
import type { OfferFrom } from './list-offers'
import { LANGUAGE_NAME, shortName } from './names'

const PROBLEMS: Record<ListProblem, string> = {
  other: 'There is no list of sites in that file.',
  damaged: 'That list is cut off, or has a slip in it.',
  newer: 'That list was made for a newer version of Manga Shelf. Get the update first, in Settings, Updates.',
  page: 'A web page lies at that address, and no list. Where it shows a file, copy the address behind “Raw” or “Download”.',
  missing: 'Nothing lies at that address. Check it, or ask whoever gave it to you.',
  silent: 'Nobody answered at that address. Check it, or try again later.',
  large: 'That is too much for a list of sites.',
  file: 'That file could not be opened. Check that its drive is connected.'
}
export const listProblem = (problem: ListProblem, line?: number): string => (problem === 'damaged' && line ? `That list is cut off, or has a slip in it: look at line ${line}.` : PROBLEMS[problem])

/** The way back to sites that works of the library come from, and that are not here. */
export const missingSiteWords = (count: number): string => (count === 1 ? 'The site of your works…' : `The ${count} sites of your works…`)
/** The way back to sites that somebody removed: one comes back at once, several stand in the dialog. */
export const removedSiteWords = (names: readonly string[]): string => (names.length === 1 ? `Bring back ${apart(shortName(names[0]))}` : 'Sites you removed…')

/** What became of a site, in the row it stands in. */
const STATES: Record<Exclude<TakingState, 'running'>, string> = {
  taken: 'Added',
  'bad-address': 'Lies on no public site',
  'already-added': 'Yours already',
  unreachable: 'Did not answer',
  'human-check': 'Asks for proof that you are human',
  refused: 'Keeps programs out',
  'explicit-site': 'Mostly explicit works',
  'no-works': 'No works were found',
  'no-chapters': 'No chapters were found',
  'no-pages': 'Its chapters did not open'
}

export const groupOf = ({ state }: ListedRow): 'new' | 'other' | 'here' => (state === 'new' || state === 'here' ? state : 'other')

const OTHERWISE = { address: 'New address', reading: 'Read in another way', closed: 'Has closed' }
const otherwise = ({ state, also }: ListedRow): string => (state === 'new' || state === 'here' ? '' : `${OTHERWISE[state]}${also ? ', read in another way' : ''}`)
/** What stands at the end of a row. */
export function endWords(row: ListedRow, state: TakingState | undefined): string {
  if (state === 'running') return 'Looking'
  if (state === 'taken') return row.state === 'new' ? 'Added' : 'Changed'
  if (state) return STATES[state]
  if (row.state !== 'new') return row.state === 'here' ? 'Yours already' : otherwise(row)
  return [row.language && LANGUAGE_NAME[row.language], row.novels && 'novels'].filter(Boolean).join(', ').replace(/^n/, 'N')
}

/** "old-moon.example → paper-moon.example": where it is, and where it was. `at`: where it was found in the end. Nothing where its name says as much. */
export const placeWords = ({ name, host, from, state }: ListedRow, at?: string): string =>
  (at ? `${host} → ${at}` : !from ? (name === host ? '' : host) : state === 'new' ? `${host}, before ${from}` : `${from} → ${host}`)

const many = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`
/** The button under the list. */
export function actWords(chosen: readonly ListedRow[]): string {
  const added = chosen.filter((row) => groupOf(row) === 'new').length, changed = chosen.length - added
  if (!chosen.length) return 'Choose sites'
  return !changed ? `Add ${many(added, 'site')}` : !added ? `Change ${many(changed, 'site')}` : `Add ${added}, change ${changed}`
}

/** "3 sites are added, and 1 is not." */
export function doneWords(rows: readonly ListedRow[], states: Readonly<Record<string, TakingState>>): string {
  const ended = rows.filter(({ id }) => states[id] && states[id] !== 'running'), good = ended.filter(({ id }) => states[id] === 'taken')
  const added = good.filter((row) => groupOf(row) === 'new').length, changed = good.length - added, not = ended.length - good.length
  const is = (count: number, word: string): string[] => (count ? [`${many(count, 'site')} ${count === 1 ? 'is' : 'are'} ${word}`] : [])
  const said = [...is(added, 'added'), ...is(changed, 'changed')].join(', ')
  return !said ? 'Nothing was added.' : not ? `${said}, and ${not} ${not === 1 ? 'is' : 'are'} not.` : `${said}.`
}

/** All of them went as the list says, so there is nothing to read. */
export const isWell = ({ states, places, error }: { states: Readonly<Record<string, TakingState>>; places: Readonly<Record<string, string>>; error?: string }): boolean =>
  !error && Object.values(states).every((state) => state === 'taken') && !Object.keys(places).length

/** What waits in a kept list. */
export function newsWords({ fresh, others, silent }: Pick<KeptSiteList, 'fresh' | 'others' | 'silent'>): string {
  const words = [...(others ? [`${many(others, 'change')}`] : []), ...(fresh ? [`${fresh} new`] : [])].join(', ')
  return words || (silent ? 'No list there now' : '')
}

/** A site gives nothing, and a list that is kept has an answer. */
export function offerWords({ list, other, to }: OfferFrom): string {
  const name = `“${apart(list.name)}”`
  return other === 'address' ? `${name} has it at ${to}.` : other === 'reading' ? `${name} has another way to read it.` : `${name} says that it has closed.`
}
