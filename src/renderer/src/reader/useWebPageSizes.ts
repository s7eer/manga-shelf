import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PageSays } from '../../../shared/page-sides'
import { isWide } from '../../../shared/spreads'
import { openSmall, saysOfBitmap } from '../pdf/page-sides'
import type { PageSize } from '../pdf/renderer'
import { hasBackend } from '../state/library'
import { isLight } from '../state/light'
import { prefersReducedMotion } from '../state/motion'
import { webImageSrc } from '../state/sources'
import { TALL } from '../translate/pages'
import { imagesAhead, sidesAhead, sizesAhead } from './chapter-ahead'
import { leavePictures, wantPictures } from './picture-line'

/** Pictures held here after the ones on screen. The rest of what is wanted waits on the disk, where it takes no memory. */
const HELD_AHEAD = 6
const HELD_AHEAD_LIGHT = 2
/** Of those, how many are unpacked: the next spread. An unpacked page can take 18 MB. */
const UNPACKED_AHEAD = 2
/** Pages drawn for the turn after the ones on screen: the next two spreads. */
const DRAWN_AHEAD = 4
/** What is known of the pages here is waited for so long before the first ones are shown: it says which of them lie side by side. */
const ASKED_MS = 300
/** A turn waits this long for pictures that have begun to arrive: from then on the page itself shows how far they are. */
const ARRIVING_MS = 700

interface Load {
  url: string
  image: HTMLImageElement
  /** The picture, once all of it is here; null when it did not come. */
  ready: Promise<HTMLImageElement | null>
  /** The same, unpacked: it is drawn the moment it is shown. */
  unpacked?: Promise<HTMLImageElement | null>
  /** The page as large as the window, for the turning leaf; and that it was asked for. */
  drawn?: ImageBitmap
  asked?: true
  /** Let go of. */
  gone?: true
}

interface Store {
  sizes: Map<number, PageSize>
  /** What the site says about pages that have not come yet. */
  stated: Map<number, PageSize>
  /** What the margins of the pages say that were opened (shared/page-sides.ts). */
  sides: Map<number, PageSays>
  /** It was fetched ahead, with what is known of the size of its pages. */
  isKnown: boolean
  /** The pictures held open: around the page being read, never the whole chapter. */
  loads: Map<number, Load>
  /** Told when a size becomes known. */
  waiting: Set<() => void>
}

export interface WebPageSizes {
  /** Bumped whenever a page's size becomes known, or what its margins say. */
  tick: number
  /** What this computer knows of the pages is here: nothing has to be shown before. */
  asked: boolean
  /** What the margins say of the pages that were opened to be turned. */
  sides: ReadonlyMap<number, PageSays>
  sizeOf(page: number): PageSize | undefined
  /** The size of every page as far as it is certain: what its picture says, or a site that tells its pages apart. */
  certain(): (PageSize | undefined)[]
  /** Pages known to be wider than tall (shown alone in spread mode). */
  wide: Set<number>
  /** Record the size of a page image that loaded on screen. */
  learn(page: number, image: HTMLImageElement): void
  /** Wait for a page's picture; null when it failed, or when it takes longer than this and the page will fill in place. */
  load(page: number, timeoutMs?: number): Promise<HTMLImageElement | null>
  /** A page drawn ahead for the turn, when it is ready. */
  drawn(page: number): ImageBitmap | undefined
  /**
   * The pages to have ready, the most important first; the first `shown` of them are on screen. They are fetched in this
   * order. Pages that are not named any more are let go of.
   */
  prefetch(pages: number[], shown?: number): void
}

function openPicture(url: string): Load {
  const image = new Image()
  image.decoding = 'async'
  image.alt = ''
  const ready = new Promise<HTMLImageElement | null>((resolve) => {
    image.onload = () => resolve(image)
    image.onerror = () => resolve(null)
  })
  image.src = webImageSrc(url)
  return { url, image, ready }
}

/** The browser unpacks a long strip piece by piece as it comes into view; all of it at once would only fill the memory. */
const isLong = (image: HTMLImageElement): boolean => image.naturalHeight > image.naturalWidth * TALL

function unpack(load: Load): Promise<HTMLImageElement | null> {
  load.unpacked ??= load.ready.then(async (image) => {
    if (image && !isLong(image)) await image.decode().catch(() => undefined)
    return image
  })
  return load.unpacked
}

let drawing: Promise<unknown> = Promise.resolve()

