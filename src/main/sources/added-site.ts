/**
 * How a site is read: its pages and its data, through its recipe. Images are asked for with the site as referer, because many image hosts
 * answer an empty picture without it.
 */
import type { NovelText } from '../../shared/novel'
import type { PagePurpose, SiteDefinition, SiteList } from '../../shared/sites'
import type { SourceChapter, SourceChapterPages, SourceInfo, SourceListing, SourceMangaDetails, SourceMangaSummary } from '../../shared/sources'
import { nameKey } from '../../shared/title-key'
import { LookupError } from '../lookup'
import { address, hasPages, ownForm, type Filling } from './addresses'
import { BaseConnector, pageSizes, type SourceConnectorOptions, type VolumeSite } from './base'
import { dataOf } from './data-answers'
import { pagesInData, textInData } from './data-chapters'
import { workInData } from './data-works'
import { byVolumes, newestFirst, newestOf, withSpecialsInPlace, withStraysInPlace } from './extras'
import { checkedPage, refusingHumanChecks } from './human-check'
import { isMadara, isMadaraList, MADARA_LIST, madaraMostRead, mostReadOn, pageAddress } from './list-pages'
import { LongLists } from './long-lists'
import { leadsTo } from './moved'
import { namesOfSite } from './novel-calls'
import { besidesNumber, novelName } from './novel-names'
import { lengthOf, textOnPage } from './novel-text'
import { named } from './other-names'
import { FULL_PAGE, furtherSearchPage, listGoesOn } from './search-pages'
import { allChapters, chaptersOnPage } from './site-chapters'
import { readText } from './site-text'
import { VolumesOfSite } from './site-volumes'
import { SiteWorks } from './site-works'
import { asksForProof, findDetails, isOtherChapter, leadsBack, missingChapters, readPages, saysLocked } from './structure'
import { vcomicsChapter, vcomicsFamous, vcomicsList, vcomicsPage, vcomicsWork } from './vcomics'

/** Loads a page in the hidden browser and returns the finished HTML. */
export type PageRenderer = (url: string, purpose: PagePurpose) => Promise<string>

export interface AddedSiteOptions extends SourceConnectorOptions {
  render?: PageRenderer
  /** Is this page open to programs? Asked while a site is added (closed-lists.ts). */
  mayAsk?: (url: string, purpose: PagePurpose) => Promise<boolean>
}

/** Works shown at a time where a site has all of them on one page. */
const AT_ONCE = 40
/** Fewer works than this on the first page of a site: it may have moved, and an old notice still links to one of them here. */
const FEW = 5
const WHOLE_MS = 10 * 60_000
/** The page with the whole catalog of a site without a search is asked for once a day, */
const CATALOG_MS = 24 * 60 * 60_000
/** and sooner when it does not have what is looked for: it may be new. */
const LOOK_AGAIN_MS = 60 * 60_000
/** What leaves out the works a site marks as adult. */
const NO_ADULT = /&adult=0/
/** A list that is read as a whole for this has no more pages than that. */
const MOST_VIEW_PAGES = 30
/** So many of the works that are read most are enough, from two pages at most. */
const FAMOUS = 20
/** After so many pages that are the first one again its list has ended. */
const MOST_SAME = 3
/** Addresses kept at most, before they are all forgotten. */
const MOST_KEPT = 2000
/** What a list says of its works beside the first one is waited for this long, and left alone this long when it was no help. */
const ABOUT_MS = 6000
const LEFT_ALONE_MS = 60 * 60_000
/** A chapter of a novel is longer than what sites write under the pages of a comic. */
const MIN_LETTERS = 1200
/** The name of this app, for a site that asks programs for theirs. */
const OWN_NAME = 'MangaShelf/1.3'
/** The cover of a volume as it was uploaded can be larger than any page. */
const MOST_COVER_BYTES = 30 * 1024 * 1024

