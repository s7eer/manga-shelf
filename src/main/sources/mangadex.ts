/**
 * MangaDex connector — api.mangadex.org as a browsable source.
 *
 * How the API works (verified live, December 2026):
 *  - Browse:    GET /manga?limit=20&offset=N&order[latestUploadedChapter]=desc
 *               &includes[]=cover_art — the list carries a cover_art
 *               relationship, so covers need no extra request.
 *               uploads.mangadex.org/covers/{id}/{fileName}.512.jpg is the cover.
 *  - Search:    GET /manga?title={query}&limit=20&includes[]=cover_art.
 *  - Details:   GET /manga/{uuid}?includes[]=cover_art&includes[]=author&artist —
 *               title/description are localized maps (prefer "en"), tags carry
 *               a type ("genre" only here), status is ongoing/completed/hiatus.
 *  - Chapters:  GET /manga/{uuid}/feed?limit=100&offset=N&order[chapter]=desc.
 *               Chapters with an externalUrl live on another site and have no
 *               pages through this API — they are skipped for now.
 *  - Pages:     GET /at-home/server/{uuid} → { baseUrl, chapter: { hash, data,
 *               dataSuffix } }; images are {baseUrl}/data/{hash}/{file}{suffix}.
 *
 * The existing MangaDexClient (src/main/mangadex.ts) stays untouched: it serves
 * the cover pipeline. This connector is the browse/read surface.
 */
import { LookupError } from '../lookup'
import { MANGADEX_API, MANGADEX_UPLOADS } from '../../shared/mangadex'
import { BaseConnector, type SourceConnectorOptions } from './base'
import type {
  SourceChapter,
  SourceChapterPages,
  SourceInfo,
  SourceListing,
  SourceMangaDetails,
  SourceMangaStatus,
  SourceMangaSummary
} from '../../shared/sources'

/** Works per browse/search page (the API allows up to 100; 20 matches other sources). */
const PAGE_SIZE = 20
/** Chapters per feed request. */
const FEED_PAGE_SIZE = 100
/** Safety cap: 100 feed pages × 100 chapters = 10 000 chapters. */
const MAX_FEED_PAGES = 100

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null

const finiteNumber = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null

