import type { Series } from '../../../shared/types'

const PAGES: Record<string, string> = { sources: 'Sites', 'source-manga': 'Sites', calendar: 'Calendar', settings: 'Settings' }

/** Where Back leads from a reader, by the route behind it (nav.tsx). A file from the Explorer opens over any page, also over that of another work. */
export function backLabelOf(before: { name: string; seriesId?: string; url?: string } | undefined, series: readonly Pick<Series, 'id' | 'title' | 'web'>[]): string {
  const work = before && series.find(({ id, web }) => (before.name === 'shelf' && id === before.seriesId) || (before.name === 'source-manga' && web?.url === before.url))
  return work?.title ?? PAGES[before?.name ?? ''] ?? 'Library'
}
