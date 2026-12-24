/**
 * Weeb Central connector — a server-rendered site (htmx + Alpine) that serves
 * small HTML fragments for everything dynamic.
 *
 * How the site works (verified against the live site, December 2026):
 *  - Newest:    GET /latest-updates/{n} — a fragment of 32 <article>s, the work that
 *               changed last first: a /series/{id}/{slug} link with the cover, a
 *               /chapters/{id} link with the title, the chapter's name and a
 *               <time datetime>. This is what "New on Weeb Central" shows.
 *  - Catalog:   GET /search/data?display_mode=Minimal+Display&limit=32&offset={n}
 *               — an HTML fragment of <article> cards; each card has an
 *               <a href="https://weebcentral.com/series/{id}/{slug}"> whose
 *               text is the title in an <h2>. The endpoint ignores `limit` and
 *               answers up to 32 cards; the connector shows a 20-item window
 *               (offset steps by 20) so every source pages the same size. Past
 *               the end of the catalog the site answers with an empty alert
 *               fragment. Only used when the newest list shows nothing.
 *  - Search:    GET /search/data?text={query}&display_mode=Minimal+Display&limit=32&offset=0
 *               — the same card markup.
 *  - Details:   GET /series/{id}/{slug} — <h1> title, og:image cover, and
 *               <strong>-labelled list items: Description (a <p>), Author(s),
 *               Tags(s) (genre links) and Status (Ongoing/Complete).
 *  - Chapters:  GET /series/{id}/full-chapter-list — one large fragment
 *               (newest-first) of <a href="/chapters/{id}"> rows; each row has
 *               the chapter title in the first <span> inside
 *               <span class="grow..."> and the date in a <time datetime="...">
 *               attribute. One request covers every chapter.
 *  - Pages:     the chapter page renders its images with JavaScript, but they
 *               are also served as a fragment at GET /chapters/{id}/images —
 *               one <img alt="Page N" src="..."> per page, in reading order.
 *
 * The site has a single domain (no mirrors). Covers live on a separate CDN
 * (temp.compsci88.com) at a path derived from the series id, so catalog items
 * can carry a cover without a second request per item.
 */
import { releaseTime } from '../../shared/release-time'
import { LookupError } from '../lookup'
import {
  allText,
  attr,
  BaseConnector,
  chapterNumberFromTitle,
  firstText,
  isRealImageUrl,
  stripTags
} from './base'
import { withCountedNames } from './counted-names'
import type {
  SourceChapter,
  SourceChapterPages,
  SourceInfo,
  SourceListing,
  SourceMangaDetails,
  SourceMangaStatus,
  SourceMangaSummary
} from '../../shared/sources'

/** The site's single origin. */
export const WEEB_CENTRAL_BASE = 'https://weebcentral.com'

/** Items shown per catalog/search page (the endpoint answers up to 32 cards). */
const PAGE_SIZE = 20

/** The `limit` the endpoint is asked for; it ignores it today and answers 32. */
const ENDPOINT_LIMIT = 32

/** Cover CDN fallback path; the series id makes the URL deterministic. */
const COVER_FALLBACK_PREFIX = 'https://temp.compsci88.com/cover/fallback/'

export class WeebCentralConnector extends BaseConnector {
  readonly info: SourceInfo = {
    id: 'weeb-central',
    name: 'Weeb Central',
    baseUrl: WEEB_CENTRAL_BASE,
    language: 'en',
    hasSearch: true
  }

  /**
   * Covers come from temp.compsci88.com; chapter scans from a per-publisher
   * CDN (planeptune.us, lastation.us, lowee.us seen so far).
   */
  readonly imageHostSuffixes = ['weebcentral.com', 'compsci88.com', 'planeptune.us', 'lastation.us', 'lowee.us']

  /** The origin to build request URLs from; mirrors are unused (single domain). */
  private get origin(): string {
    return this.base || WEEB_CENTRAL_BASE
  }

  /** The works that changed last; the plain catalog when that list is empty. */
  async browse(page: number): Promise<SourceListing> {
    const safePage = Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1
    const html = await this.get(`${this.origin}/latest-updates/${safePage}`).catch((error) => {
      if (error instanceof LookupError && error.code === 'not-found') return ''
      throw error
    })
    const newest = this.parseNewest(html, safePage)
    return newest.items.length > 0 ? newest : this.catalog(safePage)
  }

