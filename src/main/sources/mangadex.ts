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
 *  - Chapters:  GET /manga/{uuid}/feed?limit=100&offset=N&order[chapter]=desc
 *               &translatedLanguage[]=ar&translatedLanguage[]=en. Without a
 *               language the feed mixes them all (one work: 4,615 rows in 22
 *               languages for 404 chapters), so a work is read in ONE language:
 *               Arabic when it has at least half of the chapters, else English,
 *               else the one with the most. Of several uploads of a chapter the
 *               one by the team with the most chapters counts.
 *               Chapters with an externalUrl live on another site and have no
 *               pages through this API — they are skipped for now.
 *  - Newest:    GET /chapter?limit=100&order[readableAt]=desc — the last chapters
 *               of all works with the id of their work.
 *  - Pages:     GET /at-home/server/{uuid} → { baseUrl, chapter: { hash, data,
 *               dataSuffix } }; images are {baseUrl}/data/{hash}/{file}{suffix}.
 *
 * The existing MangaDexClient (src/main/mangadex.ts) stays untouched: it serves
 * the cover pipeline. This connector is the browse/read surface.
 */
import { LookupError } from '../lookup'
import { kindFromLanguage } from '../../shared/kinds'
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

/** Genre tag names (group "genre" only; localized, English preferred). */
function genreNames(tags: unknown): string[] {
  if (!Array.isArray(tags)) return []
  const names: string[] = []
  for (const entry of tags) {
    const tag = record(entry)
    const attrs = record(tag?.attributes)
    if (attrs?.group !== 'genre') continue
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

/** "Chapter 70 - Its name", or "Volume 2 - Chapter 70" when it has none. */
function chapterLabel(chapter: string | null, volume: string | null, name: string | null): string {
  if (chapter === null) return name ?? (volume ? `Volume ${volume}` : 'Oneshot')
  if (name) return `Chapter ${chapter} - ${name}`
  return volume ? `Volume ${volume} - Chapter ${chapter}` : `Chapter ${chapter}`
}

/** The languages a work is looked for in, the first choice first. */
const WANTED_LANGUAGES = ['ar', 'en']

/** One uploaded chapter, before the language is chosen. */
interface Upload {
  chapter: SourceChapter
  language: string | null
  team: string | null
}

/** One language for the whole work: Arabic if it is at least half of what English has, else English, else the fullest. */
function chooseLanguage(uploads: Upload[]): string | null {
  const counts = new Map<string, Set<string>>()
  for (const { language, chapter } of uploads) {
    if (!language) continue
    counts.set(language, (counts.get(language) ?? new Set()).add(String(chapter.number ?? chapter.url)))
  }
  const size = (language: string): number => counts.get(language)?.size ?? 0
  if (size('ar') > 0 && size('ar') * 2 >= size('en')) return 'ar'
  if (size('en') > 0) return 'en'
  return [...counts.keys()].sort((a, b) => size(b) - size(a))[0] ?? null
}

/** Each chapter once, by the team that did the most of them. */
function onePerChapter(uploads: Upload[]): SourceChapter[] {
  const done = new Map<string | null, number>()
  for (const { team } of uploads) done.set(team, (done.get(team) ?? 0) + 1)
  const best = new Map<string, Upload>()
  for (const upload of uploads) {
    const key = String(upload.chapter.number ?? upload.chapter.url)
    const other = best.get(key)
    if (!other || done.get(upload.team)! > done.get(other.team)!) best.set(key, upload)
  }
  const kept = new Set(best.values())
  return uploads.filter((upload) => kept.has(upload)).map((upload) => upload.chapter)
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

    const spoken = Array.isArray(attrs?.availableTranslatedLanguages) ? attrs.availableTranslatedLanguages : null
    const chapters = await this.allChapters(id, spoken && !WANTED_LANGUAGES.some((language) => spoken.includes(language)) ? [] : WANTED_LANGUAGES)
    const language = chapters.find((chapter) => chapter.language)?.language
    const kind = kindFromLanguage(typeof attrs?.originalLanguage === 'string' ? attrs.originalLanguage : null)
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
      ...(language ? { language } : {}),
      ...(kind ? { kind } : {}),
      chapters
    }
  }

  /** A page comes from another server, under another address, each time its chapter is opened. From /data/ on it stays the same, and the file's own checksum is part of it. */
  pictureName(url: string): string {
    const page = /\/(data(?:-saver)?\/[0-9a-f]{16,}\/[^/?#]+)/.exec(url)?.[1]
    return page ? `mangadex ${page}` : url
  }

  /** The last chapters of all works: their works, with the time. Titles and covers are not asked for. */
  async newest(): Promise<SourceListing> {
    const wanted = WANTED_LANGUAGES.map((language) => `&translatedLanguage%5B%5D=${language}`).join('')
    const json = await this.getJson(`${MANGADEX_API}/chapter?limit=100&order%5BreadableAt%5D=desc${wanted}`)
    const items = new Map<string, SourceMangaSummary>()
    for (const entry of Array.isArray(json.data) ? json.data : []) {
      const upload = this.uploadFromFeed(entry)
      const relations = Array.isArray(record(entry)?.relationships) ? (record(entry)!.relationships as unknown[]) : []
      const work = relations.map(record).find((relation) => relation?.type === 'manga')?.id
      const readable = record(record(entry)?.attributes)?.readableAt
      const latestAt = typeof readable === 'string' ? Date.parse(readable) : Number.NaN
      if (!upload || typeof work !== 'string' || items.has(work) || Number.isNaN(latestAt)) continue
      items.set(work, { sourceId: 'mangadex', url: `https://mangadex.org/title/${work}`, title: work, thumbnail: null, latestChapter: upload.chapter.title, latestAt })
    }
    return { items: [...items.values()], hasMore: false, page: 1 }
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

  /** The chapter feed newest-first until its last page, in one language, each chapter once. */
  private async allChapters(mangaId: string, languages: string[]): Promise<SourceChapter[]> {
    const uploads: Upload[] = []
    const seen = new Set<string>()
    const wanted = languages.map((language) => `&translatedLanguage%5B%5D=${language}`).join('')
    let offset = 0
    for (let page = 0; page < MAX_FEED_PAGES; page++) {
      const json = await this.getJson(
        `${MANGADEX_API}/manga/${mangaId}/feed?limit=${FEED_PAGE_SIZE}&offset=${offset}&order%5Bchapter%5D=desc${wanted}`
      )
      const batch = Array.isArray(json.data) ? json.data : []
      let added = 0
      for (const entry of batch) {
        const upload = this.uploadFromFeed(entry)
        if (!upload || seen.has(upload.chapter.url)) continue
        seen.add(upload.chapter.url)
        uploads.push(upload)
        added++
      }
      if (batch.length < FEED_PAGE_SIZE) break
      offset += batch.length
      if (added === 0) break
    }
    const language = chooseLanguage(uploads)
    return onePerChapter(language === null ? uploads : uploads.filter((upload) => upload.language === language))
  }

  private uploadFromFeed(entry: unknown): Upload | null {
    const chapter = record(entry)
    const id = typeof chapter?.id === 'string' ? chapter.id : null
    const attrs = record(chapter?.attributes)
    if (!id || !attrs) return null
    // External chapters are hosted on another site and have no pages here.
    if (typeof attrs.externalUrl === 'string' && attrs.externalUrl) return null
    const chapterNumber = typeof attrs.chapter === 'string' && attrs.chapter.trim() ? attrs.chapter.trim() : null
    const volume = typeof attrs.volume === 'string' && attrs.volume.trim() ? attrs.volume.trim() : null
    const name = typeof attrs.title === 'string' ? attrs.title.trim() || null : null
    const language = typeof attrs.translatedLanguage === 'string' ? attrs.translatedLanguage : null
    const relations = Array.isArray(chapter?.relationships) ? chapter.relationships.map(record) : []
    const team = relations.find((relation) => relation?.type === 'scanlation_group')?.id
    const parsed = chapterNumber !== null ? Number(chapterNumber.replace(',', '.')) : Number.NaN
    return {
      chapter: {
        url: `https://mangadex.org/chapter/${id}`,
        title: chapterLabel(chapterNumber, volume, name),
        number: Number.isFinite(parsed) ? parsed : null,
        dateText: typeof attrs.publishAt === 'string' ? attrs.publishAt.slice(0, 10) : null,
        ...(language ? { language } : {})
      },
      language,
      team: typeof team === 'string' ? team : null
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
    const kind = kindFromLanguage(typeof attrs.originalLanguage === 'string' ? attrs.originalLanguage : null)
    return {
      sourceId: 'mangadex',
      url: `https://mangadex.org/title/${id}`,
      title,
      thumbnail: coverUrlFor(manga),
      latestChapter: lastChapter ? `Chapter ${lastChapter}` : null,
      ...(kind ? { kind } : {})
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
