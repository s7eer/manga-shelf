/**
 * Chapters that were found on the sites a work is read on: which of them its reminder has not told yet, and in what words.
 * Two sites bring the same chapter one after the other. It is told where it is first, once. Pure.
 */
import { plainName, readChapterName, type ChapterName } from '../chapter-name'

/** A chapter that was found on a site. */
export interface Arrival {
  url: string
  title: string
  seenAt: number
  /** The page of the work it was found on, and the name of that site. */
  page: string
  site: string
}

/** The number of the chapter that was told last, and the page it was found on: another site has it later, and that is nothing new. */
export interface Heard { page: string; number: number; season?: number }

/** Which chapter a site means by this: "الفصل 12", "S2 Ep. 5", and "852 The 2 of Us", where the number stands first. */
function chapterIn(title: string): Pick<ChapterName, 'number' | 'season' | 'special' | 'piece'> {
  const name = readChapterName(title)
  const leading = name.said || name.special ? null : /^#? ?(\d{1,4}(?:\.\d{1,3})?)(?=[\s:.\-–—]|$)/.exec(plainName(title))
  return leading ? { number: Number(leading[1]), season: name.season, special: false, piece: null } : name
}

/** "Chapter 852", and never what a site calls it: whoever is at chapter 12 would read there how it goes on. */
export function chapterWords(title: string): string {
  const { number, season, special, piece } = chapterIn(title)
  if (special) return 'An extra chapter'
  if (number === null) return 'A new chapter'
  const chapter = `${number}${piece ? `${piece.length > 1 ? ' ' : ''}${piece}` : ''}`
  return season === null ? `Chapter ${chapter}` : `Season ${season} chapter ${chapter}`
}

const heardOf = ({ page, title }: Arrival): Heard | null => {
  const { number, season, special } = chapterIn(title)
  return number === null || special ? null : { page, number, ...(season === null ? {} : { season }) }
}
/** Seasons are counted on some sites and not on others: then the numbers say nothing about each other. */
const isAsFar = (one: Heard, other: Heard): boolean => one.season === other.season && one.number >= other.number

export interface NewArrivals {
  /** Null when all of them were told already, from another site. */
  text: string | null
  /** The first one: the chapter to open. */
  first: Arrival | null
  heard: Heard | undefined
}

/**
 * `found`: what was found since the last time. `before`: the chapter that was told then. `pages`: where the work is read now, the
 * one it is mostly read on first. A page it was read on once has no say in what is new here.
 */
export function newArrivals(found: readonly Arrival[], before: Heard | undefined, pages: readonly string[]): NewArrivals {
  const turn = (page: string): number => { const at = pages.indexOf(page); return at < 0 ? pages.length : at }
  const told: Heard[] = before && pages.includes(before.page) ? [before] : []
  const fresh = [...found].sort((a, b) => turn(a.page) - turn(b.page) || a.seenAt - b.seenAt).filter((arrival) => {
    const chapter = heardOf(arrival)
    // Among those of one page the site itself knows what is new.
    if (chapter && told.some((one) => one.page !== arrival.page && isAsFar(one, chapter))) return false
    if (chapter) told.push(chapter)
    return true
  })
  if (!fresh.length) return { text: null, first: null, heard: before }
  const [first] = fresh
  const sites = new Set(fresh.map(({ site }) => site))
  return {
    text: `${chapterWords(first.title)}${fresh.length > 1 ? ` and ${fresh.length - 1} more are` : ' is'} here, on ${sites.size > 1 ? 'your sites' : first.site}`, first,
    heard: fresh.map(heardOf).filter((one) => !!one).reduce<Heard | undefined>((top, one) => (top && isAsFar(top, one) ? top : one), undefined) ?? before
  }
}

/** Read back from disk. */
export function readHeard(raw: unknown): Heard | null {
  const { page, number, season } = (typeof raw === 'object' && raw ? raw : {}) as Record<string, unknown>
  if (typeof page !== 'string' || page.length > 2000 || typeof number !== 'number' || !Number.isFinite(number)) return null
  return { page, number, ...(typeof season === 'number' && Number.isFinite(season) ? { season } : {}) }
}
