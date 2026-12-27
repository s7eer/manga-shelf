import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { ENHANCE_LOOKAHEAD_PAGES, canEnhance, needsEnhance } from '../../../shared/enhance'
import { isAcross } from '../../../shared/turned-pages'
import type { UpscalerStatus } from '../../../shared/types'
import { showNotice } from '../components/Notices'
import { friendlyMessage } from '../pdf/sources'
import { hasBackend } from '../state/library'
import { pageTurns } from '../state/page-turns'
import { webImageSrc } from '../state/sources'
import { enhanceStore, nextGeneration } from './enhance'
import type { EnhanceChip } from './useEnhance'

/**
 * "Enhance" for the web reader: plain images whose sizes are only known once
 * they load, so this hook is much smaller than the PDF reader's useEnhance. It
 * remembers the setting, probes the upscaler once, and asks the main process to
 * sharpen the pages on screen (one, a spread's two, or the page being read in
 * vertical mode, plus a short look-ahead) whenever they are shown larger than
 * their own pixels. Pages at or below their native size are never sent to the GPU.
 */

interface Options {
  /** The web chapter's URL; the main process resolves its pages by it. */
  chapterUrl: string
  /** The chapter's page image URLs, in reading order. */
  images: string[] | null
  /** The pages on screen (1-based), in reading order. */
  pages: number[]
  /** A page's on-screen image element, used to measure how large it is shown. */
  imageFor(page: number): HTMLImageElement | null
  /** Changes whenever the pages are laid out at a new size (zoom, fit, mode). */
  layoutKey?: string
}

export interface WebEnhanceState {
  on: boolean
  /** null while the upscaler is being checked. */
  status: UpscalerStatus | null
  chip: EnhanceChip | null
  toggle(): void
  /** Judge the pages on screen: call when an image loads or the window resizes. */
  judge(): void
}

const REQUEST_DELAY_MS = 120
/** A working upscaler stays working for this app session: probe it once, not on every chapter. */
let knownStatus: UpscalerStatus | null = null

/** The visible pages whose images have loaded, with how wide they are shown in device pixels. The picture of a page on its side is as wide as the page is high. */
function measure(chapterUrl: string, pages: number[], imageFor: (page: number) => HTMLImageElement | null) {
  const shown: { page: number; natural: number; display: number; enlarged: boolean; possible: boolean }[] = []
  for (const page of pages) {
    const img = imageFor(page)
    if (!img || !img.complete || !img.naturalWidth) continue
    const natural = img.naturalWidth
    const { width, height } = img.getBoundingClientRect(), display = (isAcross(pageTurns.at(chapterUrl, page)) ? height : width) * (window.devicePixelRatio || 1)
    shown.push({ page, natural, display, enlarged: needsEnhance(natural, display), possible: canEnhance({ width: natural, height: img.naturalHeight }) })
  }
  return shown
}

