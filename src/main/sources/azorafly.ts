/**
 * Azora (ازورا مانجا) connector — the azorafly.com "VComics" platform.
 *
 * How the site works (verified against the live site, December 2026):
 *  - Platform: custom VComics/Vastro app, server-rendered with TanStack
 *    Router. Every page embeds its data in an inline `$_TSR.router=($R=>…)`
 *    script; a JSON catalog API backs browsing and search.
 *  - Catalog:  GET /api/query?page={n}&perPage={20}&orderBy=latestUploadedChapter
 *              &orderDirection=desc answers {posts, totalCount}. Each post has
 *              slug, postTitle, featuredImage, genres[], and a two-chapter
 *              newest-first preview (with isLocked/price). 20 per page = one
 *              UI page, so no page merging is needed.
 *  - Search:   the same endpoint with &searchTerm={query}. Latin queries filter
 *              correctly; the site ignores the term for Arabic text and answers
 *              the full catalog (site titles are Latin, so this is its own limit).
 *  - Details:  GET /series/{slug} — the SSR page embeds the series object:
 *              postTitle, postContent (the description, with \r\n escapes),
 *              featuredImage, seriesStatus, genres:$R[..]=[…], author/artist —
 *              plus initialChapters:$R[..]=[…] holding EVERY chapter object
 *              ({id, slug:"chapter-N", number, title, createdAt, isLocked,…}).
 *  - Chapters: newest-first. Recent chapters carry isLocked:!0 with a coin
 *              price; locked chapters render no page images, so they yield an
 *              empty page list (the app shows them as empty chapters).
 *  - Pages:    GET /series/{slug}/chapter-N — free chapters SSR the reader:
 *              every page is an <img src> plus a preload link on
 *              storage.azorafly.com whose file name is a plain number
 *              ("1.jpg"); that numeric name separates pages from covers and
 *              site art (uuid names). The embedded readerImages (displaySrc)
 *              values are the fallback.
 *
 * The sibling domain azoramanga.net (Madara) answers a Cloudflare challenge
 * (403) on every page but the home page, so it is not used as a mirror.
 */
import { releaseTime } from '../../shared/release-time'
import { LookupError } from '../lookup'
import {
  allText,
  attr,
  BaseConnector,
  decodeHtmlEntities,
  firstText,
  isRealImageUrl,
  pageSizes,
  statedSize,
  type SourceConnectorOptions
} from './base'
import type {
  SourceChapter,
  SourceChapterPages,
  SourceInfo,
  SourceListing,
  SourceMangaDetails,
  SourceMangaStatus,
  SourceMangaSummary
} from '../../shared/sources'

/** The only live Azora domain (azoramanga.net is behind a Cloudflare challenge). */
export const AZORA_BASE = 'https://azorafly.com'

/** Items per UI page; the API answers perPage=20 directly. */
const PAGE_SIZE = 20

/** A chapter object inside the catalog API's two-chapter preview. */
interface ApiChapterPreview {
  number?: unknown
  title?: unknown
  createdAt?: unknown
}

export class AzoraConnector extends BaseConnector {
  readonly info: SourceInfo = {
    id: 'azorafly',
    name: 'Azora — ازورا مانجا',
    baseUrl: AZORA_BASE,
    language: 'ar',
    hasSearch: true
  }

  /** storage.azorafly.com serves covers and pages; it ends with this suffix. */
  readonly imageHostSuffixes = ['azorafly.com']

  constructor(options: SourceConnectorOptions) {
    super({ ...options, mirrors: options.mirrors ?? [AZORA_BASE] })
  }

  /** One UI page of the catalog: the API answers perPage=20 directly. */
  async browse(page: number): Promise<SourceListing> {
    const safePage = Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1
    return this.catalog(
      `page=${safePage}&perPage=${PAGE_SIZE}&orderBy=latestUploadedChapter&orderDirection=desc`,
      safePage
    )
  }

  /** Search results page 1 only (the UI does not page search). */
  async search(query: string): Promise<SourceListing> {
    const trimmed = query.trim()
    if (!trimmed) return { items: [], hasMore: false, page: 1 }
    return this.catalog(`page=1&perPage=${PAGE_SIZE}&searchTerm=${encodeURIComponent(trimmed)}`, 1)
  }

