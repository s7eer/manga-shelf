/**
 * What the sites say of one work on its pages there, as far as a search shows it. They are asked gently: only for the work that
 * stands large, a few at a time, and what they said is kept for the visit. No React.
 */
import { stripHtml } from '../../../shared/anilist'
import type { LookupResult } from '../../../shared/online'
import type { SourceId, SourceMangaDetails } from '../../../shared/sources'
import { stockOf, type Stock } from '../sites/chapters-there'
import { makersOf } from '../sites/work-about'

export interface PageThere {
  /** `refused`: the work is explicit. */
  state: 'asking' | 'here' | 'silent' | 'refused'
  stock: Stock | null
  /** What its chapters are read in, on a site with many languages. */
  language: string | null
  /** What it is about, in the words of the site. */
  story: string | null
  /** Who made it. */
  by: string | null
}
export interface WantedPage { sourceId: SourceId; url: string }

const AT_ONCE = 3
/** After this long a site is asked anew when the work is searched for again. */
const GOOD_FOR_MS = 15 * 60_000
const MOST = 100
const ASKING: PageThere = { state: 'asking', stock: null, language: null, story: null, by: null }

function readFrom(work: SourceMangaDetails): PageThere {
  return {
    state: 'here', stock: stockOf(work.chapters, work.kind === 'novel'), language: work.language ?? work.chapters.find((chapter) => chapter.language)?.language ?? null,
    story: (work.description && stripHtml(work.description)) || null, by: makersOf(work.author, work.artist)
  }
}

export class PagesThere {
  private pages: ReadonlyMap<string, PageThere> = new Map()
  private readonly at = new Map<string, number>()
  private readonly underway = new Set<string>()
  private due: WantedPage[] = []
  private readonly listeners = new Set<() => void>()

  constructor(private readonly read: (sourceId: SourceId, url: string) => Promise<LookupResult<SourceMangaDetails>>) {}

  get = (): ReadonlyMap<string, PageThere> => this.pages
  listen = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }

  /** These and no others, in this order. */
  want(wanted: readonly WantedPage[], now = Date.now()): void {
    this.due = wanted.filter(({ url }) => !this.underway.has(url) && !(now - (this.at.get(url) ?? -Infinity) < GOOD_FOR_MS))
    this.next()
  }
  /** Nobody looks at it any more. */
  rest(): void { this.due = [] }
  /** The silent ones are due again. */
  forgetSilent(): void {
    for (const [url, { state }] of this.pages) if (state === 'silent') this.at.delete(url)
  }

  private next(): void {
    while (this.underway.size < AT_ONCE && this.due.length) {
      const { sourceId, url } = this.due.shift()!, before = this.pages.get(url)
      this.underway.add(url)
      if (before?.state !== 'here') this.note(url, ASKING)
      void this.read(sourceId, url).catch(() => null).then((answer) => {
        this.underway.delete(url)
        this.at.set(url, Date.now())
        if (answer?.ok) this.note(url, readFrom(answer.value))
        else if (answer?.error === 'explicit') this.note(url, { ...ASKING, state: 'refused' })
        // What it said before is worth more than its silence now.
        else if (before?.state !== 'here') this.note(url, { ...ASKING, state: 'silent' })
        this.next()
      })
    }
  }
  private note(url: string, page: PageThere): void {
    const pages = new Map(this.pages)
    pages.delete(url)
    this.pages = new Map([...pages, [url, page] as const].slice(-MOST))
    for (const listener of this.listeners) listener()
  }
}
