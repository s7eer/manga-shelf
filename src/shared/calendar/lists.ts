/**
 * Lists of works, each with its own next day, its weekday, or only the place where its page is found. Read from the HTML,
 * pure. pages.ts says which page is read with which of these.
 */
import { makeDay, type Day, type Weekday } from './days'
import { nativeKey, textsAfter } from './page-words'

/** A work with a day of its own, by its name in Japanese. */
export interface OwnDay {
  weekday?: Weekday
  next?: Day
  /**
   * Its chapters are not there before this hour in Japan. Absent = from the beginning of the day, as in print. At noon there
   * it is six in the morning in Riyadh, on the same day and not the evening before.
   */
  hour?: number
  /** A day that was printed as the next one and has come since. */
  came?: Day
  /** The page says itself that no day is fixed. */
  open?: true
  /** Where the page of the work is found (work-pages.ts). */
  at?: string
}
export type OwnDays = Record<string, OwnDay>

/** KadoComi puts its chapters up at eleven: so it stands with nearly all of them in the data of its pages. */
const KADOCOMI_HOUR = 11
/** "毎日12時更新", it says of itself. */
const ZENON_HOUR = 12

/**
 * KadoComi, the reading site of Kadokawa: "見える子ちゃん 次回更新予定日：2027/01/01", or 未定 where no day is fixed. The soonest
 * stand first and the ones without a day last, 32 on a page. For a magazine that is also printed this is the site's own,
 * later day: so it is read only for the labels that live on the web.
 */
export function readLabel(html: string): OwnDays {
  const own: OwnDays = {}
  for (const [, name, year, month, day] of html.matchAll(/WorkThumbnail_title[^>]{0,60}>([^<]{1,300})<\/span><span[^>]{0,120}>次回更新予定日[:：](?:<!-- -->)?(?:(\d{4})\/(\d{2})\/(\d{2})|未定)</g)) {
    const key = nativeKey(name)
    const next = year ? makeDay(Number(year), Number(month), Number(day)) : null
    if (key && !own[key] && (next || !year)) own[key] = next ? { next, hour: KADOCOMI_HOUR } : { open: true }
  }
  return own
}

/** The next page of a list at KadoComi: the number after the one that is open. */
export function nextOfLabel(html: string, url: string): string | undefined {
  const pages = [...html.matchAll(/<a\b[^>]{0,200}serialization\?p=(\d{1,2})"/g)]
  const current = Number(pages.find(([tag]) => tag.includes('aria-current="page"'))?.[1] ?? 1)
  return pages.some(([, page]) => Number(page) === current + 1) ? `${url.split('?')[0]}?p=${current + 1}` : undefined
}

/** Zenon Plus: `<h3 id="day-3">` is Wednesday, and the works of that day follow it. After Sunday come the finished ones, under a heading of their own. */
export function readZenon(html: string): OwnDays {
  const own: OwnDays = {}
  let weekday: Weekday | null = null
  for (const [, heading, name] of html.matchAll(/<h3 [^>]{0,200}\bid="([^"]{1,60})"|item-series-title"><a [^>]{1,900}>([^<]{1,300})</g)) {
    if (heading) { weekday = /^day-[1-7]$/.test(heading) ? (Number(heading.slice(4)) as Weekday) : null; continue }
    const key = nativeKey(name)
    if (weekday && key && !own[key]) own[key] = { weekday, hour: ZENON_HOUR }
  }
  return own
}

/** Tonari no Young Jump: `<li id="series-139…">` holds the number of the work's feed, its name follows. */
export function readTonari(html: string): OwnDays {
  const own: OwnDays = {}
  let at = ''
  for (const [, series, name] of html.matchAll(/<li id="series-(\d{5,30})"|<h4 class="title">([^<]{1,300})</g)) {
    if (series) { at = series; continue }
    const key = nativeKey(name)
    if (at && key && !own[key]) own[key] = { at }
  }
  return own
}

/** Gangan Online: `"titleId":6,…,"header":"月刊少女野崎くん"` in the data of the page. */
export function readGangan(html: string): OwnDays {
  const own: OwnDays = {}
  for (const [, at, name] of html.matchAll(/"titleId":(\d{1,8}),"chapterId":\d{1,12},"updated":"[^"]{0,40}","header":"((?:[^"\\]|\\.){1,300})"/g)) {
    const key = nativeKey(name)
    if (key && !own[key]) own[key] = { at }
  }
  return own
}

/**
 * Adds to every work the last address that stands before its name: `<a href="…/episode/171…">` holds the picture and the
 * name. A work without a weekday, under "other", has a page too.
 */
export function withPlaces(own: OwnDays, html: string, mark: string, address: RegExp): OwnDays {
  for (const { at, text } of textsAfter(html, mark)) {
    const key = nativeKey(text)
    const place = key && !own[key]?.at ? [...html.slice(Math.max(0, at - 2500), at).matchAll(address)].at(-1)?.[1] : undefined
    if (place) own[key] = { ...own[key], at: place }
  }
  return own
}