export class AddedSiteConnector extends BaseConnector {
  readonly info: SourceInfo
  readonly imageHostSuffixes: string[]
  private readonly render?: PageRenderer
  private readonly works: SiteWorks
  private readonly lists: LongLists
  private readonly mayAsk: AddedSiteOptions['mayAsk']
  /** Chapters that were locked when their work was read last. */
  private readonly locked = new Set<string>()
  /** Where a search goes on, by page and words, as the page before said. */
  private readonly further = new Map<string, string>()
  /** What the first page of its list said by the way: the works on it, the ones read most where they stand on the same page, and where the list has them in that order. */
  private first: { works: string[]; famous: SourceMangaSummary[]; orders: string[] } | null = null
  /** The newest works, where their list has only one page. */
  private fresh: SourceMangaSummary[] = []
  /** So many further pages in a row were its first one again. */
  private same = 0
  /** All works of a site that has them on one page, while its further parts are looked at. */
  private whole: { at: number; items: SourceMangaSummary[] } | null = null
  /** The page with its whole catalog, for the search of a site that has no other. */
  private all: { at: number; items: SourceMangaSummary[] } | null = null
  /** The list that says more of its works was no help: until then nobody asks for it. */
  private aboutFrom = Number.NEGATIVE_INFINITY
  /** Names that a picture has whichever server it comes from (recipe.steady). */
  readonly pictureName?: (url: string) => string
  readonly library?: VolumeSite
  /** What one page says of a work, asked for once. There is no such page where the work and its chapters are answered in data, each at an address of its own. */
  readonly firstPage?: (url: string, signal?: AbortSignal) => Promise<SourceMangaDetails>

  constructor(readonly site: SiteDefinition, readonly options: AddedSiteOptions) {
    const base = site.baseUrl.replace(/\/+$/, '')
    const { recipe } = site
    super({
      ...options,
      ...(recipe.openly ? { userAgent: OWN_NAME } : {}),
      fetch: refusingHumanChecks((url, init) => {
        // A secure page never names itself to an insecure address; such a request would be refused.
        const referer = url.startsWith('https:') ? { Referer: `${base}/` } : undefined
        return options.fetch(url, { ...init, headers: { ...referer, ...init.headers } })
      })
    }, base)
    this.info = {
      id: site.id, name: site.name, baseUrl: base, language: site.language, hasSearch: recipe.search !== null || !!recipe.index,
      ...(recipe.novels ? { novels: true } : {}), ...(recipe.alsoNovels ? { alsoNovels: true as const } : {}), ...(recipe.dated === false ? { undated: true } : {}), ...(recipe.newest ? { newestApart: true as const } : {}),
      ...(recipe.everyName ? { everyName: true as const } : {}), ...(recipe.sureKinds ? { sureKinds: true as const } : {}), ...(recipe.volumes ? { volumes: true as const } : {})
    }
    this.imageHostSuffixes = [new URL(base).hostname.replace(/^www\./, '')]
    this.render = options.render
    this.works = new SiteWorks(site, () => this.base, this.now)
    this.lists = new LongLists(options.lists, this.now)
    const { steady } = recipe
    if (steady) this.pictureName = (url) => { const at = url.indexOf(steady); return at < 0 ? url : `${site.id} ${url.slice(at + 1).replace(/[?#].*$/, '')}` }
    this.mayAsk = options.mayAsk
    if (!(recipe.work && recipe.chapters?.at)) this.firstPage = (url, signal = new AbortController().signal) => this.details(url, signal)
    if (recipe.volumes || recipe.everyName) {
      this.library = new VolumesOfSite(this.info, recipe, {
        at: (text, filling) => this.at(text, filling), page: (url, purpose) => this.page(url, purpose), read: (answer, url) => this.works.read(answer, url), data: () => this.works.data,
        image: (url) => super.fetchImage(url, MOST_COVER_BYTES)
      })
    }
  }

  get canRender(): boolean {
    return !!this.render
  }

  /** One page's HTML, or an answer in data, from the site or from the hidden browser. A human check stops here. `once`: see `get`. */
  async page(url: string, purpose: PagePurpose, finished = this.site.recipe.render.includes(purpose), once?: number): Promise<string> {
    // Whatever a recipe names: a file on this computer is no page of a site.
    if (!/^https?:/i.test(url) || (this.mayAsk && !await this.mayAsk(this.here(url), purpose))) throw new LookupError('refused')
    return checkedPage(finished && this.render ? await this.render(this.here(url), purpose) : await this.get(url, once))
  }

  private async mayList(urls: string[]): Promise<void> {
    for (const url of urls) if (this.mayAsk && !await this.mayAsk(this.here(url), 'list')) throw new LookupError('refused')
  }

  /** A page without anything of this site: does its address lead to another one? */
  private refuseMoved(html: string, url: string): void {
    const place = leadsTo(html, url, this.site.recipe.works)
    if (place) throw new LookupError('moved', place)
  }

