/**
 * Kolnovel (ملوك الروايات) connector: a site of novels in Arabic, WordPress with
 * its own theme ("starless").
 *
 * How the site works (verified against the live site, December 2026):
 *  - Newest:    GET / — `.kol-ledger__entry` articles: a work and its last three
 *               chapters, each with a <time datetime>.
 *  - Catalog:   GET /series/?order=update&paged={n} — 20 `.kol-series-archive__item`
 *               articles per page.
 *  - Search:    GET /?s={words}&post_type=series — the same articles.
 *  - Work:      GET /series/{name}/ — title, writer, cover, synopsis, genres, status,
 *               and the 24 newest chapters (`li.kol-series-chapter`) of a list that can
 *               have 1,300.
 *  - Chapters:  the page's own request for the rest: admin-ajax.php?action=
 *               kol_series_volume_chapters with the number and the nonce that stand in
 *               the page, 24 rows at a time. The whole list is kept on disk, so only the
 *               first visit asks for all of it.
 *  - Text:      a chapter's address carries changing letters around its name; the
 *               number at its end stays. /?p={number} always leads to it, so that is
 *               the address used here. The text is in #kol_content.
 */
import { releaseTime } from '../../shared/release-time'
import type { NovelText } from '../../shared/novel'
import type { SourceChapter, SourceChapterPages, SourceInfo, SourceListing, SourceMangaDetails, SourceMangaStatus, SourceMangaSummary } from '../../shared/sources'
import { LookupError } from '../lookup'
import { attr, BaseConnector, firstText, isRealImageUrl, stripTags, type KeptLists, type SourceConnectorOptions } from './base'
import { findAll, parseHtml } from './html-tree'
import { refusingHumanChecks } from './human-check'
import { chapterText } from './novel-text'

export const KOLNOVEL_BASE = 'https://kolnovel.com'
/** Chapters in one answer. */
const ROWS = 24
/** Far more than the longest work needs: a page that miscounts must not keep the app asking. */
const MAX_LIST_PAGES = 300

/** `<article class="NAME …">…</article>` pieces of a page. The theme never puts one into another. */
const articles = (html: string, name: string): string[] =>
  [...html.matchAll(new RegExp(`<article\\b[^>]*\\b${name}\\b[\\s\\S]*?</article>`, 'g'))].map((match) => match[0])
const tagWith = (html: string, name: string): string => new RegExp(`<[a-z]+\\b[^>]*\\b${name}\\b[^>]*>`).exec(html)?.[0] ?? ''
const latin = (text: string): string => text.replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660))

export class KolnovelConnector extends BaseConnector {
  readonly info: SourceInfo = {
    id: 'kolnovel', name: 'Kolnovel — ملوك الروايات', baseUrl: KOLNOVEL_BASE, language: 'ar', hasSearch: true, novels: true
  }
  readonly imageHostSuffixes = ['kolnovel.com']
  private readonly lists: KeptLists | undefined
  /** Page 1 showed the newest works, so the catalog starts on page 2. */
  private newestFirst = true

  constructor(options: SourceConnectorOptions) {
    super({ ...options, mirrors: options.mirrors ?? [KOLNOVEL_BASE], fetch: refusingHumanChecks(options.fetch) })
    this.lists = options.lists
  }

  /** The first page is what changed last, with chapters and times; after it comes the catalog from its start. */
  async browse(page: number): Promise<SourceListing> {
    const wanted = Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1
    if (wanted === 1) {
      const newest = await this.newest()
      this.newestFirst = newest.items.length >= 5
      if (this.newestFirst) return newest
    }
    const at = this.newestFirst ? Math.max(1, wanted - 1) : wanted
    const html = await this.get(`${this.base}/series/?order=update&paged=${at}`)
    return { items: this.catalog(html), hasMore: new RegExp(`[?&](?:#038;|amp;)?paged=${at + 1}\\b`).test(html), page: wanted }
  }

