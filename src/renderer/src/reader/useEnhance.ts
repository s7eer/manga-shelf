import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { canEnhance, needsEnhance, planPaged, planVertical, requestPages, type EnhancePlan } from '../../../shared/enhance'
import { stepIndexForPage, type Step } from '../../../shared/spreads'
import type { UpscalerStatus } from '../../../shared/types'
import type { PageView } from '../../../shared/work-view'
import { showNotice } from '../components/Notices'
import { getPageSize, peekPageSize } from '../pdf/renderer'
import { friendlyMessage } from '../pdf/sources'
import { hasBackend } from '../state/library'
import { isLight } from '../state/light'
import { enhanceStore, nextGeneration } from './enhance'
import { downwardBox, type Layout } from './layout'
import { pixelWidth } from './PageCanvas'
import type { ChapterInfo } from './useChapter'

export type EnhanceChip = 'enhancing' | 'enhanced' | 'native' | 'original'

interface Options {
  info: ChapterInfo | null
  /** False while the chapter shows an error: nothing to enhance. */
  active: boolean
  view: PageView
  steps: Step[]
  stepIndex: number
  /** Current page in vertical mode. */
  pos: number
  layoutFor: (step: Step) => Layout
  available: { width: number; height: number }
  /** Bumps when more page sizes are known. */
  sizeTick: number
}

export interface EnhanceState {
  on: boolean
  /** null while the upscaler is being checked. */
  status: UpscalerStatus | null
  chip: EnhanceChip | null
  toggle(): void
}

const REQUEST_DELAY_MS = 120
/** A working upscaler stays working for this app session: probe it once, not on every chapter. */
let knownStatus: UpscalerStatus | null = null

/**
 * The reader's "Enhance" toggle: remembered in settings, disabled with the
 * upscaler's own reason when there is no GPU, and while on it asks the main
 * process for the pages on screen plus a short look-ahead whenever the reader
 * moves, zooms or resizes. Pages shown at or below their native size are skipped.
 */