  private at(text: string, filling: Filling = {}): string {
    const found = address(ownForm(text, this.base), this.base, filling)
    if (!found) throw new LookupError('not-found')
    return found
  }

  /** Its newest works, out of the list that says most about them. `only`: its novels alone, on a site with both. */
  async browse(page: number, only?: 'novel'): Promise<SourceListing> {
    const { recipe } = this.site
    const wanted = Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1
    if (only && recipe.alsoNovels) return this.novels(wanted)
    const more = recipe.more ?? (isMadara(recipe) ? { at: MADARA_LIST } : null)
    return this.withFacts(wanted, more && !hasPages(more.at) ? await this.behindOnePage(wanted, more) : await this.newestWorks(wanted, more))
  }

  /** A list of the newest works that has one page: in parts, where they are many, and behind them the catalog. */
  private async behindOnePage(wanted: number, more: SiteList): Promise<SourceListing> {
    if (wanted === 1) {
      const came: { own?: SourceListing } = {}
      const listing = await this.fuller(1, async () => (came.own = await this.listed(more, 1)), () => this.catalog(1))
      this.fresh = listing === came.own ? listing.items : []
      if (!this.fresh.length) return listing
    }
    const { length } = this.fresh
    const parts = Math.max(1, Math.round(length / AT_ONCE)), size = Math.ceil(length / parts)
    if (length && wanted <= parts) return { items: this.fresh.slice((wanted - 1) * size, wanted * size), hasMore: length >= 6, page: wanted }
    return { ...await this.catalog(length ? wanted - parts + (more.apart ? 0 : 1) : wanted, 'behind'), page: wanted }
  }

  /** The look for new chapters goes by what is not on the list as well: nothing may be left out of it. It needs no more than the chapters and their times. */
  newest(): Promise<SourceListing> {
    const { more } = this.site.recipe
    const { works: _works, ...list } = more ?? { at: '' }
    return more ? this.newestWorks(1, { ...list, at: more.at.replace(NO_ADULT, '') }, !!more.works) : this.newestWorks(1, isMadara(this.site.recipe) ? { at: MADARA_LIST } : null)
  }

  /** The novels of a site that has comics as well: at an address of their own, or out of its list. */
  private async novels(page: number): Promise<SourceListing> {
    const { novelList } = this.site.recipe
    const listing = novelList ? await this.listed({ at: novelList }, page, false, false) : await this.catalog(page, page === 1 ? 'aside' : 'behind')
    return { ...listing, items: listing.items.filter(({ kind }) => kind === 'novel') }
  }

  /** What another list says of the same works, when there is one among them of which nothing is known. Without an answer they are listed all the same. */
  private async withFacts(page: number, listing: SourceListing): Promise<SourceListing> {
    const { about } = this.site.recipe
    if (!about || !this.works.hasUnknown(listing.items) || this.now() < this.aboutFrom) return listing
    const url = this.at(about, { page })
    const said = new Map(this.works.read(await this.page(url, 'list', undefined, ABOUT_MS).catch(() => ''), url).map((item) => [item.url, item]))
    if (!said.size) this.aboutFrom = this.now() + LEFT_ALONE_MS
    return { ...listing, items: listing.items.map((item) => { const { kind, genres, adult, names } = said.get(item.url) ?? {}; return { ...item, ...(kind ? { kind } : {}), ...(genres ? { genres } : {}), ...(adult ? { adult } : {}), ...(names ? { names } : {}) } }) }
  }

  private newestWorks(wanted: number, more: SiteList | null, onlyChapters = false): Promise<SourceListing> {
    if (!more) return this.catalog(wanted)
    return this.fuller(wanted, () => this.listed(more, wanted, onlyChapters), () => this.catalog(wanted))
  }

  /** `onlyChapters`: a list of chapters that names their works by a number is enough as it is. `isFirst`: it stands in front. */
  private async listed(list: SiteList, page: number, onlyChapters = false, isFirst = page === 1): Promise<SourceListing> {
    const { at } = list
    const url = this.at(pageAddress(at, page), { page })
    const html = await this.page(url, 'list', undefined, this.timeoutMs)
    if (at === MADARA_LIST && !isMadaraList(html)) return { items: [], hasMore: false, page }
    const items = await this.worksOf(html, url, onlyChapters ? { ...list, works: undefined } : list, onlyChapters)
    if (isFirst) this.noteFirst(html, url, items)
    const goesOn = this.works.goesOn(html, at, page, items.length) ?? (vcomicsPage(html) !== null ? items.length >= FEW : hasPages(at) ? listGoesOn(html, url, page, items.length) : items.length >= 6)
    return { items, hasMore: goesOn, page }
  }

