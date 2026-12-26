/**
 * Sites the reader adds, and the ready-made ones that ship with the app. Every
 * one of them is read by the same connector; a recipe holds what was learned
 * about the site when it was checked.
 */
import type { WorkKind } from './kinds'
import type { SiteMove } from './site-moves'
import type { SourceInfo } from './sources'

export type PagePurpose = 'list' | 'search' | 'work' | 'chapter'

/** A list of works on a site. */
export interface SiteList {
  /** Its address, with {n} for the page number where it has several. */
  at: string
  /** The words over it, on a page with other works. */
  under?: string
  /** It has another order, but every work on it says how often it was read: all of its pages are put in that order. */
  byViews?: true
}

export interface SiteRecipe {
  /** Kinds of page that stay empty until the site's own scripts run: these are read in the hidden browser. */
  render: PagePurpose[]
  /** Family of the work addresses, e.g. "manga/*" or "series/#/*". */
  works: string
  /** Catalog address with {n} for the page number; null = only the start page lists works. */
  list: string | null
  /** Search address with {q}; null = the site has no search that works. */
  search: string | null
  /** One page that lists the whole catalog, or the site's own map (.xml); searched by title when `search` is null. */
  index?: string
  /** Path of the page that lists works when there is no `list`, or of the start page, where that is not "/" ("/ar", "/latest"). */
  home?: string
  /** The words over the newest works on the start page, for a site whose catalog has another order. They come first, the catalog after them. */
  newest?: string
  /** The newest works once more, with more about each of them (genres, other names, times). `list` or `home` are read where this shows nothing, and from its second page on where it has only one. */
  more?: SiteList
  /** What is read most there. */
  popular?: SiteList
  /** What a work is where its site does not say it: everything there is of one kind, or only the word "manga" is left out of what is read. */
  kind?: WorkKind
  /** How the clock of the site stands, where its lists name moments without a zone: "-04:00". */
  zone?: string
  /** What the file name of a tiny cover begins with; without it, it is the cover itself. */
  tiny?: string
  /** Where covers lie, for an `index` without pictures; {slug} is the end of a work's address. */
  coverAt?: string
  /** Its list goes by name or by chance and prints no times: a work on it is no news. */
  dated?: false
  /** First {n} (some sites count from 0). Absent = 1. */
  firstPage?: number
  /** Its chapters are text. */
  novels?: true
  /** It has novels beside its comics, which are not read there: they are left out of its lists. */
  comicsOnly?: true
}

export interface SiteDefinition {
  /** custom:<host at the time it was added>; never changes, even when the site moves. */
  id: `custom:${string}`
  name: string
  baseUrl: string
  language: SourceInfo['language']
  recipe: SiteRecipe
}

export type SiteStep = 'open' | 'works' | 'search' | 'chapters' | 'pages'
export type SiteStepState = 'running' | 'ok' | 'missing' | 'failed'

export type SiteProblem =
  | 'bad-address'
  | 'already-added'
  | 'unreachable'
  | 'human-check'
  | 'refused'
  | 'explicit-site'
  | 'no-works'
  | 'no-chapters'
  | 'no-pages'

/** What the check found out about a site. */
export interface SiteCheck {
  ok: boolean
  problem?: SiteProblem
  site?: SiteDefinition
  /** Covers from its catalog, to recognise it. */
  covers: string[]
  /** Median width of the sample chapter's page images, in pixels. */
  pageWidth?: number
  samplePages?: number
  /** A site of novels: the sample chapter is text. */
  novels?: boolean
  /** The sample work's chapter list has real gaps: the site may show only part of it. */
  gaps?: boolean
  /** Its first chapters open and later ones do not: it keeps them for its own app, or lost them. */
  partly?: boolean
}

/** A site as the window sees it. */
export interface SiteInfo {
  id: string
  name: string
  baseUrl: string
  language: SourceInfo['language']
}

/** Adding and managing sites (merged into MangaShelfApi). */
export interface SiteApi {
  /** Works out how to read the site at this address; steps arrive through onSiteCheckStep. `moving`: the site that is to have it. */
  checkSite(address: string, moving?: string): Promise<SiteCheck>
  onSiteCheckStep(listener: (step: SiteStep, state: SiteStepState) => void): () => void
  /** Adds the site from the last successful check. */
  addSite(name: string): Promise<SiteInfo>
  /** Points a site at the address from the last successful check. */
  moveSite(id: string): Promise<SiteInfo>
  renameSite(id: string, name: string): Promise<void>
  removeSite(id: string): Promise<void>
  /** Ready-made sites that were removed. */
  hiddenSites(): Promise<SiteInfo[]>
  restoreSite(id: string): Promise<void>
  onSitesChanged(listener: () => void): () => void
  /** Another list of sites came (site-list.ts). It counts once it is taken. */
  onSiteList(listener: () => void): () => void
  /** The sites are where the last list says from now on. Answers with the ones that are somewhere else, or read in another way, because of it. */
  takeSiteList(): Promise<SiteMove[]>
}
