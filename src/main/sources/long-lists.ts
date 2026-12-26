/**
 * The chapters of a work that its site gives a page at a time. All of it is asked for once and kept (KeptLists). After that
 * the newest rows are enough, because what is new stands there, and once a day the whole of it is read again behind the
 * answer: old chapters are taken down or put up anew now and then.
 */
import { releaseTime } from '../../shared/release-time'
import type { SourceChapter } from '../../shared/sources'
import { LookupError } from '../lookup'
import type { KeptList, KeptLists } from './base'

export interface ListPage {
  rows: SourceChapter[]
  /** The last page it links to. There can be more behind it. */
  last?: number
  /** So many pages there are, on a site that says so. */
  pages?: number
  /** Chapters stand on it in several languages, or once for each team: which of them count is only known when all are here. */
  isMixed?: boolean
  /** The site has no such page. */
  isGone?: boolean
}

/** Far more than the longest work has: a site that miscounts must not keep the app asking. */
const MOST_PAGES = 300
const AT_ONCE = 3
const WHOLE_LIST_MS = 24 * 60 * 60_000

const keyOf = ({ url }: SourceChapter): string => url.replace(/\/$/, '')

/** Rows that stand on several pages, each chapter once. A "Start reading" button comes first; the chapter's own row knows more, and stands where it belongs. */
export class Rows {
  private readonly rows = new Map<string, SourceChapter>()

  /** Answers with how many were new. */
  add(list: readonly SourceChapter[]): number {
    const before = this.rows.size
    for (const chapter of list) {
      const old = this.rows.get(keyOf(chapter))
      if (old && (old.dateText || !chapter.dateText)) continue
      this.rows.delete(keyOf(chapter))
      this.rows.set(keyOf(chapter), chapter)
    }
    return this.rows.size - before
  }

  get chapters(): SourceChapter[] {
    return [...this.rows.values()]
  }
}

/** Does it begin with the newest? Only then its first page says what is new. */
function beginsNew(chapters: readonly SourceChapter[], now: number): boolean {
  const ends = (values: (number | null)[]): number => { const known = values.filter((value) => value !== null); return known.length ? known[0] - known.at(-1)! : 0 }
  const days = ends(chapters.map(({ dateText }) => releaseTime(dateText, now)))
  return Math.abs(days) > WHOLE_LIST_MS ? days > 0 : ends(chapters.map(({ number }) => number)) > 0
}

/** The newest rows joined to the list from last time; null when they do not stand there as they stood, or say nothing of what is below. */
export function joinNewest(first: readonly SourceChapter[], kept: KeptList | null | undefined): SourceChapter[] | null {
  const places = new Map(kept?.chapters.map((chapter, index) => [chapter.url, index]))
  const start = first.findIndex(({ url }) => places.has(url))
  if (start < 0 || !first.slice(start).every(({ url }, index) => places.get(url) === index)) return null
  return [...first, ...kept!.chapters.slice(first.length - start)]
}

export class LongLists {
  constructor(private readonly lists: KeptLists | undefined, private readonly now: () => number) {}

  /** The whole list, the newest first. `own`: the rows on the page of the work itself. `ask`: the chapters on these pages of the list. */
  async whole(workUrl: string, own: SourceChapter[], ask: (pages: number[]) => Promise<ListPage[]>): Promise<SourceChapter[]> {
    const kept = await this.lists?.list(workUrl)
    let known = joinNewest(own, kept)
    const first = known || (own.length && !kept) ? null : (await ask([1]))[0]
    known ??= first && !first.isMixed ? joinNewest(first.rows, kept) : null
    if (!known) return this.read(workUrl, own, first, ask)
    if (this.now() - (kept!.readAt ?? 0) > WHOLE_LIST_MS) void this.read(workUrl, own, first, ask).catch(() => {})
    else if (known.length !== kept!.chapters.length) await this.keep(workUrl, known, kept!.readAt!)
    return known
  }

  private async read(workUrl: string, own: SourceChapter[], first: ListPage | null, ask: (pages: number[]) => Promise<ListPage[]>): Promise<SourceChapter[]> {
    const begin = first ?? (await ask([1]))[0]
    const rows = new Rows()
    rows.add(own)
    rows.add(begin.rows)
    let last = begin.rows.length ? begin.pages ?? begin.last ?? Infinity : 0
    for (let page = 2, step = 1; page <= Math.min(last, MOST_PAGES); page += step) {
      // Its pager names every page, or only the next one, and many a site has none: then nobody knows where the end is.
      const isBlind = begin.pages === undefined && (last === page || last === Infinity)
      // Is there a second page at all? Many a site answers every page with the same list.
      step = !isBlind ? Math.min(AT_ONCE, last - page + 1) : page === 2 ? 1 : AT_ONCE
      const answers = await ask(Array.from({ length: step }, (_, index) => page + index))
      for (const [index, { rows: found, last: next, isGone }] of answers.entries()) {
        // A page that the site itself named: without it nobody knows the whole list.
        if (isGone && page + index <= last && last < Infinity) throw new LookupError('server')
        const isFresh = rows.add(found) > 0
        if (next !== undefined) last = Math.max(next, last === Infinity ? 0 : last)
        if (!isFresh || (next !== undefined && next <= page + index)) { last = 0; break }
      }
    }
    const { chapters } = rows
    if (!begin.isMixed && chapters.length > begin.rows.length && chapters.length > own.length && beginsNew(chapters, this.now())) await this.keep(workUrl, chapters, this.now())
    return chapters
  }

  /** "2 days ago" is only true today: what is kept has the day itself. */
  private async keep(workUrl: string, chapters: SourceChapter[], readAt: number): Promise<void> {
    const now = this.now()
    const dated = chapters.map((chapter) => {
      const time = /منذ|قبل|ago|today|yesterday|اليوم|أمس/i.test(chapter.dateText ?? '') ? releaseTime(chapter.dateText, now) : null
      return time ? { ...chapter, dateText: new Date(time).toISOString() } : chapter
    })
    await this.lists?.keepList(workUrl, { chapters: dated, total: dated.length, readAt })
  }
}
