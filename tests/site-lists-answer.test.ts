/** The window takes the outcomes of a list of sites from the answer, though the last words about them come late. */
import { afterEach, expect, it, vi } from 'vitest'
import type { ListAnswer, ListLook, TakenSites, TakingState } from '../src/shared/list-look'

const MODULE = '../src/renderer/src/state/site-lists'

interface WindowApi {
  openList(address: string): Promise<unknown>
  choose(ids: readonly string[], on: boolean): void
  takeChosen(): Promise<void>
  whenTaken(tell: (taken: TakenSites, how: { rows: ListLook['rows']; states: Record<string, TakingState> }, isWatched: boolean) => void): () => void
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

it('has every outcome of the answer even when the last words of it come late', async () => {
  vi.resetModules()
  let listener: (id: string, state: TakingState, at?: string) => void = () => {}
  let resolveTake!: (value: TakenSites) => void
  const look: ListLook = {
    turn: 1, name: 'List', place: 'lists.example', made: '', skipped: [],
    rows: [{ id: 'a', name: 'A', host: 'a.example', state: 'new' }, { id: 'b', name: 'B', host: 'b.example', state: 'new' }]
  }
  vi.stubGlobal('window', { mangaShelf: {
    openSiteList: async () => ({ ok: true, look }) as ListAnswer,
    onListedSite: (fn: (id: string, state: TakingState, at?: string) => void) => { listener = fn; return () => {} },
    takeListedSites: () => new Promise<TakenSites>((done) => { resolveTake = done }),
    keptSiteLists: async () => [], onKeptSiteLists: () => () => {}, onSitesChanged: () => () => {}
  } })
  const { openList, choose, takeChosen, whenTaken } = await import(MODULE) as WindowApi
  let got: Record<string, TakingState> | null = null
  whenTaken((_taken, how) => { got = how.states })
  await openList('lists.example/sites.json')
  choose(['a', 'b'], true)
  const taking = takeChosen()
  resolveTake({ taken: ['a', 'b'], moves: [], states: { a: 'taken', b: 'taken' } })
  await taking
  // The words that were sent before the answer come after it.
  listener('a', 'taken')
  listener('b', 'taken')
  expect(got).toMatchObject({ a: 'taken', b: 'taken' })
})