  private async catalog(safePage: number): Promise<SourceListing> {
    const url = `${this.origin}/search/data?display_mode=Minimal+Display&limit=${ENDPOINT_LIMIT}&offset=${(safePage - 1) * PAGE_SIZE}`
    const html = await this.get(url)
    return this.parseCards(html, safePage)
  }

  async search(query: string): Promise<SourceListing> {
    const trimmed = query.trim()
    if (!trimmed) return { items: [], hasMore: false, page: 1 }
    const url = `${this.origin}/search/data?text=${encodeURIComponent(trimmed)}&display_mode=Minimal+Display&limit=${ENDPOINT_LIMIT}&offset=0`
    const html = await this.get(url)
    return this.parseCards(html, 1)
  }

  async details(mangaUrl: string): Promise<SourceMangaDetails> {
    const html = await this.get(mangaUrl)
    const title = extractTitle(html)
    if (!title) throw new LookupError('not-found')

    const cover =
      firstText(html, /<meta[^>]+property="og:image"[^>]+content="([^"]+)"/) ??
      firstText(html, /<meta[^>]+content="([^"]+)"[^>]+property="og:image"/)

    const description =
      stripTags(firstText(html, /<strong>\s*Description\s*<\/strong>\s*<p[^>]*>([\s\S]*?)<\/p>/) ?? '') || null

    const tagBlock = firstText(html, /<strong>\s*Tags\(s\):\s*<\/strong>([\s\S]*?)<\/li>/) ?? ''
    const genres = allText(tagBlock, /<a[^>]*>([^<]+)<\/a>/g)

    const author =
      stripTags(firstText(html, /<strong>\s*Author\(s\):\s*<\/strong>([\s\S]*?)<\/li>/) ?? '') || null

    const seriesId = seriesIdFrom(mangaUrl)
    const chapters = seriesId ? await this.allChapters(seriesId) : []

    const summary: SourceMangaSummary = {
      sourceId: 'weeb-central',
      url: mangaUrl,
      title,
      thumbnail: cover,
      latestChapter: chapters[0]?.title ?? null
    }
    return { ...summary, description, author, artist: null, genres, status: this.parseStatus(html), chapters }
  }

  async chapterPages(chapterUrl: string): Promise<SourceChapterPages> {
    const target = absoluteUrl(chapterUrl, this.origin)
    if (!target) throw new LookupError('not-found')
    // The chapter page itself renders its images with JavaScript; the same
    // images are served as a fragment at {chapter path}/images.
    const url = new URL(target)
    url.pathname = `${url.pathname.replace(/\/+$/, '')}/images`
    url.search = ''
    url.hash = ''
    const html = await this.get(url.href)

    const images: string[] = []
    const seen = new Set<string>()
    for (const match of html.matchAll(/<img[^>]*>/g)) {
      const tag = match[0]
      // Page images carry alt="Page N"; anything else (logos, placeholders) is skipped.
      if (!/alt="[^"]*page/i.test(tag)) continue
      const src = attr(tag, 'src')?.trim()
      if (!src || !isRealImageUrl(src) || seen.has(src)) continue
      seen.add(src)
      images.push(src)
    }
    return { chapterUrl, images }
  }

  /**
   * The complete chapter list lives at /series/{id}/full-chapter-list: one
   * large fragment, newest-first. A single request covers every chapter.
   */
  private async allChapters(seriesId: string): Promise<SourceChapter[]> {
    const html = await this.get(`${this.origin}/series/${seriesId}/full-chapter-list`)
    return withCountedNames(this.parseChapterRows(html))
  }

  /** The newest list: a work that brought several chapters is there several times, and counts once. */
  private parseNewest(html: string, page: number): SourceListing {
    const items = new Map<string, SourceMangaSummary>()
    let cards = 0
    for (const [card] of html.matchAll(/<article\b[\s\S]*?<\/article>/g)) {
      const link = /href="([^"]*\/series\/([^"/]+)\/[^"]*)"/.exec(card)
      const target = link && absoluteUrl(link[1].trim(), this.origin)
      const title = firstText(card, /<article[^>]*\bdata-tip="([^"]+)"/) ?? firstText(card, /<img[^>]*\balt="([^"]+?)(?: cover)?"/)
      if (!link || !target || !title) continue
      cards++
      if (items.has(link[2])) continue
      const latestAt = releaseTime(firstText(card, /<time[^>]*datetime="([^"]+)"/), this.now())
      items.set(link[2], {
        sourceId: 'weeb-central',
        url: target,
        title,
        thumbnail: `${COVER_FALLBACK_PREFIX}${link[2]}.jpg`,
        latestChapter: firstText(card, /<span[^>]*>\s*([^<]{1,80}?)\s*<\/span>/),
        ...(latestAt ? { latestAt } : {})
      })
    }
    return { items: [...items.values()], hasMore: cards >= PAGE_SIZE, page }
  }

  /** Every chapter row in document order (the site lists them newest-first). */
  private parseChapterRows(html: string): SourceChapter[] {
    const chapters: SourceChapter[] = []
    const seen = new Set<string>()
    for (const match of html.matchAll(/<a[^>]*href="(\/chapters\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/g)) {
      const url = absoluteUrl(match[1], this.origin)
      if (!url || seen.has(url)) continue
      const title = chapterTitleFromRow(match[2])
      if (!title) continue
      seen.add(url)
      const dateText = firstText(match[0], /<time[^>]*datetime="([^"]+)"/)
      chapters.push({ url, title, number: chapterNumberOf(title), dateText })
    }
    return chapters
  }

  /**
   * Catalog/search cards: any anchor pointing at a /series/{id}/{slug} page.
   * Covers are derived from the series id (the CDN path is deterministic). The
   * endpoint answers up to 32 cards whatever `limit` says; a 20-item window is
   * shown and the offset steps by 20, so pages tile without gaps or repeats.
   */
  private parseCards(html: string, page: number): SourceListing {
    const items: SourceMangaSummary[] = []
    const seen = new Set<string>()
    for (const match of html.matchAll(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)) {
      const target = absoluteUrl(match[1].trim(), this.origin)
      if (!target) continue
      const segments = new URL(target).pathname.replace(/\/+$/, '').split('/')
      // Work pages are /series/{id}/{slug} — not the catalog root or search links.
      if (segments.length !== 4 || segments[1] !== 'series') continue
      const id = segments[2]
      if (seen.has(id)) continue
      const title = stripTags(match[2])
      if (!title) continue
      seen.add(id)
      items.push({
        sourceId: 'weeb-central',
        url: target,
        title,
        thumbnail: `${COVER_FALLBACK_PREFIX}${id}.jpg`,
        latestChapter: null
      })
    }
    return { items: items.slice(0, PAGE_SIZE), hasMore: items.length > PAGE_SIZE, page }
  }

  /** "Status: Ongoing/Complete" from the labelled list item. */
  private parseStatus(html: string): SourceMangaStatus {
    const text = stripTags(firstText(html, /<strong>\s*Status:\s*<\/strong>([\s\S]*?)<\/li>/) ?? '').toLowerCase()
    if (/ongoing/.test(text)) return 'ongoing'
    if (/complet/.test(text)) return 'completed'
    return 'unknown'
  }
}

