/**
 * Reads manga sites from the structure of their pages instead of per-site rules:
 *  - works are the largest family of similar links that carry a cover,
 *  - chapters are the numbered links that belong to the work,
 *  - pages are the largest run of images that link nowhere.
 * Pure functions over an HTML string; no network, no Electron.
 */
import { seasonOf } from '../../shared/chapter-order'
import { comicKindIn, type WorkKind } from '../../shared/kinds'
import { metaOf, ownGenres, storyOf } from './about-work'
import { badgesOf, kindIn, stateIn } from './badges'
import { chapterNumberFromTitle, coverSrcsetUrl, isRealImageUrl, largestSrcsetUrl, statedSize } from './base'
import { byTag, closest, countBelow, findAll, firstBelow, firstText, parseHtml, textOf, walk, type HtmlElement } from './html-tree'
import { withCountedNames } from './counted-names'
import { countedPages, namedPages } from './named-pages'
import { namesOnCards, namesOnPage, splitNames } from './other-names'
import { imageAddresses } from './script-images'
import type { SourceChapter, SourceMangaStatus } from '../../shared/sources'

export interface FoundWork { url: string; title: string; cover: string | null; names?: string[] }
export interface FoundWorks { pattern: string; works: FoundWork[] }

/** Link families that are never works, whatever their pictures. */
const NOT_A_WORK = /^(?:genres?|manga-genre|manhua-genre|manhwa-genre|tags?|manga-tag|category|categories|authors?|manga-author|artists?|manga-artist|teams?|groups?|users?|profiles?|members?|news|blogs?|posts?|search|login|register|page|pages|cdn-cgi|wp-content|wp-json|short-link|social|info|topic|directory|chapters?|read|label|feed)$/i
const CHAPTER_WORD = /(?:chapter|chap|episode|\bch\b|\bep\b|الفصل|فصل|الحلقة|(?<![\u0620-\u065f])(?:ال)?(?:بارت|شابتر)(?![\u0620-\u065f]))/i
/** Longest text of one link, heading or date that is looked at. Names are far shorter; a broken page can hold megabytes. */
const ENOUGH = 400
/** Arabic digits as Latin ones, without the direction marks sites put inside dates. */
const toLatinDigits = (text: string): string =>
  text.replace(/[\u200e\u200f\u061c\u202a-\u202e]/g, '').replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))

export function resolveUrl(href: string | undefined, base: string): URL | null {
  if (!href || /^(?:javascript|mailto|data|tel):/i.test(href)) return null
  try {
    const url = new URL(href, base)
    url.hash = ''
    return /^https?:$/.test(url.protocol) ? url : null
  } catch {
    return null
  }
}

/** An address as people read it. One with a stray "%" stays as it is. */
export const decoded = (path: string): string => { try { return decodeURIComponent(path) } catch { return path } }
const bareHost = (host: string): string => host.replace(/^www\./, '')
const segmentsOf = (url: URL): string[] => url.pathname.split('/').filter(Boolean)
/** Signs at random, letters and digits by turns: "01J76XYEV8D84PT66XXN4NVKCW", "AY3x935D". "top10" is a word with a number. */
const isRandom = (segment: string): boolean => /^[a-z\d]{4,40}$/i.test(segment) && (segment.length > 5 || /[A-Z]/.test(segment)) && segment.match(/\d+|\D+/g)!.length > 3
const isId = (segment: string): boolean => /^[\d-]+$/.test(segment) || /^[0-9a-f]{16,}$/i.test(segment) || /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(segment) || isRandom(segment)

/** The family a link belongs to: "/manga/one-piece/" is "manga/*", "/series/27/x" is "series/#/*". */
export function linkPattern(url: URL): string | null {
  const segments = segmentsOf(url)
  if (segments.length === 0 || segments.length > 5) return null
  return segments.map((segment, index) => (index === segments.length - 1 ? '*' : isId(segment) ? '#' : segment)).join('/')
}

/** The best address of one image: lazy attributes first, then the largest srcset entry, then src. A cover is taken no larger than it is needed, and never a logo or a stand-in. */
export function imageUrl(image: HtmlElement, base: string, cover = false): string | null {
  const { attrs } = image
  const srcset = attrs['data-srcset'] ?? attrs['data-lazy-srcset'] ?? attrs.srcset ?? ''
  const candidates = [
    cover ? coverSrcsetUrl(srcset, base) ?? undefined : undefined, attrs['data-src'], attrs['data-lazy-src'], attrs['data-original'], attrs['data-url'], attrs['data-cfsrc'], attrs['data-full-url'],
    srcset ? largestSrcsetUrl(srcset) ?? undefined : undefined, attrs.src
  ]
  for (const candidate of candidates) {
    const url = resolveUrl(candidate?.trim(), base)
    if (url && isRealImageUrl(url.href) && !(cover && DECORATION.test(url.pathname + url.search))) return url.href
  }
  return null
}