/**
 * Draw a page ahead, one after another. A turning leaf is painted on the window's own thread, and painting it from the
 * site's picture (four million dots and more) would unpack that picture there first. Made this way, it is unpacked beside it.
 * `see` gets it in any case; where no leaf turns, that is all it is drawn for, and it is small.
 */
function drawAhead(load: Load, leaf: boolean, onSide: boolean, see: (picture: ImageBitmap) => void): void {
  if (load.asked) return
  load.asked = true
  // Only a page that is here gets into the line: one that never comes must not hold up the others.
  void load.ready.then((image) => {
    if (!image || isLong(image)) return
    drawing = drawing.then(async () => {
      if (load.gone) return
      if (!leaf) {
        const small = await openSmall(webImageSrc(load.url))
        if (small) see(small)
        small?.close()
        return
      }
      const response = await fetch(webImageSrc(load.url))
      const height = Math.min(onSide ? image.naturalWidth : image.naturalHeight, Math.round(window.innerHeight * Math.min(2, window.devicePixelRatio || 1)))
      const drawn = await createImageBitmap(await response.blob(), { ...(onSide ? { resizeWidth: height } : { resizeHeight: height }), resizeQuality: 'medium' })
      see(drawn)
      if (load.gone) drawn.close()
      else load.drawn = drawn
    }).catch(() => { /* The leaf is painted from the picture itself. */ })
  })
}

/** One size for every page can mean that the site only looked at the first one. Which pages are double ones, or pieces of a strip, is then not known yet. */
const tellsPagesApart = (stated: Map<number, PageSize>): boolean => new Set([...stated.values()].map(({ width, height }) => width / height)).size > 1

/** Without an address a picture stops loading, and what was opened of it can go. */
function letGo(load: Load): void {
  load.gone = true
  load.drawn?.close()
  load.drawn = undefined
  load.image.onload = load.image.onerror = null
  load.image.src = ''
}

/**
 * Page sizes of a web chapter, and the pictures around the page being read. The main process knows sizes from an earlier
 * visit, from what the site says about its pages, and from a picture's first bytes, so boxes have their shape before the
 * pictures are there. Pictures arrive in the order of `prefetch` and are kept on disk; only a few are held open here.
 * `turns`: the pages are turned here, so the next ones are drawn ahead for the leaf. Everything here is about the pictures as the site has them;
 * `isOnSide` tells which of them are seen on their side (state/page-turns.ts).
 */
