/**
 * Pages of ONE work that print the day of its next chapter, so its breaks are in that day already. Shonen Jump+ and Tonari
 * no Young Jump run on the same reader: the page of the newest chapter says 次回更新, older ones do not, and a feed names
 * the newest. Magazine Pocket and Gangan Online say it on the page of the work. Pure; main/calendar/doors.ts asks.
 *
 * Found on 24 December 2026. None of the four has a robots.txt or terms against programs. Each names one day ahead, up to
 * a month, so a work costs one or two requests for each chapter. Watched at midnight in Japan: Shonen Jump+ and Magazine
 * Pocket had the new chapter and the next day after half a minute, Gangan Online after some more (not after one, but after thirteen).
 */
import { dayInTokyo, makeDay, type Day } from './days'
import type { OwnDays } from './lists'
import { nativeKey, nearDay } from './page-words'

/** By the id of the web magazine. */
export type WorkSite = 'jumpplus' | 'tonari' | 'magapoke' | 'ganganonline'
/** The two that run on the same reader. */
export type FeedSite = 'jumpplus' | 'tonari'

const HOSTS: Readonly<Record<WorkSite, string>> = {
  jumpplus: 'https://shonenjumpplus.com', tonari: 'https://tonarinoyj.jp', magapoke: 'https://pocket.shonenmagazine.com', ganganonline: 'https://www.ganganonline.com'
}
export const isWorkSite = (id: string): id is WorkSite => Object.hasOwn(HOSTS, id)
export const isFeedSite = (site: WorkSite): site is FeedSite => site === 'jumpplus' || site === 'tonari'

/** Where the famous works stand there, by AniList's number: the number of the feed, or what comes after "title/". */
export const KNOWN_PLACES: Readonly<Record<number, string>> = {
  108556: '10834108156648240732', // SPY x FAMILY
  132029: '3269632237310729745', // Dandadan
  106064: '10834108156641784251', // Chained Soldier
  150440: '17106371853091411447', // RuriDragon
  74347: '13932016480028984490', // One-Punch Man
  126693: '3269754496306260262', // Choujin X
  140475: '01524/episode/329599', // The Fragrant Flower Blooms With Dignity
  59211: '6' // Monthly Girls' Nozaki-kun
}

/** What the page of a work says. Days in Japan. */
export interface WorkDay {
  /** The newest chapter came on it. */
  came?: Day
  next?: Day
  /** Its chapters come at this hour in Japan, by the last one. Absent = when the day begins there. */
  hour?: number
  /** The days of its last chapters, the newest first, where the site lists them. */
  days?: Day[]
}

/** Where this work is found on its site: known by heart, or told by the list of the site. */
export const placeOf = (work: { id: number; native: string | null }, site: WorkSite, listed: OwnDays | undefined): string | null =>
  KNOWN_PLACES[work.id] ?? (work.native ? listed?.[nativeKey(work.native)]?.at : undefined) ?? null

/** The address that is asked for a place. A chapter's page is only asked for the number of its feed. */
export function workPage(site: WorkSite, at: string): string | null {
  const host = HOSTS[site]
  if (isFeedSite(site)) return /^\d{5,30}$/.test(at) ? `${host}/rss/series/${at}` : /^episode\/\d{5,30}$/.test(at) ? `${host}/${at}` : null
  const isPlace = site === 'magapoke' ? /^\d{1,8}\/episode\/\d{1,12}$/ : /^\d{1,8}$/
  return isPlace.test(at) ? `${host}/title/${at}` : null
}

/** A page a day can be known from. Only these are ever opened. */
export const isWorkPage = (url: string): boolean =>
  /^https:\/\/(?:(?:shonenjumpplus\.com|tonarinoyj\.jp)\/episode\/\d{1,30}|pocket\.shonenmagazine\.com\/title\/\d{1,8}\/episode\/\d{1,12}|www\.ganganonline\.com\/title\/\d{1,8})$/.test(url)

const ITEM_END = '</item>'
const ITEMS = 8
/** What is needed of a feed stands in its first items, of a chapter's page in the words after its last picture. Counted by hand: a regular expression for eight of them can take half a minute when there are only seven. */
export const FEED_READS: Pick<RegExp, 'test'> = {
  test: (xml) => { let at = -1; for (let item = 0; item < ITEMS; item++) if ((at = xml.indexOf(ITEM_END, at + 1)) < 0) return false; return true }
}
export const CHAPTER_READS = /viewer-colophon-update-container[\s\S]{200}/
export const FEED_NAMED = /\/rss\/series\/\d+"/