  async newest(): Promise<SourceListing> {
    const items = new Map<string, SourceMangaSummary>()
    for (const entry of articles(await this.get(`${this.base}/`), 'kol-ledger__entry')) {
      const link = /<a\b[^>]*\bkol-ledger__entry-title-link\b[^>]*>([\s\S]*?)<\/a>/.exec(entry)
      const url = this.workUrl(attr(link?.[0] ?? '', 'href'))
      const title = stripTags(link?.[1] ?? '')
      if (!url || !title || items.has(url)) continue
      const row = /<li class="kol-ledger__chapter\b[\s\S]*?<\/li>/.exec(entry)?.[0] ?? ''
      const number = latin(stripTags(/kol-ledger__chapter-num\b[^>]*>([\s\S]*?)<\/span>/.exec(row)?.[1] ?? '')).replace(/^#/, '')
      const latestAt = releaseTime(attr(tagWith(row, 'kol-ledger__chapter-time'), 'datetime'), this.now())
      items.set(url, {
        sourceId: 'kolnovel', url, title, thumbnail: this.cover(entry), kind: 'novel',
        latestChapter: number ? `الفصل ${number}` : null, ...(latestAt ? { latestAt } : {})
      })
    }
    return { items: [...items.values()], hasMore: true, page: 1 }
  }

  async search(query: string): Promise<SourceListing> {
    const words = query.trim()
    if (!words) return { items: [], hasMore: false, page: 1 }
    const html = await this.get(`${this.base}/?s=${encodeURIComponent(words)}&post_type=series`)
    return { items: this.catalog(html), hasMore: false, page: 1 }
  }

  private catalog(html: string): SourceMangaSummary[] {
    return articles(html, 'kol-series-archive__item').flatMap((item): SourceMangaSummary[] => {
      const link = /<h3\b[^>]*>\s*(<a\b[^>]*>)([\s\S]*?)<\/a>/.exec(item)
      const url = this.workUrl(attr(link?.[1] ?? '', 'href'))
      const title = stripTags(link?.[2] ?? '')
      return url && title ? [{ sourceId: 'kolnovel', url, title, thumbnail: this.cover(item), latestChapter: null, kind: 'novel' }] : []
    })
  }

  /** A work's page: /series/{name}/, without what a link adds to it. */
  private workUrl(href: string | null): string | null {
    try {
      const at = new URL(href ?? '', `${this.base}/`)
      return /^\/series\/[^/]+\/?$/.test(at.pathname) ? `${this.base}${at.pathname.replace(/\/?$/, '/')}` : null
    } catch {
      return null
    }
  }

  private cover(html: string): string | null {
    for (const [image] of html.matchAll(/<img\b[^>]*>/g)) {
      const url = this.address(attr(image, 'data-src') ?? attr(image, 'src'))
      // The small copies are cut to other shapes; the picture they were made from is the cover.
      if (url && /\/wp-content\/uploads\//.test(url)) return url.replace(/-\d{2,4}x\d{2,4}(?=\.\w+$)/, '')
    }
    return null
  }

  private address(value: string | null): string | null {
    try {
      const url = new URL(value?.trim() ?? '', `${this.base}/`).href
      return value && isRealImageUrl(url) ? url : null
    } catch {
      return null
    }
  }

  async details(workUrl: string): Promise<SourceMangaDetails> {
    const html = await this.get(workUrl)
    const title = stripTags(/<h1\b[^>]*\bkol-series-dossier__title\b[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1] ?? '') || firstText(html, /<meta[^>]+property="og:title"[^>]+content="([^"]+)"/)
    if (!title) throw new LookupError('not-found')
    const synopsis = /<div\b[^>]*\bkol-series-dossier__prose\b[^>]*>([\s\S]*?)<\/div>/.exec(html)?.[1] ?? ''
    const byline = /<p\b[^>]*\bkol-series-dossier__byline\b[^>]*>([\s\S]*?)<\/p>/.exec(html)?.[1] ?? ''
    const genres = /<p\b[^>]*\bkol-series-dossier__genres\b[^>]*>([\s\S]*?)<\/p>/.exec(html)?.[1] ?? ''
    const chapters = await this.allChapters(html, workUrl)
    return {
      sourceId: 'kolnovel', url: workUrl, title, kind: 'novel',
      thumbnail: this.cover(/kol-series-dossier__cover-frame[\s\S]{0,4000}/.exec(html)?.[0] ?? html),
      latestChapter: (chapters.find((chapter) => chapter.number !== null) ?? chapters[0])?.title ?? null,
      description: stripTags(synopsis.replace(/<br\s*\/?>|<\/p>/gi, ' ')) || null,
      author: stripTags(/<a\b[^>]*\/writer\/[^>]*>([\s\S]*?)<\/a>/.exec(byline)?.[1] ?? '') || null,
      artist: null,
      genres: [...genres.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/g)].map((match) => stripTags(match[1])).filter(Boolean),
      status: this.status(html),
      chapters
    }
  }