export function useWebPageSizes(images: string[] | null, turns = true, isOnSide?: (page: number) => boolean): WebPageSizes {
  const store = useMemo<Store>(() => {
    const fresh: Store = { sizes: new Map(), stated: new Map(), sides: new Map(sidesAhead(images)), isKnown: !!sizesAhead(images), loads: new Map(), waiting: new Set() }
    sizesAhead(images)?.forEach((size, index) => { if (size) (size.stated ? fresh.stated : fresh.sizes).set(index + 1, { width: size.width, height: size.height }) })
    for (const [page, image] of imagesAhead(images)) {
      // Let go of when this chapter was left before.
      if (!image.naturalWidth) continue
      fresh.sizes.set(page, { width: image.naturalWidth, height: image.naturalHeight })
      fresh.loads.set(page, { url: images![page - 1], image, ready: Promise.resolve(image) })
    }
    return fresh
  }, [images])
  const [tick, setTick] = useState(0)
  const [answered, setAnswered] = useState<string[] | null>(null)
  const frame = useRef(0)

  const bump = useCallback(() => {
    if (frame.current) return
    frame.current = requestAnimationFrame(() => {
      frame.current = 0
      setTick((value) => value + 1)
    })
  }, [])
  useEffect(() => () => { cancelAnimationFrame(frame.current); frame.current = 0 }, [])

  const record = useCallback((page: number, width: number, height: number) => {
    const known = store.sizes.get(page)
    if (width <= 0 || height <= 0 || (known && known.width === width && known.height === height)) return
    store.sizes.set(page, { width, height })
    for (const tell of store.waiting) tell()
    bump()
  }, [store, bump])

  // A chapter that was left is not loaded any further, and its pictures are let go of.
  useEffect(() => () => {
    leavePictures(store)
    for (const load of store.loads.values()) letGo(load)
    store.loads.clear()
  }, [store])

  useEffect(() => {
    if (!images || !hasBackend()) return
    let gone = false
    /** Pages whose size came by an event before the answer: the event is newer. */
    const heard = new Set<number>()
    const patience = window.setTimeout(() => setAnswered(images), ASKED_MS)
    const off = window.mangaShelf.onPictureSize(({ url, width, height }) => {
      const page = images.indexOf(url) + 1
      if (!page) return
      heard.add(page)
      record(page, width, height)
    })
    void window.mangaShelf.pictureSizes(images).then((known) => {
      if (gone) return
      known.forEach((size, index) => {
        if (heard.has(index + 1)) return
        if (size && !size.stated) record(index + 1, size.width, size.height)
        else if (size) store.stated.set(index + 1, size)
      })
      bump()
    }).catch(() => {}).then(() => { if (!gone) setAnswered(images) })
    return () => { gone = true; window.clearTimeout(patience); off() }
  }, [images, store, record, bump])

  const learn = useCallback((page: number, image: HTMLImageElement) => {
    record(page, image.naturalWidth, image.naturalHeight)
  }, [record])

  const open = useCallback((page: number): Load | null => {
    const known = store.loads.get(page)
    if (known) return known
    const url = images?.[page - 1]
    if (!url) return null
    const load = openPicture(url)
    store.loads.set(page, load)
    void load.ready.then((image) => {
      if (image) record(page, image.naturalWidth, image.naturalHeight)
      // One that failed may come on a later try.
      else if (store.loads.get(page) === load) store.loads.delete(page)
    })
    return load
  }, [store, images, record])

  const load = useCallback(async (page: number, timeoutMs = 10000) => {
    const from = performance.now()
    let timer = 0
    let check = (): void => {}
    const patience = new Promise<null>((resolve) => {
      check = () => {
        window.clearTimeout(timer)
        const most = store.sizes.has(page) ? Math.min(ARRIVING_MS, timeoutMs) : timeoutMs
        timer = window.setTimeout(() => resolve(null), Math.max(0, from + most - performance.now()))
      }
      check()
      store.waiting.add(check)
    })
    try {
      const load = open(page)
      return load && await Promise.race([unpack(load), patience])
    } finally {
      window.clearTimeout(timer)
      store.waiting.delete(check)
    }
  }, [store, open])

  const prefetch = useCallback((pages: number[], shown = 1) => {
    if (!images) return
    const addresses = (some: number[]): string[] => some.flatMap((page) => images[page - 1] ?? [])
    wantPictures(store, addresses(pages.slice(0, shown)), addresses(pages.slice(shown)))
    const held = pages.slice(0, shown + (isLight() ? HELD_AHEAD_LIGHT : HELD_AHEAD))
    for (const [page, load] of store.loads) if (!held.includes(page)) {
      store.loads.delete(page)
      letGo(load)
    }
    held.forEach((page, index) => {
      const load = open(page)
      if (load && index < shown + UNPACKED_AHEAD) void unpack(load)
      if (load && turns && index < shown + DRAWN_AHEAD) drawAhead(load, !prefersReducedMotion(), !!isOnSide?.(page), (picture) => {
        const says = store.sides.has(page) ? null : saysOfBitmap(picture)
        if (!says) return
        store.sides.set(page, says)
        bump()
      })
    })
  }, [store, images, open, turns, isOnSide, bump])
  const drawn = useCallback((page: number) => store.loads.get(page)?.drawn, [store])

  const sizeOf = useCallback((page: number) => store.sizes.get(page) ?? store.stated.get(page), [store])
  const certain = useCallback(() => {
    const stated = tellsPagesApart(store.stated) ? store.stated : null
    return (images ?? []).map((_, index) => store.sizes.get(index + 1) ?? stated?.get(index + 1))
  }, [store, images])

  // The same Set object while its members stay the same, so spreads are not rebuilt on every size.
  const lastWide = useRef<Set<number>>(new Set())
  const wide = useMemo(() => {
    const result = new Set<number>()
    certain().forEach((size, index) => { if (size && isWide(size.width, size.height)) result.add(index + 1) })
    const previous = lastWide.current
    if (previous.size === result.size && [...result].every((page) => previous.has(page))) return previous
    lastWide.current = result
    return result
    // tick: the sizes map is mutated in place; re-read it when it grows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [certain, tick])

  // A strip has its pictures itself: once a chapter has turned into one, there is nothing to ask for here.
  return { tick, asked: !images || answered === images || store.isKnown || !hasBackend(), sides: store.sides, sizeOf, certain, wide, learn, load, drawn, prefetch }
}
