/**
 * Rewayat Club (نادي الروايات) connector: a site of novels in Arabic, a Nuxt page
 * over an open JSON API (api.rewayat.club), which the site's own pages use.
 *
 * How the site works (verified against the live site, December 2026):
 *  - Newest:    GET /api/chapters/weekly/list/?page_size=100 — the chapters of the last
 *               days with their work and time, the newest first.
 *  - Catalog:   GET /api/novels/?ordering=-num_chapters&page={n} — 24 works per page.
 *  - Search:    GET /api/novels/?search={words} — Arabic and English titles.
 *  - Work:      GET /api/novels/{slug}/ — names, synopsis, cover, genres, status.
 *  - Chapters:  GET /api/chapters/{slug}/?ordering=-number&page_size=500&page={n}.
 *               The number stands in a chapter's address, so each is there once.
 *  - Text:      GET /api/chapters/{slug}/{number}/ — `content` is a list of parts, each
 *               a list of short pieces of HTML (`<p> …`).
 */
import type { NovelText } from '../../shared/novel'
import type { SourceChapter, SourceChapterPages, SourceInfo, SourceListing, SourceMangaDetails, SourceMangaStatus, SourceMangaSummary } from '../../shared/sources'
import { releaseTime } from '../../shared/release-time'
import { LookupError } from '../lookup'
import { BaseConnector, isRealImageUrl, stripTags, type KeptLists, type SourceConnectorOptions } from './base'
import { parseHtml } from './html-tree'
import { refusingHumanChecks } from './human-check'
import { chapterText } from './novel-text'

export const REWAYAT_CLUB_BASE = 'https://rewayat.club'
const API = 'https://api.rewayat.club/api'
/** The longest work has 4,100 chapters. */
const ROWS = 500
const CATALOG_ROWS = 24

type Json = Record<string, unknown>
const record = (value: unknown): Json | null => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : null)
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')
const list = (value: unknown): Json[] => (Array.isArray(value) ? value : []).map(record).filter((item) => item !== null)

export class RewayatClubConnector extends BaseConnector {
  readonly info: SourceInfo = {
    id: 'rewayat-club', name: 'Rewayat Club — نادي الروايات', baseUrl: REWAYAT_CLUB_BASE, language: 'ar', hasSearch: true, novels: true
  }
  readonly imageHostSuffixes = ['rewayat.club']
  private readonly lists: KeptLists | undefined
  /** The works of the newest list, as page 1 of it was last asked for. */
  private latest: SourceMangaSummary[] = []

  constructor(options: SourceConnectorOptions) {
    super({ ...options, mirrors: [API], fetch: refusingHumanChecks(options.fetch) })
    this.lists = options.lists
  }

  private async json(path: string): Promise<Json> {
    return parseJson(await this.get(`${API}${path}`))
  }

  /** What changed in the last days first, then the catalog, the longest works first. */
  async browse(page: number): Promise<SourceListing> {
    const wanted = Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1
    if (wanted === 1) this.latest = (await this.newest()).items
    const newest = this.latest.slice((wanted - 1) * CATALOG_ROWS, wanted * CATALOG_ROWS)
    if (newest.length > 0) return { items: newest, hasMore: true, page: wanted }
    const at = Math.max(1, wanted - Math.ceil(this.latest.length / CATALOG_ROWS))
    const answer = await this.json(`/novels/?ordering=-num_chapters&page=${at}&page_size=${CATALOG_ROWS}`)
    return { items: this.works(answer.results), hasMore: !!answer.next, page: wanted }
  }

  async newest(): Promise<SourceListing> {
    const answer = await this.json('/chapters/weekly/list/?page_size=100')
    const items = new Map<string, SourceMangaSummary>()
    for (const entry of list(answer.results)) {
      const work = this.summary(record(entry.novel))
      if (!work || items.has(work.url)) continue
      const latestAt = releaseTime(text(entry.date), this.now())
      items.set(work.url, { ...work, latestChapter: typeof entry.number === 'number' ? `الفصل ${entry.number}` : null, ...(latestAt ? { latestAt } : {}) })
    }
    return { items: [...items.values()], hasMore: true, page: 1 }
  }

  async search(query: string): Promise<SourceListing> {
    const words = query.trim()
    if (!words) return { items: [], hasMore: false, page: 1 }
    const answer = await this.json(`/novels/?search=${encodeURIComponent(words)}&page=1&page_size=${CATALOG_ROWS}`)
    return { items: this.works(answer.results), hasMore: false, page: 1 }
  }

  private works(raw: unknown): SourceMangaSummary[] {
    return list(raw).flatMap((item) => this.summary(item) ?? [])
  }

  private summary(work: Json | null): SourceMangaSummary | null {
    const slug = text(work?.slug)
    const title = text(work?.arabic) || text(work?.english)
    if (!slug || !title) return null
    const count = work!.num_chapters
    return {
      sourceId: 'rewayat-club', url: `${REWAYAT_CLUB_BASE}/novel/${encodeURIComponent(slug)}`, title, thumbnail: this.cover(work!),
      latestChapter: typeof count === 'number' && count > 0 ? `الفصل ${count}` : null, kind: 'novel'
    }
  }

  private cover(work: Json): string | null {
    const url = text(work.poster_url) || text(work.poster)
    return isRealImageUrl(url) ? url : null
  }

