/**
 * One connector for every added site: it reads pages through structure.ts using
 * the site's recipe. Images are asked for with the site as referer, because
 * many image hosts answer an empty picture without it.
 */
import type { NovelText } from '../../shared/novel'
import { nameKey } from '../../shared/title-key'
import { checkedPage } from './human-check'
import { LookupError } from '../lookup'
import { BaseConnector, pageSizes, type SourceConnectorOptions } from './base'
import { readCards, workKeyOf } from './cards'
import { byVolumes, withStraysInPlace } from './extras'
import { refusingHumanChecks } from './human-check'
import { isMap, worksInMap } from './site-map'
import { isMadara, isMadaraList, MADARA_LIST, madaraMostRead, mostReadOn, pageAddress, partUnder } from './list-pages'
import { textOnPage } from './novel-text'
import { named } from './other-names'
import { leadsTo } from './moved'
import { readPageData } from './page-data'
import { furtherSearchPage } from './search-pages'
import { asksForProof, chapterListPages, findChapters, findDetails, findWorks, isHumanCheck, isOtherChapter, isTurnedAway, leadsBack, missingChapters, readPages, saysLocked } from './structure'
import { vcomicsChapter, vcomicsFamous, vcomicsList, vcomicsPage, vcomicsWork, type ListedWork } from './vcomics'
import type { WorkKind } from '../../shared/kinds'
import type { PagePurpose, SiteDefinition, SiteList } from '../../shared/sites'
import type { SourceChapter, SourceChapterPages, SourceInfo, SourceListing, SourceMangaDetails, SourceMangaSummary } from '../../shared/sources'

/** Loads a page in the hidden browser and returns the finished HTML. */
export type PageRenderer = (url: string, purpose: PagePurpose) => Promise<string>

export interface AddedSiteOptions extends SourceConnectorOptions {
  render?: PageRenderer
}

const MAX_LIST_PAGES = 80
/** Works shown at a time where a site has all of them on one page. */
const AT_ONCE = 40
/** Fewer works than this on the first page of a site: it may have moved, and an old notice still links to one of them here. */
const FEW = 5
/** The copies WordPress cuts out of a picture say their size: "cover-175x238.jpg" was "cover.jpg". */
const CUT_OUT = /(?<=\/wp-content\/uploads\/.*)-(\d{2,3})x\d{2,4}(?=\.(?:jpe?g|png|webp|avif)$)/i
/** Narrower than this a cover is blurred where it is shown large. */
const SHARP = 300
const WHOLE_MS = 10 * 60_000
/** The page with the whole catalog of a site without a search is asked for once a day, */
const CATALOG_MS = 24 * 60 * 60_000
/** and sooner when it does not have what is looked for: it may be new. */
const LOOK_AGAIN_MS = 60 * 60_000
/** A name of fewer letters says too little to be found inside another one. */
const SHORTEST_NAME = 8
/** What leaves out the works a site marks as adult. */
const NO_ADULT = /&adult=0/
/** A list that is read as a whole for this has no more pages than that. */
const MOST_VIEW_PAGES = 30
/** So many of the works that are read most are enough, from two pages at most. */
const FAMOUS = 20
/** After so many pages that are the first one again its list has ended. */
const MOST_SAME = 3
/** Covers and addresses kept at most, before they are all forgotten. */
const MOST_COVERS = 2000

