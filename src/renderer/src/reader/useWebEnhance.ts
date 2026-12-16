import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { RefObject } from 'react'
import { ENHANCE_LOOKAHEAD_PAGES, needsEnhance } from '../../../shared/enhance'
import type { UpscalerStatus } from '../../../shared/types'
import { showNotice } from '../components/Notices'
import { friendlyMessage } from '../pdf/sources'
import { hasBackend } from '../state/library'
import { webImageSrc } from '../state/sources'
import { enhanceStore } from './enhance'
import type { EnhanceChip } from './useEnhance'

/**
 * "Enhance" for the web reader: one image at a time, so this hook is much
 * smaller than the PDF reader's useEnhance. It remembers the setting, probes
 * the upscaler once, and asks the main process to sharpen the page on screen
 * (plus a short look-ahead) whenever it is shown larger than its own pixels.
 * Pages at or below their native size are never sent to the GPU.
 */

interface Options {
  /** The web chapter's URL; the main process resolves its pages by it. */
  chapterUrl: string
  /** The chapter's page image URLs, in reading order. */
  images: string[] | null
  /** The page on screen (1-based). */
  current: number
  /** The on-screen image element, used to measure how large it is shown. */
  imageRef: RefObject<HTMLImageElement | null>
}

export interface WebEnhanceState {
  on: boolean
  /** null while the upscaler is being checked. */
  status: UpscalerStatus | null
  chip: EnhanceChip | null
  toggle(): void
  /** Judge the page on screen: call when its image loads or the window resizes. */
  judge(): void
}

const REQUEST_DELAY_MS = 120
/** A working upscaler stays working for this app session: probe it once, not on every chapter. */
let knownStatus: UpscalerStatus | null = null

export function useWebEnhance({ chapterUrl, images, current, imageRef }: Options): WebEnhanceState {
  const [on, setOn] = useState(false)
  const [status, setStatus] = useState<UpscalerStatus | null>(knownStatus)
  /** Native widths learned from loaded images, and a tick bumped when one arrives. */
  const sizes = useRef(new Map<number, number>())
  const [sizeTick, setSizeTick] = useState(0)
  const generation = useRef(0)
  const version = useSyncExternalStore(enhanceStore.subscribe, enhanceStore.getVersion)
  const epoch = useSyncExternalStore(enhanceStore.subscribe, enhanceStore.getEpoch)

  // The remembered setting and the upscaler's state, probed once per session.
  useEffect(() => {
    if (!hasBackend()) {
      setStatus({ available: false, reason: 'Enhance is available in the desktop app.' })
      return
    }
    let cancelled = false
    void window.mangaShelf.getSettings()
      .then((settings) => { if (!cancelled) setOn(settings.enhanceWhileReading === true) })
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
    generation.current++
    if (hasBackend()) window.mangaShelf.cancelEnhance()
  }, [chapterUrl, ready])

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
      image.onload = () => learnSize(page, image.naturalWidth)
      image.onerror = () => undefined
    }
  }, [images, learnSize])

  /** Ask for the pages that are shown larger than their own pixels right now. */
  const requestNow = useCallback((): void => {
    if (!ready || !images) return
    const img = imageRef.current
    if (!img || !img.complete || !img.naturalWidth) return
    const displayPixels = img.getBoundingClientRect().width * (window.devicePixelRatio || 1)
    const currentNeeds = needsEnhance(img.naturalWidth, displayPixels)
    const pages: number[] = []
    let visibleCount = 0
    if (currentNeeds && enhanceStore.wants(chapterUrl, current)) {
      pages.push(current)
      visibleCount = 1
    }
    // Look-ahead: a page narrower than the box it will fill is being enlarged.
    if (currentNeeds) {
      for (let page = current + 1; page <= Math.min(current + ENHANCE_LOOKAHEAD_PAGES, images.length); page++) {
        const size = sizes.current.get(page)
        if (size !== undefined && size < displayPixels && enhanceStore.wants(chapterUrl, page)) pages.push(page)
      }
    }
    if (!pages.length) return
    enhanceStore.markPending(chapterUrl, pages)
    window.mangaShelf.requestEnhance({ generation: generation.current, sourceUrl: chapterUrl, pages, visibleCount })
      .then((reply) => { for (const result of reply.results) enhanceStore.apply(result) })
      .catch((error) => {
        console.warn('Enhance request failed', error)
        enhanceStore.failPages(chapterUrl, pages)
      })
  }, [ready, images, chapterUrl, current, imageRef])

  /** Measure the page on screen, learn its neighbours' sizes, then ask. */
  const judge = useCallback((): void => {
    if (!ready) return
    const img = imageRef.current
    if (!img || !img.complete || !img.naturalWidth) return
    learnSize(current, img.naturalWidth)
    probeAhead(current)
    window.setTimeout(requestNow, REQUEST_DELAY_MS)
  }, [ready, current, imageRef, learnSize, probeAhead, requestNow])

  // A new page: judge it once its image has loaded.
  useEffect(() => {
    const timer = window.setTimeout(judge, REQUEST_DELAY_MS)
    return () => window.clearTimeout(timer)
    // epoch: the enhanced cache was cleared; judge the page again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, current, judge, epoch])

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
    if (!ready || !images) return null
    const img = imageRef.current
    if (!img || !img.complete || !img.naturalWidth) return null
    const displayPixels = img.getBoundingClientRect().width * (window.devicePixelRatio || 1)
    if (!needsEnhance(img.naturalWidth, displayPixels)) return 'native'
    const entry = enhanceStore.get(chapterUrl, current)
    if (!entry || entry.status === 'pending' || (entry.status === 'ready' && !entry.image)) return 'enhancing'
    return entry.status === 'ready' ? 'enhanced' : 'original'
    // version: re-evaluate when any page's state changes; sizeTick: sizes arrive over time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, current, images, version, sizeTick])

  return { on, status, chip, toggle, judge }
}