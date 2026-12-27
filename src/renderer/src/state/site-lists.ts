/**
 * Lists of sites in the window: the ones that are kept, and the one that lies open. Looking at the sites that were chosen in it takes
 * a minute or more, and goes on when the dialog is closed: whoever opens the dialog again finds how far it is, or what came of it.
 */
import { useSyncExternalStore } from 'react'
import { presentError } from '../../../shared/errors'
import type { KeptSiteList, ListLook, ListProblem, TakenSites, TakingState } from '../../../shared/list-look'
import { offersIn, type OfferFrom } from '../sites/list-offers'
import { isWell } from '../sites/list-words'
import { firstReading } from './first-reading'
import { hasBackend } from './library'

/* ---------- the list that lies open ---------- */

export interface OpenList {
  look: ListLook
  chosen: ReadonlySet<string>
  /** How it goes with each of them, once it has begun. */
  states: Readonly<Record<string, TakingState>>
  /** Where a site was found, when the address in the list leads on to another one. */
  places: Readonly<Record<string, string>>
  phase: 'choosing' | 'taking' | 'done'
  taken: readonly string[]
  /** What cannot be written down, or anything else that ended it. */
  error: string
}

let open: OpenList | null = null
const listeners = new Set<() => void>()
const listen = (listener: () => void): (() => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
function change(next: OpenList | null): void {
  open = next
  for (const listener of listeners) listener()
}
const set = (part: Partial<OpenList>): void => { if (open) change({ ...open, ...part }) }

export const useOpenList = (): OpenList | null => useSyncExternalStore(listen, () => open)
export const closeList = (): void => { if (open?.phase !== 'taking') change(null) }

/** Counts what was asked for: whoever closed the dialog meanwhile, or asked for something else, has changed their mind. */
let turn = 0
export const forgetOpening = (): void => { turn++ }

/** Lays a list open: the one at this address, or in a file that the person chooses. `chosen`: sites that are meant already. Answers with what is wrong with it, or `site` when none lies there. */
export async function openList(address?: string, chosen: readonly string[] = []): Promise<{ problem: ListProblem; line?: number } | 'open' | 'site' | null> {
  // The sites of another one are still being looked at: that one is shown.
  if (open?.phase === 'taking') return 'open'
  const mine = ++turn
  const answer = await window.mangaShelf.openSiteList(address)
  if (mine !== turn) return null
  if (!answer) return address === undefined ? null : 'site'
  if (!answer.ok) return { problem: answer.problem, line: answer.line }
  lay(answer.look, chosen)
  return 'open'
}

const lay = (look: ListLook, chosen: readonly string[]): void =>
  change({ look, chosen: new Set(chosen.filter((id) => look.rows.some((row) => row.id === id && row.state !== 'here'))), states: {}, places: {}, phase: 'choosing', taken: [], error: '' })

/** Lays the sites open that works of the library come from and that are not here. All of them are meant, or the ones that are `chosen`. */
export async function openMissing(chosen?: readonly string[]): Promise<void> {
  if (open?.phase === 'taking') return
  turn++
  const answer = await window.mangaShelf.openMissingSites()
  if (answer.ok) lay(answer.look, chosen ?? answer.look.rows.map(({ id }) => id))
}

export function choose(ids: readonly string[], on: boolean): void {
  if (open?.phase !== 'choosing') return
  const chosen = new Set(open.chosen)
  for (const id of ids) if (on) chosen.add(id); else chosen.delete(id)
  set({ chosen })
}

/** Somebody looks at the list while its sites are taken over: then they need not be told how it ended. */
let watchers = 0
export function watchList(): () => void {
  watchers++
  return () => { watchers-- }
}

/** Told what was taken over once all of it is done: the app takes their works along, and says so where nobody was looking. */
type WhenTaken = (taken: TakenSites, how: { rows: ListLook['rows']; states: OpenList['states'] }, isWatched: boolean) => void
let onTaken: WhenTaken | null = null
export function whenTaken(tell: WhenTaken): () => void {
  onTaken = tell
  return () => { if (onTaken === tell) onTaken = null }
}

export async function takeChosen(): Promise<void> {
  if (open?.phase !== 'choosing' || !open.chosen.size) return
  const { look, chosen } = open
  set({ phase: 'taking', states: {}, places: {}, error: '' })
  const off = window.mangaShelf.onListedSite((id, state, at) => { if (open) set({ states: { ...open.states, [id]: state }, ...(at ? { places: { ...open.places, [id]: at } } : {}) }) })
  try {
    const taken = await window.mangaShelf.takeListedSites(look.turn, [...chosen])
    // What was stopped in the middle was not taken. Words sent before the answer may still be on their way.
    const all: Record<string, TakingState> = { ...(open?.states ?? {}), ...(taken.states ?? {}) }
    const states = Object.fromEntries(Object.entries(all).filter(([, state]) => state !== 'running'))
    const places: Record<string, string> = { ...(open?.places ?? {}), ...(taken.places ?? {}) }
    set({ phase: 'done', taken: taken.taken, states, places, error: taken.error ?? '' })
    onTaken?.(taken, { rows: look.rows, states }, watchers > 0)
    // Nobody was looking, and all is well: there is nothing to come back to.
    if (!watchers && open && isWell(open)) change(null)
  } catch (cause) {
    set({ phase: 'choosing', states: {}, error: presentError(cause).message })
  } finally {
    off()
  }
}

/* ---------- the lists that are kept ---------- */

let kept: readonly KeptSiteList[] = []
const keptListeners = new Set<() => void>()
let isFollowing = false
const keptReading = firstReading<readonly KeptSiteList[]>((lists) => {
  if (JSON.stringify(lists) === JSON.stringify(kept)) return
  kept = lists
  for (const listener of keptListeners) listener()
})

async function readKept(): Promise<void> {
  const answer = keptReading.asking()
  answer(await window.mangaShelf.keptSiteLists().catch(() => kept))
}

function listenToKept(listener: () => void): () => void {
  keptListeners.add(listener)
  if (!isFollowing && hasBackend()) {
    isFollowing = true
    window.mangaShelf.onKeptSiteLists(() => { keptReading.heard(kept); void readKept() })
    // Another site here can be what a list speaks of.
    window.mangaShelf.onSitesChanged(() => { keptReading.heard(kept); void readKept() })
    void readKept()
  }
  return () => { keptListeners.delete(listener) }
}

export const useKeptLists = (): readonly KeptSiteList[] => useSyncExternalStore(listenToKept, () => kept)

let lastOffers: { of: readonly KeptSiteList[]; offers: ReadonlyMap<string, OfferFrom> } = { of: kept, offers: new Map() }
/** The same object for as long as the lists say the same. */
export function useOffers(): ReadonlyMap<string, OfferFrom> {
  const lists = useKeptLists()
  if (lastOffers.of !== lists) lastOffers = { of: lists, offers: offersIn(lists) }
  return lastOffers.offers
}
