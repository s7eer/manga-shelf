/**
 * Volumes that were settled too early are looked up again. A downloader brings a series chapter by
 * chapter, and versions up to 1.9.3 kept the split that fitted the first two. Quiet: once after the
 * start, a few works, each once a week, and never where the person typed the volumes or took a change back.
 * A start without a network is no look at all: the next one asks.
 */
import { useEffect, useRef, type RefObject } from 'react'
import { splitOutgrown } from '../../../shared/auto-lookup'
import { kindOf } from '../../../shared/kinds'
import type { Library, Series } from '../../../shared/types'
import { numbersTell } from '../../../shared/volumes'
import { isShelved } from '../../../shared/web-series'
import { showNotice } from '../components/Notices'
import type { OnlinePipelineResult } from './online-pipeline'

/** The start itself, and the reader who wants to go on at once, come first. */
const AFTER_START_MS = 20_000
const AT_ONCE = 4
const AGAIN_MS = 7 * 24 * 60 * 60_000
/** Work → when it may be asked about again. */
const KEY = 'manga-shelf:volume-checks'

function readChecks(): Record<string, number> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return raw && typeof raw === 'object' ? Object.fromEntries(Object.entries(raw).filter((entry): entry is [string, number] => typeof entry[1] === 'number')) : {}
  } catch {
    return {}
  }
}

function askAgain(seriesId: string, at: number): void {
  try { localStorage.setItem(KEY, JSON.stringify({ ...readChecks(), [seriesId]: at })) } catch { /* it is asked again next time */ }
}

/** Nobody answers at the moment, and nobody will for the next work. */
const NO_ANSWER: ReadonlySet<OnlinePipelineResult['reviewCode']> = new Set(['offline', 'timeout', 'rate-limited'])
/** Was a work really looked up, so that it can rest for a week? */
export const wasAnswered = ({ volumeMap, reviewCode }: Pick<OnlinePipelineResult, 'volumeMap' | 'reviewCode'>): boolean => volumeMap !== null || !NO_ANSWER.has(reviewCode)

/** What is known of its volumes ends before its chapters do, or it is a manga and nothing is known at all. */
export const volumesUnsettled = (series: Series): boolean =>
  isShelved(series) && numbersTell(series)
  && (splitOutgrown(series) || (!series.volumeMap?.length && !series.volumeMapSource && kindOf(series) === 'manga'))

export function useVolumeChecks(ready: boolean, library: RefObject<Library>, look: (seriesId: string) => Promise<OnlinePipelineResult>): void {
  const latestLook = useRef(look)
  latestLook.current = look
  useEffect(() => {
    if (!ready || !window.mangaShelf) return
    const started = Date.now()
    let gone = false
    const run = async (): Promise<void> => {
      const settings = await window.mangaShelf.getSettings().catch(() => null)
      if (settings?.autoLookupOnline === false) return
      const checks = readChecks()
      // A work that was added just now has been looked up already.
      const due = library.current.series.filter((series) => series.addedAt < started && !(checks[series.id] > Date.now()) && volumesUnsettled(series)).slice(0, AT_ONCE)
      const settled: { title: string; takeBack(): void }[] = []
      for (const { id, title } of due) {
        if (gone || !library.current.series.some((series) => series.id === id)) continue
        const result = await latestLook.current(id)
        if (!wasAnswered(result)) break
        askAgain(id, Date.now() + AGAIN_MS)
        const { volumeMap, undo } = result
        if (volumeMap) settled.push({ title, takeBack: () => { undo?.(); askAgain(id, Number.MAX_SAFE_INTEGER) } })
      }
      if (gone || !settled.length) return
      const names = new Intl.ListFormat('en').format(settled.map(({ title }) => title))
      showNotice(`The chapters of ${names} now stand in their real volumes.`, [{ label: 'Undo', run: () => settled.forEach(({ takeBack }) => takeBack()) }])
    }
    const timer = window.setTimeout(() => void run(), AFTER_START_MS)
    return () => { gone = true; window.clearTimeout(timer) }
  }, [ready, library])
}
