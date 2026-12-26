/**
 * When a chapter came out, read from the words sites use: "منذ 4 ساعات",
 * "3 days ago", "18 ديسمبر، 2026", "Dec 18, 2026", an ISO date. Null when the
 * words say nothing about time. Pure; `now` is given so tests do not depend on it.
 */
import { latinDigits } from './chapter-order'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** Units with their singular, dual and plural in Arabic: "ساعة", "ساعتين", "ساعات". */
const UNITS: [RegExp, number][] = [
  [/^(?:seconds?|secs?|s|ثانية|ثانيت[يا]ن|ثوان[يٍ]?|ثواني)$/, 1000],
  [/^(?:minutes?|mins?|m|دقيقة|دقيقت[يا]ن|دقائق)$/, MINUTE],
  [/^(?:hours?|hrs?|h|ساعة|ساعت[يا]ن|ساعات)$/, HOUR],
  [/^(?:days?|d|يوم|يوما|يوم[يا]ن|أيام|ايام)$/, DAY],
  [/^(?:weeks?|w|أسبوع|اسبوع|[أا]سبوع[يا]ن|أسابيع|اسابيع)$/, 7 * DAY],
  [/^(?:months?|mo|شهر|شهرا|شهر[يا]ن|أشهر|اشهر|شهور)$/, 30 * DAY],
  [/^(?:years?|yrs?|y|سنة|سنت[يا]ن|سنوات|سنين|عام|عام[يا]ن|أعوام|اعوام)$/, 365 * DAY]
]
/** "يومين" and "يومان" are two. "ثوان" are several. */
const DUAL = /ين$|[^و]ان$/
const MONTHS: [RegExp, number][] = [
  [/^(?:jan|يناير|كانون الثاني)/, 0], [/^(?:feb|فبراير|شباط)/, 1], [/^(?:mar|مارس|آذار)/, 2], [/^(?:apr|أبريل|ابريل|إبريل|نيسان)/, 3],
  [/^(?:may|مايو|أيار)/, 4], [/^(?:jun|يونيو|حزيران)/, 5], [/^(?:jul|يوليو|تموز)/, 6], [/^(?:aug|أغسطس|اغسطس|آب)/, 7],
  [/^(?:sep|سبتمبر|أيلول)/, 8], [/^(?:oct|أكتوبر|اكتوبر|تشرين الأول)/, 9], [/^(?:nov|نوفمبر|تشرين الثاني)/, 10], [/^(?:dec|ديسمبر|كانون الأول)/, 11]
]
const monthOf = (word: string): number => MONTHS.find(([name]) => name.test(word))?.[1] ?? -1
/** Alone with a day it has to be the whole word: "Mars 3" is a name. */
const WHOLE_MONTH = /^(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|يناير|فبراير|مارس|[أاإ]بريل|مايو|يونيو|يوليو|[أا]غسطس|سبتمبر|[أا]كتوبر|نوفمبر|ديسمبر)$/

/** The time words name, and how much later it can have been. */
interface Said {
  time: number
  margin: number
}

/** A site's day begins up to this much later than the one here. */
const ZONES = 14 * HOUR

/** Or earlier: in Japan tomorrow begins while it is still morning in America. The noon of that day lies at most this far ahead. */
const TOMORROW = 1.5 * DAY

/** Older than this no chapter is: a site that says so has no day for it. */
const FIRST_YEAR = 1990

/** Noon of a calendar day, so the day stays the same in every time zone near the site's. The hour is not known. */
function dayAt(year: number, month: number, day: number): Said | null {
  if (year < FIRST_YEAR || year > 2200 || month < 0 || month > 11 || day < 1 || day > 31) return null
  return { time: new Date(year, month, day, 12).getTime(), margin: DAY / 2 + ZONES }
}

