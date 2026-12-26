import type { SourceInfo } from '../../../shared/sources'

export const LANGUAGE_NAME: Record<SourceInfo['language'], string> = { ar: 'Arabic', en: 'English', multi: 'Many languages' }

/** "Hazelwood — البندق" is called "Hazelwood" where there is little room. */
export const shortName = (name: string): string => name.split(' — ')[0].trim()

/** "paper-moon.example" of any page there. */
export const hostOf = (url: string): string => (URL.canParse(url) ? new URL(url).hostname.replace(/^www\./, '') : url)

/** The name of a site; one that is not among one's own goes by its address. `url`: one of its pages. */
export const sourceName = (sources: readonly SourceInfo[], id: string, url?: string): string =>
  sources.find((source) => source.id === id)?.name ?? `${url ? hostOf(url) : id.replace(/^custom:/, '')} (not added)`

/** The same on one of its own pages, where there is little room and it need not be said. */
export const siteAt = (sources: readonly SourceInfo[], { sourceId, url }: { sourceId: string; url: string }): string => shortName(sources.find(({ id }) => id === sourceId)?.name ?? hostOf(url))

/** Sites named before "and 3 more". */
const NAMED = 2
/** "Hazelwood", "Hazelwood and Lotus", "Hazelwood, Lotus and 3 more". */
export function namesInLine(all: readonly string[]): string {
  const names = all.map(shortName)
  return new Intl.ListFormat('en-GB').format(names.length > NAMED + 1 ? [...names.slice(0, NAMED), `${names.length - NAMED} more`] : names)
}
export const silentNames = (silent: readonly SourceInfo[]): string => namesInLine(silent.map(({ name }) => name))