  /** One /api/query call, mapped to a listing. */
  private async catalog(query: string, page: number): Promise<SourceListing> {
    const text = await this.get(`${this.base}/api/query?${query}`)
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      throw new LookupError('server')
    }
    const root = parsed && typeof parsed === 'object' ? (parsed as { posts?: unknown; totalCount?: unknown }) : {}
    const posts = Array.isArray(root.posts) ? root.posts : []
    const items: SourceMangaSummary[] = []
    for (const post of posts) {
      const summary = this.toSummary(post)
      if (summary) items.push(summary)
    }
    const total = typeof root.totalCount === 'number' && Number.isFinite(root.totalCount) ? root.totalCount : 0
    return { items, hasMore: page * PAGE_SIZE < total, page }
  }

  /** One catalog post → a work summary; the preview's first chapter is the latest. */
  private toSummary(post: unknown): SourceMangaSummary | null {
    if (!post || typeof post !== 'object') return null
    const record = post as Record<string, unknown>
    const slug = typeof record.slug === 'string' ? record.slug : ''
    const title = typeof record.postTitle === 'string' ? decodeHtmlEntities(record.postTitle).trim() : ''
    if (!slug || !title) return null
    const chapters = Array.isArray(record.chapters) ? record.chapters : []
    const latest = chapters[0] as ApiChapterPreview | undefined
    const latestAt = typeof latest?.createdAt === 'string' ? releaseTime(latest.createdAt, this.now()) : null
    return {
      sourceId: 'azorafly',
      url: `${this.base}/series/${slug}`,
      title,
      thumbnail: typeof record.featuredImage === 'string' && record.featuredImage.trim() ? record.featuredImage.trim() : null,
      latestChapter: latest && typeof latest === 'object' ? chapterLabel(latest) : null,
      ...(latestAt ? { latestAt } : {})
    }
  }

  async details(mangaUrl: string): Promise<SourceMangaDetails> {
    const html = await this.get(mangaUrl)
    const title =
      embeddedString(html, 'postTitle') ??
      firstText(html, /<meta[^>]+property="og:title"[^>]+content="([^"]+)"/) ??
      null
    if (!title) throw new LookupError('not-found')

    const cover =
      embeddedString(html, 'featuredImage') ??
      firstText(html, /<meta[^>]+property="og:image"[^>]+content="([^"]+)"/) ??
      null

    const description =
      embeddedString(html, 'postContent') ??
      firstText(html, /<meta[^>]+name="description"[^>]+content="([^"]+)"/) ??
      null

    const genres = this.parseGenres(html)
    const status = parseStatus(embeddedString(html, 'seriesStatus'))
    const author = allText(html, /(?<![A-Za-z])author:"((?:[^"\\]|\\.)*)"/g)[0] ?? null
    const artist = allText(html, /(?<![A-Za-z])artist:"((?:[^"\\]|\\.)*)"/g)[0] ?? null

    const slug = seriesSlugFromUrl(mangaUrl)
    const chapters = this.parseChapters(html, slug)

    const summary: SourceMangaSummary = {
      sourceId: 'azorafly',
      url: mangaUrl,
      title,
      thumbnail: cover,
      latestChapter: chapters[0]?.title ?? null
    }
    return { ...summary, description, author, artist, genres, status, chapters }
  }

  async chapterPages(chapterUrl: string): Promise<SourceChapterPages> {
    const html = await this.get(chapterUrl)
    const images: string[] = []
    const seen = new Set<string>()
    // Free chapters SSR the reader: every page is an <img src> and a preload
    // link. Page files are named with plain numbers ("1.jpg"), which separates
    // them from covers and site art (uuid names).
    const candidates: string[] = []
    const stated = new Map<string, ReturnType<typeof statedSize>>()
    for (const match of html.matchAll(/<img[^>]*>/g)) {
      const src = attr(match[0], 'src')?.trim()
      if (!src) continue
      candidates.push(src)
      stated.set(src, statedSize(attr(match[0], 'width'), attr(match[0], 'height')))
    }
    for (const match of html.matchAll(/<link[^>]*>/g)) {
      const tag = match[0]
      if (!/rel="preload"/.test(tag) || !/as="image"/.test(tag)) continue
      const href = attr(tag, 'href')
      if (href) candidates.push(href.trim())
    }
    for (const url of candidates) {
      if (!isRealImageUrl(url) || !isNumberedPageUrl(url) || seen.has(url)) continue
      seen.add(url)
      images.push(url)
    }
    if (images.length === 0) {
      // Fallback: the embedded readerImages list (displaySrc values).
      for (const url of allText(html, /displaySrc:"(https[^"]+)"/g)) {
        if (!isRealImageUrl(url) || seen.has(url)) continue
        seen.add(url)
        images.push(url)
      }
    }
    return { chapterUrl, images, ...pageSizes(images.map((url) => stated.get(url) ?? null)) }
  }

  /**
   * Series genres: consecutive {id, name, color} objects right after the
   * `genres:$R[..]=[` array opening (each object may itself be a $R[..]
   * reference). Scanning stops at the first object without a name, which is
   * the array's closing bracket.
   */
  private parseGenres(html: string): string[] {
    const anchor = /genres:\$R\[\d+\]=\[/.exec(html) ?? /genres:\[/.exec(html)
    if (!anchor) return []
    const names: string[] = []
    let position = anchor.index + anchor[0].length
    const objectPattern = /(?:\$R\[\d+\]=)?\{([^{}]*)\}/y
    const commaGap = /\s*,\s*/y
    for (;;) {
      objectPattern.lastIndex = position
      const object = objectPattern.exec(html)
      if (!object) break
      const name = /name:"((?:[^"\\]|\\.)*)"/.exec(object[1])
      const value = name ? unescapeJsString(name[1]).trim() : ''
      if (!value) break
      names.push(value)
      position = objectPattern.lastIndex
      commaGap.lastIndex = position
      if (!commaGap.exec(html)) break
      position = commaGap.lastIndex
    }
    return names
  }

  /**
   * The complete chapter list lives in the SSR page's embedded router data:
   * `{id:123, slug:"chapter-9", number:9, title:""|"…"|null, …}` objects,
   * newest-first. Duplicates (the same slug referenced twice) are dropped.
   */
  private parseChapters(html: string, slug: string | null): SourceChapter[] {
    const chapters: SourceChapter[] = []
    const seen = new Set<string>()
    const pattern = /\{id:(\d+),slug:"(chapter-[^"]+)",number:(null|[\d.]+),title:(?:"((?:[^"\\]|\\.)*)"|null)/g
    for (const match of html.matchAll(pattern)) {
      const chapterSlug = match[2]
      if (seen.has(chapterSlug)) continue
      seen.add(chapterSlug)
      const number = match[3] === 'null' ? null : Number(match[3])
      const title = match[4] ? unescapeJsString(match[4]) : null
      const after = html.slice(match.index + match[0].length, match.index + match[0].length + 300)
      const createdAt = firstText(after, /createdAt:"([^"]*)"/)
      chapters.push({
        url: slug ? `${this.base}/series/${slug}/${chapterSlug}` : chapterSlug,
        title: chapterTitle(number !== null && Number.isFinite(number) ? number : null, title),
        number: number !== null && Number.isFinite(number) ? number : null,
        dateText: createdAt
      })
    }
    return chapters
  }
}

