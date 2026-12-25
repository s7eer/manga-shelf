/**
 * Who says a day, in the order they are believed: the page of the work itself, the page of its magazine, the shop, and
 * only then counting. `source` says who spoke. Pure.
 */
import { dayHere, startInTokyo, type Day } from './days'
import type { OwnDay } from './lists'
import { nextIssue, type Magazine, type NextIssue } from './magazines'
import { nativeKey } from './page-words'
import { PAGES } from './pages'
import { SHOP, shopPage } from './shop'
import type { CalendarWork, PagesFacts } from './work'
import { isFeedSite, isWorkSite } from './work-pages'

/** The page a day stands on. */
export interface Source { name: string; url: string }

export const magazinePage = (magazine: Magazine): Source | null => (magazine.page ? { name: `the page of ${magazine.name}`, url: PAGES[magazine.page].url } : null)

type Issue = NextIssue & { source: Source | null; fromShop?: true }

/** The next issue of a magazine by everything that was read, and where its day stands. A counted one stands nowhere. */
function namedIssue(magazine: Magazine, pages: PagesFacts, now: number, zone?: string): Issue | null {
  const read = pages.issues[magazine.id]
  const official = nextIssue(magazine, read, now, zone)
  if (official?.printed) return { ...official, source: read?.nextAt && official.day === read.next ? { name: `the page of the issue on sale of ${magazine.name}`, url: read.nextAt } : magazinePage(magazine) }
  const shop = magazine.shop ? pages.shop?.[magazine.id] : undefined
  const sold = shop?.next ?? shop?.came
  // The magazine's page has that issue on sale already: then it knows more, the number of the issue too.
  const known = read?.next ?? read?.issue
  if (!shop || !sold || (known && sold <= known)) return official && { ...official, source: null }
  const next = nextIssue(magazine, { ...(read?.rhythm ? { rhythm: read.rhythm } : {}), ...(shop.came ? { issue: shop.came } : {}), ...(shop.next ? { next: shop.next } : {}) }, now, zone)
  return next && (next.printed ? { ...next, fromShop: true, source: { name: `the magazine shop ${SHOP.name}`, url: shopPage(magazine.shop!) } } : { ...next, source: null })
}

/**
 * The same, and the issue of today where nobody names it: read for the first time on the evening it came, its page and the
 * shop speak of the one after it already. `isMissing`: the page says that the work is not in the issue on sale.
 */
export function issueOf(magazine: Magazine, pages: PagesFacts, now: number, zone?: string, isMissing = false): Issue | null {
  const named = namedIssue(magazine, pages, now, zone)
  const read = pages.issues[magazine.id]
  // A page that names the issue on sale as well as the next one knows of no other.
  if (!named?.printed || isMissing || (read?.issue && read.next)) return named
  const usual = nextIssue(magazine, { ...(read?.rhythm ? { rhythm: read.rhythm } : {}), ...(read?.issue ? { issue: read.issue, double: read.double } : {}) }, now, zone)
  const isOut = usual && !usual.orLater && usual.day < named.day && dayHere(startInTokyo(usual.day), zone) === dayHere(now, zone) && startInTokyo(usual.day) <= now
  return isOut ? { ...usual, source: null } : named
}

/** What a site says of one work. */
export interface OwnFacts extends Pick<OwnDay, 'weekday'> {
  /** The day of its next chapter, or of the one that came today. In Japan. */
  day: Day | null
  /** At this hour there. */
  hour: number
  /** The site names no day for the next chapter: it says so, or the page that prints one for every work prints none. */
  open?: true
  /** The day of the last chapter, by the page of the work, and of those before it. In Japan, the newest first. */
  came?: Day
  days?: Day[]
  source: Source | null
}

/** The page of the work first, then the list it stands on with all others. */
export function ownFactsOf(work: Pick<CalendarWork, 'id' | 'native'>, magazine: Magazine, pages: PagesFacts, now: number, zone?: string): OwnFacts | null {
  const listed = work.native ? pages.own[magazine.id]?.[nativeKey(work.native)] : undefined
  const page = pages.works?.[work.id]
  if (!listed && !page) return null
  const today = dayHere(now, zone)
  const open = (one: Pick<OwnDay, 'came' | 'next' | 'hour'> | undefined): Day | null => [one?.came, one?.next].find((day) => day && dayHere(startInTokyo(day, one?.hour), zone) >= today) ?? null
  const day = open(page)
  // The two sites with a feed print a day for every work that goes on. Magazine Pocket prints none for works of its paper magazines, only their weekday.
  const isFeed = isWorkSite(magazine.id) && isFeedSite(magazine.id)
  if (page && (day || (isFeed && !page.next))) {
    const source = { name: isFeed ? 'the page of its newest chapter' : `its page on ${magazine.name}`, url: page.url }
    return { day, hour: page.hour ?? 0, ...(day ? {} : { open: true }), ...(page.came ? { came: page.came } : {}), source }
  }
  // Or the day it printed is over, and nobody has looked since: until then the list has to do. The site's own days tell how far apart its chapters lie.
  const days = page?.days && (page.next && page.next > page.days[0] ? [page.next, ...page.days] : page.days)
  return { day: open(listed), hour: listed?.hour ?? 0, ...(listed?.weekday ? { weekday: listed.weekday } : {}), ...(listed?.open ? { open: true } : {}), ...(days ? { days } : {}), source: magazinePage(magazine) }
}
