/**
 * One connector for every added site: it reads pages through structure.ts using
 * the site's recipe. Images are asked for with the site as referer, because
 * many image hosts answer an empty picture without it.
 */
import type { NovelText } from '../../shared/novel'
import { LookupError } from '../lookup'
import { BaseConnector, pageSizes, type SourceConnectorOptions } from './base'
import { textOnPage } from './novel-text'
import { chapterListPages, findChapters, findDetails, findWorks, isHumanCheck, leadsBack, missingChapters, readPages } from './structure'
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

export class AddedSiteConnector extends BaseConnector {
  readonly info: SourceInfo
  readonly imageHostSuffixes: string[]
  private readonly render?: PageRenderer
  /** Chapters that were locked when their work was read last. */
  private readonly locked = new Set<string>()
  constructor(readonly site: SiteDefinition, options: AddedSiteOptions) {
    const base = site.baseUrl.replace(/\/+$/, '')
    super({
      ...options,
      mirrors: [base],
      fetch: async (url, init) => {
        // A secure page never names itself to an insecure address; such a request would be refused.
        const referer = url.startsWith('https:') ? { Referer: `${base}/` } : undefined
        const response = await options.fetch(url, { ...init, headers: { ...referer, ...init.headers } })
        // Cloudflare names its own challenge page; anything else keeps its ordinary error.
        if (response.headers.get('cf-mitigated') === 'challenge') throw new LookupError('human-check')
        return response
      }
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
    return html
  }

  private at(path: string): string {
    return new URL(path, `${this.base}/`).href
  }

  async browse(page: number): Promise<SourceListing> {
    const wanted = Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1
    const { list, home = '/', newest, firstPage = 1 } = this.site.recipe
    if (list && !(newest && wanted === 1)) {
      const url = this.at(list.replace('{n}', String(wanted - (newest ? 2 : 1) + firstPage)))
      const items = this.summaries(await this.page(url, 'list'), url)
      return { items, hasMore: items.length >= 6, page: wanted }
    }
    const html = await this.page(this.at(home), 'list')
    const all = this.summaries(newest ? html.slice(Math.max(0, html.lastIndexOf(newest))) : html, this.at(home))
    // The catalog goes on where the newest end; without one the rest of this page does.
    return list ? { items: all, hasMore: true, page: 1 } : { items: all.slice((wanted - 1) * AT_ONCE, wanted * AT_ONCE), hasMore: all.length > wanted * AT_ONCE, page: wanted }
  }

  async search(query: string): Promise<SourceListing> {
    const words = query.trim()
    const { search, index } = this.site.recipe
    if (!words || (!search && !index)) return { items: [], hasMore: false, page: 1 }
    if (!search) {
      const url = new URL(index!, `${this.base}/`).href
      const wanted = words.toLowerCase().split(/\s+/)
      const all = this.summaries(await this.page(url, 'list', false), url)
      return { items: all.filter((item) => wanted.every((word) => item.title.toLowerCase().includes(word))).slice(0, 60), hasMore: false, page: 1 }
    }
    const url = new URL(search.replace('{q}', encodeURIComponent(words)), `${this.base}/`).href
    return { items: this.summaries(await this.page(url, 'search'), url), hasMore: false, page: 1 }
  }

  private summaries(html: string, url: string): SourceMangaSummary[] {
    return (findWorks(html, url, this.site.recipe.works)?.works ?? []).map((work) => ({
      sourceId: this.info.id, url: work.url, title: work.title, thumbnail: this.fullCover(work.cover), latestChapter: null, ...this.kind
    }))
  }

  /** The cover a tiny copy was made of. A moving one stays tiny: the real one can have fifty megabytes. */
  private fullCover(cover: string | null): string | null {
    const { tiny } = this.site.recipe
    return tiny && cover && !/\.gif(?:$|\?)/i.test(cover) ? cover.replace(`/${tiny}`, '/') : cover
  }

  async details(mangaUrl: string): Promise<SourceMangaDetails> {
    const html = await this.page(mangaUrl, 'work')
    const found = findDetails(html, mangaUrl)
    if (!found.title) throw new LookupError('not-found')
    const chapters = await this.allChapters(html, mangaUrl)
    for (const chapter of chapters) if (chapter.locked) this.locked.add(chapter.url); else this.locked.delete(chapter.url)
    return {
      sourceId: this.info.id, url: mangaUrl, title: found.title, thumbnail: found.cover,
      latestChapter: chapters[0]?.title ?? null, description: found.description, author: found.author,
      artist: null, genres: found.genres, status: found.status, chapters, ...(found.kind ? { kind: found.kind } : {}), ...this.kind
    }
  }

  private get kind(): { kind?: 'novel' } {
    return this.site.recipe.novels ? { kind: 'novel' } : {}
  }

  async novelChapter(chapterUrl: string): Promise<NovelText> {
    const text = textOnPage(await this.page(chapterUrl, 'chapter'), chapterUrl)
    if (!text) throw new LookupError('locked')
    return text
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
    if (!this.render || this.site.recipe.render.includes('chapter') || (!found.partial && found.images.length >= 3)) return { chapterUrl, images: found.images, ...pageSizes(found.sizes) }
    // Some images load only while reading: let the hidden browser read to the end.
    const complete = readPages(await this.page(chapterUrl, 'chapter', true), chapterUrl)
    const { images, sizes } = complete.images.length > found.images.length ? complete : found
    return { chapterUrl, images, ...pageSizes(sizes) }
  }

  /** Holes in a work's list, for the check. */
  static missing = missingChapters
}