export class AddedSiteConnector extends BaseConnector {
  readonly info: SourceInfo
  readonly imageHostSuffixes: string[]
  private readonly render?: PageRenderer
  /** Chapters that were locked when their work was read last. */
  private readonly locked = new Set<string>()
  /** Covers by work, as its lists showed them: not every page of a work names its own. */
  private readonly covers = new Map<string, string>()
  /** The small copy of a cover, by the large one it was made of. */
  private readonly copies = new Map<string, string>()
  /** Where a search goes on, by page and words, as the page before said. */
  private readonly further = new Map<string, string>()
  /** What the first page of its list said by the way: the works on it, the ones read most where they stand on the same page, and where the list has them in that order. */
  private first: { works: string[]; famous: SourceMangaSummary[]; orders: string[] } | null = null
  /** So many further pages in a row were its first one again. */
  private same = 0
  /** All works of a site that has them on one page, while its further parts are looked at. */
  private whole: { at: number; items: SourceMangaSummary[] } | null = null
  /** The names of works, as lists have written them: a map only has their addresses. */
  private readonly titles = new Map<string, string>()
  /** And what kind of work they have called them. */
  private readonly kinds = new Map<string, WorkKind>()
  /** The page with its whole catalog, for the search of a site that has no other. */
  private all: { at: number; items: SourceMangaSummary[] } | null = null
  constructor(readonly site: SiteDefinition, options: AddedSiteOptions) {
    const base = site.baseUrl.replace(/\/+$/, '')
    super({
      ...options,
      mirrors: [base],
      fetch: refusingHumanChecks((url, init) => {
        // A secure page never names itself to an insecure address; such a request would be refused.
        const referer = url.startsWith('https:') ? { Referer: `${base}/` } : undefined
        return options.fetch(url, { ...init, headers: { ...referer, ...init.headers } })
      })
    })
    this.info = { id: site.id, name: site.name, baseUrl: base, language: site.language, hasSearch: site.recipe.search !== null || !!site.recipe.index, added: true, ...(site.recipe.novels ? { novels: true } : {}), ...(site.recipe.dated === false ? { undated: true } : {}) }
    this.imageHostSuffixes = [new URL(base).hostname.replace(/^www\./, '')]
    this.render = options.render
  }

  get canRender(): boolean {
    return !!this.render
  }

  /** One page's HTML, from the site or from the hidden browser. A human check stops here. `once`: see `get`. */
  async page(url: string, purpose: PagePurpose, finished = this.site.recipe.render.includes(purpose), once?: number): Promise<string> {
    const html = finished && this.render ? await this.render(this.here(url), purpose) : await this.get(url, once)
    if (isHumanCheck(html)) throw new LookupError('human-check')
    if (isTurnedAway(html)) throw new LookupError('refused')
    return html
  }

  /** A page without anything of this site: does its address lead to another one? */
  private refuseMoved(html: string, url: string): void {
    const place = leadsTo(html, url, this.site.recipe.works)
    if (place) throw new LookupError('moved', place)
  }

  private at(path: string): string {
    return new URL(path, `${this.base}/`).href
  }

  /** Its newest works, out of the list that says most about them. */
  browse(page: number): Promise<SourceListing> {
    return this.newestWorks(page, this.site.recipe.more ?? (isMadara(this.site.recipe) ? { at: MADARA_LIST } : null))
  }

  /** The look for new chapters goes by what is not on the list as well: nothing may be left out of it. */
  newest(): Promise<SourceListing> {
    const { more } = this.site.recipe
    return more ? this.newestWorks(1, { ...more, at: more.at.replace(NO_ADULT, '') }) : this.browse(1)
  }

  private newestWorks(page: number, more: SiteList | null): Promise<SourceListing> {
    const wanted = Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1
    if (!more || (wanted > 1 && !more.at.includes('{n}'))) return this.catalog(wanted)
    return this.fuller(wanted, () => this.listed(more, wanted), () => this.catalog(wanted))
  }

  private async listed({ at, under }: SiteList, page: number): Promise<SourceListing> {
    const url = this.at(pageAddress(at, page))
    const html = await this.page(url, 'list', undefined, this.timeoutMs)
    if (at === MADARA_LIST && !isMadaraList(html)) return { items: [], hasMore: false, page }
    const items = this.summaries(under ? partUnder(html, under) : html, url)
    if (page === 1) this.noteFirst(html, url, items)
    return { items, hasMore: at.includes('{n}') ? furtherSearchPage(html, url, page + 1) !== null : items.length >= 6, page }
  }

