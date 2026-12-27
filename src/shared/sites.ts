/**
 * The sites a person has added. All of them are read in the same way; a recipe
 * says what is different about one: how it was learned when the site was
 * checked, or as a list of sites has it.
 */
import type { WorkKind } from './kinds'
import type { SourceId, SourceInfo } from './sources'

export type PagePurpose = 'list' | 'search' | 'work' | 'chapter'

/** A list of works on a site. */
export interface SiteList {
  /** Its address, with {n} for the page number where it has several. */
  at: string
  /** The words over it, on a page with other works. In data it is the name the list has there (data-path.ts). */
  under?: string
  /** It has another order, but every work on it says how often it was read: all of its pages are put in that order. */
  byViews?: true
  /** It names chapters, and of their works only the number. Everything else about these is asked for here, all of them at once: "/works?ids[]={ids}". */
  works?: string
  /** It names works, and of the newest chapter of each only the number. Those are asked for here. */
  chapters?: string
  /** It has other works than the catalog, or another order: behind it the catalog begins at its start. */
  apart?: true
}

/** The chapters of a work, where its page has none of them or only the newest. */
export interface SiteChapters {
  /** Their address (addresses.ts), with {n} where the list has several pages: "{url}/ajax/chapters/?t={n}". Without it they are on the page of the work. */
  at?: string
  /** What is sent along, where the site wants them asked for with POST: "action=chapters&work={@data-id}", or nothing. */
  send?: string
  /** Asked where the first address has none, without anything sent along. */
  else?: string
  /** The address of a chapter, where its list has no lasting one: "/?p={@data-chapter-id}", "{url}/{@number}". */
  chapter?: string
}

/** What a site knows of the volumes of its works. The library asks for it by the name of a work (main/volume-lookup.ts). */
export interface SiteVolumes {
  /** Which chapters are in which volume: "/works/{2}/volumes". */
  at?: string
  /** Asked as well: the answer that says more counts. */
  also?: string
  /** Its covers of the volumes, with {n} where the list has several pages. */
  covers?: string
  /** Where such a cover lies, {@file} being what the list names, and a smaller copy of it. Without it the list has the address itself. */
  cover?: string
  small?: string
  /** What that list calls the number of a volume, the language of its cover and the file, where that is not usual (data-path.ts). */
  volume?: string
  language?: string
  file?: string
}

/** What is looked for in the data of a site. data-names.ts has the names that are usual for each. */
export const DATA_NAMES = [
  'title', 'names', 'slug', 'id', 'aniList', 'url', 'cover', 'story', 'genres', 'tags', 'state', 'kind', 'author', 'artist', 'adult', 'rating', 'languages', 'year', 'last', 'anew', 'latest',
  'number', 'name', 'volume', 'at', 'language', 'team', 'locked', 'elsewhere', 'work', 'images', 'text'
] as const
export type DataName = (typeof DATA_NAMES)[number]

export interface SiteRecipe {
  /** Kinds of page that stay empty until the site's own scripts run: these are read in the hidden browser. */
  render: PagePurpose[]
  /** Family of the work addresses, e.g. "manga/*" or "series/#/*". */
  works: string
  /** Catalog address with {n} for the page number; null = only the start page lists works. */
  list: string | null
  /** Search address with {q}; null = the site has no search that works. */
  search: string | null
  /** Another one for a single work, the likeliest first, where the search has another order. */
  find?: string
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
  /** Where that stands inside the name (".small."), this in its place is the cover that is shown (".cover."). */
  full?: string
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
  /** It has comics and novels side by side, and each work says which it is. */
  alsoNovels?: true
  /** Its novels alone, on a site with both. */
  novelList?: string
  /** The works of the newest list once more, with what that one does not say (kind, genres). Asked for when there is one among them of which nothing is known. */
  about?: string
  chapters?: SiteChapters
  /** Where the pages or the text of a chapter are, when they are not on its own page: "{url}/images". */
  pages?: string
  /** Where the data of a work is, on a site that answers with data: its own page is not read then. */
  work?: string
  /** What the site calls things in its data, where that is not usual (data-path.ts): `{ "title": "arabic|english" }`. */
  data?: Partial<Record<DataName, string>>
  /** The address of a page, where the data only names the files: "{@server}/{@chapter.folder}/{@file}". */
  pageAt?: string
  /** Its search takes signs for orders, so only words are sent, or it knows its works by Latin letters alone, and answers every other word with something else. */
  searchWords?: 'plain' | 'latin'
  /** It wants programs to say who they are. */
  openly?: true
  /** Its pictures come from another server from time to time. From here on their addresses stay the same: "/scans/". */
  steady?: string
  /** A word of its own that it writes behind the names of works. Several stand with a "|" between them. */
  nameMark?: string
  /** The signs in the name of a work stand in its address as they are, where other sites write "%3A" for ":". */
  rawNames?: true
  /** It knows its works by their names in every language, and says them all. */
  everyName?: true
  /** It tells manga from manhwa and manhua. Many sites write "manga" on everything, so elsewhere that word proves nothing. */
  sureKinds?: true
  volumes?: SiteVolumes
}

export interface SiteDefinition {
  id: SourceId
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
  | 'certificate'
  | 'human-check'
  | 'refused'
  | 'explicit-site'
  | 'no-works'
  | 'no-chapters'
  | 'no-pages'

export interface SampleWork {
  title: string
  cover: string
  latestChapter: string | null
}

/** What the check found out about a site. */
export interface SiteCheck {
  ok: boolean
  problem?: SiteProblem
  site?: SiteDefinition
  /** A few works of its list, to recognise it by. */
  works: SampleWork[]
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
  /** One that was just added, and that the library had works of already: the addresses from where they go along. */
  former?: string[]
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
  /** The ones that were removed, the last one first. */
  removedSites(): Promise<SiteInfo[]>
  restoreSite(id: string): Promise<void>
  onSitesChanged(listener: () => void): () => void
}
