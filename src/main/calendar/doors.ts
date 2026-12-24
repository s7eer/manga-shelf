/**
 * Doors that print a next day themselves: the pages of single works, and for magazines whose own page names no next issue
 * the page of the issue on sale, then the shop. Which of them are due, asking them, and keeping what they said. service.ts
 * calls this in the middle of its round, beside MangaUpdates; how a page is read stands in shared/calendar.
 */
import { cameOf } from '../../shared/calendar/came'
import { dayInTokyo, type Day } from '../../shared/calendar/days'
import { issuePage, readIssuePage, type IssuePageRead } from '../../shared/calendar/issue-pages'
import { magazineById, type Magazine } from '../../shared/calendar/magazines'
import { SHOP, SHOP_READS, readShop, shopPage } from '../../shared/calendar/shop'
import { magazineOf, whenOf } from '../../shared/calendar/when'
import type { CalendarWork, PagesFacts, ShopFacts, WorkPageRead } from '../../shared/calendar/work'
import { CHAPTER_READS, FEED_NAMED, FEED_READS, feedOn, isFeedSite, isWorkSite, placeOf, readChapterPage, readFeed, readTitlePage, workPage, type WorkSite } from '../../shared/calendar/work-pages'
import { LookupError } from '../lookup'
import { inTurns, type Answer, type PoliteAsker } from './asker'
import { isDayDue, SHOP_TAKES } from './due'
import type { CalendarStore, Stored } from './store'

/** How a try went: it answered, it did not, it turned programs away or is gone, or nothing was recognised on it. */
export type Outcome = 'fine' | 'silent' | 'refused' | 'changed'
type Failure = { last: Exclude<Outcome, 'fine'>; url: string }
export type Asked<Read> = { last: 'fine'; read: Read } | Failure

/** These answer that a program is not wanted, or that there is nothing. */
const TURNED_AWAY = new Set([401, 403, 404, 410, 451])
export const outcomeOf = (status: number): Failure['last'] => (status === 200 ? 'changed' : TURNED_AWAY.has(status) ? 'refused' : 'silent')

const readBy = <Read>(answer: Answer, url: string, by: (text: string) => Read | null): Asked<Read> => {
  const read = answer.status === 200 ? by(answer.text) : null
  return read ? { last: 'fine', read } : { last: outcomeOf(answer.status), url }
}

/** What a round of the calendar lends to its doors. */
export interface Round {
  store: CalendarStore
  asker: PoliteAsker
  now: () => number
  /** Somebody pressed "Try again", and this place was not asked since. */
  again: (place: string) => boolean
  /** One question, counted, with the name of the place for the case that nobody answers. */
  step: <T>(place: string, ask: () => Promise<T>) => Promise<T | undefined>
  /** Several servers side by side. */
  sideBySide: <T>(due: T[], ask: (one: T) => Promise<unknown>) => Promise<void>
  /** This place was asked for these works, whatever came of it. */
  asked: (place: string, works: readonly number[]) => void
}
type Waiting = Pick<Round, 'store' | 'now' | 'again'>
const [workPlace, issuePlace, shopPlace] = [(id: number): string => `work ${id}`, (id: string): string => `issue ${id}`, (id: string): string => `shop ${id}`]

/** Keeps what one place said and how it went. What it said before stays when it is silent now. */
export async function keep<Read, Kept extends Stored<Read>>(kept: Partial<Record<string, Kept>>, id: string | number, now: () => number, ask: () => Promise<Asked<Read>>): Promise<void> {
  const put = (change: Partial<Stored<Read>>): void => { kept[id] = { ...({ at: 0, read: null, last: 'silent', ...kept[id], ...change } as Kept), triedAt: now() } }
  let said: Asked<Read>
  try {
    said = await ask()
  } catch (error) {
    // Without a connection it was not asked at all.
    if (!(error instanceof LookupError) || !['offline', 'cancelled'].includes(error.code)) put({ last: 'silent' })
    throw error
  }
  if (said.last === 'fine') { put({ at: now(), read: said.read, last: 'fine' }); return }
  put({ last: said.last })
  if (said.last === 'changed') console.error(`Nothing was recognised on ${said.url}: the page was rebuilt?`)
  throw new LookupError('server')
}

