/**
 * 3asq (مانجا العاشق) connector — WordPress + Madara theme + WP-Manga plugin.
 *
 * How the site works (verified against the live site, December 2026):
 *  - Catalog:   GET /manga/ (page 1) or /manga/page/{n}/ — the archive lists
 *               ~10 works per page (verified December 2026), each item has a
 *               <div class="post-title"> with an <a> to the work, and a
 *               <picture>/<source srcset> cover above it. Below the title are the
 *               two newest chapters with their time (.list-chapter). A team's badge
 *               can stand in the title block before the work's own link. Browse merges
 *               two site pages so every source shows the same 20 per UI page.
 *  - Search:    GET /?s={query}&post_type=wp-manga — same item markup.
 *  - Details:   GET /manga/{slug}/ — <h1> title, og:image cover, .genres-content,
 *               .summary__content description, .post-status items (الحالة).
 *  - Chapters:  NOT in the page HTML. The page has <div id="manga-chapters-holder"
 *               data-id="{mangaId}"> and script.js loads it with
 *               POST /manga/{slug}/ajax/chapters/?t={page} (50 chapters per page,
 *               "ليس للمانجا أي فصول بعد." when the list is exhausted).
 *  - Pages:     GET /manga/{slug}/{chapter}/ — <img class="wp-manga-chapter-img">
 *               where the first image has src and the rest carry data-src
 *               (with a leading space); placeholders use dflazy.jpg.
 *
 * The site rotates domains (3asq.online / .org / .com); all three serve the same
 * paths, so they are passed to BaseConnector as mirrors.
 */
import { releaseTime } from '../../shared/release-time'
import { LookupError } from '../lookup'
import {
  allText,
  attr,
  BaseConnector,
  chapterNumberFromTitle,
  coverSrcsetUrl,
  firstText,
  isRealImageUrl,
  pageSizes,
  statedSize,
  stripTags,
  type SourceConnectorOptions
} from './base'
import type { SourceInfo, SourceListing, SourceMangaDetails, SourceMangaStatus, SourceChapter, SourceChapterPages, SourceMangaSummary } from '../../shared/sources'

/** Mirrors in preference order; the first is the default base. */
export const THREE_ASY_BASES = ['https://3asq.online', 'https://3asq.org', 'https://3asq.com']

/** Safety cap: 60 pages × 50 chapters = 3000 chapters, far beyond any real work. */
const MAX_CHAPTER_PAGES = 60

/** Items shown per UI page; the site's archive answers ~10, so two pages merge. */
const PAGE_SIZE = 20

export class ThreeAsqConnector extends BaseConnector {
  readonly info: SourceInfo = {
    id: '3asq',
    name: '3asq — العاشق',
    baseUrl: THREE_ASY_BASES[0],
    language: 'ar',
    hasSearch: true
  }

  readonly imageHostSuffixes = ['3asq.online', '3asq.org', '3asq.com']

  constructor(options: SourceConnectorOptions) {
    super({ ...options, mirrors: options.mirrors ?? THREE_ASY_BASES })
  }

  /**
   * One UI page of the catalog. The archive lists ~10 works per site page, so
   * UI page N reads site pages 2N-1 and 2N and merges them (deduped) into the
   * 20 items every source shows. The merge stops early when the first page is
   * already full or the catalog ends there.
   */
  async browse(page: number): Promise<SourceListing> {
    const safePage = Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1
    return this.mergedPages(
      (sitePage) => (sitePage <= 1 ? `${this.base}/manga/` : `${this.base}/manga/page/${sitePage}/`),
      safePage * 2 - 1,
      safePage
    )
  }

  /** Search results page 1 only (the UI does not page search); same 20-item merge. */
  async search(query: string): Promise<SourceListing> {
    const trimmed = query.trim()
    if (!trimmed) return { items: [], hasMore: false, page: 1 }
    const params = `s=${encodeURIComponent(trimmed)}&post_type=wp-manga`
    return this.mergedPages(
      (sitePage) => (sitePage <= 1 ? `${this.base}/?${params}` : `${this.base}/page/${sitePage}/?${params}`),
      1,
      1
    )
  }

  /** Fetch site page `firstSitePage` and merge the next one when the first is short. */
  private async mergedPages(
    urlFor: (sitePage: number) => string,
    firstSitePage: number,
    page: number
  ): Promise<SourceListing> {
    const first = this.parseArchive(await this.get(urlFor(firstSitePage)), page)
    if (first.items.length >= PAGE_SIZE || !first.hasMore) return first
    let more: SourceListing
    try {
      more = this.parseArchive(await this.get(urlFor(firstSitePage + 1)), page)
    } catch {
      // The next site page did not answer; the short first page stands alone.
      return first
    }
    const items = [...first.items]
    const seen = new Set(items.map((item) => item.url))
    for (const item of more.items) {
      if (seen.has(item.url)) continue
      seen.add(item.url)
      items.push(item)
    }
    return { items, hasMore: more.hasMore, page }
  }