function readTime(text: string | null | undefined, now: number): Said | null {
  if (!text) return null
  const words = latinDigits(text).replace(/[\u200e\u200f\u061c\u202a-\u202e\u064b-\u0652]/g, '').replace(/[،,]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase()
  if (/^\d{4}-\d{2}-\d{2}t/.test(words)) {
    const time = Date.parse(words.toUpperCase())
    return Number.isNaN(time) ? null : { time, margin: /(?:z|[+-]\d{2}:?\d{2})$/.test(words) ? 0 : ZONES }
  }
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(words)
  if (iso) return dayAt(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]))
  // "33 دقيقة": some lists leave the "ago" out.
  const ago = /(?:منذ|قبل)\s+(?:(\d+)\s*)?([\p{L}]+)/u.exec(words) ?? /(?:(\d+)|\ban?|\ba few)\s*([a-z]+)\s+ago\b/.exec(words) ?? /^(\d+)\s+(\p{L}{2,})$/u.exec(words)
  if (ago) {
    const unit = UNITS.find(([name]) => name.test(ago[2]))
    // Sites round: "2 days" is anything from a day and a half.
    const time = unit && now - (ago[1] ? Number(ago[1]) : DUAL.test(ago[2]) ? 2 : 1) * unit[1]
    if (time) return time < Date.UTC(FIRST_YEAR, 0) ? null : { time, margin: unit[1] / 2 }
  }
  if (/^(?:just now|now|today|اليوم|الآن|الان)/.test(words)) return { time: now, margin: 0 }
  if (/^(?:yesterday|أمس|امس)/.test(words)) return { time: now - DAY, margin: DAY }
  // "18 ديسمبر 2026", "December 18 2026", "18 dec 2026"
  const named = /(\d{1,2})\s+([\p{L}]+)\.?\s+(\d{4})/u.exec(words)
  if (named && monthOf(named[2]) >= 0) return dayAt(Number(named[3]), monthOf(named[2]), Number(named[1]))
  const american = /([\p{L}]+)\.?\s+(\d{1,2})\s+(\d{4})/u.exec(words)
  if (american && monthOf(american[1]) >= 0) return dayAt(Number(american[3]), monthOf(american[1]), Number(american[2]))
  // "Dec 25": the last one there was.
  const short = /^(?:(\p{L}+)\.?\s+(\d{1,2})|(\d{1,2})\s+(\p{L}+))$/u.exec(words)
  const month = short?.[1] ?? short?.[4] ?? ''
  if (short && WHOLE_MONTH.test(month)) {
    // On the last evening of a year the first day of the next one can have begun there.
    const year = new Date(now + TOMORROW).getFullYear()
    const said = dayAt(year, monthOf(month), Number(short[2] ?? short[3]))
    return said && said.time > now + TOMORROW ? dayAt(year - 1, monthOf(month), Number(short[2] ?? short[3])) : said
  }
  // 18/12/2026: the day comes first, as Arabic sites write it, unless that cannot be.
  const plain = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/.exec(words)
  if (plain) {
    const [first, second] = [Number(plain[1]), Number(plain[2])]
    return second > 12 ? dayAt(Number(plain[3]), first - 1, second) : dayAt(Number(plain[3]), second - 1, first)
  }
  return null
}

/** "2026-12-25 20:26:56" is a moment by the site's own clock. `zone` says how that clock stands ("+03:00"); without it the words stay as open as they are. */
export const bySiteClock = (text: string, zone = ''): string =>
  text.trim().replace(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}(?::\d{2})?)$/, `$1T$2${zone}`)

/** The best guess. A time that lies ahead (another time zone, a clock that is off) counts as now. */
export function releaseTime(text: string | null | undefined, now = Date.now()): number | null {
  const said = readTime(text, now)
  return said && Math.min(said.time, now)
}

/**
 * What a site's listing says of a work's newest chapter: when it came out, and,
 * where the words leave that open, the latest moment they can mean. Whoever wants
 * to know that nothing came since yesterday has to go by the latter.
 */
export function latestTimes(text: string | null | undefined, now = Date.now()): { latestAt?: number; latestBy?: number } {
  const said = readTime(text, now)
  if (!said) return {}
  const latestAt = Math.min(said.time, now)
  const latestBy = Math.min(said.time + said.margin, now)
  return { latestAt, ...(latestBy > latestAt ? { latestBy } : {}) }
}
