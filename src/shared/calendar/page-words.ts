/** Reading a page's words without a browser. Every step goes through the page once: a broken page takes no longer than a whole one. */
import { nameKey } from '../title-key'
import { addDays, daysBetween, makeDay, weekdayOf, type Day, type Weekday } from './days'

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
const decode = (text: string): string => text.replace(/&(#\d{1,7}|#x[\da-f]{1,6}|[a-z]{2,8});/gi, (whole, name: string) => {
  if (name[0] !== '#') return ENTITIES[name.toLowerCase()] ?? ' '
  const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1))
  return code > 31 && code <= 0x10ffff && !(code >= 0xd800 && code < 0xe000) ? String.fromCodePoint(code) : whole
})
const tidy = (text: string): string => decode(text).normalize('NFKC').replace(/\s+/g, ' ').trim()

/** Nothing in these is read by anybody. */
const SILENT = new Set(['script', 'style', 'noscript', 'svg', 'template'])

/** What stands on a page: no tags and no scripts, one space between two pieces, wide digits as plain ones. A picture leaves its description. */
export function wordsOf(html: string): string {
  const lower = html.toLowerCase()
  const parts: string[] = []
  for (let at = 0; at < html.length;) {
    const open = html.indexOf('<', at)
    parts.push(open < 0 ? html.slice(at) : html.slice(at, open), ' ')
    if (open < 0) break
    const comment = html.startsWith('<!--', open)
    const end = html.indexOf(comment ? '-->' : '>', open)
    if (end < 0) break
    at = end + (comment ? 3 : 1)
    if (comment) continue
    const name = /^<([a-z][a-z0-9]{0,15})/.exec(lower.slice(open, open + 18))?.[1]
    if (name === 'img') parts.push(/\salt="([^"]{1,300})"/i.exec(html.slice(open, Math.min(end, open + 4000)))?.[1] ?? '', ' ')
    if (name && SILENT.has(name)) {
      const close = lower.indexOf(`</${name}`, at)
      if (close < 0) break
      at = close
    }
  }
  return tidy(parts.join(''))
}

/** Every place a mark stands at, with the words between it and the next tag: `title">One Piece</h2>`. */
export function* textsAfter(html: string, mark: string, most = 3000): Generator<{ at: number; text: string }> {
  let count = 0
  for (let at = html.indexOf(mark); at >= 0 && count < most; at = html.indexOf(mark, at + mark.length), count++) {
    const from = at + mark.length
    const end = html.indexOf('<', from)
    yield { at, text: tidy(html.slice(from, Math.min(end < 0 ? html.length : end, from + 300))) }
  }
}

/** Two pages write one name with other spaces, signs and widths. */
export const nativeKey = nameKey

const KANJI = '月火水木金土日'
export const weekdayFrom = (sign: string | undefined): Weekday | null => {
  const at = sign ? KANJI.indexOf(sign) : -1
  return at < 0 ? null : ((at + 1) as Weekday)
}

/**
 * The day a page means by "1/4 (Mon)": pages print no year, so it is the one nearest to today. When the weekday beside it
 * does not fit, one of the two is a slip, and neither is believed.
 */
export function nearDay(month: string | number, day: string | number, today: Day, weekday?: string): Day | null {
  const year = Number(today.slice(0, 4))
  const near = [year - 1, year, year + 1]
    .flatMap((one) => makeDay(one, Number(month), Number(day)) ?? [])
    .sort((a, b) => Math.abs(daysBetween(today, a)) - Math.abs(daysBetween(today, b)))[0]
  if (!near || (weekday !== undefined && weekdayFrom(weekday) !== weekdayOf(near))) return null
  // Half a year back is no issue that is still in the shops, and no page looks so far ahead.
  return near >= addDays(today, -100) && near <= addDays(today, 130) ? near : null
}
