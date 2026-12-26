/** Names as they are compared on the page of all sites: which ones a work goes by, and what a site adds to them. */
import type { SourceMangaSummary } from '../../shared/sources'
import { nameKey } from '../../shared/title-key'
import { nameFromUrl } from '../../shared/web-series'

/** What a site writes around a name: a direction for the letters, an edition in brackets, the season, "Remake", "Raw". */
const MARKS = /[\u200e\u200f\u2066-\u2069]/g
const BRACKETS = /[([{][^)\]}]*[)\]}]/g
const ADDED = /\b(?:raw|manhwa|manga|manhua|webtoon|remake|season\s*\d+|s\d{1,2}|part\s*\d+|vol(?:ume)?\.?\s*\d+|digital colou?red|colou?red|full colou?r|official|uncensored)\b/gi

/** The name without that: "Black Haze" for "Black haze [Remake]", and once where a site writes it twice ("One Punch Man, onepunchman"). */
export function plainName(title: string): string {
  const name = title.replace(MARKS, '').replace(BRACKETS, ' ').replace(ADDED, ' ').replace(/\s*[–-]\s*$/, ' ').replace(/\s+/g, ' ').trim()
  const [first, ...rest] = name.split(/\s*[,/|]\s*/)
  return rest.length && rest.every((part) => nameKey(part) === nameKey(first)) ? first : name
}

/** Beside the work itself a site can have it in colour, or in a language that is not its own. */
const EDITION = /\bcolou?r(?:ed|s)?\b|ملون|[([]\s*(?:english|arabic|japanese|korean|raw|انجليزي|إنجليزي)\s*[)\]]/i
export const isEdition = (title: string): boolean => EDITION.test(title)

/** Something of a fan, or a part, beside the work itself: the names its site prints for it are those of the work. */
const BESIDE = /\b(?:doujin(?:shi)?|fan(?:[- ]?(?:made|book))|anthology|guide ?book|(?:art|data) ?book)\b/i
export const isBeside = (title: string): boolean => BESIDE.test(title)

/** What else its site calls a work, with the name in its address: "رفع المستوى منفرداً" is at /series/solo-leveling/. */
export function otherNames(item: Pick<SourceMangaSummary, 'title' | 'names' | 'url'>): string[] {
  if (isBeside(item.title)) return []
  const inAddress = nameFromUrl(item.url)
  return [...(item.names ?? []), ...(inAddress ? [inAddress] : [])]
}
