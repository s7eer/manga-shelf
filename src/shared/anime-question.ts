/** An open work as the question where its anime stopped needs it, and the list of its chapters. Pure. */
import type { NamedChapter } from './anime-places'
import type { AnimeWork } from './anime-stop'
import { orderOf } from './chapter-order'
import { kindOf } from './kinds'
import type { SourceMangaDetails } from './sources'
import type { Series } from './types'
import { lookupTitle } from './web-series'

/**
 * What is open. A page of the library gives its `series`: then an end stands at the key of a chapter. A page or a reader of a site
 * gives `site` as well: then it stands at an address, and the list of the site counts. While that is null the library's does.
 */
export interface OpenWork { series?: Series | null; site?: SourceMangaDetails | null }

/** Its chapters in the order they are read. */
export const chaptersIn = ({ series, site }: OpenWork): NamedChapter[] => (site
  ? orderOf(site.chapters).map(({ chapter }) => ({ id: chapter.url, number: chapter.number, words: chapter.title }))
  : (series?.chapters ?? []).map(({ key, file, number, label }) => ({ id: site === null ? file : key, number: Number.isFinite(number) ? number : null, words: label })))

/** What it is called there: "S2" in it says that this season is counted alone. */
export const titleOf = ({ series, site }: OpenWork): string => site?.title ?? series?.web?.title ?? series?.title ?? ''

const real = (names: readonly (string | null | undefined)[]): string[] => [...new Set(names.filter((name): name is string => !!name))]

/** Null for a novel, and while nothing is open. */
export function questionFor({ series, site }: OpenWork): AnimeWork | null {
  if ((!series && !site) || site?.kind === 'novel' || (series && kindOf(series) === 'novel')) return null
  const entry = series?.anilist
  return {
    title: lookupTitle(series ?? { title: site!.title, web: { url: site!.url } as Series['web'] }),
    names: real([series?.title, site?.title, series?.web?.title, ...(site?.names ?? []), ...(series?.aliases ?? [])]),
    // One that nobody has called anything counts as a manga elsewhere. Here that would be a word on it.
    kind: series?.workKind?.kind ?? site?.kind ?? null,
    last: chaptersIn({ series, site }).reduce((last, { number }) => (number !== null && Number.isInteger(number) ? Math.max(last, number) : last), 0),
    entry: entry ? { id: entry.id, title: entry.title, romaji: entry.romaji, native: entry.native, names: real([entry.english, ...entry.synonyms]), country: entry.more?.country ?? null, year: entry.startYear } : null
  }
}
