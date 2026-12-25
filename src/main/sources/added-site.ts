/**
 * One connector for every added site: it reads pages through structure.ts using
 * the site's recipe. Images are asked for with the site as referer, because
 * many image hosts answer an empty picture without it.
 */
import type { NovelText } from '../../shared/novel'
import { nameKey } from '../../shared/title-key'
import { LookupError } from '../lookup'
import { BaseConnector, pageSizes, type SourceConnectorOptions } from './base'
import { withStraysInPlace } from './extras'
import { refusingHumanChecks } from './human-check'
import { textOnPage } from './novel-text'
import { named } from './other-names'
import { leadsTo } from './moved'
import { furtherSearchPage } from './search-pages'
import { chapterListPages, findChapters, findDetails, findWorks, isHumanCheck, isTurnedAway, leadsBack, missingChapters, readPages } from './structure'
import type { PagePurpose, SiteDefinition } from '../../shared/sites'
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
    this.info = { id: site.id, name: site.name, baseUrl: base, language: site.language, hasSearch: site.recipe.search !== null || !!site.recipe.index, added: true, ...(site.recipe.novels ? { novels: true } : {}) }
    this.imageHostSuffixes = [new URL(base).hostname.replace(/^www\./, '')]
    this.render = options.render
  }

  get canRender(): boolean {
    return !!this.render
  }

  /** One page's HTML, from the site or from the hidden browser. A human check stops here. */
  async page(url: string, purpose: PagePurpose, finished = this.site.recipe.render.includes(purpose)): Promise<string> {
    const html = finished && this.render ? await this.render(url, purpose) : await this.get(url)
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

  async browse(page: number): Promise<SourceListing> {
    const wanted = Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1
    const { list, home = '/', newest, firstPage = 1 } = this.site.recipe
    if (list && !(newest && wanted === 1)) {
      const url = this.at(list.replace('{n}', String(wanted - (newest ? 2 : 1) + firstPage)))
      const html = await this.page(url, 'list')
      const items = this.summaries(html, url)
      if (wanted === 1 && items.length < FEW) this.refuseMoved(html, url)
      return { items, hasMore: items.length >= 6, page: wanted }
    }
    const html = await this.page(this.at(home), 'list')
    const all = this.summaries(newest ? html.slice(Math.max(0, html.lastIndexOf(newest))) : html, this.at(home))
    if (all.length < FEW) this.refuseMoved(html, this.at(home))
    // The catalog goes on where the newest end; without one the rest of this page does.
    return list ? { items: all, hasMore: true, page: 1 } : { items: all.slice((wanted - 1) * AT_ONCE, wanted * AT_ONCE), hasMore: all.length > wanted * AT_ONCE, page: wanted }
  }

  async search(query: string, _only?: 'novel', page = 1): Promise<SourceListing> {
    const words = query.trim()
    const { search, index } = this.site.recipe
    if (!words || (!search && !index)) return { items: [], hasMore: false, page }
    if (!search) {
      const url = new URL(index!, `${this.base}/`).href
      const wanted = words.split(/\s+/).map(nameKey).filter(Boolean)
      const all = this.summaries(await this.page(url, 'list', false), url)
      const found = wanted.length ? all.filter((item) => wanted.every((word) => nameKey(item.title).includes(word))) : []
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

  private summaries(html: string, url: string): SourceMangaSummary[] {
    if (this.covers.size > MOST_COVERS) this.covers.clear()
    return (findWorks(html, url, this.site.recipe.works)?.works ?? []).map((work) => {
      const thumbnail = this.fullCover(work.cover)
      if (thumbnail) this.covers.set(work.url, thumbnail)
      return { sourceId: this.info.id, url: work.url, title: work.title, thumbnail, latestChapter: null, ...this.kind, ...named(work.names ?? []) }
    })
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

  async details(mangaUrl: string): Promise<SourceMangaDetails> {
    const html = await this.page(mangaUrl, 'work')
    const found = findDetails(html, mangaUrl)
    if (!found.title) throw new LookupError('not-found')
    const listed = await this.allChapters(html, mangaUrl)
    if (!listed.length) this.refuseMoved(html, mangaUrl)
    const chapters = this.site.recipe.novels ? withStraysInPlace(listed) : listed
    for (const chapter of chapters) if (chapter.locked) this.locked.add(chapter.url); else this.locked.delete(chapter.url)
    return {
      sourceId: this.info.id, url: mangaUrl, title: found.title, thumbnail: this.fullCover(found.cover) ?? this.covers.get(mangaUrl) ?? null,
      latestChapter: chapters[0]?.title ?? null, description: found.description, author: found.author,
      artist: null, genres: found.genres, status: found.status, chapters, ...(found.kind ? { kind: found.kind } : {}), ...this.kind, ...named(found.names)
    }
  }

  private get kind(): { kind?: 'novel' } {
    return this.site.recipe.novels ? { kind: 'novel' } : {}
  }

  async novelChapter(chapterUrl: string): Promise<NovelText> {
    const html = await this.page(chapterUrl, 'chapter')
    const text = textOnPage(html, chapterUrl)
    if (text) return text
    this.refuseMoved(html, chapterUrl)
    throw new LookupError('locked')
  }

  /** The whole chapter list: what the page shows, its further pages, or Madara's separate request. */
  private async allChapters(html: string, url: string): Promise<SourceChapter[]> {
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
    if (/wp-manga|madara/i.test(html) && (chapters.length < 2 || /manga-chapters-holder/.test(html))) await this.madaraChapters(url, add)
    for (const next of chapterListPages(html, url)) {
      if (add(findChapters(await this.page(next, 'work'), next, url)) === 0) break
    }
    // A list with real gaps is usually cut short by a "Show more" button.
    if (this.render && !this.site.recipe.render.includes('work') && missingChapters(chapters) > Math.max(4, chapters.length * 0.15)) {
      add(findChapters(await this.page(url, 'work', true).catch(() => ''), url))
    }
    // Newest first, like every other site, whatever order the page mixed them in.
    return chapters.filter((chapter) => chapter.number !== null).length > chapters.length * 0.8
      ? chapters.map((chapter, index) => ({ chapter, index })).sort((a, b) => (b.chapter.number ?? -1) - (a.chapter.number ?? -1) || a.index - b.index).map((entry) => entry.chapter)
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
    const found = readPages(html, chapterUrl)
    if (this.locked.has(chapterUrl) && (!found.images.length || leadsBack(html, chapterUrl))) throw new LookupError('locked')
    if (!found.images.length) this.refuseMoved(html, chapterUrl)
    if (!this.render || this.site.recipe.render.includes('chapter') || (!found.partial && found.images.length >= 3)) return { chapterUrl, images: found.images, ...pageSizes(found.sizes) }
    // Some images load only while reading: let the hidden browser read to the end.
    const complete = readPages(await this.page(chapterUrl, 'chapter', true), chapterUrl)
    const { images, sizes } = complete.images.length > found.images.length ? complete : found
    return { chapterUrl, images, ...pageSizes(sizes) }
  }

  /** Holes in a work's list, for the check. */
  static missing = missingChapters
}