  private noteFirst(html: string, url: string, items: SourceMangaSummary[]): void {
    const { popular } = this.site.recipe
    const famous = popular?.under && this.at(popular.at) === url ? this.famousOn(html, url, popular.under) : []
    // A site built with VComics has them on its start page, whatever its list offers.
    this.first = { works: items.map((item) => item.url), famous, orders: popular ? [] : vcomicsList(html, this.now()) ? [this.at('/')] : mostReadOn(html, url) }
  }

  /** The works that are read most: under the address that is known, or in that order of its list, if the list has one. */
  async mostRead(): Promise<SourceListing> {
    const { popular } = this.site.recipe
    if (popular?.byViews) return { items: await this.mostViewed(popular.at), hasMore: false, page: 1 }
    const found: SourceMangaSummary[] = [...(this.first?.famous ?? [])]
    /** A site that does not know the order answers with its usual list. */
    const isNewest = (works: SourceMangaSummary[]): boolean => works.slice(0, FEW).every((item, index) => item.url === this.first?.works[index])
    if (popular && !found.length) {
      for (let page = 1; page <= (popular.at.includes('{n}') ? 2 : 1) && found.length < FAMOUS; page++) {
        const url = this.at(pageAddress(popular.at, page))
        const html = await this.page(url, 'list', undefined, this.timeoutMs).catch((error: unknown) => { if (found.length) return ''; throw error })
        const known = new Set(found.map((item) => item.url))
        const works = this.famousOn(html, url, popular.under)
        if (page === 1 && isNewest(works)) break
        found.push(...works.filter((item) => !known.has(item.url)))
      }
    } else if (!popular) {
      if (!this.first) await this.browse(1)
      for (const at of isMadara(this.site.recipe) ? madaraMostRead(this.site.recipe).map((path) => this.at(path)) : this.first?.orders ?? []) {
        const html = await this.page(at, 'list', undefined, this.timeoutMs).catch(() => '')
        const works = at === this.at('/') && !vcomicsFamous(html, this.now()) ? [] : this.famousOn(html, at)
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
      const url = this.at(pageAddress(list, page))
      const html = await this.page(url, 'list').catch((error: unknown) => { if (works.size) return ''; throw error })
      const fresh = this.ranked(html, url).filter(({ item }) => !works.has(item.url))
      if (!fresh.length) break
      for (const work of fresh) works.set(work.item.url, work)
    }
    return [...works.values()].filter(({ views }) => views !== undefined).sort((a, b) => b.views! - a.views!).map(({ item }) => item)
  }

  /** The site's list as it always was. */
  private async catalog(wanted: number): Promise<SourceListing> {
    const { list, home = '/', newest, firstPage = 1 } = this.site.recipe
    if (list && !(newest && wanted === 1)) {
      const asked = wanted - (newest ? 2 : 1) + firstPage
      const url = this.at(list.replace('{n}', String(asked)))
      const html = await this.page(url, 'list')
      const items = this.summaries(html, url)
      if (wanted === 1 && items.length < FEW) this.refuseMoved(html, url)
      if (wanted === 1) this.noteFirst(html, url, items)
      const came = vcomicsPage(html)
      const isSame = wanted > 1 && items.length > 0 && (came === null ? items.every((item) => this.first?.works.includes(item.url)) : came === firstPage && came !== asked)
      this.same = isSame ? this.same + 1 : 0
      return isSame ? { items: [], hasMore: this.same < MOST_SAME, page: wanted } : { items, hasMore: items.length >= 6, page: wanted }
    }
    const part = (all: SourceMangaSummary[]): SourceListing => ({ items: all.slice((wanted - 1) * AT_ONCE, wanted * AT_ONCE), hasMore: all.length > wanted * AT_ONCE, page: wanted })
    if (wanted > 1 && this.whole && this.now() - this.whole.at < WHOLE_MS) return part(this.whole.items)
    const html = await this.page(this.at(home), 'list')
    const all = this.summaries(newest ? html.slice(Math.max(0, html.lastIndexOf(newest))) : html, this.at(home))
    if (all.length < FEW) this.refuseMoved(html, this.at(home))
    this.noteFirst(html, this.at(home), all)
    // The catalog goes on where the newest end; without one the rest of this page does.
    if (list) return { items: all, hasMore: true, page: 1 }
    this.whole = { at: this.now(), items: all }
    return part(all)
  }

  async search(query: string, _only?: 'novel', page = 1): Promise<SourceListing> {
    const words = query.trim()
    const { search, index } = this.site.recipe
    if (!words || (!search && !index)) return { items: [], hasMore: false, page }
    if (!search) {
      let found = this.called(words, await this.catalogPage(index!, CATALOG_MS))
      if (!found.length && nameKey(words)) found = this.called(words, await this.catalogPage(index!, LOOK_AGAIN_MS))
      return { items: found.slice((page - 1) * AT_ONCE, page * AT_ONCE), hasMore: found.length > page * AT_ONCE, page }
    }
    return this.byWording(words, page, async (wording) => {
      const url = page > 1 ? this.further.get(`${page} ${wording}`) : new URL(search.replace('{q}', encodeURIComponent(wording)), `${this.base}/`).href
      if (!url) return { items: [], hasMore: false, page }
      const html = await this.page(url, 'search')
      const next = furtherSearchPage(html, url, page + 1)
      if (this.further.size > MOST_COVERS) this.further.clear()
      if (next) this.further.set(`${page + 1} ${wording}`, next)
      const items = this.summaries(html, url)
      if (!items.length) this.refuseMoved(html, url)
      return { items, hasMore: !!next, page }
    })
  }

  /** The works of a whole catalog with these words in their name, as the site's lists write it, or as their address does. */
  private called(words: string, all: SourceMangaSummary[]): SourceMangaSummary[] {
    const wanted = words.split(/\s+/).map(nameKey).filter(Boolean)
    if (!wanted.length) return []
    const readable = this.site.recipe.comicsOnly ? all.filter((item) => !this.isNovelHere(item)) : all
    const works = readable.map((item) => { const title = this.titles.get(item.url) ?? item.title; return { item: { ...item, title, ...this.kindOr(item.kind ?? this.kinds.get(item.url)) }, keys: [nameKey(item.title), nameKey(title)] } })
    const found = works.filter(({ keys }) => wanted.every((word) => keys.some((key) => key.includes(word))))
    // "Omniscient Reader's Viewpoint" lies at ".../omniscient-reader".
    const short = found.length ? [] : works.filter(({ keys: [key] }) => key.length >= SHORTEST_NAME && nameKey(words).startsWith(key))
    return [...found, ...short].map(({ item }) => item)
  }

  /** Every work of the site, out of one page or its map. `age`: how old it may be. */
  private async catalogPage(index: string, age: number): Promise<SourceMangaSummary[]> {
    if (this.all && this.now() - this.all.at < age) return this.all.items
    const url = this.at(index)
    const page = await this.page(url, 'list', false)
    const { coverAt } = this.site.recipe
    const cover = (work: string): string | null => this.covers.get(work) ?? (coverAt ? this.at(coverAt.replace('{slug}', () => work.split('/').filter(Boolean).pop() ?? '')) : null)
    const items = (isMap(index) ? this.fromMap(page, url) : this.summaries(page, url)).map((item) => (item.thumbnail ? item : { ...item, thumbnail: cover(item.url) }))
    if (items.length) this.all = { at: this.now(), items }
    return items
  }

  private fromMap(xml: string, url: string): SourceMangaSummary[] {
    return worksInMap(xml, url, this.site.recipe.works).map((work) => ({ sourceId: this.info.id, url: work.url, title: work.title, thumbnail: work.cover, latestChapter: null }))
  }

  /** On a map nothing says that a work is a novel. The lists did, or its address does: "-novel", "-(novel)", "-novel-2". */
  private isNovelHere({ url }: SourceMangaSummary): boolean {
    const said = this.kinds.get(url)
    return said ? said === 'novel' : /novel\)?(?:-\d)?\/?$/i.test(new URL(url).pathname)
  }

