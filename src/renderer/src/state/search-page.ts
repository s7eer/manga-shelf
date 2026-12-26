/**
 * One search over every site, apart from how it is drawn: what was found, the order it stands in, and who is still being asked.
 * It goes on while a work is looked at, so coming back shows all that was found meanwhile. No React.
 */
import type { SourceId, SourceInfo } from '../../../shared/sources'
import { arrange, chooseWork, NO_ORDER, type FoundOrder } from '../sites/found-order'
import { mergeResults, type FoundWork, type SiteAnswers } from './all-sites-merge'
import { askEverywhere, type Asked, type AskSite } from './ask-sites'

/** From the first work that fits on, a better one may come for this long. */
const CLEAR_MS = 700
/** Without news for so long, most of what there is has come. */
const STILL_MS = 1500

export interface Search {
  /** Which search this is, also when the same words are typed again. */
  turn: number
  query: string
  /** The sites that are asked. */
  sites: readonly SourceInfo[]
  asked: Asked
  results: FoundWork[]
  order: FoundOrder
}

export class SearchPage {
  private now: Search | null = null
  private turn = 0
  private readonly listeners = new Set<() => void>()
  /** Pages that turned out to be explicit. */
  private readonly refused = new Set<string>()
  private stop = (): void => {}
  private clear = false
  /** When the first work that fits came. */
  private fits = 0
  private clearing: ReturnType<typeof setTimeout> | undefined
  private calming: ReturnType<typeof setTimeout> | undefined

  constructor(private readonly ask: AskSite) {}

  get = (): Search | null => this.now
  listen = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }

  /** Nothing typed = the page is closed. */
  search(sites: readonly SourceInfo[], typed: string): void {
    this.rest()
    const query = typed.trim()
    this.forget()
    this.now = null
    this.turn++
    if (query) this.start(sites, query)
    else this.tell()
  }

  /** Asks the sites that did not answer once more. What is here stays as it is. */
  again(): void {
    const before = this.now
    if (!before || before.asked.open.length) return
    this.rest()
    if (!before.results.length) this.forget()
    this.start(before.sites, before.query, before.asked)
  }

  /** Another work stands large. */
  choose(key: string): void { this.order((order) => chooseWork(order, key)) }
  /** Somebody points at something: from now on it stays where it is. */
  hold(): void { if (this.now?.order.best && !this.now.order.still) this.order((order) => ({ ...order, still: true })) }
  /** The page of a work is explicit: it is gone from this search as well. */
  refuse(url: string): void {
    if (this.refused.has(url)) return
    this.refused.add(url)
    if (this.now) this.hear(this.now.sites, this.now.query, this.now.asked)
  }

  private start(sites: readonly SourceInfo[], query: string, before?: Asked): void {
    this.stop = askEverywhere(sites, query, this.ask, (asked) => this.hear(sites, query, asked), before)
  }
  private rest(): void { this.stop(); clearTimeout(this.clearing); clearTimeout(this.calming) }
  private forget(): void {
    this.clear = false; this.fits = 0
    if (this.now) this.now = { ...this.now, order: NO_ORDER }
  }

  private hear(sites: readonly SourceInfo[], query: string, asked: Asked): void {
    const results = mergeResults(asked.queries, Object.keys(asked.answers) as SourceId[], this.fine(asked.answers)), [first] = results
    const done = !asked.open.length
    if (first?.rank > 0) this.fits ||= Date.now()
    // The very name on two sites is meant for sure.
    if (done || (first?.rank === 3 && first.places.length > 1)) this.clear = true
    const before = this.now?.order ?? NO_ORDER
    this.now = { turn: this.turn, sites, query, asked, results, order: arrange(before, results, { clear: this.clear, still: done || before.still }) }
    this.tell()
    clearTimeout(this.clearing); clearTimeout(this.calming)
    if (done) return
    if (this.fits && !this.clear) this.clearing = setTimeout(() => { this.clear = true; this.order((order) => arrange(order, this.now!.results, { clear: true, still: order.still })) }, Math.max(0, this.fits + CLEAR_MS - Date.now()))
    if (this.fits || asked.open.length * 2 < sites.length) this.calming = setTimeout(() => this.order((order) => arrange(order, this.now!.results, { clear: this.clear, still: true })), STILL_MS)
  }
  private fine(answers: SiteAnswers): SiteAnswers {
    if (!this.refused.size) return answers
    return Object.fromEntries(Object.entries(answers).map(([id, answer]) => [id, answer && 'items' in answer ? { items: answer.items.filter(({ url }) => !this.refused.has(url)) } : answer]))
  }

  private order(change: (order: FoundOrder) => FoundOrder): void {
    if (!this.now) return
    this.now = { ...this.now, order: change(this.now.order) }
    this.tell()
  }
  private tell(): void { for (const listener of this.listeners) listener() }
}
