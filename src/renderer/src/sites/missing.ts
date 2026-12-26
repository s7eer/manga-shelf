import { useMemo } from 'react'
import type { SourceId } from '../../../shared/sources'
import { missingSites, type MissingSite } from '../../../shared/missing-sites'
import { useLibrary } from '../state/library'
import { useNav } from '../state/nav'
import { useSourceList } from '../state/sources'

/** The first button under a chapter that does not open. Where its site is not here trying again cannot help, and adding it does. */
export function useSecondTry<T extends unknown[]>(id: SourceId | undefined, retry: (...of: T) => void): { label: string; run(...of: T): void } {
  const { sources, loading } = useSourceList(), { navigate } = useNav()
  const isMissing = !!id && !loading && !sources.some((site) => site.id === id)
  return useMemo(() => (isMissing ? { label: 'Add the site', run: () => navigate({ name: 'sources', sourceId: id }) } : { label: 'Try again', run: retry }), [isMissing, id, navigate, retry])
}

/** Sites that works of the library come from and that are not here: these works came along from an earlier version, or from another computer. */
export function useMissingSites(): readonly MissingSite[] {
  const { library: { series, followed } } = useLibrary(), { sources, loading } = useSourceList()
  return useMemo(() => (loading && !sources.length ? [] : missingSites({ series, followed }, (id) => sources.some((site) => site.id === id))), [series, followed, sources, loading])
}
