/**
 * What a list says of a work beside its name: what kind it is, its genres, an age mark,
 * the newest chapter and when it came out. The common themes of such sites, Madara and
 * MangaThemesia, have a fixed place for each of them, and other sites print them in much
 * the same way: a badge that says "Manhwa", links to genres, a row for a chapter with its
 * time. What a card does not say is left out, never guessed.
 */
import { comicKindIn, kindFromWords, type WorkKind } from '../../shared/kinds'
import { bySiteClock, latestTimes } from '../../shared/release-time'
import type { SourceMangaSummary } from '../../shared/sources'
import { isGenre, isState } from './about-work'
import { byTag, firstBelow, firstText, parseHtml, type HtmlElement } from './html-tree'
import { CHAPTER_WORD, chapterNumber, decoded, isClosed, linkPattern, resolveUrl } from './structure'

export type CardSays = Pick<SourceMangaSummary, 'kind' | 'genres' | 'adult' | 'latestAt' | 'latestBy' | 'sold'> & {
  latestChapter?: string
  /** How often it was read. */
  views?: number
}

export interface SiteClock {
  now: number
  /** How the site's own clock stands, where it is known: "+03:00". */
  zone?: string
}

/** A card is a few boxes around the link of its work, and never the page around the cards. */
const DEEPEST = 8
/**
 * Works whose cards are read (with a few more, to see where the last of these cards end), and elements of one card that are looked at.
 * In a page with links that were never closed, each one holds all that follow.
 */
const MOST_WORKS = 400
const A_FEW = 20
const MOST_ELEMENTS = 200
const MOST_LINKS = 30
const ENOUGH = 200
const LONGEST_BADGE = 24
const MOST_GENRES = 30