/** The "en" value of a localized map, else the first available string. */
function pickLocalized(map: unknown): string | null {
  const entry = record(map)
  if (!entry) return null
  const english = entry['en']
  if (typeof english === 'string' && english.trim()) return english.trim()
  for (const value of Object.values(entry)) {
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return null
}

/** The uuid segment of a /title/{uuid}/… or /chapter/{uuid} URL. */
function idFromUrl(url: string, kind: 'title' | 'chapter'): string | null {
  try {
    const segments = new URL(url).pathname.replace(/\/+$/, '').split('/')
    const kindIndex = segments.indexOf(kind)
    const id = kindIndex > -1 ? segments[kindIndex + 1] : undefined
    return id && UUID_RE.test(id) ? id : null
  } catch {
    return null
  }
}

/** The 512 px cover URL from a manga object's cover_art relationship. */
function coverUrlFor(manga: Record<string, unknown> | null): string | null {
  const relationships = Array.isArray(manga?.relationships) ? (manga.relationships as unknown[]) : []
  const id = typeof manga?.id === 'string' ? manga.id : null
  if (!id) return null
  for (const entry of relationships) {
    const rel = record(entry)
    if (rel?.type !== 'cover_art') continue
    const fileName = record(rel.attributes)?.fileName
    if (typeof fileName === 'string' && fileName) return `${MANGADEX_UPLOADS}/covers/${id}/${fileName}.512.jpg`
  }
  return null
}

/** The name of the author/artist relationship, when present. */
function relationshipName(manga: Record<string, unknown> | null, type: 'author' | 'artist'): string | null {
  const relationships = Array.isArray(manga?.relationships) ? (manga.relationships as unknown[]) : []
  for (const entry of relationships) {
    const rel = record(entry)
    if (rel?.type !== type) continue
    const name = record(rel.attributes)?.name
    if (typeof name === 'string' && name.trim()) return name.trim()
  }
  return null
}

/** Genre tag names (type "genre" only; localized, English preferred). */
function genreNames(tags: unknown): string[] {
  if (!Array.isArray(tags)) return []
  const names: string[] = []
  for (const entry of tags) {
    const tag = record(entry)
    const attrs = record(tag?.attributes)
    if (attrs?.type !== 'genre') continue
    const name = pickLocalized(attrs.name)
    if (name) names.push(name)
  }
  return names
}

function statusFrom(value: unknown): SourceMangaStatus {
  if (value === 'ongoing') return 'ongoing'
  if (value === 'completed') return 'completed'
  return 'unknown'
}

/** "Volume 2 - Chapter 70" when a chapter has no title of its own. */
function chapterLabel(chapter: string | null, volume: string | null): string {
  if (volume) return `Volume ${volume} - Chapter ${chapter ?? '?'}`
  return `Chapter ${chapter ?? '?'}`
}

export class MangaDexConnector extends BaseConnector {
  readonly info: SourceInfo = {
    id: 'mangadex',
    name: 'MangaDex',
    baseUrl: 'https://mangadex.org',
    language: 'multi',
    hasSearch: true
  }

  /** uploads.mangadex.org serves covers; *.mangadex.network serves chapter pages. */
  readonly imageHostSuffixes = ['mangadex.org', 'mangadex.network', 'mangadex.cloud']

  constructor(options: SourceConnectorOptions) {
    // The API answers Cloudflare challenges to browser UAs; MangaDex asks
    // clients to send a descriptive one instead.
    super({ ...options, mirrors: [MANGADEX_API], userAgent: 'MangaShelf/1.3' })
  }

  async browse(page: number): Promise<SourceListing> {
    const safePage = Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1
    const offset = (safePage - 1) * PAGE_SIZE
    const json = await this.getJson(
      `${MANGADEX_API}/manga?limit=${PAGE_SIZE}&offset=${offset}&order%5BlatestUploadedChapter%5D=desc&includes%5B%5D=cover_art`
    )
    const items = this.summaries(json.data)
    const total = finiteNumber(json.total) ?? 0
    return { items, hasMore: offset + items.length < total, page: safePage }
  }

  async search(query: string): Promise<SourceListing> {
    const trimmed = query.trim()
    if (!trimmed) return { items: [], hasMore: false, page: 1 }
    const json = await this.getJson(`${MANGADEX_API}/manga?title=${encodeURIComponent(trimmed)}&limit=${PAGE_SIZE}&includes%5B%5D=cover_art`)
    const items = this.summaries(json.data)
    const total = finiteNumber(json.total) ?? 0
    return { items, hasMore: items.length < total, page: 1 }
  }

  async details(mangaUrl: string): Promise<SourceMangaDetails> {
    const id = idFromUrl(mangaUrl, 'title')
    if (!id) throw new LookupError('not-found')
    const json = await this.getJson(
      `${MANGADEX_API}/manga/${id}?includes%5B%5D=cover_art&includes%5B%5D=author&includes%5B%5D=artist`
    )
    // The entity endpoint answers with data as a single object, not an array.
    const manga = record(Array.isArray(json.data) ? json.data[0] : json.data)
    const attrs = record(manga?.attributes)
    const title = pickLocalized(attrs?.title)
    if (!title) throw new LookupError('not-found')

    const chapters = await this.allChapters(id)
    return {
      sourceId: 'mangadex',
      url: mangaUrl,
      title,
      thumbnail: coverUrlFor(manga),
      latestChapter: chapters[0]?.title ?? null,
      description: pickLocalized(attrs?.description),
      author: relationshipName(manga, 'author'),
      artist: relationshipName(manga, 'artist'),
      genres: genreNames(attrs?.tags),
      status: statusFrom(attrs?.status),
      chapters
    }
  }

  /** A page comes from another server, under another address, each time its chapter is opened. From /data/ on it stays the same, and the file's own checksum is part of it. */
  pictureName(url: string): string {
    const page = /\/(data(?:-saver)?\/[0-9a-f]{16,}\/[^/?#]+)/.exec(url)?.[1]
    return page ? `mangadex ${page}` : url
  }

  async chapterPages(chapterUrl: string): Promise<SourceChapterPages> {
    const id = idFromUrl(chapterUrl, 'chapter')
    if (!id) throw new LookupError('not-found')
    // The at-home server answers without a "result" field, so no result check here.
    const json = await this.getJsonAny(`${MANGADEX_API}/at-home/server/${id}`)
    const baseUrl = typeof json.baseUrl === 'string' ? json.baseUrl : null
    const chapter = record(json.chapter)
    const hash = typeof chapter?.hash === 'string' ? chapter.hash : null
    const data = Array.isArray(chapter?.data) ? (chapter.data as unknown[]) : []
    const dataSuffix = typeof chapter?.dataSuffix === 'string' ? chapter.dataSuffix : ''
    if (!baseUrl || !hash || data.length === 0) throw new LookupError('not-found')
    const images = data.map((file) => `${baseUrl}/data/${hash}/${String(file)}${dataSuffix}`)
    return { chapterUrl, images }
  }

  /** Paginate the chapter feed newest-first until the last page. */
  private async allChapters(mangaId: string): Promise<SourceChapter[]> {
    const chapters: SourceChapter[] = []
    const seen = new Set<string>()
    let offset = 0
    for (let page = 0; page < MAX_FEED_PAGES; page++) {
      const json = await this.getJson(
        `${MANGADEX_API}/manga/${mangaId}/feed?limit=${FEED_PAGE_SIZE}&offset=${offset}&order%5Bchapter%5D=desc`
      )
      const batch = Array.isArray(json.data) ? json.data : []
      let added = 0
      for (const entry of batch) {
        const chapter = this.chapterFromFeed(entry)
        if (!chapter || seen.has(chapter.url)) continue
        seen.add(chapter.url)
        chapters.push(chapter)
        added++
      }
      if (batch.length < FEED_PAGE_SIZE) break
      offset += batch.length
      if (added === 0) break
    }
    return chapters
  }

  private chapterFromFeed(entry: unknown): SourceChapter | null {
    const chapter = record(entry)
    const id = typeof chapter?.id === 'string' ? chapter.id : null
    const attrs = record(chapter?.attributes)
    if (!id || !attrs) return null
    // External chapters are hosted on another site and have no pages here.
    if (typeof attrs.externalUrl === 'string' && attrs.externalUrl) return null
    const chapterNumber = typeof attrs.chapter === 'string' ? attrs.chapter : null
    const volume = typeof attrs.volume === 'string' ? attrs.volume : null
    const title = pickLocalized(attrs.title) ?? chapterLabel(chapterNumber, volume)
    const published = typeof attrs.publishAt === 'string' ? attrs.publishAt.slice(0, 10) : null
    const parsed = chapterNumber !== null ? Number(chapterNumber.replace(',', '.')) : Number.NaN
    return {
      url: `https://mangadex.org/chapter/${id}`,
      title,
      number: Number.isFinite(parsed) ? parsed : null,
      dateText: published
    }
  }

  /** Works for a listing; fan-made erotica is left out (published works with the same rating, like Berserk, stay). */
  private summaries(data: unknown): SourceMangaSummary[] {
    const items: SourceMangaSummary[] = []
    for (const entry of Array.isArray(data) ? data : []) {
      const summary = this.summarize(record(entry))
      if (summary) items.push(summary)
    }
    return items
  }

  private summarize(manga: Record<string, unknown> | null): SourceMangaSummary | null {
    const id = typeof manga?.id === 'string' ? manga.id : null
    const attrs = record(manga?.attributes)
    if (!id || !attrs) return null
    const title = pickLocalized(attrs.title)
    if (!title || isEroticFanWork(attrs)) return null
    const lastChapter = typeof attrs.lastChapter === 'string' ? attrs.lastChapter : null
    return {
      sourceId: 'mangadex',
      url: `https://mangadex.org/title/${id}`,
      title,
      thumbnail: coverUrlFor(manga),
      latestChapter: lastChapter ? `Chapter ${lastChapter}` : null
    }
  }

  /** GET and parse JSON; the API must answer result "ok". */
  private async getJson(url: string): Promise<Record<string, unknown>> {
    const entry = await this.getJsonAny(url)
    if (entry.result !== 'ok') throw new LookupError('server')
    return entry
  }

  /** GET and parse JSON without a result check (the at-home server has no result field). */
  private async getJsonAny(url: string): Promise<Record<string, unknown>> {
    const text = await this.get(url)
    try {
      const entry = record(JSON.parse(text))
      if (!entry) throw new LookupError('server')
      return entry
    } catch (error) {
      if (error instanceof LookupError) throw error
      throw new LookupError('server')
    }
  }
}

const isEroticFanWork = (attrs: Record<string, unknown>): boolean =>
  attrs.contentRating === 'erotica' && Array.isArray(attrs.tags) &&
  attrs.tags.some((tag) => pickLocalized(record(record(tag)?.attributes)?.name) === 'Doujinshi')