  async details(workUrl: string): Promise<SourceMangaDetails> {
    const slug = slugOf(workUrl)
    if (!slug) throw new LookupError('not-found')
    const work = await this.json(`/novels/${encodeURIComponent(slug)}/`)
    const title = text(work.arabic) || text(work.english)
    if (!title) throw new LookupError('not-found')
    const chapters = await this.allChapters(slug, workUrl)
    return {
      sourceId: 'rewayat-club', url: workUrl, title, thumbnail: this.cover(work), kind: 'novel',
      latestChapter: chapters[0]?.title ?? null,
      description: stripTags(text(work.about)) || null,
      author: null, artist: null,
      genres: list(work.genre).map((genre) => text(genre.arabic) || text(genre.english)).filter(Boolean),
      status: statusOf(text(work.get_novel_status)),
      chapters
    }
  }

  /** Newest first. A known list only needs its first page again, unless chapters went missing from it. */
  private async allChapters(slug: string, workUrl: string): Promise<SourceChapter[]> {
    const page = (at: number, rows: number): string => `${API}/chapters/${encodeURIComponent(slug)}/?ordering=-number&page=${at}&page_size=${rows}`
    const kept = await this.lists?.list(workUrl)
    const rows = kept ? 50 : ROWS
    const answer = parseJson(await this.get(page(1, rows)))
    const first = this.chapters(answer.results, slug)
    const total = typeof answer.count === 'number' ? answer.count : first.length
    if (kept) {
      const known = join(first, kept)
      if (known.length === total) {
        if (known.length !== kept.length) await this.lists?.keepList(workUrl, known)
        return known
      }
      if (total > first.length) return this.keep(workUrl, (await this.pages(page, 1, total)).flatMap((entry) => this.chapters(entry.results, slug)))
      return this.keep(workUrl, first)
    }
    if (total <= first.length) return this.keep(workUrl, first)
    const rest = await this.pages(page, 2, total)
    return this.keep(workUrl, join(first, rest.flatMap((entry) => this.chapters(entry.results, slug))))
  }

  private async pages(page: (at: number, rows: number) => string, from: number, total: number): Promise<Json[]> {
    const last = Math.min(40, Math.ceil(total / ROWS))
    return (await this.getTogether(Array.from({ length: last - from + 1 }, (_, index) => page(from + index, ROWS)))).map(parseJson)
  }

  private async keep(workUrl: string, chapters: SourceChapter[]): Promise<SourceChapter[]> {
    await this.lists?.keepList(workUrl, chapters)
    return chapters
  }

  private chapters(raw: unknown, slug: string): SourceChapter[] {
    return list(raw).flatMap((entry): SourceChapter[] => {
      if (typeof entry.number !== 'number') return []
      const name = text(entry.title)
      return [{
        url: `${REWAYAT_CLUB_BASE}/novel/${encodeURIComponent(slug)}/${entry.number}`,
        title: nameOf(entry.number, name), number: entry.number, dateText: text(entry.date) || null
      }]
    })
  }

  chapterPages(chapterUrl: string): Promise<SourceChapterPages> {
    return Promise.resolve({ chapterUrl, images: [] })
  }

  async novelChapter(chapterUrl: string): Promise<NovelText> {
    const at = /^\/novel\/([^/]+)\/([\d.]+)\/?$/.exec(new URL(chapterUrl).pathname)
    if (!at) throw new LookupError('not-found')
    const chapter = await this.json(`/chapters/${at[1]}/${at[2]}/`)
    // Parts of a chapter: a pause between them would be the site's, not the story's.
    const pieces = (Array.isArray(chapter.content) ? chapter.content : []).flat().filter((piece): piece is string => typeof piece === 'string')
    const html = pieces.join('\n')
    const said = text(chapter.title)
    const read = chapterText(html, parseHtml(html), nameOf(Number(at[2]), said), {
      url: REWAYAT_CLUB_BASE,
      isNotice: (line) => line.length < 240 && /rewayat\.club|نادي الروايات/i.test(line)
    })
    if (!read) throw new LookupError('locked')
    return read
  }
}

function parseJson(body: string): Json {
  let value: Json | null = null
  try { value = record(JSON.parse(body)) } catch { /* a page instead of data */ }
  if (!value) throw new LookupError('server')
  return value
}

/** "الفصل 12", or with its name; most names on the site are the number once more. */
const nameOf = (number: number, name: string): string =>
  !name || /^(?:الفصل|فصل)?\s*[\d.]+$/.test(name) ? `الفصل ${number}` : /^(?:الفصل|فصل)(?![\p{L}])/u.test(name) ? name : `الفصل ${number}: ${name}`

const statusOf = (words: string): SourceMangaStatus =>
  /مكتمل|complete/i.test(words) ? 'completed' : /مستمر|ongoing/i.test(words) ? 'ongoing' : 'unknown'

/** The {slug} of a work's address. */
function slugOf(workUrl: string): string | null {
  try {
    const slug = /^\/novel\/([^/]+)\/?$/.exec(new URL(workUrl).pathname)?.[1]
    return slug ? decodeURIComponent(slug) : null
  } catch {
    return null
  }
}

function join(newer: SourceChapter[], older: SourceChapter[]): SourceChapter[] {
  const seen = new Set<string>()
  return [...newer, ...older].filter((chapter) => !seen.has(chapter.url) && seen.add(chapter.url))
}