/** The elements below this one in their order, as far as a card goes. */
function within(node: HtmlElement, most = MOST_ELEMENTS): HtmlElement[] {
  const found: HtmlElement[] = []
  const look = (at: HtmlElement): void => {
    for (const child of at.children) {
      if (typeof child === 'string') continue
      if (found.length >= most) return
      found.push(child)
      look(child)
    }
  }
  look(node)
  return found
}
/** A badge, a time or a chapter: a few words in a box or two. */
const isSmall = (element: HtmlElement): boolean => within(element, 7).length < 7
const isPage = (element: HtmlElement): boolean => /^(?:body|html|main|ul|ol|table|tbody|form|#root)$/.test(element.tag)
const holdsMore = (element: HtmlElement): boolean => firstBelow(element, ({ tag }) => /^(?:h1|nav|header|footer|select)$/.test(tag)) !== null

/** The address that names a work in a list, whatever a link adds to it. */
export const workKeyOf = (url: string): string => { const at = new URL(url); return `${at.host.replace(/^www\./, '')}${at.pathname.replace(/\/$/, '')}` }

/** By the address of each work: its card, or its cards where a work stands in the list more than once. */
function cardsOf(root: HtmlElement, pageUrl: string, pattern: string): Map<string, { url: URL; cards: HtmlElement[] }> {
  const works = new Map<string, { url: URL; links: HtmlElement[] }>()
  const page = new URL(pageUrl).host.replace(/^www\./, '')
  for (const link of byTag(root, 'a')) {
    const url = resolveUrl(link.attrs.href, pageUrl)
    if (!url || url.host.replace(/^www\./, '') !== page || linkPattern(url) !== pattern) continue
    const key = workKeyOf(url.href)
    const work = works.get(key) ?? { url, links: [] }
    if (!work.links.length && works.size >= MOST_WORKS + A_FEW) break
    if (work.links.length < MOST_LINKS) work.links.push(link)
    works.set(key, work)
  }
  /** The one work a box is about; null when there are several. */
  const about = new Map<HtmlElement, string | null>()
  const around = (link: HtmlElement): HtmlElement[] => {
    const boxes: HtmlElement[] = []
    for (let box = link.parent; box && !isPage(box) && boxes.length < DEEPEST; box = box.parent) boxes.push(box)
    return boxes
  }
  for (const [key, { links }] of works) for (const link of links) for (const box of around(link)) about.set(box, (about.get(box) ?? key) === key && about.get(box) !== null ? key : null)
  return new Map([...works].slice(0, MOST_WORKS).map(([key, { url, links }]) => {
    const cards = links.map((link) => {
      let card = link
      for (const box of around(link)) { if (about.get(box) !== key || holdsMore(box)) break; card = box }
      return card
    })
    return [key, { url, cards: [...new Set(cards)] }]
  }))
}

/** Nothing but words for a kind and its country: "Manhwa", "Web Novel", "مانها صيني". The name of a work can have them too. */
const KIND_ALONE = /^(?:(?:type|manga|manhwa|manhua|webtoon|light|web|novel|japanese|korean|chinese|english|النوع|مان[جغ]ا|مانهوا|مانها|ويب|تون|رواي[ةه]|خفيف[ةه]|ياباني[ةه]?|كوري[ةه]?|صيني[ةه]?|[اإ]نجليزي[ةه]?)(?=$|[\s:-])[\s:-]*)+$/i

/** "Manga" on a card is worth little: many sites write it on everything. One that names Japan means it. */
function kindOnBadge(words: string): WorkKind | null {
  if (/^كوميك$/.test(words)) return 'comic'
  if (words.length > LONGEST_BADGE || !KIND_ALONE.test(words)) return null
  if (kindFromWords(words) === 'novel') return 'novel'
  const kind = comicKindIn(words)
  return kind === 'manga' && !/japan|ياباني/i.test(words) ? null : kind
}

const isGenreBox = (element: HtmlElement): boolean => /(?:^|[\s_-])genres?(?:$|[\s_-])/i.test(element.attrs.class ?? '')
const USUAL_GENRE = /^(?:action|adventure|comedy|drama|fantasy|romance|horror|mystery|psychological|supernatural|shounen|shoujo|seinen|josei|sports?|school life|slice of life|sci-fi|historical|martial arts|tragedy|thriller|[أا]كشن|مغامر(?:ة|ات)|كوميدي|دراما|خيال(?: علمي)?|فا?نتازيا|روما?نسي[ةه]?|رعب|غموض|نفسي|خارق للطبيعة|شونين|شوجو|سينين|جوسي|رياض[ةي]|حياة مدرسية|شريحة من الحياة|تاريخي|فنون قتالية|مأساوي|[إا]ثارة)$/i
const isGenreLine = (element: HtmlElement): boolean => {
  const words = firstText(element, ENOUGH).split(/[,،]/).map((word) => word.trim())
  return words.length > 1 && words.filter((word) => USUAL_GENRE.test(word)).length * 2 >= words.length
}

/** Its genres, as links to them, or as the words in a box that is called so. */
function genresOn(card: HtmlElement): string[] {
  const links = within(card).filter(isGenre)
  const box = links.length ? null : firstBelow(card, isGenreBox) ?? within(card).find((element) => !element.children.some((child) => typeof child !== 'string') && isGenreLine(element)) ?? null
  const words = links.length ? links.map((link) => firstText(link, ENOUGH)) : box ? firstText(firstBelow(box, (element) => /summary-content/.test(element.attrs.class ?? '')) ?? box, 1000).split(/[,،·•|/]/) : []
  return [...new Set(words.map((word) => word.replace(/^[#\s]+/, '').trim()))].filter((word) => word.length > 1 && word.length < 30 && !isState(word)).slice(0, MOST_GENRES)
}

const ADULT = /^(?:\+\s?18|18\s?\+|adults?(?: only| content)?|nsfw|للكبار(?: فقط)?|(?:محتوى )?للبالغين|بالغين)$/i
const isAdultMark = (element: HtmlElement): boolean => {
  const name = element.attrs.class ?? ''
  return (/badge/i.test(name) && /(?:^|\s)adult(?=\s|$)/i.test(name)) || ADULT.test(firstText(element, LONGEST_BADGE))
}

/** "301,334" or "1.2M" beside the picture of an eye. */
function viewsOn(card: HtmlElement): number | null {
  const eye = within(card).find((element) => /(?:^|\s)(?:fa-eye|bi-eye)(?=\s|$)/.test(element.attrs.class ?? ''))
  const [, digits, unit] = /^\D{0,8}(\d[\d,.]*)\s*([km]?)/i.exec(eye?.parent ? firstText(eye.parent, 40) : '') ?? []
  if (!digits) return null
  const views = unit ? Number(digits.replace(',', '.')) * (/k/i.test(unit) ? 1e3 : 1e6) : Number(digits.replace(/[,.]/g, ''))
  return Number.isFinite(views) ? views : null
}

interface Row { link: HtmlElement; address: string; number: number | null; words: string }

/** A row with a lock or a price: the site sells this chapter, or opens it later. */
function isSold({ link }: Row, card: HtmlElement, rows: readonly Row[]): boolean {
  let box = link
  while (box !== card && box.parent && box.parent !== card && !firstBelow(box.parent, (element) => element !== link && rows.some((row) => row.link === element))) box = box.parent
  return isClosed(box) || firstBelow(box, isClosed) !== null
}

const BOOK = /^\u{1F4D6}\s*(?=\d)/u
const CHAPTER_ALONE = new RegExp(`^(?:${CHAPTER_WORD.source}[^\\d]{0,8}|${BOOK.source})\\d+(?:[.,]\\d+)?$`, 'iu')

/** The links to chapters. A chapter that is sold can lead nowhere, and MangaThemesia only names the newest one: then the words alone say what it is. */
function rowsOf(card: HtmlElement, work: URL, pageUrl: string): Row[] {
  const own = work.pathname.replace(/\/$/, '')
  const links = within(card).filter((element) => element.tag === 'a' && isSmall(element)).slice(0, MOST_LINKS).flatMap((link): Row[] => {
    const url = resolveUrl(link.attrs.href, pageUrl)
    if (!url || url.pathname.replace(/\/$/, '') === own) return []
    const words = firstText(link, ENOUGH)
    const isChapter = CHAPTER_WORD.test(words) || CHAPTER_WORD.test(decoded(url.pathname)) || url.pathname.startsWith(`${own}/`)
    if (!isChapter || isGenre(link)) return []
    const number = chapterNumber(words, url, work)
    return [{ link, address: url.href === pageUrl ? words : url.href, number, words }]
  })
  return links.length ? links : within(card).filter((element) => isSmall(element) && CHAPTER_ALONE.test(firstText(element, 40)))
    .map((link) => ({ link, words: firstText(link, 40).replace(BOOK, '') })).map(({ link, words }) => ({ link, address: words, number: chapterNumber(words, work, work), words }))
}

/** The time in a row: the exact one where an element has it, else its words. */
function timesIn(box: HtmlElement, { now, zone }: SiteClock): ReturnType<typeof latestTimes> | null {
  const elements = [box, ...within(box, 60)].filter(isSmall)
  for (const words of [...elements.flatMap(({ attrs }) => attrs.datetime ?? []), ...elements.map((element) => firstText(element, 60))]) {
    const times = latestTimes(bySiteClock(words, zone), now)
    if (times.latestAt !== undefined) return times
  }
  return null
}

/**
 * The newest chapter of a card that can be read, and its time: in the row itself, or right beside it. Where every row is still
 * sold, no chapter is named, and the time of the oldest of them stands: what can be read is older than that.
 */
function newestOn(card: HtmlElement, work: URL, pageUrl: string, clock: SiteClock): Pick<CardSays, 'latestChapter' | 'latestAt' | 'latestBy'> {
  const rows = rowsOf(card, work, pageUrl)
  const open = rows.filter((row) => !isSold(row, card, rows))
  const newest = open.length ? open.reduce((best, row) => ((row.number ?? -1) > (best.number ?? -1) ? row : best)) : rows.reduce<Row | null>((least, row) => (!least || (row.number ?? Infinity) < (least.number ?? Infinity) ? row : least), null)
  if (!newest) return {}
  const others = new Set(rows.filter((row) => row.address !== newest.address).map((row) => row.link))
  const same = rows.filter((row) => row.address === newest.address).map((row) => row.link)
  let times: ReturnType<typeof latestTimes> | null = null
  for (const link of same) {
    let box: HtmlElement | null = link
    for (let depth = 0; box && depth <= 3 && !times; depth++, box = box === card ? null : box.parent) {
      if (firstBelow(box, (element) => others.has(element))) break
      times = timesIn(box, clock)
    }
    if (times) break
  }
  const name = !open.length ? '' : newest.number !== null ? `Chapter ${newest.number}` : newest.words.length <= 60 ? newest.words : ''
  // A chapter that was sold can have opened since, and its time stays what it was.
  const sold = firstBelow(card, isClosed) !== null
  return { ...(name ? { latestChapter: name } : {}), ...times, ...(times?.latestAt !== undefined && sold ? { latestBy: clock.now } : {}) }
}

function readCard(card: HtmlElement, work: URL, pageUrl: string, clock: SiteClock): CardSays {
  const genres = genresOn(card)
  // "Light Novel" among the genres is what a manga was made of.
  const inGenres = new Set(within(card).filter((element) => isGenre(element) || isGenreBox(element)).flatMap((box) => [box, ...within(box)]))
  const small = within(card).filter((element) => !inGenres.has(element) && !/^h[1-6]$/.test(element.tag) && isSmall(element))
  // "type Manhwa": MangaThemesia draws a flag and leaves the words to the name of the class.
  const kind = small.map((element) => kindOnBadge(firstText(element, LONGEST_BADGE + 1)) ?? kindOnBadge(/(?:^|\s)type\s+(\p{L}+)(?=\s|$)/iu.exec(element.attrs.class ?? '')?.[1] ?? '')).find(Boolean) ?? comicKindIn(genres.join(', '))
  const views = viewsOn(card)
  return {
    ...(kind ? { kind } : {}), ...(genres.length ? { genres } : {}), ...(small.some(isAdultMark) ? { adult: true as const } : {}), ...(views !== null ? { views } : {}),
    ...newestOn(card, work, pageUrl, clock), ...(firstBelow(card, isClosed) ? { sold: true as const } : {})
  }
}

/** What the cards of a list say, by the address of the work (workKeyOf). Of a work with several cards the first that says something counts. */
export function readCards(html: string, pageUrl: string, pattern: string, clock: SiteClock): Map<string, CardSays> {
  const works = cardsOf(parseHtml(html), pageUrl, pattern)
  return new Map([...works].map(([key, { url, cards }]) => [key, cards.map((card) => readCard(card, url, pageUrl, clock)).reduceRight<CardSays>((all, says) => ({ ...all, ...says }), {})]))
}