  async details(mangaUrl: string): Promise<SourceMangaDetails> {
    const html = await this.get(mangaUrl)
    const title =
      firstText(html, /<h1[^>]*>([\s\S]*?)<\/h1>/) ??
      firstText(html, /<meta property="og:title" content="([^"]+)"/) ??
      null
    if (!title) throw new LookupError('not-found')

    const cover =
      firstText(html, /<meta[^>]+property="og:image"[^>]+content="([^"]+)"/) ??
      firstText(html, /<meta[^>]+content="([^"]+)"[^>]+property="og:image"/)

    const description = stripTags(firstText(html, /<div class="summary__content[^"]*">([\s\S]*?)<\/div>/) ?? '') || null

    const genreBlock = firstText(html, /<div class="genres-content">([\s\S]*?)<\/div>/) ?? ''
    const genres = allText(genreBlock, /<a[^>]*>([^<]+)<\/a>/g)

    const status = this.parseStatus(html)
    const author = this.parsePerson(html, '(?:المؤلف|Author)', /<div class="author-content">\s*<a[^>]*>([^<]+)<\/a>/)
    const artist = this.parsePerson(html, '(?:الرسام|Artist)', null)

    const slug = mangaSlug(mangaUrl)
    const chapters = slug ? await this.allChapters(slug) : []

    const summary: SourceMangaSummary = {
      sourceId: '3asq',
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
    const sizes: ReturnType<typeof statedSize>[] = []
    const seen = new Set<string>()
    for (const match of html.matchAll(/<img[^>]*>/g)) {
      const tag = match[0]
      if (!tag.includes('wp-manga-chapter-img')) continue
      const url = (attr(tag, 'src') ?? attr(tag, 'data-src') ?? '').trim()
      if (!isRealImageUrl(url) || seen.has(url)) continue
      seen.add(url)
      images.push(url)
      sizes.push(statedSize(attr(tag, 'width'), attr(tag, 'height')))
    }
    return { chapterUrl, images, ...pageSizes(sizes) }
  }

  /**
   * The chapter list lives behind an AJAX endpoint: POST
   * /manga/{slug}/ajax/chapters/?t={page}, 50 chapters per page. The loop stops
   * at the first page that returns nothing (the site answers with a
   * "no more chapters" notice then).
   */
  private async allChapters(slug: string): Promise<SourceChapter[]> {
    const chapters: SourceChapter[] = []
    const seen = new Set<string>()
    for (let page = 1; page <= MAX_CHAPTER_PAGES; page++) {
      const html = await this.post(`${this.base}/manga/${slug}/ajax/chapters/?t=${page}`)
      const found = this.parseChapterList(html)
      if (found.length === 0) break
      let added = 0
      for (const chapter of found) {
        if (seen.has(chapter.url)) continue
        seen.add(chapter.url)
        chapters.push(chapter)
        added++
      }
      if (added === 0) break
    }
    return chapters
  }

  /** Every chapter anchor in one ajax/chapters response, in document order. */
  private parseChapterList(html: string): SourceChapter[] {
    const chapters: SourceChapter[] = []
    for (const match of html.matchAll(/<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)) {
      const href = match[1].trim()
      let path: string
      try {
        path = new URL(href, this.base || undefined).pathname
      } catch {
        continue
      }
      // Chapter links point inside the work: /manga/{slug}/{chapter}/.
      const segments = path.replace(/\/+$/, '').split('/')
      if (segments.length !== 4 || segments[1] !== 'manga') continue
      const title = stripTags(match[2])
      if (!title) continue
      const after = html.slice(match.index + match[0].length, match.index + match[0].length + 400)
      const dateText =
        firstText(after, /<span class="timediff"><i>([^<]+)<\/i>/) ??
        firstText(after, /<span class="chapter-release-date">[\s\S]{0,150}?<i>([^<]+)<\/i>/)
      chapters.push({ url: href, title, number: chapterNumberFromTitle(title), dateText })
    }
    return chapters
  }

  /** Catalog/search items: a post-title block with a link to the work. */
  private parseArchive(html: string, page: number): SourceListing {
    const items: SourceMangaSummary[] = []
    const blocks = [...html.matchAll(/<div class="post-title[^"]*">([\s\S]*?)<\/div>/g)]
    blocks.forEach((block, index) => {
      // Work pages are /manga/{slug}/ — not a team's badge, the catalog root or its pagination.
      const link = [...block[1].matchAll(/<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].find((candidate) => {
        const slug = mangaSlug(this.absolute(candidate[1].trim()))
        return slug !== null && slug !== 'page' && stripTags(candidate[2])
      })
      if (!link) return
      const start = block.index + block[0].length
      items.push({
        sourceId: '3asq',
        url: link[1].trim(),
        title: stripTags(link[2]),
        thumbnail: this.coverBefore(html, block.index),
        ...this.latestIn(html.slice(start, Math.min(blocks[index + 1]?.index ?? html.length, start + 4000)))
      })
    })
    return { items, hasMore: /<link rel="next"/.test(html), page }
  }

  private absolute(href: string): string {
    try { return new URL(href, this.base || undefined).href } catch { return href }
  }

  /** The newest chapter under a title and when it came out ("15", "منذ 5 ساعات"). */
  private latestIn(card: string): Pick<SourceMangaSummary, 'latestChapter' | 'latestAt'> {
    const row = /<div class="chapter-item[^"]*"[^>]*>([\s\S]*?)(?=<div class="chapter-item|$)/.exec(card)?.[1] ?? ''
    const name = stripTags(/<a [^>]*href="[^"]*\/manga\/[^"]+"[^>]*>([\s\S]*?)<\/a>/.exec(row)?.[1] ?? '')
    const latestAt = releaseTime(stripTags(/class="(?:timediff|post-on)[^"]*"[^>]*>([\s\S]*?)<\/span>/.exec(row)?.[1] ?? ''), this.now())
    return { latestChapter: name ? (/^\d+(?:\.\d+)?$/.test(name) ? `Chapter ${name}` : name) : null, ...(latestAt ? { latestAt } : {}) }
  }

  /**
   * The cover sits right above each title block, inside a <picture> with an
   * srcset of sized variants (the <img> src itself is the dflazy.jpg
   * placeholder). Take the variant that fits a card from the nearest srcset
   * (the largest can be the untouched original of 6400 pixels), or fall back
   * to the nearest real src/data-src.
   */
  private coverBefore(html: string, index: number): string | null {
    const window = html.slice(Math.max(0, index - 3000), index)
    const srcsets = [...window.matchAll(/srcset="([^"]+)"/g)]
    const lastSrcset = srcsets[srcsets.length - 1]?.[1]
    if (lastSrcset) {
      const cover = coverSrcsetUrl(lastSrcset)
      if (cover) return cover
    }
    const sources = [...window.matchAll(/(?:data-src|src)="([^"]+)"/g)]
    for (let i = sources.length - 1; i >= 0; i--) {
      const url = sources[i][1].trim()
      if (isRealImageUrl(url)) return url
    }
    return null
  }

  /** "الحالة: مستمرة/مكتملة" (or English) from the post-status items. */
  private parseStatus(html: string): SourceMangaStatus {
    const raw = firstText(
      html,
      /<h5[^>]*>\s*(?:الحالة|Status)\s*<\/h5>[\s\S]{0,300}?<div class="summary-content">\s*([^<]+)<\/div>/
    )
    if (!raw) return 'unknown'
    const text = raw.toLowerCase()
    if (/مستمر|ongoing/.test(text)) return 'ongoing'
    if (/مكتمل|completed|complete/.test(text)) return 'completed'
    return 'unknown'
  }

  /**
   * Author or artist: the labelled summary item first, then a fallback
   * pattern, then the post body class (wp-manga-author-{slug}).
   */
  private parsePerson(html: string, headingPattern: string, fallbackPattern: RegExp | null): string | null {
    const labelled = firstText(
      html,
      new RegExp(`<h5[^>]*>\\s*${headingPattern}\\s*<\\/h5>[\\s\\S]{0,300}?<div class="summary-content">\\s*(?:<a[^>]*>)?([^<]+)`)
    )
    if (labelled) return labelled
    if (fallbackPattern) {
      const fallback = firstText(html, fallbackPattern)
      if (fallback) return fallback
    }
    const role = headingPattern.includes('المؤلف') || headingPattern.includes('Author') ? 'author' : 'artist'
    const bodyClass = /<body[^>]*class="([^"]+)"/.exec(html)?.[1] ?? ''
    const slug = new RegExp(`wp-manga-${role}-([a-z0-9-]+)`).exec(bodyClass)?.[1]
    return slug ? slug.replace(/-/g, ' ') : null
  }
}

/** The slug segment of a /manga/{slug}/ URL. */
function mangaSlug(mangaUrl: string): string | null {
  try {
    const segments = new URL(mangaUrl).pathname.replace(/\/+$/, '').split('/')
    if (segments.length === 3 && segments[1] === 'manga') return segments[2]
  } catch {
    /* not an absolute URL */
  }
  return null
}