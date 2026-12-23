import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { isWide } from '../../../shared/spreads'
import type { PageSize } from '../pdf/renderer'
import { webImageSrc } from '../state/sources'
import { imagesAhead } from './chapter-ahead'

/** Images loaded at once when learning page sizes ahead of the reader. */
const MAX_PARALLEL = 4

interface Store {
  sizes: Map<number, PageSize>
  /** One load per page: the decoded image, or null when it failed. */
  loads: Map<number, Promise<HTMLImageElement | null>>
  queue: number[]
  active: number
}

export interface WebPageSizes {
  /** Bumped whenever a page's size becomes known. */
  tick: number
  sizeOf(page: number): PageSize | undefined
  /** Pages known to be wider than tall (shown alone in spread mode). */
  wide: Set<number>
  /** Record the size of a page image that loaded on screen. */
  learn(page: number, image: HTMLImageElement): void
  /** Load a page's image off screen; resolves when it is decoded (null on failure or timeout). */
  load(page: number, timeoutMs?: number): Promise<HTMLImageElement | null>
  /** Load these pages' images in the background, in this order, a few at a time. */
  prefetch(pages: number[]): void
}

/**
 * Page sizes of a web chapter. Web pages have no metadata: a page's size is
 * known once its image has loaded, so the reader loads the pages around the
 * one on screen ahead of time (which also makes the next page turn instant)
 * and lays out the rest with a default size until they arrive.
 */
export function useWebPageSizes(images: string[] | null): WebPageSizes {
  const store = useMemo<Store>(() => {
    const fresh: Store = { sizes: new Map(), loads: new Map(), queue: [], active: 0 }
    for (const [page, image] of imagesAhead(images)) {
      fresh.sizes.set(page, { width: image.naturalWidth, height: image.naturalHeight })
      fresh.loads.set(page, Promise.resolve(image))
    }
    return fresh
  }, [images])
  const [tick, setTick] = useState(0)
  const frame = useRef(0)

  const bump = useCallback(() => {
    if (frame.current) return
    frame.current = requestAnimationFrame(() => {
      frame.current = 0
      setTick((value) => value + 1)
    })
  }, [])
  useEffect(() => () => cancelAnimationFrame(frame.current), [])

  const record = useCallback((page: number, width: number, height: number) => {
    const known = store.sizes.get(page)
    if (width <= 0 || height <= 0 || (known && known.width === width && known.height === height)) return
    store.sizes.set(page, { width, height })
    bump()
  }, [store, bump])

  const learn = useCallback((page: number, image: HTMLImageElement) => {
    record(page, image.naturalWidth, image.naturalHeight)
  }, [record])

  const startLoad = useCallback((page: number): Promise<HTMLImageElement | null> => {
    const existing = store.loads.get(page)
    if (existing) return existing
    const url = images?.[page - 1]
    if (!url) return Promise.resolve(null)
    const promise = new Promise<HTMLImageElement | null>((resolve) => {
      const image = new Image()
      image.decoding = 'async'
      image.alt = ''
      image.onload = () => {
        record(page, image.naturalWidth, image.naturalHeight)
        image.decode().catch(() => undefined).then(() => resolve(image))
      }
      image.onerror = () => {
        // A failed page may load on a later try (the reader's "Try again").
        store.loads.delete(page)
        resolve(null)
      }
      image.src = webImageSrc(url)
    })
    store.loads.set(page, promise)
    return promise
  }, [store, images, record])

  const load = useCallback((page: number, timeoutMs = 10000) => {
    let timer = 0
    const timeout = new Promise<null>((resolve) => { timer = window.setTimeout(() => resolve(null), timeoutMs) })
    return Promise.race([startLoad(page), timeout]).finally(() => window.clearTimeout(timer))
  }, [startLoad])

  const pump = useCallback(() => {
    while (store.active < MAX_PARALLEL && store.queue.length) {
      const page = store.queue.shift()!
      if (store.sizes.has(page) || store.loads.has(page)) continue
      store.active++
      void startLoad(page).finally(() => {
        store.active--
        pump()
      })
    }
  }, [store, startLoad])

  const prefetch = useCallback((pages: number[]) => {
    store.queue = pages.filter((page) => !store.sizes.has(page) && !store.loads.has(page))
    pump()
  }, [store, pump])

  const sizeOf = useCallback((page: number) => store.sizes.get(page), [store])

  // The same Set object while its members stay the same, so spreads are not rebuilt on every size.
  const lastWide = useRef<Set<number>>(new Set())
  const wide = useMemo(() => {
    const result = new Set<number>()
    for (const [page, size] of store.sizes) if (isWide(size.width, size.height)) result.add(page)
    const previous = lastWide.current
    if (previous.size === result.size && [...result].every((page) => previous.has(page))) return previous
    lastWide.current = result
    return result
    // tick: the sizes map is mutated in place; re-read it when it grows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, tick])

  return { tick, sizeOf, wide, learn, load, prefetch }
}