/* ---------- the pages of single works ---------- */

/**
 * The next chapter of one work, by its own page. `place`: where it stands on the site. The number of its feed is found on
 * the way and handed back, so that it is looked for once.
 */
export async function askWorkPage(asker: PoliteAsker, site: WorkSite, place: string, today: Day): Promise<Asked<WorkPageRead> & { place: string }> {
  const url = workPage(site, place)
  if (!url) return { last: 'changed', url: place, place }
  if (!isFeedSite(site)) return { ...readBy(await asker.ask(url), url, (html) => { const day = readTitlePage(site, html, today); return day && { ...day, url } }), place }

  let feed = place
  if (place.includes('/')) {
    const found = readBy(await asker.ask(url, undefined, FEED_NAMED), url, (html) => feedOn(site, html))
    if (found.last !== 'fine') return { ...found, place }
    feed = found.read
  }
  const list = workPage(site, feed)!
  const newest = readBy(await asker.ask(list, undefined, FEED_READS), list, (xml) => readFeed(site, xml))
  if (newest.last !== 'fine') return { ...newest, place: feed }
  const chapter = newest.read
  return { ...readBy(await asker.ask(chapter.url, undefined, CHAPTER_READS), chapter.url, (html) => { const day = readChapterPage(site, html, today); return day && { ...chapter, ...day } }), place: feed }
}

/** Where the page of a work is, as far as anybody knows: found before, known by heart, or named by the list of the site. */
export const placeIn = (store: CalendarStore, work: CalendarWork, site: WorkSite, facts: PagesFacts): string | null =>
  store.get().workPages[work.id]?.place ?? placeOf(work, site, facts.own[site])

/** Works whose site prints their own next day, where that is due. */
export function worksDue({ store, now, again }: Waiting, works: readonly CalendarWork[], facts: PagesFacts): { id: number; site: WorkSite; place: string }[] {
  return inTurns(works.flatMap((work) => {
    const magazine = magazineOf(work, facts)?.magazine
    if (!magazine || !isWorkSite(magazine.id)) return []
    const place = placeIn(store, work, magazine.id, facts)
    const known = store.get().workPages[work.id]
    return place && isDayDue(known, now(), { hour: known?.read?.hour, again: again(workPlace(work.id)) }) ? [{ id: work.id, site: magazine.id, place }] : []
  }), ({ site }) => site)
}

export const askWorkPages = (round: Round, works: readonly CalendarWork[], facts: PagesFacts): Promise<void> =>
  round.sideBySide(worksDue(round, works, facts), async ({ id, site, place }) => {
    const { workPages } = round.store.get()
    // It is no longer due when somebody searched for it meanwhile and was served first.
    if (isDayDue(workPages[id], round.now(), { hour: workPages[id]?.read?.hour, again: round.again(workPlace(id)) })) await round.step(magazineById(site)!.name, () => keep<WorkPageRead, (typeof workPages)[string]>(workPages, id, round.now, async () => {
      const said = await askWorkPage(round.asker, site, place, dayInTokyo(round.now()))
      if (said.place !== place) workPages[id] = { ...(workPages[id] ?? { at: 0, read: null, triedAt: round.now(), last: 'silent' }), place: said.place }
      if (said.last !== 'fine') return said
      const came = cameOf(workPages[id]?.read, said.read, round.now(), said.read.hour)
      return { last: 'fine', read: { ...said.read, ...(came ? { came } : {}) } }
    }))
    round.asked(workPlace(id), [id])
  })

/* ---------- the next issue of a magazine ---------- */