/** The feed that a chapter's page belongs to. */
export const feedOn = (site: FeedSite, html: string): string | null =>
  [...html.matchAll(/"(https:\/\/[^"/]{1,60})\/rss\/series\/(\d{5,30})"/g)].find(([, host]) => host === HOSTS[site])?.[2] ?? null

/** Now and then a picture comes instead of a chapter: "[年賀イラスト]", "[イラスト+第3回人気投票企画]". An extra chapter (番外編) is one to read. */
const isPicture = (title: string): boolean => /イラスト|年賀|画廊|告知|人気投票/.test(title) && !/\d話|番外編/.test(title)

/** The first items of a feed. It is gone through once: one that never ends is none. */
function itemsOf(xml: string): string[] {
  const items: string[] = []
  for (let from = 0, end = xml.indexOf(ITEM_END); end >= 0 && items.length < ITEMS; from = end + ITEM_END.length, end = xml.indexOf(ITEM_END, from)) {
    const inside = xml.slice(Math.max(from, end - 20_000), end)
    const start = inside.lastIndexOf('<item>')
    if (start >= 0) items.push(inside.slice(start))
  }
  return items
}

/**
 * The first item of the feed is the newest: its page prints what comes next. The newest one that is a chapter tells the day
 * and the hour. `hour` only where it is not the beginning of the day.
 */
export function readFeed(site: FeedSite, xml: string): (Pick<WorkDay, 'came' | 'hour' | 'days'> & { url: string }) | null {
  const items = itemsOf(xml).map((item) => ({
    title: (/<title>([^<]{0,300})<\/title>/.exec(item)?.[1] ?? '').normalize('NFKC'),
    url: /<link>\s*([^<\s]{1,300})\s*<\/link>/.exec(item)?.[1] ?? '',
    at: Date.parse(/<pubDate>([^<]{1,60})<\/pubDate>/.exec(item)?.[1] ?? '')
  }))
  const [newest] = items
  if (!newest || !newest.url.startsWith(`${HOSTS[site]}/episode/`) || !isWorkPage(newest.url) || !Number.isFinite(newest.at)) return null
  const chapters = items.filter(({ title, at }) => !isPicture(title) && Number.isFinite(at)).map(({ at }) => at)
  if (!chapters.length) return { url: newest.url }
  const hour = Math.floor((((chapters[0] / 3_600_000 + 9) % 24) + 24) % 24)
  return { url: newest.url, came: dayInTokyo(chapters[0]), ...(hour ? { hour } : {}), days: [...new Set(chapters.map(dayInTokyo))] }
}

/**
 * "次回更新： 01月25日" under the last page of the newest chapter. Empty where nothing is printed, null when the page was rebuilt.
 *
 * On 1 January Tonari no Young Jump brings a New Year picture of each work, no chapter: so it was every year from 2022 to
 * 2026 for One-Punch Man, whose next chapter came in the middle of the month. That day is left out there.
 */
export function readChapterPage(site: FeedSite, html: string, today: Day): WorkDay | null {
  if (!html.includes('viewer-colophon-update-container')) return null
  const said = /viewer-colophon-next-update">\s*次回更新\s*[:：]\s*(\d{1,2})月(\d{1,2})日/.exec(html)
  const next = said && nearDay(said[1], said[2], today)
  return next && !(site === 'tonari' && next.endsWith('-01-01')) ? { next } : {}
}

/** The page of a work, where that prints the day itself. */
export function readTitlePage(site: Exclude<WorkSite, FeedSite>, html: string, today: Day): WorkDay | null {
  if (site === 'magapoke') {
    if (!html.includes('p-episode__')) return null
    // "次回無料更新は…" is an old chapter that becomes free, not a new one.
    const said = /次回更新は(\d{1,2})\/(\d{1,2})\((.)曜?\)予定/.exec(html.normalize('NFKC'))
    const next = said && nearDay(said[1], said[2], today, said[3])
    return next ? { next } : {}
  }
  if (!html.includes('"titleName"')) return null
  const said = /"mainText":"次回更新\s*[:：]\s*(\d{1,2})月(\d{1,2})日"/.exec(html)
  // The first chapter with a time is the newest: it is there from this day on.
  const since = /"publishingPeriod":"(\d{4})\.(\d{1,2})\.(\d{1,2})/.exec(html)
  const [next, came] = [said && nearDay(said[1], said[2], today), since && makeDay(Number(since[1]), Number(since[2]), Number(since[3]))]
  return { ...(came && came <= today ? { came } : {}), ...(next ? { next } : {}) }
}
