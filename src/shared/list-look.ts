/**
 * What the window sees of lists of sites (site-list.ts): each site of a list beside what is here already, what became of those
 * that were chosen, and the lists that are kept. The recipes stay in the main process: the window only says which sites.
 */
import type { SiteListProblem } from './site-list'
import type { SiteMove } from './site-moves'
import type { SiteProblem } from './sites'
import type { SourceInfo } from './sources'

/** What a list says otherwise of a site that is here: it is somewhere else, it is read in another way, or it has closed. */
export type OtherWord = 'address' | 'reading' | 'closed'

export interface ListedRow {
  id: string
  /** As it is called here, or else in the list. */
  name: string
  /** Where the list has it: "paper-moon.example". */
  host: string
  language?: SourceInfo['language']
  novels?: true
  /** `new`: not among the sites here. `here`: it is, and the list says nothing else of it. */
  state: 'new' | 'here' | OtherWord
  /** It is somewhere else, and read in another way as well. */
  also?: 'reading'
  /** Where it is by now; for a new one, where it was when it was added first. Only when that is another place. */
  from?: string
  /** On a list that is kept: it says so since somebody looked at it last. */
  fresh?: true
}

/** A list that lies open in front of somebody. Nothing of it was taken over. One without a place is no list: these are the sites that works of the library come from, and that are not here. */
export interface ListLook {
  /** Which look this is: what is chosen in it is told with it. */
  turn: number
  /** What the list calls itself, or empty. */
  name: string
  /** Where it lies: "lists.example/sites.json", or the name of the file. */
  place: string
  /** For one that can be kept. */
  address?: string
  made: string
  rows: ListedRow[]
  /** What does not count in it, and why. */
  skipped: string[]
  /** Its address gives nothing just now: this is what it said then (ms). */
  since?: number
}

/** `page`: a web page lies there. `missing`: nothing does. `silent`: nobody answers. `large`: more than a list can be. `file`: it cannot be opened. */
export type ListProblem = SiteListProblem | 'page' | 'missing' | 'silent' | 'large' | 'file'
export type ListAnswer = { ok: true; look: ListLook } | { ok: false; problem: ListProblem; line?: number }

/** One site of a list while it is looked at, and what came of it. */
export type TakingState = 'running' | 'taken' | SiteProblem

export interface TakenSites {
  /** The ones that were taken over, by their ids here. */
  taken: string[]
  /** Those of them whose works go along to another address. */
  moves: SiteMove[]
  /** Those of them that were here before, and are somewhere else now or read otherwise. */
  changed?: string[]
  /** The rest could not be written down: why. */
  error?: string
  /** What became of each site that was looked at, in the answer itself: words sent before it may arrive later. */
  states?: Record<string, TakingState>
  /** Where each site was found by now, when its address led on from there. */
  places?: Record<string, string>
}

/** What a kept list says otherwise of a site that is here. Nothing changes until somebody says so. */
export interface ListOffer {
  id: string
  /** The row of the list that says it. */
  row: string
  other: OtherWord
  /** Where the list has it, when that is somewhere else: "paper-moon.example". */
  to?: string
}

export interface KeptSiteList {
  address: string
  name: string
  place: string
  /** What nobody has looked at yet: sites that are new in it, and what it says otherwise of sites that are here. */
  fresh: number
  others: number
  offers: ListOffer[]
  /** Nothing usable came the last time. */
  silent?: true
}

/** A site of one's own, for a file. */
export interface SiteToSave {
  id: string
  name: string
  host: string
  language: SourceInfo['language']
  novels?: true
}

export interface SitesToSave {
  sites: SiteToSave[]
  /** Those that cannot go into a file, by name: they lie in the network at home. */
  left: string[]
}

/** Lists of sites (merged into MangaShelfApi). */
export interface SiteListApi {
  /** The list at this address, or in a file that the person chooses. Null when a site lies there, or when they changed their mind. */
  openSiteList(address?: string): Promise<ListAnswer | null>
  /** The sites that works of the library come from, and that are not here. */
  openMissingSites(): Promise<ListAnswer>
  /** Takes over the sites that were chosen in this look. Each is checked like an address that was typed. */
  takeListedSites(turn: number, ids: readonly string[]): Promise<TakenSites>
  /** No further ones. Those that were taken stay. */
  stopListedSites(): void
  /** `at`: where the site was found, when that is another place than the list says. */
  onListedSite(listener: (id: string, state: TakingState, at?: string) => void): () => void
  keptSiteLists(): Promise<KeptSiteList[]>
  /** Look at this address again from now on, or no more. */
  keepSiteList(address: string, on: boolean): Promise<void>
  /** Somebody has seen all that it says today. */
  sawSiteList(address: string): Promise<void>
  onKeptSiteLists(listener: () => void): () => void
  sitesToSave(): Promise<SitesToSave>
  /** Writes these sites into a file where the person wants it. The name of the file, or null when they changed their mind. */
  saveSites(ids: readonly string[]): Promise<string | null>
  /** Shows the file that was saved last in its folder. */
  showSavedSites(): void
}
