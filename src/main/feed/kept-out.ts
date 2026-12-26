/**
 * What never stands on the page of all sites: works made to arouse, and cheap ones that live from it. A search still finds
 * them, and one that somebody follows or reads stays. The words of its site count, and what is known of the work itself;
 * violence, dark subjects and an age mark alone never do.
 */
import { isExplicitGenre } from '../content-filter'
import type { KnownWork, Rating } from './known-works'

/** What one site says of the work in its list. */
export interface SiteWord {
  genres?: string[]
  /** The site marks it as only for adults. */
  adult?: true
  /** How the site rates it: safe, suggestive, erotica or pornographic. */
  rating?: string
}

export interface OutFacts {
  /** From the table. */
  work?: KnownWork | null
  /** Other works share the name it was found by, and one of them is harmless. */
  doubtful?: boolean
  sites: readonly SiteWord[]
  /** AniList, asked by the work's number. */
  aniList?: { adult: boolean; ecchi: boolean; readers: number } | null
  /** MangaUpdates calls it Hentai, Smut or Adult. */
  updatesAdult?: boolean
  /** Its title is on the list of blocked ones. */
  blocked?: boolean
  /** How many sites have it among their most read. */
  mostRead: number
}

/** `unasked`: AniList has the last word about it, and has not answered yet. */
export type OutReason = 'explicit' | 'erotic' | 'adult' | 'ecchi' | 'harem' | 'unasked'

const ADULT = /^(?:adult|(?:لل)?بالغين|بالغ|للكبار)$/i
const ECCHI = /^(?:ecchi|ecchi comedy|[إاأ]ي?تش[يى])$/i
const HAREM = /^(?:harem|loli|shota|incest)$/i
/** A mark that only works people praise reach: Berserk, Vagabond, Goblin Slayer. */
const PRAISED = 8.5
/** With so many readers on AniList a work is known for more than that. */
const MANY_READERS = 40_000

/** Only suggestive, not praised, and on no two lists of the most read: what AniList says of such a work decides. */
export const isDoubtful = ({ work = null, mostRead }: Pick<OutFacts, 'work' | 'mostRead'>): boolean =>
  work?.rating === 'suggestive' && work.aniList !== null && work.mark < PRAISED && mostRead < 2

export function keptOut({ work = null, doubtful = false, sites, aniList = null, updatesAdult = false, blocked = false, mostRead }: OutFacts): OutReason | null {
  const words = sites.flatMap((site) => site.genres ?? []).map((word) => word.trim())
  const says = (word: RegExp): boolean => words.some((one) => word.test(one))
  // A name that a harmless work has too proves nothing against one whose site names its genres.
  const known = work && !(doubtful && words.length) ? work : null
  const rating = known?.rating ?? (sites.find((site) => site.rating)?.rating as Rating | undefined)
  // Dark, violent and great, whatever a site calls it.
  if (rating === 'erotica' && known && known.mark >= PRAISED && known.gore && !known.love) return null
  if (blocked || words.some(isExplicitGenre)) return 'explicit'
  if (rating === 'pornographic' || rating === 'erotica') return 'erotic'
  if (aniList?.adult || updatesAdult) return 'adult'
  // What is known to be safe is not lewd because a site is for adults: Goodnight Punpun.
  if (rating !== 'safe' && (says(ADULT) || sites.some((site) => site.adult))) return 'adult'
  // From here on it is only suggestive. What two sites have among their most read, everybody knows.
  if (mostRead >= 2) return null
  // One word of a site does not count against what very many read, when AniList does not say it: Dandadan.
  if (says(ECCHI) && !(aniList && !aniList.ecchi && aniList.readers >= MANY_READERS)) return 'ecchi'
  if (rating === 'suggestive' && (known ? known.harem && known.mark < PRAISED : sites.some((site) => site.rating && site.genres?.some((word) => HAREM.test(word))))) return 'harem'
  if (aniList?.ecchi && aniList.readers < MANY_READERS) return 'ecchi'
  return null
}