export function useEnhance({ info, active, view, steps, stepIndex, pos, layoutFor, available, sizeTick }: Options): EnhanceState {
  const { mode } = view
  const [on, setOn] = useState(false)
  const [status, setStatus] = useState<UpscalerStatus | null>(knownStatus)
  /** Bumps when this hook measured pages whose size was not known yet. */
  const [measured, setMeasured] = useState(0)
  const generation = useRef(0)
  const version = useSyncExternalStore(enhanceStore.subscribe, enhanceStore.getVersion)
  const epoch = useSyncExternalStore(enhanceStore.subscribe, enhanceStore.getEpoch)
  const url = info?.url

  useEffect(() => {
    if (!hasBackend()) {
      setStatus({ available: false, reason: 'Enhance is available in the desktop app.' })
      return
    }
    let cancelled = false
    void window.mangaShelf.getSettings()
      .then((settings) => { if (!cancelled) setOn(settings.enhanceWhileReading === true && !isLight()) })
      .catch(() => {})
    if (!knownStatus) {
      void window.mangaShelf.getUpscalerStatus()
        .then((result) => {
          if (result.available) knownStatus = result
          if (!cancelled) setStatus(result)
        })
        .catch((error) => { if (!cancelled) setStatus({ available: false, reason: friendlyMessage(error) }) })
    }
    return () => { cancelled = true }
  }, [])

  const ready = on && status?.available === true && active && !!info

  // A new chapter or the toggle going off makes all planned work stale.
  useEffect(() => {
    generation.current = nextGeneration()
    if (hasBackend()) window.mangaShelf.cancelEnhance()
  }, [url, ready])

  // Leaving the reader: stop the tool and free the decoded pages.
  useEffect(() => () => {
    if (hasBackend()) window.mangaShelf.cancelEnhance()
    enhanceStore.clear()
  }, [])

  const plan = useMemo<EnhancePlan>(() => {
    if (!info) return { visible: [], ahead: [] }
    if (mode === 'vertical') return planVertical(Math.max(1, pos), info.pageCount)
    return planPaged(steps, stepIndex, mode)
  }, [info, mode, pos, steps, stepIndex])

  // A page without a known size cannot be judged yet: measure it here instead of waiting for
  // someone else to, then judge again. Only bumps when a size really arrived, so a page that
  // cannot be read does not retry in a loop.
  useEffect(() => {
    if (!ready || !info) return
    const sourceUrl = info.url
    const unknown = [...plan.visible, ...plan.ahead].filter((page) => !peekPageSize(sourceUrl, page))
    if (!unknown.length) return
    let cancelled = false
    void Promise.allSettled(unknown.map((page) => getPageSize(sourceUrl, page))).then(() => {
      if (!cancelled && unknown.some((page) => peekPageSize(sourceUrl, page))) setMeasured((value) => value + 1)
    })
    return () => { cancelled = true }
  }, [ready, info, plan, sizeTick, measured])

  /** Is this page drawn larger than its own pixels right now? */
  const needs = useCallback((page: number): boolean => {
    if (!info) return false
    const size = peekPageSize(info.url, page)
    if (!size) return false
    let cssWidth: number | undefined
    if (mode === 'vertical') cssWidth = downwardBox(size, available, view).width
    else {
      const step = steps[stepIndexForPage(steps, page)]
      cssWidth = step ? layoutFor(step).boxes.find((box) => box.page === page)?.width : undefined
    }
    return cssWidth !== undefined && needsEnhance(size.width, pixelWidth(cssWidth))
    // sizeTick, measured: page sizes arrive over time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info, view, steps, layoutFor, available, sizeTick, measured])
  const possible = useCallback((page: number): boolean => {
    const size = info && peekPageSize(info.url, page)
    return !!size && canEnhance(size)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info, sizeTick, measured])

  useEffect(() => {
    if (!ready || !info) return
    const sourceUrl = info.url
    const timer = window.setTimeout(() => {
      const { pages, visibleCount } = requestPages(plan, (page) => needs(page) && possible(page) && enhanceStore.wants(sourceUrl, page))
      if (!pages.length) return
      enhanceStore.markPending(sourceUrl, pages)
      window.mangaShelf.requestEnhance({ generation: generation.current, sourceUrl, pages, visibleCount })
        .then((reply) => { for (const result of reply.results) enhanceStore.apply(result) })
        .catch((error) => {
          console.warn('Enhance request failed', error)
          enhanceStore.failPages(sourceUrl, pages)
        })
    }, REQUEST_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [ready, info, plan, needs, possible, epoch])

  const toggle = useCallback(() => {
    if (!hasBackend()) return
    if (status && !status.available) {
      showNotice(status.reason ?? 'Enhance needs a Vulkan graphics card.')
      return
    }
    if (!status) {
      showNotice('Still checking the upscaler. Try again in a moment.')
      return
    }
    const next = !on
    setOn(next)
    void window.mangaShelf.setEnhanceWhileReading(next).catch((error) => {
      setOn(!next)
      showNotice(friendlyMessage(error))
    })
  }, [on, status])

  const chip = useMemo<EnhanceChip | null>(() => {
    if (!ready || !info) return null
    // Still measuring: "Full detail" would be a guess.
    if (plan.visible.some((page) => !peekPageSize(info.url, page))) return null
    const visible = plan.visible.filter(needs)
    if (!visible.length) return 'native'
    const states = visible.filter(possible).map((page) => enhanceStore.get(info.url, page))
    if (states.some((entry) => !entry || entry.status === 'pending' || (entry.status === 'ready' && !entry.image))) return 'enhancing'
    return states.some((entry) => entry?.status === 'ready') ? 'enhanced' : 'original'
    // version: re-evaluate when any page's state changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, info, plan, needs, possible, version])

  return { on, status, chip, toggle }
}