  private status(html: string): SourceMangaStatus {
    const text = tagWith(html, 'kol-series-dossier__ledger-status') + (/kol-series-dossier__ledger-status[\s\S]{0,900}?<dd\b[^>]*>([\s\S]*?)<\/dd>/.exec(html)?.[1] ?? '')
    return /مكتمل|completed/.test(text) ? 'completed' : /مستمر|ongoing/.test(text) ? 'ongoing' : 'unknown'
  }

  /** Every chapter, the newest first: the page's own rows, what is known from before, and the rest from the site. */
  private async allChapters(html: string, workUrl: string): Promise<SourceChapter[]> {
    const total = Number(latin(stripTags(/kol-series-toc__total\b[\s\S]{0,900}?<b\b[^>]*>([\s\S]*?)<\/b>/.exec(html)?.[1] ?? '')).replace(/\D/g, '')) || 0
    const first = this.rows(html)
    const kept = await this.lists?.list(workUrl)
    if (kept) {
      // The rows of the page say what is new; the list from last time has the rest.
      const chapters = join(first, kept)
      if (total > 0 && chapters.length === total) {
        if (chapters.length !== kept.length) await this.lists?.keepList(workUrl, chapters)
        return withSpecialsInPlace(chapters)
      }
    }
    if (total <= first.length) return withSpecialsInPlace(first)
    const index = tagWith(html, 'kol-series-editorial__chapter-index')
    const seriesId = attr(index, 'data-kol-series-id')
    const nonce = attr(index, 'data-kol-volume-nonce')
    if (!seriesId || !nonce) return withSpecialsInPlace(first)
    const pages = Math.min(MAX_LIST_PAGES, Math.ceil(total / ROWS) + 1)
    const ask = `${this.base}/wp-admin/admin-ajax.php?action=kol_series_volume_chapters&nonce=${encodeURIComponent(nonce)}&series_id=${encodeURIComponent(seriesId)}&volume=__kol_all__&anchor_id=0&search=&order=newest&translators=0&page=`
    const answers = await this.getTogether(Array.from({ length: pages }, (_, page) => `${ask}${page + 1}`))
    const all = answers.flatMap((answer) => this.rows(rowsOf(answer)))
    const chapters = join(all, first)
    await this.lists?.keepList(workUrl, chapters)
    return withSpecialsInPlace(chapters)
  }