  private async worksOf(html: string, url: string, { under, works, chapters }: SiteList, ofChapters = false): Promise<SourceMangaSummary[]> {
    if (dataOf(html) === undefined || !(works || chapters)) return this.works.read(html, url, { under, ofChapters })
    return this.works.joined(html, { under, works, chapters }, (at, ids) => this.page(this.at(at, { ids }), 'list', false))
  }

  private noteFirst(html: string, url: string, items: SourceMangaSummary[]): void {
    const { popular } = this.site.recipe
    const famous = popular?.under && this.at(popular.at) === url ? this.works.famous(html, url, popular.under) : []
    // A site built with VComics has them on its start page, whatever its list offers.
    this.first = { works: items.map((item) => item.url), famous, orders: popular || dataOf(html) !== undefined ? [] : vcomicsList(html, this.now()) ? [this.at('/')] : mostReadOn(html, url) }
  }

  /** The works that are read most: under the address that is known, or in that order of its list, if the list has one. */
  async mostRead(): Promise<SourceListing> {
    const { popular } = this.site.recipe
    if (popular?.byViews) return { items: await this.mostViewed(popular.at), hasMore: false, page: 1 }
    const found: SourceMangaSummary[] = [...(this.first?.famous ?? [])]
    /** A site that does not know the order answers with its usual list. */
    const isNewest = (works: SourceMangaSummary[]): boolean => works.slice(0, FEW).every((item, index) => item.url === this.first?.works[index])
    if (popular && !found.length) {
      for (let page = 1; page <= (hasPages(popular.at) ? 2 : 1) && found.length < FAMOUS; page++) {
        const url = this.at(pageAddress(popular.at, page), { page })
        const html = await this.page(url, 'list', undefined, this.timeoutMs).catch((error: unknown) => { if (found.length) return ''; throw error })
        const known = new Set(found.map((item) => item.url))
        const works = popular.chapters ? await this.worksOf(html, url, popular) : this.works.famous(html, url, popular.under)
        if (page === 1 && isNewest(works)) break
        found.push(...works.filter((item) => !known.has(item.url)))
      }
    } else if (!popular) {
      if (!this.first) await this.browse(1)
      for (const at of isMadara(this.site.recipe) ? madaraMostRead(this.site.recipe).map((path) => this.at(path)) : this.first?.orders ?? []) {
        const html = await this.page(at, 'list', undefined, this.timeoutMs).catch(() => '')
        const works = at === this.at('/') && !vcomicsFamous(html, this.now()) ? [] : this.works.famous(html, at)
        if (works.length < FEW || isNewest(works)) continue
        found.push(...works)
        break
      }
    }
    return { items: found, hasMore: false, page: 1 }
  }

  /** All pages of a list that says of every work how often it was read, the most read first. */
  private async mostViewed(list: string): Promise<SourceMangaSummary[]> {
    const works = new Map<string, { item: SourceMangaSummary; views?: number }>()
    for (let page = 1; page <= MOST_VIEW_PAGES; page++) {
      const url = this.at(pageAddress(list, page), { page })
      const html = await this.page(url, 'list').catch((error: unknown) => { if (works.size) return ''; throw error })
      const fresh = this.works.ranked(html, url).filter(({ item }) => !works.has(item.url))
      if (!fresh.length) break
      for (const work of fresh) works.set(work.item.url, work)
    }
    return [...works.values()].filter(({ views }) => views !== undefined).sort((a, b) => b.views! - a.views!).map(({ item }) => item)
  }