  private summaries(html: string, url: string): SourceMangaSummary[] {
    return this.ranked(html, url).map(({ item }) => item)
  }

  /** What a page says is read most: a list in its data, or the part of it under these words. */
  private famousOn(html: string, url: string, under?: string): SourceMangaSummary[] {
    const said = vcomicsFamous(html, this.now())
    return said ? this.fromData(said).map(({ item }) => item) : this.famousIn(under ? partUnder(html, under) : html, url)
  }

  /** The works of a page in the order of their rank, where its data has one. */
  private famousIn(html: string, url: string): SourceMangaSummary[] {
    const works = this.ranked(html, url)
    const isRanked = works.filter(({ rank }) => rank !== undefined).length * 2 > works.length
    return (isRanked ? works.sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity)) : works).map(({ item }) => item)
  }

  /** Works that the data of a page names in full. */
  private fromData(works: ListedWork[]): { item: SourceMangaSummary; rank?: number }[] {
    const { works: pattern, comicsOnly } = this.site.recipe
    return works.flatMap(({ slug, title, cover, rank, kind, latestChapter = null, ...said }) => {
      // As the site writes it in its links and on its map: "a-road%3A-the-king's-crown!".
      const url = this.at(`/${pattern.replace('*', () => encodeURIComponent(slug))}`)
      if (cover) this.covers.set(url, cover)
      this.titles.set(url, title)
      if (kind) this.kinds.set(url, kind)
      return comicsOnly && kind === 'novel' ? [] : [{ rank, item: { sourceId: this.info.id, url, title, thumbnail: cover, latestChapter, ...said, ...this.kindOr(kind) } }]
    })
  }

  private ranked(html: string, url: string): { item: SourceMangaSummary; rank?: number; views?: number }[] {
    if (this.covers.size > MOST_COVERS) this.covers.clear()
    if (this.titles.size > MOST_COVERS) { this.titles.clear(); this.kinds.clear() }
    const own = vcomicsList(html, this.now())
    if (own) return this.fromData(own)
    const { works: pattern, zone } = this.site.recipe
    const works = findWorks(html, url, pattern)?.works ?? []
    if (!works.length) return []
    const cards = readCards(html, url, pattern, { now: this.now(), zone })
    const data = readPageData(html, this.now())
    return works.map((work) => {
      const thumbnail = this.fullCover(work.cover)
      if (thumbnail) this.covers.set(work.url, thumbnail)
      const known = data?.(work.url, work.title)
      const { latestChapter = null, latestAt, latestBy, ...card } = cards.get(workKeyOf(work.url)) ?? {}
      // The data has the moment itself, a card only words for it.
      const newest = known?.latestAt !== undefined ? {} : { latestChapter, ...(latestAt === undefined ? {} : { latestAt }), ...(latestBy === undefined ? {} : { latestBy }) }
      const { rank, kind, views, ...said } = { ...card, ...newest, ...known }
      return { rank, views, item: { sourceId: this.info.id, url: work.url, title: work.title, thumbnail, latestChapter: null, ...said, ...this.kindOr(kind), ...named(work.names ?? []) } }
    }).filter(({ item }) => !this.site.recipe.comicsOnly || item.kind !== 'novel')
  }

  /** The cover a tiny copy was made of. A moving one stays tiny: the real one can have fifty megabytes. */
  private fullCover(cover: string | null): string | null {
    const { tiny } = this.site.recipe
    if (!cover || /\.gif(?:$|\?)/i.test(cover)) return cover
    const full = tiny ? cover.replace(`/${tiny}`, '/') : Number(CUT_OUT.exec(cover)?.[1] ?? SHARP) < SHARP ? cover.replace(CUT_OUT, '') : cover
    if (this.copies.size > MOST_COVERS) this.copies.clear()
    if (full !== cover) this.copies.set(full, cover)
    return full
  }

  /** Some sites have thrown the large picture away: then its copy is all there is. One that is only busy is asked again, or the copy would be kept for good. */
  override async openImage(url: string, request: { signal: AbortSignal; headers?: Record<string, string> }): Promise<Response> {
    const answer = await super.openImage(url, request)
    const copy = this.copies.get(url)
    if (!copy || ![403, 404, 410].includes(answer.status)) return answer
    void answer.body?.cancel().catch(() => undefined)
    return super.openImage(copy, request)
  }

  override fetchImage(url: string): Promise<{ bytes: Uint8Array; contentType: string }> {
    const copy = this.copies.get(url)
    return super.fetchImage(url).catch((error) => {
      if (copy && error instanceof LookupError && (error.code === 'not-found' || error.code === 'refused')) return super.fetchImage(copy)
      throw error
    })
  }

  firstPage(url: string, signal = new AbortController().signal): Promise<SourceMangaDetails> {
    return this.details(url, signal)
  }

  async details(mangaUrl: string, signal?: AbortSignal): Promise<SourceMangaDetails> {
    const html = signal ? checkedPage(await this.singlePage(mangaUrl, signal)) : await this.page(mangaUrl, 'work')
    const said = vcomicsWork(html, mangaUrl)
    const found = said ?? findDetails(html, mangaUrl)
    if (!found.title) throw new LookupError('not-found')
    const listed = said?.chapters ?? await this.allChapters(html, mangaUrl, !!signal)
    if (!listed.length) this.refuseMoved(html, mangaUrl)
    const chapters = this.site.recipe.novels ? byVolumes(listed) ?? withStraysInPlace(listed) : listed.map(({ volume: _label, ...chapter }) => chapter)
    for (const chapter of chapters) if (chapter.locked) this.locked.add(chapter.url); else this.locked.delete(chapter.url)
    // The cover its list had says nothing about this page: with a headline alone it is somebody else's (isNoWork in service.ts).
    const isWork = chapters.length > 0 || !!found.author || found.genres.length > 0 || found.status !== 'unknown'
    return {
      sourceId: this.info.id, url: mangaUrl, title: found.title, thumbnail: this.fullCover(found.cover) ?? (isWork ? this.covers.get(mangaUrl) : null) ?? null,
      latestChapter: chapters[0]?.title ?? null, description: found.description, author: found.author,
      artist: said?.artist ?? null, genres: found.genres, status: found.status, chapters, ...this.kindOr(found.kind), ...named(found.names)
    }
  }

  /** What a work is: a novel on a site of novels, else what is said of it, else what everything there is. */
  private kindOr(said: WorkKind | null | undefined): { kind?: WorkKind } {
    const kind = this.site.recipe.novels ? 'novel' : said ?? this.site.recipe.kind
    return kind ? { kind } : {}
  }

  async novelChapter(chapterUrl: string): Promise<NovelText> {
    const html = await this.page(chapterUrl, 'chapter')
    if (isOtherChapter(html, chapterUrl)) throw new LookupError('not-found')
    const text = textOnPage(html, chapterUrl)
    if (text) return text
    if (asksForProof(html)) throw new LookupError('human-check')
    this.refuseMoved(html, chapterUrl)
    throw new LookupError('locked')
  }

  /** The whole chapter list: what the page shows, its further pages, or Madara's separate request. */
  private async allChapters(html: string, url: string, firstOnly: boolean): Promise<SourceChapter[]> {
    const chapters: SourceChapter[] = []
    const seen = new Map<string, number>()
    const add = (list: SourceChapter[]): number => {
      let added = 0
      for (const chapter of list) {
        const key = chapter.url.replace(/\/$/, '')
        const at = seen.get(key)
        if (at !== undefined) {
          // A "Start reading" button came first; the chapter's own row knows more.
          if (!chapters[at].dateText && chapter.dateText) chapters[at] = chapter
          continue
        }
        seen.set(key, chapters.length)
        chapters.push(chapter)
        added++
      }
      return added
    }
    add(findChapters(html, url))
    const hasHoles = (): boolean => missingChapters(chapters) > Math.max(4, chapters.length * 0.15)
    if (!firstOnly && /wp-manga|madara/i.test(html) && (chapters.length < 2 || /manga-chapters-holder/.test(html) || hasHoles())) await this.madaraChapters(url, add)
    for (const next of firstOnly ? [] : chapterListPages(html, url)) {
      if (add(findChapters(await this.page(next, 'work'), next, url)) === 0) break
    }
    // A list with real gaps is usually cut short by a "Show more" button.
    if (!firstOnly && this.render && !this.site.recipe.render.includes('work') && hasHoles()) {
      add(findChapters(await this.page(url, 'work', true).catch(() => ''), url))
    }
    if (this.site.recipe.novels && byVolumes(chapters)) return chapters
    // Newest first, like every other site, whatever order the page mixed them in. Chapters of one number stand as the page has them, seen from that end.
    const rises = chapters.reduce((sum, { number }, index) => sum + Math.sign((number ?? 0) - (chapters[index - 1]?.number ?? number ?? 0)), 0) > 0 ? -1 : 1
    return chapters.filter((chapter) => chapter.number !== null).length > chapters.length * 0.8
      ? chapters.map((chapter, index) => ({ chapter, index })).sort((a, b) => (b.chapter.number ?? -1) - (a.chapter.number ?? -1) || (a.index - b.index) * rises).map((entry) => entry.chapter)
      : chapters
  }

  private async madaraChapters(url: string, add: (list: SourceChapter[]) => number): Promise<void> {
    const endpoint = `${url.replace(/\/?$/, '/')}ajax/chapters/`
    try {
      if (add(findChapters(await this.post(endpoint), url)) === 0) return
      for (let page = 2; page <= MAX_LIST_PAGES; page++) {
        if (add(findChapters(await this.post(`${endpoint}?t=${page}`), url)) === 0) return
      }
    } catch {
      // The page's own list stands when the request is not there.
    }
  }

  async chapterPages(chapterUrl: string): Promise<SourceChapterPages> {
    const html = await this.page(chapterUrl, 'chapter')
    const said = vcomicsChapter(html)
    if (said?.locked) throw new LookupError('locked')
    if (said?.images.length) return { chapterUrl, images: said.images, ...pageSizes(said.sizes) }
    const found = readPages(html, chapterUrl), isWork = leadsBack(html, chapterUrl)
    if (this.locked.has(chapterUrl) && (!found.images.length || isWork)) throw new LookupError('locked')
    // One that is gone: its site shows another chapter in its place, or the work, of which the cover is no page.
    if (isOtherChapter(html, chapterUrl) || (isWork && found.images.length === 1 && found.images[0] === findDetails(html, chapterUrl).cover)) throw new LookupError('not-found')
    if (!found.images.length && asksForProof(html)) throw new LookupError('human-check')
    if (!found.images.length && saysLocked(html)) throw new LookupError('locked')
    if (!found.images.length) this.refuseMoved(html, chapterUrl)
    if (!this.render || this.site.recipe.render.includes('chapter') || found.whole || (!found.partial && found.images.length >= 3)) return { chapterUrl, images: found.images, ...pageSizes(found.sizes) }
    // Some images load only while reading: let the hidden browser read to the end. A chapter can also be one long picture.
    const complete = await this.page(chapterUrl, 'chapter', true).then((whole) => readPages(whole, chapterUrl), (error: unknown) => { if (found.images.length) return found; throw error })
    const { images, sizes } = complete.images.length > found.images.length ? complete : found
    return { chapterUrl, images, ...pageSizes(sizes) }
  }

  /** Holes in a work's list, for the check. */
  static missing = missingChapters
}
