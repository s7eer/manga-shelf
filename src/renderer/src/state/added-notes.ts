/**
 * What is said about works that came into the library, and about what was found of them online. Two works speak for
 * themselves. A folder with forty brought a notice for each, over a minute long, over the page somebody was reading:
 * more than two are told of once when they are there, and once when all of them were looked up. "Undo" beside "Added"
 * takes the work itself back.
 */
import { apart } from '../../../shared/apart'
import { isNoAnswer } from '../../../shared/online'
import type { NoticeAction } from '../components/notice-action'

export interface Added {
  id: string
  title: string
  /** Its covers and information are looked up next. */
  lookup: boolean
}

/** Of an OnlinePipelineResult, what is said about it. */
export interface Found {
  applied: boolean
  covers: number
  volumeMap: readonly number[] | null
  anilist: boolean
  anilistLowConfidence: boolean
  undo: (() => void) | null
  reviewCode: string | null
  /** Why AniList could not be asked. */
  silent: string | null
}

/** Was there anybody who could say something about this work? A site that asks for a pause is not pressed for the next one. */
export const isAnswered = ({ silent, reviewCode }: Found): boolean => !silent && reviewCode !== 'rate-limited'
/** Nobody at all answers, AniList is out of order, or ComicVine asked us to slow down: it would be the same for the next work. */
export const isNobodyThere = ({ applied, covers, anilist, silent, reviewCode }: Found): boolean =>
  // The volumes alone can be the ones the app knows itself.
  (reviewCode === 'rate-limited' && !applied) || (!!silent && !covers && !anilist && (silent === 'server' || isNoAnswer(reviewCode)))

export interface LookedUp {
  id: string
  title: string
  result: Found
}

export interface Note {
  text: string
  actions: NoticeAction[]
}

/** What the notices can lead to. */
export interface Leads {
  open(id: string): void
  review(id: string): void
  chooseEntry(id: string): void
  /** Out of the library again. */
  remove(ids: string[]): void
}

/** So many speak for themselves. */
export const FEW = 2
const count = (number: number, word: string): string => `${number} ${word}${number === 1 ? '' : 's'}`

/** Why nobody can be asked now: there is no connection, or nobody answers. */
export type Silence = 'offline' | 'no answer'
const WHEN: Record<Silence, string> = { offline: 'when there is a connection', 'no answer': 'later, for nobody answers at the moment' }

/** Works that came in a row. One that is looked up says so when that is done. */
export function notesOfAdded(added: readonly Added[], { open, remove }: Leads, silence: Silence | null = null): Note[] {
  if (added.length <= FEW) {
    return added.filter(({ lookup }) => !lookup).map(({ id, title }) => ({ text: `Added: ${apart(title)}`, actions: [{ label: 'Undo', run: () => remove([id]) }, { label: 'Open', run: () => open(id) }] }))
  }
  return [{
    text: `${added.length} works are in your library.${added.some(({ lookup }) => lookup) ? ` Covers and information ${silence ? `come ${WHEN[silence]}` : 'follow'}.` : ''}`,
    actions: [{ label: 'Undo', run: () => remove(added.map(({ id }) => id)) }]
  }]
}

/** Works nobody could be asked about: they are looked up later, by themselves. */
export function notesOfWaiting(works: readonly Omit<Added, 'lookup'>[], silence: Silence, { open, remove }: Leads): Note[] {
  const later = WHEN[silence]
  if (works.length > FEW) return [{ text: `The covers and information of ${works.length} works come ${later}.`, actions: [] }]
  return works.map(({ id, title }) => ({ text: `Added: ${apart(title)}. Its covers and information come ${later}.`, actions: [{ label: 'Undo', run: () => remove([id]) }, { label: 'Open', run: () => open(id) }] }))
}

/** Works that had waited, some of them since another day, and what was found of them now. */
export function notesOfLate(works: readonly LookedUp[], { open }: Leads): Note[] {
  const found = works.filter(({ result }) => result.applied)
  if (!found.length) return []
  const [{ id, title }] = found
  return [found.length === 1 ? { text: `The covers and information of ${apart(title)} are here now.`, actions: [{ label: 'Open', run: () => open(id) }] }
    : { text: `The covers and information of ${found.length} works are here now.`, actions: [] }]
}

const needsLook = ({ result }: LookedUp): boolean => !!result.reviewCode || result.anilistLowConfidence

/** What was found of one work. */
function noteOfOne({ id, title, result }: LookedUp, { review, chooseEntry, remove }: Leads): Note {
  const added = `Added ${apart(title)}`
  const parts = [
    result.covers ? count(result.covers, 'cover') : '', result.volumeMap ? count(result.volumeMap.length, 'volume') : '', result.anilist ? 'AniList info' : ''
  ].filter(Boolean)
  const actions: NoticeAction[] = [{ label: 'Undo', run: () => remove([id]) }]
  // The work was meant, and what was found is of another one.
  if (result.undo) actions.push({ label: 'Without online info', run: result.undo })
  if (result.anilistLowConfidence) actions.push({ label: 'Choose AniList entry', run: () => chooseEntry(id) })
  if (result.reviewCode) actions.push({ label: 'Review', run: () => review(id) })
  if (!result.applied) return { text: `${added} · Review online info`, actions }
  return { text: `${added}${parts.length ? ` · ${parts.join(', ')}` : ''}${result.reviewCode ? ' · Review online info' : ''}`, actions }
}

/** What was found of works that were looked up in a row. */
export function notesOfLookedUp(works: readonly LookedUp[], leads: Leads): Note[] {
  if (works.length <= FEW) return works.map((work) => noteOfOne(work, leads))
  const found = works.filter(({ result }) => result.applied).length
  const open = works.filter(needsLook)
  const names = open.slice(0, 3).map(({ title }) => apart(title)).join(', ')
  const more = open.length > 3 ? ` and ${open.length - 3} more` : ''
  const look = open.length ? ` ${open.length} ${open.length === 1 ? 'needs' : 'need'} a look: ${names}${more}.` : ''
  const [first] = open
  return [{
    text: `${found ? 'Covers' : 'No covers'} or information found for ${!found ? works.length : found === works.length ? `all ${found}` : `${found} of ${works.length}`} works.${look}`,
    actions: first ? [first.result.anilistLowConfidence ? { label: 'Choose AniList entry', run: () => leads.chooseEntry(first.id) } : { label: 'Review', run: () => leads.review(first.id) }] : []
  }]
}