  /** The site's list as it always was. It stands in front, or behind the works that are there already, or is read for something else. */
  private async catalog(wanted: number, place: 'front' | 'behind' | 'aside' = wanted === 1 ? 'front' : 'behind'): Promise<SourceListing> {
    const { list, home = '/', newest, firstPage = 1 } = this.site.recipe
    if (list && !(newest && wanted === 1)) {
      const asked = wanted - (newest ? 2 : 1) + firstPage
      const url = this.at(list, { page: asked })
      const html = await this.page(url, 'list')
      const items = this.works.read(html, url)
      if (place === 'front' && items.length < FEW) this.refuseMoved(html, url)
      if (place === 'front') this.noteFirst(html, url, items)
      // Some sites answer every page with the first one. Others do so for a minute, out of the store of their server: the next page can be right again.
      const came = vcomicsPage(html)
      const isSame = place === 'behind' && items.length > 0 && (came === null ? items.every((item) => this.first?.works.includes(item.url)) : came === firstPage && came !== asked)
      this.same = isSame ? this.same + 1 : 0
      return isSame ? { items: [], hasMore: this.same < MOST_SAME, page: wanted } : { items, hasMore: this.works.goesOn(html, list, asked, items.length) ?? items.length >= 6, page: wanted }
    }
    const part = (all: SourceMangaSummary[]): SourceListing => ({ items: all.slice((wanted - 1) * AT_ONCE, wanted * AT_ONCE), hasMore: all.length > wanted * AT_ONCE, page: wanted })
    if (wanted > 1 && this.whole && this.now() - this.whole.at < WHOLE_MS) return part(this.whole.items)
    const html = await this.page(this.at(home), 'list')
    const all = this.works.read(newest ? html.slice(Math.max(0, html.lastIndexOf(newest))) : html, this.at(home))
    if (all.length < FEW) this.refuseMoved(html, this.at(home))
    this.noteFirst(html, this.at(home), all)
    // The catalog goes on where the newest end; without one the rest of this page does.
    if (list) return { items: all, hasMore: true, page: 1 }
    this.whole = { at: this.now(), items: all }
    return part(all)
  }

  async search(query: string, only?: 'novel', page = 1): Promise<SourceListing> {
    const { search, index, searchWords, alsoNovels } = this.site.recipe
    const none: SourceListing = { items: [], hasMore: false, page }
    const words = searchWords === 'plain' ? wordsAlone(query) : query.trim()
    if (!words || (!search && !index) || (searchWords === 'latin' && /(?!\p{Script=Latin})\p{L}/u.test(words))) return none
    const chosen = (listing: SourceListing): SourceListing => (only && alsoNovels ? { ...listing, items: listing.items.filter(({ kind }) => kind === 'novel') } : listing)
    if (!search) {
      let found = this.works.called(words, await this.catalogPage(index!, CATALOG_MS))
      if (!found.length && nameKey(words)) found = this.works.called(words, await this.catalogPage(index!, LOOK_AGAIN_MS))
      return chosen({ items: found.slice((page - 1) * AT_ONCE, page * AT_ONCE), hasMore: found.length > page * AT_ONCE, page })
    }
    return chosen(await (searchWords === 'plain' ? this.found(search, words, page) : this.byWording(words, page, (wording) => this.found(search, wording, page))))
  }

  /** One page of what the site's own search finds. Its further pages have an address in the recipe, or the page before names it. */
  private async found(search: string, words: string, page: number): Promise<SourceListing> {
    const isCounted = hasPages(search)
    const url = page > 1 && !isCounted ? this.further.get(`${page} ${words}`) : this.at(search, { words, page })
    if (!url) return { items: [], hasMore: false, page }
    const html = await this.page(url, 'search')
    const items = this.works.read(html, url)
    if (!items.length) this.refuseMoved(html, url)
    if (isCounted) return { items, hasMore: this.works.goesOn(html, search, page, items.length) ?? items.length >= FULL_PAGE, page }
    const next = furtherSearchPage(html, url, page + 1)
    if (this.further.size > MOST_KEPT) this.further.clear()
    if (next) this.further.set(`${page + 1} ${words}`, next)
    return { items, hasMore: !!next, page }
  }

  /** Every work of the site, out of one page or its map. `age`: how old it may be. */
  private async catalogPage(index: string, age: number): Promise<SourceMangaSummary[]> {
    if (this.all && this.now() - this.all.at < age) return this.all.items
    const url = this.at(index)
    const items = this.works.catalog(await this.page(url, 'list', false), url)
    if (items.length) this.all = { at: this.now(), items }
    return items
  }

  /** Some sites have thrown the large picture away: then its copy is all there is. One that is only busy is asked again, or the copy would be kept for good. */
  override async openImage(url: string, request: { signal: AbortSignal; headers?: Record<string, string> }): Promise<Response> {
    const answer = await super.openImage(url, request)
    const copy = this.works.copyOf(url)
    if (!copy || ![403, 404, 410].includes(answer.status)) return answer
    void answer.body?.cancel().catch(() => undefined)
    return super.openImage(copy, request)
  }

