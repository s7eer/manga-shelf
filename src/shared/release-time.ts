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
  [/^(?:seconds?|secs?|s|ثانية|ثانيتين|ثوان[يٍ]?|ثواني)$/, 1000],
  [/^(?:minutes?|mins?|m|دقيقة|دقيقتين|دقائق)$/, MINUTE],
  [/^(?:hours?|hrs?|h|ساعة|ساعتين|ساعات)$/, HOUR],
  [/^(?:days?|d|يوم|يوما|يومين|أيام|ايام)$/, DAY],
  [/^(?:weeks?|w|أسبوع|اسبوع|أسبوعين|اسبوعين|أسابيع|اسابيع)$/, 7 * DAY],
  [/^(?:months?|mo|شهر|شهرا|شهرين|أشهر|اشهر|شهور)$/, 30 * DAY],
  [/^(?:years?|yrs?|y|سنة|سنتين|سنوات|سنين|عام|عامين|أعوام|اعوام)$/, 365 * DAY]
]
const DUAL = /ين$/
const MONTHS: [RegExp, number][] = [
  [/^(?:jan|يناير|كانون الثاني)/, 0], [/^(?:feb|فبراير|شباط)/, 1], [/^(?:mar|مارس|آذار)/, 2], [/^(?:apr|أبريل|ابريل|إبريل|نيسان)/, 3],
  [/^(?:may|مايو|أيار)/, 4], [/^(?:jun|يونيو|حزيران)/, 5], [/^(?:jul|يوليو|تموز)/, 6], [/^(?:aug|أغسطس|اغسطس|آب)/, 7],
  [/^(?:sep|سبتمبر|أيلول)/, 8], [/^(?:oct|أكتوبر|اكتوبر|تشرين الأول)/, 9], [/^(?:nov|نوفمبر|تشرين الثاني)/, 10], [/^(?:dec|ديسمبر|كانون الأول)/, 11]
]
const monthOf = (word: string): number => MONTHS.find(([name]) => name.test(word))?.[1] ?? -1

/** Noon of a calendar day, so the day stays the same in every time zone near the site's. */
function dayAt(year: number, month: number, day: number): number | null {
  if (year < 1990 || year > 2200 || month < 0 || month > 11 || day < 1 || day > 31) return null
  return new Date(year, month, day, 12).getTime()
}

export function releaseTime(text: string | null | undefined, now = Date.now()): number | null {
  if (!text) return null
  const words = latinDigits(text).replace(/[\u200e\u200f\u061c\u202a-\u202e\u064b-\u0652]/g, '').replace(/[،,]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase()
  if (/^\d{4}-\d{2}-\d{2}t/.test(words)) {
    const time = Date.parse(words.toUpperCase())
    return Number.isNaN(time) ? null : Math.min(time, now)
  }
  // A time that lies ahead (another time zone, a clock that is off) counts as now.
  const past = (time: number | null): number | null => (time === null ? null : Math.min(time, now))
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(words)
  if (iso) return past(dayAt(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])))
  const ago = /(?:منذ|قبل)\s+(?:(\d+)\s*)?([\p{L}]+)/u.exec(words) ?? /(?:(\d+)|\ban?|\ba few)\s*([a-z]+)\s+ago\b/.exec(words)
  if (ago) {
    const unit = UNITS.find(([name]) => name.test(ago[2]))
    if (unit) return now - (ago[1] ? Number(ago[1]) : DUAL.test(ago[2]) ? 2 : 1) * unit[1]
  }
  if (/^(?:just now|now|today|اليوم|الآن|الان)/.test(words)) return now
  if (/^(?:yesterday|أمس|امس)/.test(words)) return now - DAY
  // "18 ديسمبر 2026", "December 18 2026", "18 dec 2026"
  const named = /(\d{1,2})\s+([\p{L}]+)\s+(\d{4})/u.exec(words)
  if (named && monthOf(named[2]) >= 0) return past(dayAt(Number(named[3]), monthOf(named[2]), Number(named[1])))
  const american = /([\p{L}]+)\.?\s+(\d{1,2})\s+(\d{4})/u.exec(words)
  if (american && monthOf(american[1]) >= 0) return past(dayAt(Number(american[3]), monthOf(american[1]), Number(american[2])))
  // 18/12/2026: the day comes first, as Arabic sites write it, unless that cannot be.
  const plain = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/.exec(words)
  if (plain) {
    const [first, second] = [Number(plain[1]), Number(plain[2])]
    return past(second > 12 ? dayAt(Number(plain[3]), first - 1, second) : dayAt(Number(plain[3]), second - 1, first))
  }
  return null
}
