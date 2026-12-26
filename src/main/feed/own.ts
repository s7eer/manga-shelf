/**
 * What the person follows or reads: such works are never left out, and open where they are being read. It is only compared
 * with the lists here, on this computer.
 */
import { isNovel } from '../../shared/kinds'
import type { SourceId } from '../../shared/sources'
import { workKey } from '../../shared/title-key'
import type { Library } from '../../shared/types'
import type { Work } from './works'

export interface OwnPlace { sourceId: SourceId; url: string }
export interface Own {
  has(work: Work): boolean
  /** Where it is read on a site, or followed. */
  placeOf(work: Work): OwnPlace | null
  /** The series of the library that it is. */
  seriesOf(work: Work): string | undefined
}

const plainUrl = (url: string): string => url.replace(/[?#].*$/, '').replace(/\/+$/, '')
export const isSamePage = (a: string, b: string): boolean => a === b || plainUrl(a) === plainUrl(b)

export const nobody: Own = { has: () => false, placeOf: () => null, seriesOf: () => undefined }

interface Kept { place: OwnPlace | null; series?: string; at: number }

export function ownOf({ followed, series, progress }: Pick<Library, 'followed' | 'series' | 'progress'>): Own {
  const kept = new Map<string, Kept[]>()
  const keep = (key: string, one: Kept): void => { kept.set(key, [...(kept.get(key) ?? []), one]) }
  const add = (names: readonly string[], novel: boolean, one: Kept): void => {
    if (one.place) keep(plainUrl(one.place.url), one)
    for (const key of new Set(names.map(workKey))) if (key) keep(`${novel ? 'novel ' : ''}${key}`, one)
  }
  for (const work of followed) add([work.title], work.kind === 'novel', { place: { sourceId: work.sourceId, url: work.url }, at: 0 })
  // Where something was read last goes before where it is only followed.
  for (const one of series) {
    add([one.title, ...(one.aliases ?? [])], isNovel(one), { place: one.web ? { sourceId: one.web.sourceId, url: one.web.url } : null, series: one.id, at: progress[one.id]?.updatedAt ?? 1 })
  }
  const found = (work: Work): Kept[] => work.entries
    .flatMap(({ item, title }) => [...(kept.get(plainUrl(item.url)) ?? []), ...(kept.get(`${work.novel ? 'novel ' : ''}${title}`) ?? [])])
    .sort((a, b) => b.at - a.at)
  return {
    has: (work) => found(work).length > 0,
    placeOf: (work) => found(work).find((one) => one.place)?.place ?? null,
    seriesOf: (work) => found(work).find((one) => one.series)?.series
  }
}