  override fetchImage(url: string): Promise<{ bytes: Uint8Array; contentType: string }> {
    const copy = this.works.copyOf(url)
    return super.fetchImage(url).catch((error) => {
      if (copy && error instanceof LookupError && (error.code === 'not-found' || error.code === 'refused')) return super.fetchImage(copy)
      throw error
    })
  }

  /** Where the page of a work is read: its own address, or the one that the recipe has for it. */
  workPlace(mangaUrl: string): string {
    const { work } = this.site.recipe
    return work ? this.at(work, { url: mangaUrl }) : mangaUrl
  }

  async details(mangaUrl: string, signal?: AbortSignal): Promise<SourceMangaDetails> {
    const { recipe } = this.site
    const place = this.workPlace(mangaUrl)
    const html = signal ? checkedPage(await this.singlePage(place, signal)) : await this.page(place, 'work')
    const data = dataOf(html)
    const said = data === undefined ? vcomicsWork(html, mangaUrl) : null
    const found = data === undefined ? said ?? findDetails(html, mangaUrl) : workInData(data, this.works.data, mangaUrl)
    if (!found?.title) throw new LookupError('not-found')
    const listed = (said && once(said.chapters)) ?? await (signal ? chaptersOnPage : allChapters)(html, mangaUrl, {
      recipe, home: this.base, data: this.works.data, lists: this.lists, together: (urls, send) => this.pagesTogether(urls, send), mayAsk: (urls) => this.mayList(urls), finished: this.render ? () => this.page(mangaUrl, 'work', true) : null
    })
    if (!listed.length && data === undefined) this.refuseMoved(html, mangaUrl)
    const about = this.works.kindOr(found.kind)
    const chapters = this.inOrder(listed, said ? listed : newestFirst(listed), about.kind === 'novel')
    // The first page alone does not always say it of a chapter that is locked.
    for (const chapter of chapters) if (chapter.locked) this.locked.add(chapter.url); else if (!signal) this.locked.delete(chapter.url)
    // The cover its list had says nothing about this page: with a headline alone it is somebody else's (isNoWork in service.ts).
    const isWork = chapters.length > 0 || !!found.author || found.genres.length > 0 || found.status !== 'unknown'
    const language = chapters.find((chapter) => chapter.language)?.language
    return {
      sourceId: this.info.id, url: mangaUrl, title: this.works.plainName(found.title), thumbnail: this.works.fullCover(found.cover) ?? (isWork ? this.works.coverOf(mangaUrl) : null),
      latestChapter: newestOf(chapters)?.title ?? null, description: found.description, author: found.author,
      artist: 'artist' in found ? found.artist : null, genres: found.genres, status: found.status, ...(language ? { language } : {}), chapters, ...about, ...(recipe.sureKinds ? { sureKind: true as const } : {}), ...named(found.names)
    }
  }

  /** Further pages of a list: from the hidden browser one by one, where the pages of works are read there, else some of them side by side. One that is not there is the end. */
  private async pagesTogether(urls: string[], send?: (index: number) => Record<string, string>): Promise<string[]> {
    if (send || !this.site.recipe.render.includes('work') || !this.render) return (await this.getTogether(urls, 3, send, '')).map((answer) => checkedPage(answer))
    const answers: string[] = []
    for (const url of urls) answers.push(await this.page(url, 'work'))
    return answers
  }

  /** The chapters as they are read, the newest first. `listed` is the order of the site. */
  private inOrder(listed: SourceChapter[], ordered: SourceChapter[], isNovel: boolean): SourceChapter[] {
    if (!isNovel) return ordered.map(({ volume: _label, ...chapter }) => chapter)
    const chapters = byVolumes(listed) ?? withSpecialsInPlace(withStraysInPlace(ordered))
    return this.site.language === 'ar' ? chapters.map(inArabic) : chapters
  }

  /** The text of a novel is there under another address than the chapter itself, where the recipe says so. */
  private readonly placeOf = (chapterUrl: string): string => (this.site.recipe.pages ? this.at(this.site.recipe.pages, { url: chapterUrl }) : chapterUrl)

