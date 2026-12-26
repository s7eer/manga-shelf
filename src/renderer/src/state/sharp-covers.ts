import { useEffect, useSyncExternalStore } from 'react'
import { lookupTitle } from '../../../shared/web-series'
import type { Series } from '../../../shared/types'
import { hasBackend, useLibrary, type LibraryActions } from './library'
import { folderNameOf } from './online-pipeline'

/**
 * Covers arrive small, so a shelf stands within seconds. This then swaps each one for
 * the largest copy there is, a few at a time, nearest to the chosen volume first.
 * Covers the reader chose, and ones that are already large, are left alone.
 */

const BATCH = 6
/** Cover files looked at in this session, so nothing is asked for twice. */
const seen = new Set<string>()
const running = new Set<string>()

type Progress = { done: number; total: number }
/** How far each series is; shared, because the work may have been started by a lookup. */
const progress = new Map<string, Progress>()
const listeners = new Set<() => void>()
function report(seriesId: string, now: Progress | null): void {
  if (now) progress.set(seriesId, now)
  else if (!progress.delete(seriesId)) return
  for (const listener of listeners) listener()
}
function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export async function sharpenCovers(
  seriesId: string, getSeries: (id: string) => Series | undefined, apply: LibraryActions['applyOnlineInfo'],
  near = 1
): Promise<void> {
  if (!hasBackend() || running.has(seriesId)) return
  const start = getSeries(seriesId)
  const todo = Object.entries(start?.customCovers ?? {}).filter(([, file]) => !seen.has(file)).map(([volume]) => Number(volume))
    .sort((a, b) => Math.abs(a - near) - Math.abs(b - near))
  if (!todo.length) return
  running.add(seriesId)
  try {
    for (let done = 0; done < todo.length; done += BATCH) {
      const series = getSeries(seriesId)
      if (!series) return
      const files = Object.fromEntries(todo.slice(done, done + BATCH).flatMap((volume) => {
        const file = series.customCovers?.[String(volume)]
        return file ? [[String(volume), file]] : []
      }))
      const result = await window.mangaShelf.sharpenCovers({
        seriesId, title: lookupTitle(series), folderName: series.downloadSource?.name ?? folderNameOf(series.rootPath),
        ...(series.aliases?.length ? { aliases: series.aliases } : {}),
        ...(series.anilist?.id ? { anilistId: series.anilist.id } : {}),
        volumes: Object.keys(files).map(Number), files
      }).catch(() => null)
      // Offline or asked to slow down: the rest waits for another visit.
      if (!result?.ok) return
      for (const file of [...Object.values(files), ...Object.values(result.value.covers)]) seen.add(file)
      // A cover changed by hand in the meantime wins.
      const now = getSeries(seriesId)?.customCovers ?? {}
      const covers = Object.fromEntries(Object.entries(result.value.covers).filter(([volume]) => now[volume] === files[volume]))
      if (Object.keys(covers).length) apply(seriesId, { covers })
      if (result.value.small) report(seriesId, { done: Math.min(done + BATCH, todo.length), total: todo.length })
    }
  } finally {
    running.delete(seriesId)
    report(seriesId, null)
  }
}

/** On a series page: sharpen its covers, and say how far that is. */
export function useSharpCovers(series: Series, near: number): Progress | null {
  const { applyOnlineInfo, seriesById } = useLibrary()
  const now = useSyncExternalStore(subscribe, () => progress.get(series.id) ?? null)
  const count = Object.keys(series.customCovers ?? {}).length
  useEffect(() => {
    void (async () => {
      // Opening a page is not asking for something: with "Look up new series online" off nobody is asked.
      if (hasBackend() && (await window.mangaShelf.getSettings().catch(() => null))?.autoLookupOnline === false) return
      await sharpenCovers(series.id, seriesById, applyOnlineInfo, near)
    })()
    // Again when the lookup has brought covers; not on every volume that is chosen.
  }, [series.id, count > 0]) // eslint-disable-line react-hooks/exhaustive-deps
  return now
}