/** "12 - العنوان" / "الفصل 12" / the title alone, from an API preview chapter. */
function chapterLabel(chapter: ApiChapterPreview): string | null {
  const number = typeof chapter.number === 'number' && Number.isFinite(chapter.number) ? chapter.number : null
  const title = typeof chapter.title === 'string' ? chapter.title.trim() : ''
  if (number !== null && title) return `${number} - ${title}`
  if (number !== null) return `الفصل ${number}`
  return title || null
}

/** The same label rule for the embedded chapter objects. */
function chapterTitle(number: number | null, title: string | null): string {
  const trimmed = title?.trim() || null
  if (number !== null && trimmed) return `${number} - ${trimmed}`
  if (number !== null) return `الفصل ${number}`
  return trimmed ?? 'فصل'
}

/** ONGOING/COMPLETED from the embedded seriesStatus field; anything else is unknown. */
function parseStatus(raw: string | null): SourceMangaStatus {
  if (!raw) return 'unknown'
  const value = raw.toUpperCase()
  if (value === 'ONGOING') return 'ongoing'
  if (value === 'COMPLETED') return 'completed'
  return 'unknown'
}

/**
 * The first capture group of `key:"…"` in the embedded router data, with JS
 * string escapes undone; null when absent or empty.
 */
function embeddedString(html: string, key: string): string | null {
  const match = new RegExp(`${key}:"((?:[^"\\\\]|\\\\.)*)"`).exec(html)
  if (!match) return null
  const value = unescapeJsString(match[1]).trim()
  return value || null
}

/** Undo the JS string escapes the router serializer uses (\r\n, \xHH, \uHHHH, \"). */
function unescapeJsString(text: string): string {
  return decodeHtmlEntities(
    text
      .replace(/\\x([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\u([0-9a-f]{4})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\r/g, '\r')
      .replace(/\\n/g, '\n')
      .replace(/\\t/g, '\t')
      .replace(/\\(["'/\\])/g, '$1')
  )
}

/** True when the URL's last path segment is a plain number ("…/12.jpg"). */
function isNumberedPageUrl(url: string): boolean {
  return /\/\d+\.(?:jpe?g|png|webp|gif)$/i.test(url)
}

/** The slug segment of a /series/{slug} URL. */
function seriesSlugFromUrl(mangaUrl: string): string | null {
  try {
    const match = /\/series\/([^/?#]+)/.exec(new URL(mangaUrl).pathname)
    return match ? decodeURIComponent(match[1]) : null
  } catch {
    return null
  }
}