  async novelChapter(chapterUrl: string): Promise<NovelText> {
    const { name, language } = this.site
    const asked = this.placeOf(chapterUrl)
    const html = await this.page(asked, 'chapter')
    try {
      const text = readText(html, chapterUrl, asked, { data: this.works.data, names: namesOfSite(name, new URL(this.base).hostname), isArabic: language === 'ar' })
      return language === 'en' && text.lang !== 'en' ? { ...text, lang: 'en' } : text
    } catch (error) {
      if (error instanceof LookupError && error.code === 'locked') this.refuseMoved(html, chapterUrl)
      throw error
    }
  }

  async chapterPages(chapterUrl: string): Promise<SourceChapterPages> {
    const { recipe } = this.site
    const asked = this.placeOf(chapterUrl)
    const html = await this.page(asked, 'chapter')
    const data = dataOf(html)
    if (data !== undefined) {
      const said = pagesInData(data, this.works.data, recipe.pageAt)
      if (!said && recipe.alsoNovels && textInData(data, this.works.data)) return { chapterUrl, images: [], text: true }
      if (!said) throw new LookupError(this.locked.has(chapterUrl) ? 'locked' : 'not-found')
      return { chapterUrl, images: said.images, ...pageSizes(said.sizes) }
    }
    const said = vcomicsChapter(html)
    if (said?.locked) throw new LookupError('locked')
    if (said?.novel) return { chapterUrl, images: [], text: true }
    if (said?.images.length) return { chapterUrl, images: said.images, ...pageSizes(said.sizes) }
    const found = readPages(html, asked), isWork = leadsBack(html, chapterUrl)
    if (this.locked.has(chapterUrl) && (!found.images.length || isWork)) throw new LookupError('locked')
    // One that is gone: its site shows another chapter in its place, or the work, of which the cover is no page.
    if (isOtherChapter(html, chapterUrl) || (isWork && found.images.length === 1 && found.images[0] === findDetails(html, chapterUrl).cover)) throw new LookupError('not-found')
    if (!found.images.length && asksForProof(html)) throw new LookupError('human-check')
    if (!found.images.length && saysLocked(html)) throw new LookupError('locked')
    if (recipe.alsoNovels && found.images.length < FEW && hasText(html, asked)) return { chapterUrl, images: [], text: true }
    if (!found.images.length) this.refuseMoved(html, chapterUrl)
    const isWhole = found.whole || !!recipe.pages || (!found.partial && found.images.length >= 3)
    if (!this.render || recipe.render.includes('chapter') || isWhole) return { chapterUrl, images: found.images, ...pageSizes(found.sizes) }
    // Some images load only while reading: let the hidden browser read to the end. A chapter can also be one long picture.
    const complete = await this.page(chapterUrl, 'chapter', true).then((whole) => readPages(whole, chapterUrl), (error: unknown) => { if (found.images.length) return found; throw error })
    const { images, sizes } = complete.images.length > found.images.length ? complete : found
    return { chapterUrl, images, ...pageSizes(sizes) }
  }

  /** Holes in a work's list, for the check. */
  static missing = missingChapters
}

/** Each chapter once, by its address. */
const once = (chapters: SourceChapter[]): SourceChapter[] => { const seen = new Set<string>(); return chapters.filter(({ url }) => !seen.has(url) && seen.add(url)) }

/** An apostrophe is a part of its word; no site takes the curved one for an order. */
const wordsAlone = (query: string): string => query.replace(/['`´ʼ‘]/g, '’').replace(/[^\p{L}\p{M}\p{N}’]+/gu, ' ').trim() || query.trim()

const hasText = (html: string, url: string): boolean => { const text = textOnPage(html, url); return !!text && lengthOf(text) >= MIN_LETTERS }

/** "Chapter 12 - Its name" as such a chapter is called in Arabic. One that the site calls a chapter in its own words keeps them: "الفصل الخامس: الجسر" can be chapter 110. */
function inArabic(chapter: SourceChapter): SourceChapter {
  const [, said, called = ''] = /^Chapter(?: (\d+(?:\.\d+)?)(?: - ([\s\S]*))?)?$/.exec(chapter.title) ?? []
  if (said === undefined) return chapter
  // Another number alone is the one that the original counts by.
  const name = /^[\d٠-٩.]*$/.test(called) ? null : called
  return { ...chapter, title: name && /^(?:ال)?فصل(?!\p{L})/u.test(name) && besidesNumber(name, Number(said)) === null ? name : novelName(Number(said), name) }
}