interface Needed { magazine: Magazine; works: number[] }
/** Magazines a shown work comes out in and whose own page names no next issue, with those works. */
function needed(works: readonly CalendarWork[], facts: PagesFacts, now: number): Needed[] {
  const found = new Map<string, Needed>()
  for (const work of works) {
    const magazine = magazineOf(work, facts)?.magazine
    if (!magazine || work.status !== 'RELEASING') continue
    const { sure, state, place } = whenOf(work, facts, now)
    // Printed by the magazine itself, resting, or too seldom for its magazine: nobody could say more.
    if (sure !== 'usual' && sure !== 'shop' && !(state === 'open' && place)) continue
    found.set(magazine.id, { magazine, works: [...(found.get(magazine.id)?.works ?? []), work.id] })
  }
  return [...found.values()]
}

/** The page of an issue is another one with every issue: what an old one said counts no more. */
function isIssueDue({ store, now, again }: Waiting, id: string, code: string): boolean {
  const stored = store.get().issuePages[id]
  return isDayDue(stored?.last === 'fine' && stored.read?.code !== code ? undefined : stored, now(), { again: again(issuePlace(id)) })
}

/** The publisher's own word before the shop's: the page of the issue on sale, where the front page of the house leads to one. */
export const askIssues = (round: Round, works: readonly CalendarWork[], facts: PagesFacts): Promise<void> =>
  round.sideBySide(needed(works, facts, round.now()).flatMap((one) => { const code = facts.issues[one.magazine.id]?.code; return code && isIssueDue(round, one.magazine.id, code) ? [{ ...one, code }] : [] }), async ({ magazine, works: ids, code }) => {
    const { issuePages } = round.store.get()
    const url = issuePage(code)
    if (isIssueDue(round, magazine.id, code)) await round.step(magazine.name, () => keep<IssuePageRead, Stored<IssuePageRead>>(issuePages, magazine.id, round.now, async () =>
      readBy(await round.asker.ask(url), url, (html) => readIssuePage(html, code, dayInTokyo(round.now())))))
    // Where it prints no day yet, they go on waiting for the shop.
    round.asked(issuePlace(magazine.id), issuePages[magazine.id]?.read?.next ? ids : [])
  })

const magazinesDue = ({ store, now, again }: Waiting, works: readonly CalendarWork[], facts: PagesFacts): Needed[] =>
  needed(works, facts, now()).filter(({ magazine }) => magazine.shop && isDayDue(store.get().shop[magazine.id], now(), { takes: SHOP_TAKES, again: again(shopPlace(magazine.id)) }))

export const askShop = (round: Round, works: readonly CalendarWork[], facts: PagesFacts): Promise<void> =>
  round.sideBySide(magazinesDue(round, works, facts), async ({ magazine, works: ids }) => {
    const { shop } = round.store.get()
    const url = shopPage(magazine.shop!)
    if (isDayDue(shop[magazine.id], round.now(), { takes: SHOP_TAKES, again: round.again(shopPlace(magazine.id)) })) await round.step(SHOP.name, () => keep<ShopFacts, Stored<ShopFacts>>(shop, magazine.id, round.now, async () => {
      // Only the title of the page is loaded.
      const said = readBy(await round.asker.ask(url, undefined, SHOP_READS), url, (html) => readShop(html, dayInTokyo(round.now())))
      if (said.last !== 'fine') return said
      const came = cameOf(shop[magazine.id]?.read, said.read, round.now())
      return { last: 'fine', read: { ...said.read, ...(came ? { came } : {}) } }
    }))
    round.asked(shopPlace(magazine.id), ids)
  })

/** The works that wait for the page of their own, or for the shop. */
export const idsDue = (round: Round, works: readonly CalendarWork[], facts: PagesFacts): number[] =>
  [...worksDue(round, works, facts).map(({ id }) => id), ...magazinesDue(round, works, facts).flatMap((one) => one.works)]