export function useWebEnhance({ chapterUrl, images, pages: visiblePages, imageFor, layoutKey = '' }: Options): WebEnhanceState {
  const [on, setOn] = useState(false)
  const [status, setStatus] = useState<UpscalerStatus | null>(knownStatus)
  /** Native widths learned from loaded images, and a tick bumped when one arrives. */
  const sizes = useRef(new Map<number, number>())
  const [sizeTick, setSizeTick] = useState(0)
  /** Bumped after each measurement, so the chip re-reads the images on screen. */
  const [measureTick, setMeasureTick] = useState(0)
  const generation = useRef(0)
  const version = useSyncExternalStore(enhanceStore.subscribe, enhanceStore.getVersion)
  const epoch = useSyncExternalStore(enhanceStore.subscribe, enhanceStore.getEpoch)
  // The visible pages as a stable value, and the element lookup read fresh each time.
  const pagesKey = visiblePages.join(',')
  const pages = useMemo(() => (pagesKey ? pagesKey.split(',').map(Number) : []), [pagesKey])
  const lookup = useRef(imageFor)
  lookup.current = imageFor

  // The remembered setting and the upscaler's state, probed once per session.
  useEffect(() => {
    if (!hasBackend()) {
      setStatus({ available: false, reason: 'Upscaling works only in the desktop app.' })
      return
    }
    let cancelled = false
    void window.mangaShelf.getSettings()
      .then((settings) => { if (!cancelled) setOn(settings.enhanceWhileReading === true && settings.lightMode !== 'on') })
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

  const ready = on && status?.available === true && !!images

  // A new chapter or the toggle going off makes all planned work stale.
  useEffect(() => {
    generation.current = nextGeneration()
    if (hasBackend()) window.mangaShelf.cancelEnhance()
  }, [chapterUrl, ready])
  // Page widths belong to one chapter.
  useEffect(() => { sizes.current.clear() }, [chapterUrl])

  // Leaving the reader: stop the tool and free the decoded pages.
  useEffect(() => () => {
    if (hasBackend()) window.mangaShelf.cancelEnhance()
    enhanceStore.clear()
  }, [])

  /** Remember a page's native width; bump the tick only when it really changed. */
  const learnSize = useCallback((page: number, width: number): void => {
    if (width > 0 && sizes.current.get(page) !== width) {
      sizes.current.set(page, width)
      setSizeTick((value) => value + 1)
    }
  }, [])

  /** Load the next pages' images out of sight to learn their widths. */
  const probeAhead = useCallback((from: number): void => {
    if (!images) return
    for (let page = from + 1; page <= Math.min(from + ENHANCE_LOOKAHEAD_PAGES, images.length); page++) {
      if (sizes.current.has(page)) continue
      const image = new Image()
      image.decoding = 'async'
      image.alt = ''
      image.src = webImageSrc(images[page - 1])
      // A piece too long to enhance counts as wide enough: it is never asked for.
      image.onload = () => learnSize(page, canEnhance({ width: image.naturalWidth, height: image.naturalHeight }) ? image.naturalWidth : Infinity)
      image.onerror = () => undefined
    }
  }, [images, learnSize])

  /** Ask for the pages that are shown larger than their own pixels right now. */
  const requestNow = useCallback((): void => {
    if (!ready || !images) return
    const shown = measure(chapterUrl, pages, lookup.current)
    if (!shown.length) return
    const wanted: number[] = []
    let anyNeeds = false
    let widest = 0
    for (const item of shown) {
      widest = Math.max(widest, item.display)
      if (!item.enlarged || !item.possible) continue
      anyNeeds = true
      if (enhanceStore.wants(chapterUrl, item.page)) wanted.push(item.page)
    }
    const visibleCount = wanted.length
    // Look-ahead: a page narrower than the box it will fill is being enlarged.
    if (anyNeeds) {
      const last = Math.max(...pages)
      for (let page = last + 1; page <= Math.min(last + ENHANCE_LOOKAHEAD_PAGES, images.length); page++) {
        const size = sizes.current.get(page)
        if (size !== undefined && size < widest && enhanceStore.wants(chapterUrl, page)) wanted.push(page)
      }
    }
    if (!wanted.length) return
    enhanceStore.markPending(chapterUrl, wanted)
    window.mangaShelf.requestEnhance({ generation: generation.current, sourceUrl: chapterUrl, pages: wanted, visibleCount })
      .then((reply) => { for (const result of reply.results) enhanceStore.apply(result) })
      .catch((error) => {
        console.warn('Enhance request failed', error)
        enhanceStore.failPages(chapterUrl, wanted)
      })
  }, [ready, images, chapterUrl, pages])

  /** Measure the pages on screen, learn their neighbours' sizes, then ask. */
  const judge = useCallback((): void => {
    if (!ready) return
    const shown = measure(chapterUrl, pages, lookup.current)
    if (!shown.length) return
    for (const item of shown) learnSize(item.page, item.natural)
    setMeasureTick((value) => value + 1)
    probeAhead(Math.max(...pages))
    window.setTimeout(requestNow, REQUEST_DELAY_MS)
  }, [ready, chapterUrl, pages, learnSize, probeAhead, requestNow])

  // New pages or a new layout size: judge once the images have loaded and laid out.
  useEffect(() => {
    const timer = window.setTimeout(judge, REQUEST_DELAY_MS)
    return () => window.clearTimeout(timer)
    // epoch: the enhanced cache was cleared; layoutKey: the pages are shown at a new size.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, pages, judge, epoch, layoutKey])

  // Look-ahead sizes arrived over time: judge again with them.
  useEffect(() => {
    if (sizeTick === 0) return
    const timer = window.setTimeout(requestNow, REQUEST_DELAY_MS)
    return () => window.clearTimeout(timer)
    // sizeTick: sizes arrive asynchronously; requestNow re-reads the map.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, sizeTick, requestNow])

  // The window resized: the page is shown at a different size now.
  useEffect(() => {
    if (!ready) return
    const onResize = () => judge()
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [ready, judge])

  const toggle = useCallback(() => {
    if (!hasBackend()) return
    if (status && !status.available) {
      showNotice(status.reason ?? 'Upscaling needs a compatible graphics card.')
      return
    }
    if (!status) {
      showNotice('Still checking Upscaling. Try again in a moment.')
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
    if (!ready || !images || !pages.length) return null
    const shown = measure(chapterUrl, pages, lookup.current)
    // Still loading: "Full detail" would be a guess.
    if (shown.length < pages.length) return null
    const enlarged = shown.filter((item) => item.enlarged)
    if (!enlarged.length) return 'native'
    const states = enlarged.filter((item) => item.possible).map((item) => enhanceStore.get(chapterUrl, item.page))
    if (states.some((entry) => !entry || entry.status === 'pending' || (entry.status === 'ready' && !entry.image))) return 'enhancing'
    return states.some((entry) => entry?.status === 'ready') ? 'enhanced' : 'original'
    // version: re-evaluate when any page's state changes; sizeTick/measureTick: images load over time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, pages, images, chapterUrl, version, sizeTick, measureTick])

  return { on, status, chip, toggle, judge }
}