const backgroundUrl = (element: HtmlElement, base: string): string | null => {
  const raw = element.attrs['data-bg'] ?? /background(?:-image)?\s*:[^;]*url\(\s*['"]?([^'")]+)/i.exec((element.attrs.style ?? '').slice(0, 2000))?.[1]
  const url = resolveUrl(raw, base)?.href
  return url && isRealImageUrl(url) ? url : null
}

const DECORATION = /(?:logo|avatar|favicon|banner|emoji|gravatar|sprite|placeholder|spinner|loading|flags?\/|\/icons?\/|icon-|\/ads?\/|discord|patreon|paypal|telegram|badge|blank\.|transparent|no-?image|default)/i

/** A cover inside or right beside a link: the image, or a background picture. */
function coverNear(link: HtmlElement, base: string): string | null {
  const inside = (node: HtmlElement): string | null => {
    let cover: string | null = null
    firstBelow(node, (element) => {
      cover = element.tag === 'img' ? imageUrl(element, base, true) : backgroundUrl(element, base)
      return cover !== null
    })
    return cover
  }
  return backgroundUrl(link, base) ?? inside(link)
}

const cleanTitle = (text: string): string => text.replace(/\s+/g, ' ').replace(/^(?:غلاف|cover(?: of| image of| image)?|poster|thumb(?:nail)?)\s*[:\-–]?\s+/i, '').replace(/\s+(?:cover|poster|غلاف)$/i, '').trim().replace(/^(.{3,})\s+\1$/, '$1')
/** Ratings, states and buttons ("9.0 مستمر"), also several of them together: no name of a work. */
const NO_NAME = /^(?:[\d.,%+★☆\s]|read|more|new|hot|thumb|cover|image|اقرأ|المزيد|جديد|قراءة|التفاصيل|مانجا|مانهوا|manga|manhwa|manhua|ongoing|completed|مستمر[ةه]?|مكتمل[ةه]?)+$/i
const isTitle = (text: string): boolean => text.length >= 2 && text.length <= 160 && !NO_NAME.test(text) && !new RegExp(`^${CHAPTER_WORD.source}`, 'i').test(text)

const lettersOf = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

/** "SS", "HOT", "18+": a mark on a cover is no name, though its class can be called "manga-title-badges". */
const isBadge = (element: HtmlElement): boolean => /badge/i.test(element.attrs.class ?? '')

/** Every title a link offers, best first: words that are its address (a translation can stand under them), a heading in it, its title, a line that says what the picture is called, its own text, the picture's alt. */
function titlesOf(link: HtmlElement, address: string): string[] {
  const lines = link.children.filter((child): child is HtmlElement => typeof child !== 'string')
  const slug = lines.length > 1 && lines.length < 6 ? lettersOf(titleFromUrl(address)) : ''
  const named = slug && lines.find((line) => lettersOf(firstText(line, ENOUGH)) === slug)
  const heading = firstBelow(link, (element) => /^h[1-6]$/.test(element.tag) || (!isBadge(element) && /(?:^|[\s_-])(?:title|name)(?:$|[\s_-])/i.test(element.attrs.class ?? '')))
  const image = firstBelow(link, (element) => element.tag === 'img')
  const own = firstText(link, ENOUGH, isBadge)
  const alt = cleanTitle(image?.attrs.alt ?? '')
  // "Manhwa 5.9 154.3K The Eccentric Escort Warrior 10m ago": the name is one line of several.
  const line = alt && own !== alt && own.includes(alt) && firstBelow(link, (element) => firstText(element, ENOUGH) === alt) ? alt : ''
  return [named ? firstText(named, ENOUGH) : '', heading ? firstText(heading, ENOUGH) : '', link.attrs.title ?? '', line, own.length <= 90 ? own : '', image?.attrs.alt ?? '', image?.attrs.title ?? '', link.attrs['aria-label'] ?? '']
    .map((text) => cleanTitle(text.slice(0, ENOUGH))).filter(isTitle)
}

/** A page with more works than this is a whole catalog, or broken: other names are only looked for on the first ones. */
const MOST_NAMED = 300

/** The line under a name that is its address: "Attack on Titan" under "Shingeki no Kyojin". */
function lineUnderName(link: HtmlElement, title: string): string {
  const lines = link.children.filter((child): child is HtmlElement => typeof child !== 'string')
  const own = lines.length === 2 && lettersOf(firstText(lines[0], ENOUGH)) === lettersOf(title) ? firstText(lines[1], ENOUGH) : ''
  return isTitle(own) ? own : ''
}

/** Title from the address when a page shows none: "/manga/one-piece" is "One Piece". */
export const titleFromUrl = (url: string): string => {
  const last = decoded(new URL(url).pathname.split('/').filter(Boolean).pop() ?? '').replace(/\.html?$/, '')
  return last.replace(/[-_]+/g, ' ').trim().replace(/(?<![\w'’])[a-z]/g, (letter) => letter.toUpperCase())
}

/** What the site calls a link and the box around it: the same for every work in a list. */
const cardName = ({ attrs, parent }: HtmlElement): string => (attrs.class || parent?.attrs.class ? `${attrs.class ?? ''}|${parent?.attrs.class ?? ''}` : '')

/** So many works are a list. */
const ENOUGH_WORKS = 4

/** Works on a page. With `pattern`, only links of that family count (a site already learned). */
export function findWorks(html: string, pageUrl: string, pattern?: string): FoundWorks | null {
  const root = parseHtml(html)
  const page = new URL(pageUrl)
  interface Entry { url: string; cover: string | null; titles: string[]; order: number; link: HtmlElement; links: HtmlElement[]; beside: boolean }
  const families = new Map<string, Map<string, Entry>>()
  const isBeside = besideTest()
  const links = byTag(root, 'a').map((link) => ({ link, beside: isBeside(link) }))
  for (const { link, beside } of [...links.filter((entry) => !entry.beside), ...links.filter((entry) => entry.beside)]) {
    const url = resolveUrl(link.attrs.href, pageUrl)
    if (!url || bareHost(url.host) !== bareHost(page.host)) continue
    const family = linkPattern(url)
    if (!family || (pattern && family !== pattern)) continue
    const segments = segmentsOf(url)
    if (!pattern && (segments.some((segment) => NOT_A_WORK.test(segment)) || CHAPTER_WORD.test(segments[segments.length - 1]))) continue
    if (family === '*' && !pattern && !/\.html$/.test(url.pathname) && segments[0].length < 6) continue
    url.search = ''
    const key = url.href.replace(/\/$/, '')
    const works = families.get(family) ?? new Map<string, Entry>()
    families.set(family, works)
    const entry = works.get(key) ?? { url: url.href, cover: null, titles: [], order: link.index, link, links: [], beside }
    entry.cover ??= coverNear(link, pageUrl)
    entry.titles.push(...titlesOf(link, url.href))
    entry.links.push(link)
    works.set(key, entry)
  }
  let best: { family: string; works: Entry[]; score: number } | null = null
  for (const [family, works] of families) {
    const all = [...works.values()]
    const covered = all.filter((entry) => entry.cover)
    const list = pattern ? all : covered
    const cards = new Set(pattern ? covered.flatMap(({ links }) => links.map(cardName)) : [])
    // One of them can have no cover, or a stand-in for one.
    const alike = pattern ? all.filter((entry) => entry.cover || (entry.titles.length > 0 && entry.links.some((link) => cardName(link) !== '' && cards.has(cardName(link))))) : covered
    // A one-segment family ("/about") only wins when nearly all of it carries covers.
    const score = covered.length * (family === '*' ? 0.5 : 1)
    if (list.length && (!best || score > best.score)) best = { family, works: covered.length >= 3 ? alike : list, score }
  }
  if (!best) return null
  // Side columns repeat the newest works on every page, or have the famous ones and some at random. A page that has nothing else is read as it is.
  const own = best.works.filter((entry) => !entry.beside)
  if (own.length >= ENOUGH_WORKS && own.length * 2 >= best.works.length) best.works = own
  if (pattern && !best.works.some((entry) => entry.cover)) coversOfCards(best.works, pageUrl)
  const { family } = best
  const alsoCalled = namesOnCards(root, (card) => byTag(card, 'a').map((link) => resolveUrl(link.attrs.href, pageUrl)).find((url) => url && linkPattern(url) === family)?.pathname ?? null)
  return {
    pattern: family,
    works: best.works.sort((a, b) => a.order - b.order).map((entry, index) => {
      const title = entry.titles[0] ?? titleFromUrl(entry.url)
      const under = (): string | undefined => (index < MOST_NAMED ? entry.links.map((link) => lineUnderName(link, title)).find(Boolean) : undefined)
      const names = splitNames(alsoCalled.get(new URL(entry.url).pathname) ?? under() ?? '', title)
      return { url: entry.url, cover: entry.cover, title, ...(names.length ? { names } : {}) }
    })
  }
}

/** On a list of chapters the picture leads to the chapter and only the name to the work: the picture of the card around it, then. */
function coversOfCards(works: { cover: string | null; link: HtmlElement }[], base: string): void {
  /** The one work whose link lies below an element; null when there are several. */
  const owner = new Map<HtmlElement, HtmlElement | null>()
  const around = (link: HtmlElement): HtmlElement[] => { const boxes: HtmlElement[] = []; for (let node = link.parent; node?.parent && boxes.length < 5; node = node.parent) boxes.push(node); return boxes }
  for (const { link } of works) for (const box of around(link)) owner.set(box, owner.has(box) ? null : link)
  for (const work of works) {
    const card = around(work.link).filter((box) => owner.get(box) === work.link).pop()
    if (card) work.cover = coverNear(card, base)
  }
}

/* ---------- chapters ---------- */

const DATE = /(?:(?:منذ|قبل)\s+(?=\d|ثاني|ثوان|دقي|دقا|ساع|يوم|[أا]يام|[أا]سبوع|[أا]سابيع|شهر|[أا]شهر|شهور|سن[ةتوي]|عام|[أا]عوام|لحظ|قليل|حوالي|نحو|[أا]قل)(?:(?!\s+(?:و\s*)?\d)[^|•·\n]){2,24}|just now|(?:\d+|an?(?:\s+few)?)\s*(?:second|minute|hour|day|week|month|year|sec|min|hr|mo|yr|[smhdwy])s?\s+ago|(?:yesterday|today|أمس|اليوم)|\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+(?:يناير|فبراير|مارس|أبريل|ابريل|مايو|يونيو|يوليو|أغسطس|اغسطس|سبتمبر|أكتوبر|اكتوبر|نوفمبر|ديسمبر|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?)[,،]?\s*\d{4})/i
/** All of them: some rows have the time twice, in long and in short. */
const DATES = new RegExp(DATE.source, 'gi')
/** Such words stand in names too: "اليوم الأول", "قبل 500 سنة", "Today's Guest". They are a time where nothing else stands with them. */
const IN_NAMES = /^(?:yesterday|today|أمس|اليوم|قبل\s|منذ\s+(?!\d))/i
const AROUND_DATES = /[^\p{L}\p{N}]|updated|added|released|published|\bon\b|نشر|بتاريخ/giu

/** A time is a few words in a box or two. In a page with links that were never closed a box holds all that follow. */
const isSmall = (element: HtmlElement): boolean => { let left = 8; return !firstBelow(element, () => --left < 0) }
const MOMENT = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}|$)/
/** The day in an element, or the moment itself where it says that: `<time datetime="2026-12-25T18:35:14Z">2 hours ago</time>`. */
const dateIn = (element: HtmlElement): string | null => {
  const moment = element.attrs.datetime?.trim() ?? ''
  return MOMENT.test(moment) && !Number.isNaN(Date.parse(moment)) ? moment : isSmall(element) ? onlyDate(firstText(element, 60)) : null
}

/** The time that words are, when they are nothing else. */
function onlyDate(words: string): string | null {
  const said = words.length < 60 ? DATE.exec(toLatinDigits(words))?.[0].trim() : undefined
  return said && !toLatinDigits(words).replace(said, '').replace(AROUND_DATES, '') ? said : null
}
/** The time in words that say more than that. */
const dateAmong = (words: string): string | null => (words.match(DATES) ?? []).map((said) => said.trim()).find((said) => !IN_NAMES.test(said)) ?? null

/** "Book 3: Volume 1 Chapter 4", "Vol. 2 Ch. 1": the part of the story a chapter stands in. */
const IN_VOLUME = /(?:^|\s)((?:book\s*\d+\s*[:,]?\s*)?(?:vol(?:ume)?\.?|(?:ال)?مجلد)\s*\d+(?:\.\d+)?|book\s*\d+(?=\s*[:,–-]?\s*ch))(?=[\s:,–-]|$)\s*[:,–-]?\s*/i
/** An element of a row that is called so, and says nothing else. */
const isVolume = (element: HtmlElement): boolean => /(?:^|[\s_-])vol(?:ume)?(?=$|\s)/i.test(element.attrs.class ?? '') && IN_VOLUME.exec(firstText(element, 40))?.[0].trim() === firstText(element, 40)
/** Counted for themselves: the number in "Side Story 1", "Bonus Chapter 2" and "Chapter S1" is no place among the chapters. */
const BESIDE = /^(?:(?:side\s?stor(?:y|ies)|extras?|bonus|specials?|prologue|epilogue|interlude|afterword)(?!\p{L})|ch(?:apter)?\.?\s*s\d)/iu
/** "/story/<work>/prologue", or one of a book: it has no number, and is a chapter. */
const BEGINS_OR_ENDS = /(?:^|-)(?:prologue|epilogue)$/i

/** A chapter's number from its words ("الفصل 12.5", "Ch. 7"), then from its address. */
export function chapterNumber(text: string, url: URL, workUrl: URL): number | null {
  const words = toLatinDigits(text)
  const named = new RegExp(`${CHAPTER_WORD.source}[^\\d]{0,8}(\\d+(?:[.,]\\d+)?)`, 'i').exec(words)
  if (named) return Number(named[1].replace(',', '.'))
  // What the address adds to the work's own: digits in the title ("solo-leveling-2") are not a chapter.
  const own = decoded(workUrl.pathname).replace(/\/$/, '')
  let tail = decoded(url.pathname + url.search).replace(/\/$/, '')
  if (tail.startsWith(own)) tail = tail.slice(own.length)
  // "01J76XCH4…" is no chapter 4.
  tail = tail.split('/').map((part) => (isId(part) && /[a-z]/i.test(part) ? '' : part)).join('/')
  const sane = (value: number): number | null => (Number.isFinite(value) && value < 5000 ? value : null)
  const inUrl = /(?:chapter|chap|episode|ch|ep|الفصل|فصل|بارت)[-_/ ]*(\d+(?:[.-]\d{1,2})?)(?!\d)/i.exec(tail)
  if (inUrl) return sane(Number(inUrl[1].replace('-', '.')))
  const last = /(?:^|[/=_-])(\d{1,4}(?:[.-]\d{1,2})?)$/.exec(tail)
  const leading = chapterNumberFromTitle(words.replace(/^[#\s]+/, ''))
  return leading !== null && leading < 5000 ? leading : last ? sane(Number(last[1].replace('-', '.'))) : null
}

/** Uniform lock icons may be decorative. Do not advertise those chapters as open. The mark travels with copies of a chapter. */
const uncertainLock: unique symbol = Symbol('uncertain lock')
type UncertainLock = SourceChapter & { [uncertainLock]?: true }
export const markUncertainLock = (chapter: SourceChapter): void => { (chapter as UncertainLock)[uncertainLock] = true }
export const hasUncertainLock = (chapter: SourceChapter): boolean => !!(chapter as UncertainLock)[uncertainLock]

const NUMBER_ALONE = new RegExp(`^(?:${CHAPTER_WORD.source}\\s*)?#?(\\d{1,4}(?:\\.\\d{1,2})?)$`, 'i')
/** The number in an element that is called so: `<span class="row__number">92</span>`. What stands beside it can count for itself: "Side story 1". */
function numberApart(link: HtmlElement): number | null {
  let number: number | null = null
  firstBelow(link, (element) => {
    const said = /(?:^|[\s_-])num(?:ber)?(?=$|\s)/i.test(element.attrs.class ?? '') ? NUMBER_ALONE.exec(toLatinDigits(textSeen(element, () => false)))?.[1] : undefined
    if (said !== undefined) number = Number(said)
    return number !== null
  })
  return number
}

export interface RowOptions {
  /** The page has nothing but this list: every chapter on it is one of the work, whatever its address is. */
  alone?: boolean
  /** The address of a chapter, made of what its row says under a name. A link without one is no row. */
  at?: (said: (name: string) => string | null) => string | null
}

/** What a row says under this name: its link, what is in it, or a box around it that has no other link. */
function saidInRow(link: HtmlElement, linksBelow: Map<HtmlElement, number>, name: string): string | null {
  const key = name.toLowerCase()
  const inside = link.attrs[key] ?? firstBelow(link, ({ attrs }) => attrs[key] !== undefined)?.attrs[key]
  if (inside) return inside
  for (let box = link.parent, depth = 0; box && depth < 4 && (linksBelow.get(box) ?? 0) <= 1; box = box.parent, depth++) if (box.attrs[key]) return box.attrs[key]
  return null
}

/** The numbered links that belong to a work, in the page's order. */
export function findChapters(html: string, pageUrl: string, workUrl = pageUrl, { alone = false, at }: RowOptions = {}): SourceChapter[] {
  const root = parseHtml(html)
  const workTitle = workTitleOf(root, workUrl)
  const work = new URL(workUrl)
  const workPath = work.pathname.replace(/\/$/, '')
  // Where a list stands alone, its further pages are no chapters.
  const herePath = alone ? new URL(pageUrl).pathname.replace(/\/$/, '') : null
  const slug = segmentsOf(work).filter((segment) => !isId(segment)).pop() ?? ''
  const ids = segmentsOf(work).filter(isId)
  const found = new Map<string, ChapterLink>()
  /** The links to chapters as they stand on the page, one after the other. */
  const places: { key: string; number: number | null }[] = []
  const links = byTag(root, 'a')
  const linksBelow = countBelow(root, 'a')
  const labels = labelsOf(links.filter((link) => { const url = resolveUrl(link.attrs.href, pageUrl); return !!url && url.pathname.replace(/\/$/, '') !== workPath && CHAPTER_WORD.test(decoded(url.pathname)) }))
  // Other works on the page ("You may also like") bring chapters of their own.
  const family = linkPattern(work)
  const others = new Set(links.flatMap((link) => {
    const url = resolveUrl(link.attrs.href, pageUrl)
    const path = url?.pathname.replace(/\/$/, '')
    return url && path && path !== workPath && linkPattern(url) === family && !CHAPTER_WORD.test(path) ? [path] : []
  }))
  for (const link of links) {
    const url = resolveUrl(link.attrs.href, pageUrl)
    if (!url || bareHost(url.host) !== bareHost(work.host)) continue
    const path = url.pathname.replace(/\/$/, '')
    if (path === workPath || path === '' || path === herePath || others.has(path.slice(0, path.lastIndexOf('/')))) continue
    const lasting = at?.((name) => saidInRow(link, linksBelow, name)) ?? null
    if (at && !lasting) continue
    const dates: string[] = []
    let aside: string | null = null
    const said = textSeen(link, (child) => {
      const date = dateIn(child)
      if (date) dates.push(date)
      else if (isVolume(child)) aside = firstText(child, 40)
      return date !== null || aside === firstText(child, 40) || (labels.size > 0 && labels.has(firstText(child, 40)))
    })
    const text = toLatinDigits([said, link.attrs.title ?? ''].find((value) => value.length > 0) ?? '').slice(0, ENOUGH)
    // Behind the number it is only said there: "Chapter 5 - Volume 3 End". With nothing behind it, it is a whole volume.
    const place = aside ? null : IN_VOLUME.exec(text)
    const behind = place ? text.slice(place.index + place[0].length) : ''
    const volume = aside ?? (place && !CHAPTER_WORD.test(text.slice(0, place.index)) && /[\p{L}\p{N}]/u.test(behind) ? place[1] : null)
    const rest = volume && !aside ? behind : text
    const isBeside = volume !== null && BESIDE.test(rest)
    const apart = numberApart(link)
    const number = isBeside ? null : apart ?? chapterNumber(text, url, work)
    const inside = alone || path.startsWith(`${workPath}/`)
    const related = (slug.length > 3 && decoded(path).includes(decoded(slug))) || ids.some((id) => segmentsOf(url).some((segment) => segment === id || segment.startsWith(`${id}-`)))
    const worded = CHAPTER_WORD.test(text) || CHAPTER_WORD.test(decoded(path)) || isCalledChapter(link) || isBeside || ((inside || related) && apart !== null) || (inside && BEGINS_OR_ENDS.test(path))
    // "/manga/<work>/chapters" lists them, and is none.
    if (number === null && (!(inside && worded) || /\/(?:chapters|episodes)$/i.test(path))) continue
    if (!inside && !worded) continue
    const rank = (inside ? 4 : 0) + (related ? 2 : 0) + (worded ? 1 : 0)
    if (rank < 2 && !worded) continue
    const dateText = dates[0] ?? dateAmong(text) ?? dateAfterNumber(text) ?? dateBeside(link, linksBelow)
    const name = number !== null && apart === number ? nameApart(link, number) : ''
    const chapter: SourceChapter = {
      url: lasting ?? url.href,
      title: withSeason(name ? `Chapter ${number} - ${name}` : chapterTitle(rest, number, workTitle), number, text, path),
      number,
      dateText,
      ...(volume ? { volume } : {}),
      ...(isLocked(link, linksBelow) ? { locked: true as const } : {})
    }
    const key = chapter.url.replace(/\/$/, '')
    places.push({ key, number })
    const old = found.get(key)
    // The same chapter linked twice ("Read first" and its row): the row's own words win, and with them its rank.
    if (!old) found.set(key, { chapter, rank, worded, family: related ? linkPattern(url) ?? '' : '' })
    else if (!old.chapter.dateText && (dateText || old.chapter.title.length < chapter.title.length)) found.set(key, { ...old, chapter, rank: Math.max(rank, old.rank), worded: worded || old.worded })
    else old.rank = Math.max(rank, old.rank)
  }
  if (!found.size) return []
  // Other works' "latest chapters" in a side column rank lower than this work's own.
  const top = Math.max(...[...found.values()].map((entry) => entry.rank))
  const ordered = inTheirRows(found, places)
  let own = ordered.filter((entry) => entry.rank === top).map((entry) => entry.chapter)
  // A work that was renamed: its chapters are not called as its address is, but no other work has a whole list here.
  // What lies nearer to the work and does not say that it is a chapter is its gallery ("1/3") or its reviews then.
  const list = longestList(ordered)
  if (list.length >= 5 && list.length > own.length * 3) own = ordered.filter((entry) => list.includes(entry.chapter) || (entry.rank === top && entry.worded)).map((entry) => entry.chapter)
  // A lock on every row belongs to the looks of the page.
  if (own.every((chapter) => chapter.locked)) for (const chapter of own) { markUncertainLock(chapter); delete chapter.locked }
  return withCountedNames(withDataChapters(root, withDataTimes(root, withClosedRows(root, own, linksBelow, workTitle))))
}

/** "Read first" stands over the list and leads to a chapter that has a row in it: its place is there, beside the chapter before or after it. */
function inTheirRows(found: ReadonlyMap<string, ChapterLink>, places: readonly { key: string; number: number | null }[]): ChapterLink[] {
  const at = new Map<string, number>()
  const isRow = ({ number }: { number: number | null }, index: number): boolean =>
    number !== null && [places[index - 1], places[index + 1]].some((other) => other && other.number !== null && other.number !== number && Math.abs(other.number - number) <= 1)
  for (const [index, place] of places.entries()) if (!at.has(place.key) || isRow(place, index)) at.set(place.key, index)
  return [...found].sort(([a], [b]) => at.get(a)! - at.get(b)!).map(([, entry]) => entry)
}

/** The site's own names for the link: `class="card__chapter-link"`, `data-chapter-id="7"`. */
export const isCalledChapter = ({ attrs }: HtmlElement): boolean => /(?:^|[\s_-])chapter(?=$|[\s_-])/i.test(attrs.class ?? '') || 'data-chapter-id' in attrs

/** Links whose rows are looked at for what they have in common. */
const ENOUGH_ROWS = 4
/** Words that stand in an element of every row belong to the list, and to no chapter: "Last read", "Read now". */
function labelsOf(links: HtmlElement[]): ReadonlySet<string> {
  const rows = new Map<string, number>()
  let count = 0
  for (const link of links) {
    const own = new Set<string>()
    let left = 40
    firstBelow(link, (element) => {
      if (element.children.length && element.children.every((child) => typeof child === 'string')) own.add(firstText(element, 40))
      return --left < 0
    })
    if (own.size) count++
    for (const words of own) if (words && words.length <= 30 && !/\d/.test(words)) rows.set(words, (rows.get(words) ?? 0) + 1)
  }
  return new Set([...rows].filter(([, times]) => times >= ENOUGH_ROWS && times > count * 0.8).map(([words]) => words))
}

/** What stands in an element that is called a name, beside one for the number: `<span class="row__title">The Bridge 2 (Part 1)</span>`. One that says the number once more is no such name. */
function nameApart(link: HtmlElement, number: number): string {
  const box = firstBelow(link, ({ attrs }) => /(?:^|[\s_-])(?:title|name)(?=$|\s)/i.test(attrs.class ?? ''))
  const name = box ? textSeen(box, () => false).replace(/(?<![.…])\.$/, '') : ''
  return name.length <= 200 && (name.match(/\p{L}/gu)?.length ?? 0) >= 2 && !(toLatinDigits(name).match(/\d+(?:\.\d+)?/g) ?? []).some((digits) => Number(digits) === number) ? name : ''
}

interface ChapterLink {
  chapter: SourceChapter
  rank: number
  /** It says that it is a chapter, in its words or its address. */
  worded: boolean
  /** Where such links lie, when the work is named there: "read/b7K5/*". */
  family: string
}

/** The largest family of chapters: their addresses differ only in their number, or they name the work and end in signs of their own. */
function longestList(links: ChapterLink[]): SourceChapter[] {
  const lists = new Map<string, SourceChapter[]>()
  for (const { chapter, worded, family } of links) {
    addTo(lists, chapter.url.replace(/\d+(?:[.-]\d+)?(?=\D{0,8}$)/, '#'), chapter)
    if (family && worded) addTo(lists, family, chapter)
  }
  return [...lists.values()].reduce((longest, list) => (list.length > longest.length ? list : longest), [])
}

/** "ch-item locked", "fas fa-lock", and what stands beside a price: "fas fa-coins", data-coin="50". Not "fa-lock-open" and not "unlocked". */
const LOCK = /(?:^|[\s_-])(?:lock(?:ed)?|fa-coins?)(?=\s|$)/i
export const isClosed = ({ attrs }: HtmlElement): boolean => LOCK.test(attrs.class ?? '') || Number(attrs['data-coin']) > 0

/** Lists have chapters as well (cards.ts). */
export { CHAPTER_WORD }

/** The row of a chapter has a lock: its site sells it, or opens it later. */
function isLocked(link: HtmlElement, linksBelow: Map<HtmlElement, number>): boolean {
  let row = link
  for (let depth = 0; row.parent && depth < 3 && (linksBelow.get(row.parent) ?? 0) <= 2; depth++) row = row.parent
  return isClosed(row) || firstBelow(row, isClosed) !== null
}

/** What a person sees of a link: words for screen readers say a row's number once more, and who put a chapter up, how often it was read, or what only shows now and then ("Last read") is no part of its name. */
const textSeen = (link: HtmlElement, isTime: (child: HtmlElement) => boolean): string =>
  firstText(link, ENOUGH, (child) => 'x-show' in child.attrs || 'v-show' in child.attrs || /(?:^|\s)(?:sr-only|visually-hidden|screen-reader-text)(?=\s|$)|(?:^|[\s_-])(?:uploader|views|views?-count)(?=\s|$)/.test(child.attrs.class ?? '') || isTime(child)) || firstText(link, ENOUGH)

const BUTTON_WORDS = /^(?:(?:start|begin|continue|read)\b[\s\S]{0,24}|(?:ابدأ|اقرأ|إقرأ|قراءة|تابع|أكمل)[\s\S]{0,24}|(?:first|last|latest|newest|أول|آخر|اخر|أحدث)[\s\S]{0,16})$/i
const LABELS = /(?:^|\s)(?:مجاني[ةه]?|مدفوع[ةه]?|جديد[ةه]?|free|new|hot|premium|locked|مشاهدة|views?|\d+(?:[.,]\d+)?[KMk]?\s*(?:views?|مشاهدة)|لم يُ?قرأ|unread)(?=\s|$)/gi
/** Such words stand in names too: "New Residents", "Free Food". A label stands before all the others or behind them, or is written in capitals. In Arabic "new" stands behind its word: "فجر جديد". */
const withoutLabels = (text: string): string => text.replace(LABELS, (label, at: number) => {
  const [before, after] = [text.slice(0, at), text.slice(at + label.length)]
  const isInside = /[\p{L}\p{N}]/u.test(before) && /\p{L}/u.test(after.replace(LABELS, ' '))
  if (/جديد/.test(label) && /\p{L}/u.test(before.replace(CHAPTER_WORD, ' '))) return label
  const isShouted = /^[^a-z]*[A-Z][^a-z]*$/.test(label) && /[a-z]/.test(before + after)
  return isInside && !isShouted && !/\d/.test(label) ? label : ' '
})

/**
 * Rows with a lock and without a link: only a button for the newest chapter leads there, and its address answers
 * with the page of the work, or with a price. Such chapters are named by their rows, and their addresses follow from those of the others.
 */
function withClosedRows(root: HtmlElement, chapters: SourceChapter[], linksBelow: Map<HtmlElement, number>, workTitle: string): SourceChapter[] {
  const parts = chapters.flatMap(({ url, number }) => { const end = /(?<=[/-])(\d+)(\/?)$/.exec(url); return end && Number(end[1]) === number ? [{ before: url.slice(0, end.index), end: end[2] }] : [] })[0]
  if (!parts) return chapters
  const closed = new Map<number, SourceChapter>()
  // A row that leads to its chapter says by itself whether it is locked.
  for (const lock of findAll(root, isClosed).slice(0, 500).filter((element) => !closest(element, ({ tag, attrs }) => tag === 'a' && /^[^#]/.test(attrs.href ?? '')))) {
    let row: HtmlElement | null = lock
    for (let depth = 0; row && depth < 7 && (linksBelow.get(row) ?? 0) === 0; row = row.parent, depth++) {
      const text = toLatinDigits(firstText(row, ENOUGH)).slice(0, ENOUGH)
      const number = Number(new RegExp(`${CHAPTER_WORD.source}\\D{0,8}(\\d+(?:\\.\\d+)?)`, 'i').exec(text)?.[1] ?? Number.NaN)
      if (!Number.isFinite(number)) continue
      const url = `${parts.before}${parts.before.endsWith('-') ? String(number).replace('.', '-') : number}${parts.end}`
      closed.set(number, { url, title: chapterTitle(text, number, workTitle), number, dateText: dateAmong(text) ?? dateAfterNumber(text), locked: true })
      break
    }
  }
  if (!closed.size) return chapters
  const listed = chapters.map((chapter) => closed.get(chapter.number ?? Number.NaN) ?? chapter)
  return [...listed, ...[...closed.values()].filter((chapter) => !chapters.some(({ number }) => number === chapter.number))]
}

/** Not the end of another word: "Watch 30", "Step 5". */
const SAID = /(?:#\s*|(?<!\p{L})(?:chapter|chap|episode|ch\.?|ep\.?|الفصل|فصل|الحلقة|رقم)\s*(?:رقم)?\s*[:#.]?\s*)(\d+)([.,-]\d+)?(?!\d|\.\d)/giu
const bareNumber = (digits: string): string => digits.replace(/^0+(?=\d)/, '')

/** A chapter's words without its number where it is said: after "Chapter", "#" or "الفصل", and alone at the beginning. One pattern for all numbers: a list can have a thousand. */
function withoutNumber(title: string, number: string): string {
  const rest = title.replace(SAID, (all, whole: string, part = '') =>
    (bareNumber(whole + part.replace(/^[,-]/, '.')) === number ? ' ' : bareNumber(whole) === number && !part.startsWith('.') ? ` ${part}` : all))
  const first = /^\s*(\d+(?:\.\d+)?)(?!\d|\.\d)/.exec(rest)
  return first?.[1] === number ? ` ${rest.slice(first[0].length)}` : rest
}

/** "الفصل 5 اليوم": there the words behind the number are its time. */
function dateAfterNumber(text: string): string | null {
  const said = DATE.exec(text)
  return said && ONLY_NUMBER.test(`${text.slice(0, said.index)} ${text.slice(said.index + said[0].length)}`.replace(LABELS, ' ').replace(/\s+/g, ' ').trim()) ? said[0].trim() : null
}

const ONLY_NUMBER = /^(?:(?:chapter|chap|episode|ch\.?|ep\.?|الفصل|فصل|الحلقة)\s*)?0*(\d+(?:\.\d+)?)$/i

/** "Online Thread 7", "Watched by 200,000": the last word of a name can be a number. The chapter's own once more, or a 0 for no comments, is none. */
const endsName = (digits: string, before: string, after: string, chapter: number): boolean =>
  !after.trim() && /\p{L}/u.test(before) && ![0, chapter, Number.NaN].includes(Number(digits.replace(/[^\d.]/g, '')))

/** "0A - The Beginning", "Chapter 12b": chapters of one number can go by letters. */
const LETTERED = /^(?:(?:chapter|chap|episode|ch\.?|ep\.?|الفصل|فصل|الحلقة)\s*|#)?0*(\d+(?:\.\d+)?)([a-z])(?![\p{L}\p{N}])/iu

/** A chapter's words without its date, labels, the work's own name or a "Start reading" button. */
function chapterTitle(text: string, number: number | null, workTitle: string): string {
  const plain = dateAfterNumber(text) ? text.replace(DATES, ' ') : text.replace(DATES, (said) => (IN_NAMES.test(said) ? said : ' '))
  let title = plain.replace(/^[^\p{L}\p{N}#([«"'“]+/u, '').replace(/(?:السبت|الأحد|الاثنين|الإثنين|الثلاثاء|الأربعاء|الخميس|الجمعة)[،,]?\s*(?=\d)/g, '').trim()
  title = withoutLabels(title).replace(/\s+/g, ' ').trim()
  if (workTitle.length > 3 && title.toLowerCase().startsWith(workTitle.toLowerCase())) title = title.slice(workTitle.length).replace(/^[\s:–-]+/, '')
  const lettered = LETTERED.exec(title), letter = lettered && Number(lettered[1]) === number ? lettered[2] : ''
  if (letter) title = `${number}${title.slice(lettered![0].length)}`
  const fallback = number !== null ? `Chapter ${number}${letter}` : 'Chapter'
  // Most lists say nothing but the number, and some have a thousand of them.
  if (number !== null && (Number(ONLY_NUMBER.exec(title)?.[1]) === number || BUTTON_WORDS.test(title))) return fallback
  if (number === null) return title.length > 0 && title.length <= 120 && /\p{L}/u.test(title) ? title : fallback
  // "Vol. 1 Ch. 4", "#21 الفصل 21", "الفصل 44 الفصل 44": what is left once the number is said is the chapter's name, with the number of its part.
  const name = withoutNumber(title.replace(/^(?:vol(?:ume)?\.?|(?:ال)?مجلد)\s*\d+(?:\.\d+)?(?!\S)/i, ' '), String(number))
    .replace(/(?<!\bpart|\bpt\.?|جزء)(?:^|\s)[\d.,:]+(?=\s*$|\s+[^\p{L}\s])|^\s*[\d.,:]+(?=\s)/giu, (digits, at: number, all: string) => (endsName(digits, all.slice(0, at), all.slice(at + digits.length), number) ? digits : ' ')).replace(/^[\s:.–-]+|[\s:.–-]+$/g, '').replace(/\s+/g, ' ')
  return name.length <= 100 && (name.match(/\p{L}/gu)?.length ?? 0) >= 3 && !/^(?:chapter|الفصل|فصل|ago)$/i.test(name) ? `${fallback} - ${name}` : fallback
}

/** "S2 - Chapter 5": webtoons count anew in every season, so its name has to say which one. */
function withSeason(title: string, number: number | null, text: string, path: string): string {
  // "Summer Mating Season" and "13 days ago" are no season 13.
  const season = seasonOf(text.replace(DATES, ' | ')) ?? (Number(/[/_-]s(?:eason)?[-_]?0*(\d{1,2})[-_/]+(?:chapter|chap|ch|ep|episode)/i.exec(path)?.[1]) || null)
  if (number === null || season === null || seasonOf(title) !== null) return title
  return `S${season} - ${title}`
}

/**
 * Lists that show a few rows and keep the rest in the page's data. The shown
 * links must differ only in their number; the data must name every shown number
 * and more, as "chapter-616" slugs or as the "number" of a chapter.
 */
function withDataChapters(root: HtmlElement, shown: SourceChapter[]): SourceChapter[] {
  const shapes = shown.flatMap(({ url }) => {
    const match = /(\d+(?:[.-]\d+)?)(\/?)$/.exec(url.slice(-24))
    return match ? [[url, url.slice(0, url.length - match[0].length), match[1], match[2]]] : []
  })
  if (shapes.length < 3 || shapes.length < shown.length) return shown
  const [, before, , end] = shapes[0]
  if (!shapes.every((match, index) => match[1] === before && Number(match[2].replace('-', '.')) === shown[index].number)) return shown
  const data = byTag(root, 'script').map((script) => String(script.children[0] ?? '')).join('\n')
  const known = new Set(shapes.map((match) => match[2]))
  const newest = Math.max(...shown.map((chapter) => chapter.number ?? 0))
  for (const pattern of [/slug\\?"?\s*:\s*(?:\[0,\s*)?\\?"chapter-(\d+(?:[.-]\d+)?)\\?"/g, /[{,]\\?"?(?:number|chapterNumber|chapter_number)\\?"?\s*:\s*\\?"?(\d+(?:\.\d+)?)\\?"?/g]) {
    const named = new Set([...data.matchAll(pattern)].map((match) => match[1]))
    if (named.size < known.size * 1.1 || [...known].some((value) => !named.has(value) && !named.has(value.replace('-', '.')))) continue
    const more = [...named].filter((value) => !known.has(value) && Number(value.replace('-', '.')) < 5000)
    // The same page names chapters of other works too: a list never leaves out its own newest.
    if (more.some((value) => Number(value) > newest)) continue
    return [...shown, ...more.map((value) => ({ url: `${before}${value}${end}`, title: `Chapter ${value.replace('-', '.')}`, number: Number(value.replace('-', '.')), dateText: null }))]
  }
  return shown
}

const NUMBER_IN_DATA = /"(?:chapter|number|chapter_number|chapterNumber)"\s*:\s*"?(\d+(?:\.\d+)?)"?\s*[,}]/
const TIME_IN_DATA = /"(?:release_date|released_at|releasedAt|published_at|publishedAt|created_at|createdAt)"\s*:\s*(\d{10})\s*[,}]/

/**
 * The time of each chapter from the page's own data, when it names every one of them. A page that is made once and handed
 * out for days says "a few seconds ago" all that time.
 */
function withDataTimes(root: HtmlElement, chapters: SourceChapter[]): SourceChapter[] {
  const times = new Map<number, string>()
  for (const script of byTag(root, 'script')) for (const [object] of String(script.children[0] ?? '').matchAll(/\{[^{}]{0,2000}\}/g)) {
    const number = NUMBER_IN_DATA.exec(object)?.[1]
    const time = TIME_IN_DATA.exec(object)?.[1]
    if (number && time) times.set(Number(number), new Date(Number(time) * 1000).toISOString())
  }
  return times.size && chapters.every(({ number }) => number !== null && times.has(number)) ? chapters.map((chapter) => ({ ...chapter, dateText: times.get(chapter.number!)! })) : chapters
}

/** A date printed next to a chapter link, in the same row. */
function dateBeside(link: HtmlElement, linksBelow: Map<HtmlElement, number>): string | null {
  for (let node = link.parent, depth = 0; node && depth < 3; node = node.parent, depth++) {
    if ((linksBelow.get(node) ?? 0) > 2) return null
    const words = toLatinDigits(firstText(node, ENOUGH, (child) => child === link).slice(0, ENOUGH))
    let date = onlyDate(words)
    if (!date && DATE.test(words)) firstBelow(node, (element) => element !== link && (date = dateIn(element)) !== null)
    if (date ?? dateAmong(words)) return date ?? dateAmong(words)
  }
  return null
}

/** Where a list of chapters goes on ("?page=2" … on the work's own path): the last page that is linked, and the address of any of them. */
export function chapterPager(html: string, pageUrl: string): { last: number; at: (page: number) => string } | null {
  const root = parseHtml(html)
  const here = new URL(pageUrl)
  const path = here.pathname.replace(/\/$/, '')
  let last = 1
  let make: ((page: number) => string) | null = null
  for (const link of byTag(root, 'a')) {
    const url = resolveUrl(link.attrs.href, pageUrl)
    if (!url || url.host !== here.host) continue
    for (const [name, value] of url.searchParams) {
      if (!/page/i.test(name) || !/^\d{1,3}$/.test(value) || url.pathname.replace(/\/$/, '') !== path) continue
      if (Number(value) > last) {
        last = Number(value)
        make = (page) => { const next = new URL(url); next.searchParams.set(name, String(page)); return next.href }
      }
    }
    const inPath = /^(.*)\/page\/(\d{1,3})\/?$/.exec(url.pathname)
    if (inPath && inPath[1] === path && Number(inPath[2]) > last) {
      last = Number(inPath[2])
      make = (page) => new URL(`${path}/page/${page}/`, here).href
    }
  }
  return make ? { last, at: make } : null
}

/** Whole chapter numbers missing between the lowest and the highest one listed. */
export function missingChapters(chapters: SourceChapter[]): number {
  const whole = new Set(chapters.flatMap((chapter) => (chapter.number === null ? [] : [Math.floor(chapter.number)])))
  if (whole.size < 2) return 0
  return Math.max(...whole) - Math.min(...whole) + 1 - whole.size
}

/**
 * The chapter a list begins with, when that is far from the beginning of a story. Null for a list that begins at the start.
 * A site can have taken the story over there, or it shows only the last chapters of every work.
 */
export function beginsLate(chapters: SourceChapter[]): number | null {
  const whole = chapters.flatMap((chapter) => (chapter.number === null ? [] : [Math.floor(chapter.number)]))
  const first = whole.length ? Math.min(...whole) : 0
  return first - 1 > Math.max(4, chapters.length * 0.2) ? first : null
}

/* ---------- pages ---------- */

/** A whole word at the end of a class name: "related", "c-sidebar"; not "sidebar-hidden". */
const ASIDE = /(?:^|\s)(?:[\w-]*[-_])?(?:sidebar|comments?|related|recommend\w*|suggest\w*)(?=\s|$)/i

/** The head or the foot of a page, a menu or a side column. A whole page that says "is-sidebar" only has one. */
const isAside = ({ tag, attrs }: HtmlElement): boolean =>
  /^(?:header|footer|nav|aside)$/.test(tag) || (!/^(?:html|body|main)$/.test(tag) && ASIDE.test(`${attrs.class ?? ''} ${attrs.id ?? ''}`))

/** Does an element stand in one of these? Each one of the page is looked at once. */
function besideTest(): (element: HtmlElement | null) => boolean {
  const known = new Map<HtmlElement, boolean>()
  const isBeside = (element: HtmlElement | null): boolean => {
    if (!element) return false
    const said = known.get(element) ?? (isAside(element) || isBeside(element.parent))
    known.set(element, said)
    return said
  }
  return isBeside
}

export interface FoundPages {
  images: string[]
  /** What each image says about its size, in the same order. */
  sizes?: ReturnType<typeof statedSize>[]
  /** The page keeps places for more images than it shows: they load while reading. */
  partial: boolean
  /** It counts as many as it shows, however few they are: there are no more. */
  whole?: true
}

export const findPages = (html: string, pageUrl: string): string[] => readPages(html, pageUrl).images

/** A chapter's page images in reading order. */
export function readPages(html: string, pageUrl: string): FoundPages {
  // MangaThemesia prints the list as JSON for its reader.
  const reader = readerList(html)
  if (reader) {
    try {
      const sources = (JSON.parse(reader) as { sources?: Array<{ images?: unknown }> }).sources ?? []
      const images = (sources[0]?.images as unknown[] | undefined)?.filter((image): image is string => typeof image === 'string' && isRealImageUrl(image)) ?? []
      if (images.length) return { images: unique(images), partial: false }
    } catch { /* fall through to the images on the page */ }
  }
  const root = parseHtml(html)
  const groups = new Map<HtmlElement, string[]>()
  const marked: string[] = []
  const imagesBelow = countBelow(root, 'img')
  const isBeside = besideTest()
  const stated = new Map<string, ReturnType<typeof statedSize>>()
  const hidden = new Set<string>()
  const sized = (images: string[]): Pick<FoundPages, 'images' | 'sizes'> => ({ images, sizes: images.map((url) => stated.get(url) ?? null) })
  for (const image of byTag(root, 'img')) {
    const url = imageUrl(image, pageUrl)
    if (!url || DECORATION.test(new URL(url).pathname)) continue
    stated.set(url, statedSize(image.attrs.width, image.attrs.height))
    if (/display\s*:\s*none/i.test(image.attrs.style ?? '')) hidden.add(url)
    const label = `${image.attrs.class ?? ''} ${image.attrs.id ?? ''}`
    if (/wp-manga-chapter-img/.test(label)) { marked.push(url); continue }
    // Pictures that lead to another page of the site are covers, not chapter pages.
    const link = closest(image.parent, (element) => element.tag === 'a')
    if (link) {
      const target = resolveUrl(link.attrs.href, pageUrl)
      if (target && !/\.(?:jpe?g|png|webp|avif)$/i.test(target.pathname) && target.pathname !== new URL(pageUrl).pathname) continue
    }
    if (isBeside(image)) continue
    const width = Number(image.attrs.width)
    if (width > 0 && width < 200) continue
    // Climb while each step only wraps this one image, then count by the shared parent.
    let shared = image.parent
    while (shared?.parent && imagesBelow.get(shared) === 1) shared = shared.parent
    if (shared) addTo(groups, shared, url)
  }
  if (marked.length) return { ...sized(shown(unique(marked), hidden)), partial: false }
  let best: string[] = []
  let holder: HtmlElement | null = null
  for (const [at, images] of groups) if (images.length > best.length) { best = images; holder = at }
  best = shown(unique(best), hidden)
  // Rows of the same kind as the images' own, but still empty.
  const rows = holder ? holder.children.filter((child): child is HtmlElement => typeof child !== 'string' && child.tag !== 'img' && child.tag !== 'script') : []
  const kind = rows.find((row) => byTag(row, 'img').length > 0)
  const places = kind ? rows.filter((row) => row.tag === kind.tag && row.attrs.class === kind.attrs.class).length : 0
  // A page that fills itself in later shows a few images but lists all of them in its data.
  const scripts = byTag(root, 'script').map((script) => String(script.children[0] ?? ''))
  const named = namedPages(scripts, [...stated.keys()])
  if (named && named.images.length > best.length) return { ...sized(named.images), ...(named.sizes ? { sizes: named.sizes } : {}), partial: false }
  const scripted = scriptImages(root)
  const images = scripted.length > best.length && scripted.length >= 3 ? scripted : best
  return { ...sized(images), partial: places > images.length + 1, ...(images.length > 0 && countedPages(scripts) === images.length ? { whole: true as const } : {}) }
}

const unique = (urls: string[]): string[] => [...new Set(urls.map((url) => url.trim()))]

/** Without the pictures a site hides from its own readers (notes to those who copy it). Where most are hidden, it shows its pages one by one. */
function shown(urls: string[], hidden: ReadonlySet<string>): string[] {
  const open = urls.filter((url) => !hidden.has(url))
  return open.length * 2 >= urls.length ? open : urls
}

const addTo = <K, V>(lists: Map<K, V[]>, key: K, value: V): void => {
  const list = lists.get(key)
  if (list) list.push(value)
  else lists.set(key, [value])
}

/** What stands between "ts_reader.run(" and the ")" after its object. */
function readerList(html: string): string | null {
  const start = html.indexOf('ts_reader.run(')
  if (start < 0) return null
  const end = /\}\s*\)/g
  end.lastIndex = start
  const found = end.exec(html)
  const text = found ? html.slice(start + 'ts_reader.run('.length, found.index + 1).trim() : ''
  return text.startsWith('{') ? text : null
}

/** The largest family of image addresses written in the page's scripts (same folder), in order. */
function scriptImages(root: HtmlElement): string[] {
  const families = new Map<string, string[]>()
  for (const script of byTag(root, 'script')) {
    const code = String(script.children[0] ?? '')
    for (const url of imageAddresses(code)) {
      if (DECORATION.test(url) || !isRealImageUrl(url)) continue
      addTo(families, url.slice(0, url.lastIndexOf('/')), url)
    }
  }
  let best: string[] = []
  for (const images of families.values()) {
    const list = unique(images)
    if (list.length > best.length) best = list
  }
  return best
}

/* ---------- one work's details ---------- */

const MOST_AUTHORS = 4

export interface FoundDetails {
  title: string | null
  cover: string | null
  description: string | null
  author: string | null
  genres: string[]
  status: SourceMangaStatus
  kind: WorkKind | null
  /** What else it is called. */
  names: string[]
}

/**
 * The work's name. Some sites use h1 for their own name and wrap the title in
 * "all chapters of … translated", so the heading closest to the address wins.
 */
function workTitleOf(root: HtmlElement, workUrl: string): string {
  const plain = (text: string): string => text
    .replace(/^(?:جميع فصول|قراءة|تحميل|مانجا|مانهوا|مانها|read|manga|manhwa|manhua)\s+/i, '').replace(/^(?:مانجا|مانهوا|مانها|فصول|manga)\s+/i, '')
    .replace(/\s+(?:مترجم[ةه]?|بالعربية|أون ?لاين|اون ?لاين|online(?: free)?|manga online)$/i, '').trim()
  const og = metaOf(root, 'og:title') ?? ''
  const page = textOf({ ...root, children: byTag(root, 'title').map((element) => String(element.children[0] ?? '')) })
  const names = [...[...byTag(root, 'h1'), ...byTag(root, 'h2').slice(0, 6)].map((heading) => firstText(heading, ENOUGH)), ...[og, page].map((text) => text.slice(0, ENOUGH).split(/\s+[|\-–—•]\s+/)[0])]
    .map((text) => text.replace(/\s+/g, ' ').trim()).filter((text) => text.length > 1 && text.length < 160 && !/^(?:summary|synopsis|description|chapters?|latest.{0,20}|manga info|related.{0,20}|you may.{0,20}|القصة|الملخص|الوصف|الفصول|قائمة الفصول|.{0,12}chapter list)$/i.test(text))
  const words = new Set(titleFromUrl(workUrl).toLowerCase().split(' ').filter((word) => word.length > 1))
  const score = (text: string): number => {
    const own = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
    return own.filter((word) => words.has(word)).length / Math.max(own.length, words.size, 1)
  }
  const best = names.reduce((top, text) => (score(text) > score(top) + 0.01 ? text : top), names[0] ?? '')
  // "Readers' posts about X" around a Latin title: only the title stays.
  const bare = score(best) > 0 ? best.replace(/^[\u0600-\u06ff\s:]+(?=[A-Za-z0-9'"“(])/, '').replace(/(?<=[A-Za-z0-9'"”)!?.])\s[\u0600-\u06ff\s]+$/, '') : best
  return plain(bare)
}

/** "Type: Manhwa", "النوع: مانهوا كورية": the whole of a line, however its label and its word are wrapped. */
const KIND_LINE = /^(?:type|النوع|نوع العمل)\s*[:：]?\s*(\S.{1,29})$/i

/** What the page calls the work, in a line of its own or by one of its genres. */
function ownKind(root: HtmlElement, genres: string[]): WorkKind | null {
  let said: WorkKind | null = null
  walk(root, (element) => {
    if (said || element.tag === 'form' || element.tag === 'nav') return false
    said = comicKindIn(KIND_LINE.exec(firstText(element, 60))?.[1] ?? '')
  })
  return said ?? comicKindIn(genres.join(', '))
}

/** Without og:image: the picture named after the work that is not a link to another one. */
function ownCover(root: HtmlElement, pageUrl: string, title: string | null): string | null {
  if (!title) return null
  for (const image of byTag(root, 'img')) {
    const url = imageUrl(image, pageUrl, true)
    if (!url || !cleanTitle(image.attrs.alt ?? '').toLowerCase().includes(title.toLowerCase())) continue
    const link = closest(image, (element) => element.tag === 'a')
    if (!link || resolveUrl(link.attrs.href, pageUrl)?.pathname === new URL(pageUrl).pathname) return url
  }
  // Behind the page, blurred and without a word: some sites take the cover itself off when it did not load.
  const behind = byTag(root, 'img').filter((image) => !image.attrs.alt && !closest(image, (element) => element.tag === 'a'))
  return behind.map((image) => imageUrl(image, pageUrl, true)).find((url) => url && /\/(?:poster|cover)s?\//i.test(new URL(url).pathname)) ?? null
}

/** What a file is called, without the size that is written behind it. */
const bareFile = (url: string): string => decoded(new URL(url).pathname).split('/').pop()!.replace(/(?:-\d{2,4}x\d{2,4})?\.\w{3,5}$/, '')

/** The picture that a page gives out for itself, unless it shows another one under the name of the work: some give out the same one, their logo, for everything they have. */
function coverOf(root: HtmlElement, pageUrl: string, title: string | null): string | null {
  const told = resolveUrl(metaOf(root, 'og:image') ?? undefined, pageUrl)?.href ?? null
  const own = ownCover(root, pageUrl, title)
  return told && (!own || decoded(own).includes(bareFile(told))) ? told : own
}

/** The authors that a page links to: the first of them, and the ones in the same line. */
function authorsOn(root: HtmlElement): string | null {
  const isAuthor = (link: HtmlElement): boolean => { const { length } = firstText(link, ENOUGH); return /author|\/(?:[a-z]+-)?writers?\/|[?&]writer=/i.test(link.attrs.href ?? '') && length > 1 && length < 60 }
  const first = byTag(root, 'a').find(isAuthor)
  const line = first && closest(first, ({ tag }) => /^(?:li|p|div|dd|td|section)$/.test(tag))
  const names = !first ? [] : line ? byTag(line, 'a').filter(isAuthor).slice(0, MOST_AUTHORS) : [first]
  return [...new Set(names.map((link) => firstText(link, ENOUGH)))].join(', ') || null
}

export function findDetails(html: string, pageUrl: string): FoundDetails {
  const root = parseHtml(html)
  const title = workTitleOf(root, pageUrl) || null
  const cover = coverOf(root, pageUrl, title)
  const genres = ownGenres(root, pageUrl)
  const description = storyOf(root, title ?? '', pageUrl)
  const near = /(?:status|الحالة|حالة)[\s:]{0,4}(?:العمل|القصة|المانجا|الترجمة)?[\s:]{0,4}([\p{L}]+)/iu.exec(firstText(root, 60_000).slice(0, 60_000))?.[1] ?? ''
  const badges = badgesOf(root, title)
  const called = findAll(root, (element) => /(?:^|[\s_-])status(?=$|[\s_-])/i.test(element.attrs.class ?? '')).slice(0, 20).map((element) => firstText(element, 40))
  const status: SourceMangaStatus = /ongoing|مستمر|publishing|releasing|جاري/i.test(near) ? 'ongoing' : /complet|مكتمل|finished|منتهي/i.test(near) ? 'completed' : stateIn([...badges, ...called])
  // "Author: 某人 (Somebody)" in a line of its own is surer than a link to an author: on a site of translators that is the translator.
  const line = findAll(root, (element) => /^h[1-6]$|^p$/.test(element.tag)).slice(0, 60).map((element) => /^(?:Author|المؤلف|الكاتب)\s*[:：]\s*(\S.{0,160})$/i.exec(firstText(element, 180))?.[1]).find(Boolean)
  const named = line?.split(/\s+(?:Artist|Status|Type|Genres?|Raws?|Translators?|Released?|الرسام|الحالة|النوع)\s*[:：]/i)[0]
  const author = named ? (named.length <= 60 ? named : named.split(/\s*[([（]/)[0].slice(0, 60)) : /(?:author|writer|المؤلف|الكاتب|بقلم)[\s:(s)]{0,5}/i.test(html)
    ? authorsOn(root)
    : null
  return { title, cover, description, author, genres, status, kind: ownKind(root, genres) ?? kindIn(badges), names: namesOnPage(root, title ?? '') }
}

/** The path of a page by the address it gives itself, and by the one that was asked for. Null when it gives none. */
function ownPath(html: string, pageUrl: string): { own: string; asked: string } | null {
  const root = parseHtml(html.slice(0, 200_000))
  const said = resolveUrl(byTag(root, 'link').find((link) => /^canonical$/i.test(link.attrs.rel ?? ''))?.attrs.href ?? metaOf(root, 'og:url') ?? undefined, pageUrl)
  const path = (url: URL): string => url.pathname.replace(/\/$/, '').toLowerCase()
  return said && { own: path(said), asked: path(new URL(pageUrl)) }
}

/** The page calls itself by an address above the one that was asked for: a site that sells a chapter sends its reader back to the work. */
export function leadsBack(html: string, pageUrl: string): boolean {
  const path = ownPath(html, pageUrl)
  return !!path && path.own !== '' && path.asked.startsWith(`${path.own}/`)
}

/**
 * The page is another chapter: its number goes on where the one that was asked for ends. A site made with WordPress that
 * lacks "…-chapter-7" answers with the first page whose address begins like that, chapter 70.
 */
export function isOtherChapter(html: string, pageUrl: string): boolean {
  const path = ownPath(html, pageUrl)
  return !!path && /\d$/.test(path.asked) && path.own.startsWith(path.asked) && /^\d/.test(path.own.slice(path.asked.length))
}

/** A chapter that is sold says so on its page: "This chapter is locked. Please purchase it to read the full content." */
const SOLD = /\bchapter is (?:currently |now )?(?:locked|premium)\b|\b(?:purchase|buy|unlock) (?:it|this chapter) to read\b|الفصل (?:مقفل|مغلق|مدفوع)(?!\p{L})/iu
export const saysLocked = (html: string): boolean => SOLD.test(firstText(parseHtml(html), 60_000))

/** The security service of a site has turned the app away. The page has nearly the title of a human check, and nothing to prove. */
export const isTurnedAway = (html: string): boolean => html.length < 60_000 && /<title>[^<]*Cloudflare|cf-error-details/i.test(html) && /you have been blocked/i.test(html)

/** What only a "prove you are human" page has. */
const CHECK = /<title>\s*(?:Just a moment|Attention Required|Checking your browser|لحظة)|cf-chl-(?!widget)|challenge-platform\/h\/|_cf_chl_opt/i
const BOX = /hcaptcha\.com\/1\/api|g-recaptcha-response|cf-chl-widget/gi
/** A box to tick asks nobody who only reads when it belongs to a form with something to fill in (a report, a comment, a sign-in), or is the badge of a check that only looks on. */
function asksNobody(html: string, at: number): boolean {
  if (html.slice(Math.max(0, at - 3000), at).includes('grecaptcha-badge')) return true
  const form = html.lastIndexOf('<form', at)
  return form >= 0 && html.lastIndexOf('</form>', at) < form && /<textarea|<input[^>]+type=["']?(?:text|email|password)/i.test(html.slice(form, html.lastIndexOf('<', at)))
}
export const isHumanCheck = (html: string): boolean => html.length < 60_000 && !isTurnedAway(html) && (CHECK.test(html) || [...html.matchAll(BOX)].some(({ index }) => !asksNobody(html, index)))
/** A chapter that is not there, and in its place the question, with the menus of the site around it. In a chapter that is there somebody can say so in the story. */
const ASKS = /لست روبوت|\bI.?a?m not a robot\b/i
export const asksForProof = (html: string): boolean => ASKS.test(firstText(parseHtml(html), 60_000, isToFillIn))
/** A form for a comment or a report asks whoever writes one, and nobody who reads. */
const isToFillIn = (element: HtmlElement): boolean => element.tag === 'form' && firstBelow(element, ({ tag, attrs }) => tag === 'textarea' || (tag === 'input' && /^(?:text|email|password)$/i.test(attrs.type ?? ''))) !== null