  /** The chapter rows of a page or of an answer, in its order. */
  private rows(html: string): SourceChapter[] {
    return [...html.matchAll(/<li\b[^>]*\bkol-series-chapter\b[\s\S]*?<\/li>/g)].flatMap(([row]): SourceChapter[] => {
      const id = /\bdata-(?:chapter-id|ID)="(\d+)"/.exec(row)?.[1]
      if (!id) return []
      const said = latin(attr(tagWith(row, 'kol-series-chapter__number'), 'data-kol-chapter-number') ?? '')
      const number = said !== '' && Number.isFinite(Number(said)) ? Number(said) : null
      const name = stripTags(/kol-series-chapter__title-copy\b[^>]*>([\s\S]*?)<\/span>/.exec(row)?.[1] ?? '')
      const volume = stripTags(/kol-series-chapter__volume\b[^>]*>([\s\S]*?)<\/span>/.exec(row)?.[1] ?? '')
      return [{
        url: `${this.base}/?p=${id}`, title: chapterTitle(number, name), number,
        dateText: attr(tagWith(row, 'kol-series-chapter__date'), 'datetime'), ...(volume ? { volume } : {})
      }]
    })
  }

  chapterPages(chapterUrl: string): Promise<SourceChapterPages> {
    return Promise.resolve({ chapterUrl, images: [] })
  }

  async novelChapter(chapterUrl: string): Promise<NovelText> {
    const html = await this.get(chapterUrl)
    const root = parseHtml(html)
    const holder = findAll(root, (element) => element.attrs.id === 'kol_content')[0] ?? findAll(root, (element) => /(?:^|\s)epcontent(?:\s|$)/.test(element.attrs.class ?? ''))[0]
    const name = stripTags(/<h1\b[^>]*\bkol-chapter-(?:context|masthead)__title\b[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1] ?? '')
    const said = Number(latin(attr(tagWith(html, 'kol-chapter-context__number'), 'data-chapter-number') ?? 'x'))
    const text = holder && chapterText(html, holder, chapterTitle(Number.isFinite(said) ? said : null, name), {
      url: this.base,
      isNotice: (line) => line.length < 240 && /kolnovel|ملوك الروايات/i.test(line)
    })
    if (!text) throw new LookupError(holder || /kol-chapter/.test(html) ? 'locked' : 'not-found')
    return text
  }
}

/** The rows in an answer of the site's own request. */
function rowsOf(answer: string): string {
  try {
    const { success, data } = JSON.parse(answer) as { success?: unknown; data?: { html?: unknown } }
    if (success === true && typeof data?.html === 'string') return data.html
  } catch { /* not the answer it used to be */ }
  throw new LookupError('server')
}

/** What the site calls a chapter; its number is said once. */
function chapterTitle(number: number | null, name: string): string {
  if (number === null) return name || 'فصل خاص'
  if (!name) return `الفصل ${number}`
  const said = /^(?:الفصل|فصل)(?![\p{L}])/u.test(name) || new RegExp(`^${String(number).replace('.', '\\.')}(?![\\d.])`).test(latin(name))
  return said ? name : `الفصل ${number}: ${name}`
}

/** Two lists of one work, newest first: rows that are in both count once, as the first list has them. */
function join(newer: SourceChapter[], older: SourceChapter[]): SourceChapter[] {
  const seen = new Set<string>()
  return [...newer, ...older].filter((chapter) => !seen.has(chapter.url) && seen.add(chapter.url))
}

/**
 * The site puts special chapters behind all others. They are read where they came
 * out: right after the chapter that was the newest one then. One that seems older
 * than the whole work (uploaded all at once, years ago) stays behind the others:
 * before the first chapter it would tell what is to come.
 */
function withSpecialsInPlace(chapters: SourceChapter[]): SourceChapter[] {
  const specials = chapters.filter((chapter) => chapter.number === null)
  if (!specials.length || specials.length === chapters.length) return chapters
  const ordered = chapters.filter((chapter) => chapter.number !== null)
  const time = (chapter: SourceChapter): number => releaseTime(chapter.dateText) ?? 0
  for (const special of specials.sort((a, b) => time(a) - time(b))) {
    const at = ordered.findIndex((chapter) => time(chapter) <= time(special))
    ordered.splice(Math.max(0, at), 0, special)
  }
  return ordered
}
