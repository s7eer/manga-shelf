/** The short sentences about lists of sites. Pure, no React. */
import { apart } from '../../../shared/apart'
import type { KeptSiteList, ListedRow, ListProblem, TakingState } from '../../../shared/list-look'
import type { OfferFrom } from './list-offers'
import { LANGUAGE_NAME, shortName } from './names'

const PROBLEMS: Record<ListProblem, string> = {
  other: 'There is no site list in that file.',
  damaged: 'That site list is incomplete or has an error.',
  newer: 'That site list was made for a newer version of Manga Shelf. Update Manga Shelf in Settings › Updates first.',
  page: 'That link opens a web page, not a site list. If the page shows a file, copy the link for “Raw” or “Download”.',
  missing: 'Nothing is at that address. Check it, or ask the person who shared it.',
  silent: 'Nobody answered at that address. Check it, or try again later.',
  large: 'That site list is too large.',
  file: 'That file could not be opened. Check that its drive is connected.'
}
export const listProblem = (problem: ListProblem, line?: number): string => (problem === 'damaged' && line ? `That site list is incomplete or has an error: check line ${line}.` : PROBLEMS[problem])

/** The way back to sites that works of the library come from, and that are not here. */
export const missingSiteWords = (count: number): string => (count === 1 ? 'The site of your series…' : `The ${count} sites of your series…`)
/** The way back to sites that somebody removed: one comes back at once, several stand in the dialog. */
export const removedSiteWords = (names: readonly string[]): string => (names.length === 1 ? `Bring back ${apart(shortName(names[0]))}` : 'Sites you removed…')

/** What became of a site, in the row it stands in. */
const STATES: Record<Exclude<TakingState, 'running'>, string> = {
  taken: 'Added',
  'bad-address': 'Not a public web address',
  'already-added': 'Already yours',
  unreachable: 'Did not answer',
  certificate: 'Certificate not valid',
  'human-check': 'Asks for proof that you are human',
  refused: 'Does not allow apps',
  'explicit-site': 'Mostly adult series',
  'no-works': 'No series were found',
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
  if (row.state !== 'new') return row.state === 'here' ? 'Already yours' : otherwise(row)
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
  return words || (silent ? 'No site list there now' : '')
}

/** A site gives nothing, and a list that is kept has an answer. */
export function offerWords({ list, other, to }: OfferFrom): string {
  const name = `“${apart(list.name)}”`
  return other === 'address' ? `${name} lists it at ${to}.` : other === 'reading' ? `${name} says it is read another way.` : `${name} says that it has closed.`
}
