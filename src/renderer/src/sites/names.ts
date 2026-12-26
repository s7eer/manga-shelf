import type { SourceInfo } from '../../../shared/sources'

export const LANGUAGE_NAME: Record<SourceInfo['language'], string> = { ar: 'Arabic', en: 'English', multi: 'Many languages' }

export const shortName = (name: string): string => name.split(' — ')[0].trim()

/** Sites named before "and 3 more". */
const NAMED = 2
export function silentNames(silent: readonly SourceInfo[]): string {
  const names = silent.map((source) => shortName(source.name))
  return new Intl.ListFormat('en-GB').format(names.length > NAMED + 1 ? [...names.slice(0, NAMED), `${names.length - NAMED} more`] : names)
}