/** The work title: the page <h1>, else the og:title without its site suffix. */
function extractTitle(html: string): string | null {
  const heading = stripTags(firstText(html, /<h1[^>]*>([\s\S]*?)<\/h1>/) ?? '')
  if (heading) return heading
  const og = firstText(html, /<meta property="og:title" content="([^"]+)"/)
  if (!og) return null
  return og.split('|')[0].trim() || null
}

/** "Chapter 686.5": the first text span inside a chapter row's grow block. */
function chapterTitleFromRow(row: string): string | null {
  const title = firstText(row, /class="grow[^"]*"[^>]*>\s*<span[^>]*>\s*([^<]+?)\s*<\/span>/)
  return title ?? (stripTags(row) || null)
}

/** "686.5" from "Chapter 686.5"; bare numbers fall back to the shared helper. */
function chapterNumberOf(title: string): number | null {
  const match = /\b(?:chapter|ch)\s*(\d+(?:\.\d+)?)/i.exec(title)
  if (match) {
    const value = Number(match[1])
    return Number.isFinite(value) ? value : null
  }
  return chapterNumberFromTitle(title)
}

/** The id segment of a /series/{id}/{slug} URL; null for anything else. */
function seriesIdFrom(mangaUrl: string): string | null {
  try {
    const segments = new URL(mangaUrl).pathname.replace(/\/+$/, '').split('/')
    if (segments.length >= 3 && segments[1] === 'series' && segments[2]) return segments[2]
  } catch {
    /* not an absolute URL */
  }
  return null
}

/** Absolute URL for an href (root-relative allowed), resolved against `origin`; null when unusable. */
function absoluteUrl(href: string, origin: string): string | null {
  try {
    return new URL(href, origin).href
  } catch {
    return null
  }
}