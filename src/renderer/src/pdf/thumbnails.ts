import { useEffect, useState, useSyncExternalStore, type RefObject } from 'react'
import type { Chapter, Series } from '../../../shared/types'
import type { Volume } from '../../../shared/volumes'
import { readTurned, turnAt } from '../../../shared/turned-pages'
import { documentPool, openDocument, type OpenedDocument } from './documents'
import { unfinishedFile } from './pictures'
import { chapterSourceUrl, fetchPageList, isImageSource, renderImagePage } from './sources'

/** Width of a cover thumbnail. */
export const THUMB_WIDTH = 480

const known = new Set<string>()
const failed = new Set<string>()
const listeners = new Set<() => void>()
let version = 0
const notify = () => {
  version++
  for (const listener of listeners) listener()
}

export function setKnownThumbnails(names: string[]): void {
  for (const name of names) known.add(name)
  notify()
}

/** Covers the library names that are not on the disk: the first page stands there in their place. */
const lost = new Set<string>()
export function setMissingCovers(names: readonly string[]): void {
  lost.clear()
  for (const name of names) lost.add(name)
  notify()
}
/** These were stored just now, perhaps once more. */
export function coversStored(names: Iterable<string>): void {
  let found = false
  for (const name of names) found = lost.delete(name) || found
  if (found) notify()
}
/** Small pictures that were damaged and are made once more, once in a run. Their address says so: a picture that failed is not asked for again under the same one. */
const again = new Set<string>()
/**
 * One of the app's own pictures did not load: its file was damaged, as by a power cut. A small picture is made again; in
 * place of a cover stands the first page, as where its file is gone.
 */
export function pictureFailed(address: string): void {
  const [, host, encoded] = /^manga:\/\/(thumb|cover)\/([^?#]+)/.exec(address) ?? []
  if (!host) return
  const name = decodeURIComponent(encoded)
  if (host === 'cover') {
    if (lost.has(name)) return
    lost.add(name)
  } else {
    // An address from before it was made again says nothing about the new one.
    if (address !== thumbUrl(name) || !known.delete(name)) return
    if (again.has(name)) failed.add(name)
    else again.add(name)
  }
  notify()
}
/** Hears of every such picture, wherever in the window it is shown. */
export function mendPictures(): void {
  window.addEventListener('error', ({ target }) => { if (target instanceof HTMLImageElement) pictureFailed(target.src) }, true)
}

/** The cover somebody or something set for a volume, as long as there is a file of it. */
const coverOf = ({ customCovers }: Pick<Series, 'customCovers'>, volume: number): string | undefined => {
  const name = customCovers?.[String(volume)]
  return name && !lost.has(name) ? name : undefined
}

/** The work without the covers whose files are gone: for whoever looks which ones are missing. */
export const withCoversHere = <T extends Pick<Series, 'customCovers'>>(series: T): T =>
  ({ ...series, customCovers: Object.fromEntries(Object.entries(series.customCovers ?? {}).filter(([, name]) => !lost.has(name))) })

/** A reconnected drive or relocated folder may now render covers that failed earlier. */
export function clearFailedThumbnails(): void {
  if (!failed.size) return
  failed.clear()
  notify()
}

function hash(text: string): string {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return (h >>> 0).toString(36)
}

const turnOf = ({ turned, pageCount }: Chapter) => turnAt(readTurned(turned, pageCount), 1)

/** Cached file name for a chapter's page-1 render. Turned, it is another picture. */
export const thumbName = (seriesId: string, chapter: Chapter): string =>
  `${seriesId}_${chapter.key.replace(/[^A-Za-z0-9.-]/g, '_')}_${hash(chapter.file)}${turnOf(chapter) ? `_${turnOf(chapter)}` : ''}.webp`

export const thumbUrl = (name: string): string => `manga://thumb/${name}${again.has(name) ? '?again' : ''}`

type PageCountListener = (seriesId: string, chapterKey: string, pageCount: number) => void
let onPageCount: PageCountListener | null = null
export const setPageCountListener = (listener: PageCountListener | null) => { onPageCount = listener }

let chain: Promise<unknown> = Promise.resolve()
const pending = new Map<string, Promise<string | null>>()

/** A first page whose file ends too soon may only be on its way. It becomes the cover when the file has stayed the same for so long. */
const SETTLED_MS = 4000
const unsettled = new Map<string, { stamp: string | null; since: number }>()

/** True when this first page can be kept. Otherwise it is asked for again by itself. */
function isSettled(name: string, canvas: HTMLCanvasElement, again: () => void): boolean {
  const file = unfinishedFile(canvas)
  const before = unsettled.get(name)
  if (!file || (before?.stamp === file.stamp && Date.now() - before!.since >= SETTLED_MS)) {
    unsettled.delete(name)
    return true
  }
  if (before?.stamp !== file.stamp || !before) {
    unsettled.set(name, { stamp: file.stamp, since: Date.now() })
    window.setTimeout(again, SETTLED_MS + 50)
  }
  return false
}

/**
 * Render page 1 at 480 px wide, store it as WebP in userData/thumbnails, and reuse it.
 * One serial chain for all, so generation stays lazy and never runs two renders at once.
 */
export function ensureThumbnail(series: Series, chapter: Chapter): Promise<string | null> {
  const name = thumbName(series.id, chapter)
  if (known.has(name)) return Promise.resolve(thumbUrl(name))
  if (failed.has(name)) return Promise.resolve(null)
  const existing = pending.get(name)
  if (existing) return existing
  const job = chain.then(async () => {
    const url = chapterSourceUrl(series.rootPath, chapter.file, chapter.kind, chapter.absolutePath)
    const save = async (canvas: HTMLCanvasElement): Promise<string> => {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.86))
      canvas.width = 0
      if (!blob) throw new Error('WebP encoding failed')
      await window.mangaShelf.saveThumbnail(name, new Uint8Array(await blob.arrayBuffer()))
      known.add(name)
      notify()
      return thumbUrl(name)
    }
    if (isImageSource(url)) {
      // Archives and image folders: page 1 decoded straight to the thumbnail width. A packed archive is not unpacked for it.
      const { pages } = await fetchPageList(url, true)
      onPageCount?.(series.id, chapter.key, pages.length)
      const canvas = await renderImagePage(url, 1, { width: THUMB_WIDTH }, { maxEdge: 4096, placeholderOnError: false, pages, turn: turnOf(chapter) })
      if (isSettled(name, canvas, () => { void ensureThumbnail(series, chapter) })) return save(canvas)
      canvas.width = 0
      return null
    }
    const render = async (doc: OpenedDocument['doc']): Promise<string> => {
      onPageCount?.(series.id, chapter.key, doc.numPages)
      const page = await doc.getPage(1)
      try {
        const rotation = page.rotate + turnOf(chapter) * 90
        const base = page.getViewport({ scale: 1, rotation })
        const viewport = page.getViewport({ scale: THUMB_WIDTH / base.width, rotation })
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(viewport.width)
        canvas.height = Math.round(viewport.height)
        const canvasContext = canvas.getContext('2d', { alpha: false, willReadFrequently: true })!
        await page.render({ canvas, canvasContext, viewport, background: '#ffffff' }).promise
        return await save(canvas)
      } finally {
        // Also on a failed render: a pooled document must not keep it decoded.
        page.cleanup()
      }
    }
    // If the reader already has this file open, lease its document so a memory recycle
    // cannot destroy it while the canvas is being painted.
    if (documentPool.has(url)) return documentPool.withDocument(url, render)
    const opened = await openDocument(url)
    try {
      return await render(opened.doc)
    } finally {
      await opened.doc.loadingTask.destroy()
    }
  }).catch((error) => {
    console.warn('thumbnail failed', chapter.file, error)
    failed.add(name)
    return null
  }).finally(() => pending.delete(name))
  chain = job
  pending.set(name, job)
  return job
}

function useThumbVersion() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => version
  )
}

/** Making a thumbnail waits until the page has stopped moving: a long scroll passes hundreds of cards. */
const REST_MS = 250
let scrolling = false
let restTimer = 0
const resting = new Set<() => void>()
let watchingScroll = false
function watchScroll(): void {
  if (watchingScroll || typeof window === 'undefined') return
  watchingScroll = true
  window.addEventListener('scroll', () => {
    scrolling = true
    window.clearTimeout(restTimer)
    restTimer = window.setTimeout(() => {
      scrolling = false
      for (const tell of resting) tell()
      resting.clear()
    }, REST_MS)
  }, { passive: true, capture: true })
}
function onRest(tell: () => void): () => void {
  watchScroll()
  if (!scrolling) return () => {}
  resting.add(tell)
  return () => { resting.delete(tell) }
}
const nearTell = new Map<Element, (near: boolean) => void>()
let nearObserver: IntersectionObserver | null = null
function observeNear(element: Element, tell: (near: boolean) => void): () => void {
  if (typeof IntersectionObserver === 'undefined') { tell(true); return () => {} }
  nearObserver ??= new IntersectionObserver((entries) => {
    for (const entry of entries) nearTell.get(entry.target)?.(entry.isIntersecting)
  }, { rootMargin: '200px' })
  nearTell.set(element, tell)
  nearObserver.observe(element)
  return () => { nearTell.delete(element); nearObserver?.unobserve(element) }
}

/**
 * URL of a chapter's page-1 thumbnail. Generation starts only once `ref` is on
 * screen (or immediately when no ref is given), and not while the page moves.
 */
export function useThumbnail(
  series: Series | undefined,
  chapter: Chapter | undefined,
  ref?: RefObject<Element | null>
): string | null {
  useThumbVersion()
  // A web work is not on disk: the site's own cover stands in for page 1. Only one that came back by its folders has none yet
  // (WebOrigin.partial), and its chapters are here. A novel has no page 1 to draw.
  const web = series?.web && (series.web.thumbnail || !chapter?.absolutePath) ? series.web : undefined
  const name = series && chapter && !web && chapter.kind !== 'text' ? thumbName(series.id, chapter) : null
  const here = !!name && known.has(name)
  useEffect(() => { watchScroll() }, [])

  useEffect(() => {
    if (!series || !chapter || !name || here || !window.mangaShelf?.saveThumbnail) return
    if (!ref) {
      if (!scrolling) { void ensureThumbnail(series, chapter); return }
      return onRest(() => { void ensureThumbnail(series, chapter) })
    }
    const element = ref.current
    if (!element) return
    let near = false, done = false, waiting = false, offRest: (() => void) | null = null
    let unobserve = (): void => {}
    const start = (): void => {
      if (done || !near) return
      if (scrolling) {
        if (waiting) return
        waiting = true
        offRest = onRest(() => { waiting = false; offRest = null; start() })
        return
      }
      done = true
      unobserve()
      if (offRest) { offRest(); offRest = null }
      void ensureThumbnail(series, chapter)
    }
    unobserve = observeNear(element, (isNear) => { near = isNear; if (near) start() })
    return () => { unobserve(); if (offRest) offRest() }
  }, [ref, series, chapter, name, here])

  if (web) return web.thumbnail && chapter ? webCoverUrl(web.thumbnail) : null
  return here ? thumbUrl(name) : null
}

const webCoverUrl = (address: string): string => `manga://web/${encodeURIComponent(address)}?w=720`
export const customCoverUrl = (name: string): string => `manga://cover/${encodeURIComponent(name)}`

/** A cover file wider than this is far larger than any card. */
const CARD_COVER_MAX = 640
/** Making small copies waits until the page has been calm for a while. */
const SHRINK_AFTER_MS = 5000
const smallCopy = (cover: string): string => `${cover}.webp`
/** Covers that are to be made small, or could not be. */
const shrinking = new Set<string>()

async function shrink(cover: string): Promise<void> {
  const bitmap = await createImageBitmap(await (await fetch(customCoverUrl(cover))).blob())
  try {
    const canvas = new OffscreenCanvas(THUMB_WIDTH, Math.round(bitmap.height * THUMB_WIDTH / bitmap.width))
    const context = canvas.getContext('2d')!
    context.imageSmoothingQuality = 'high'
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.86 })
    await window.mangaShelf.saveThumbnail(smallCopy(cover), new Uint8Array(await blob.arrayBuffer()))
    known.add(smallCopy(cover))
  } finally {
    bitmap.close()
  }
}

/**
 * Covers can be 1400 pixels wide (see sharp-covers.ts), and sixty of those on a page
 * take a weak PC seconds to draw. When a card has loaded one, a copy as wide as a
 * thumbnail is made: once, one after the other, and used from the next visit on.
 */
export function coverLoaded(series: Series, width: number): void {
  const cover = firstCover(series)
  if (!cover || width <= CARD_COVER_MAX || shrinking.has(cover) || !window.mangaShelf?.saveThumbnail) return
  shrinking.add(cover)
  window.setTimeout(() => {
    chain = chain.then(() => shrink(cover)).catch((error) => console.warn('A small copy of a cover could not be made', cover, error))
  }, SHRINK_AFTER_MS)
}

/** The cover file of a work's first volume. */
function firstCover(series: Series): string | undefined {
  const volumes = Object.keys(series.customCovers ?? {}).map(Number).sort((a, b) => a - b)
  for (const volume of volumes) {
    const cover = coverOf(series, volume)
    if (cover) return cover
  }
}

/**
 * The picture that stands for a work on its card: the cover of its first volume, in a
 * size that suits a card, or the one its site shows. Null while there is none, and for a book without a cover.
 */
export function useWorkCover(series: Series, ref: RefObject<Element | null>): string | null {
  const cover = firstCover(series)
  const first = series.chapters[0]
  const drawn = useThumbnail(series, cover || (first?.kind === 'text' && !series.web) ? undefined : first, ref)
  // Decided when the card appears: a picture is not swapped under somebody's eyes.
  const [shrunk] = useState(() => (cover && known.has(smallCopy(cover)) ? cover : null))
  if (!cover) return drawn
  return cover === shrunk && known.has(smallCopy(cover)) ? thumbUrl(smallCopy(cover)) : customCoverUrl(cover)
}

/** The address of a volume's cover, for what is known of its picture before it is shown. Null while there is none. */
export function coverAddress(series: Series, volume: Volume): string | null {
  const custom = coverOf(series, volume.number), [chapter] = volume.chapters
  if (custom) return customCoverUrl(custom)
  if (series.web && (series.web.thumbnail || !chapter?.absolutePath)) return series.web.thumbnail && webCoverUrl(series.web.thumbnail)
  const name = chapter && chapter.kind !== 'text' ? thumbName(series.id, chapter) : null
  return name && known.has(name) ? thumbUrl(name) : null
}

/**
 * Cover for a volume: the user's custom image if one is set, otherwise page 1 of
 * the volume's first chapter (generated lazily as a thumbnail).
 */
export function useVolumeCover(
  series: Series | undefined,
  volume: Volume | undefined,
  ref?: RefObject<Element | null>
): string | null {
  const custom = series && volume ? coverOf(series, volume.number) : undefined
  const generated = useThumbnail(series, custom ? undefined : volume?.chapters[0], ref)
  return custom ? customCoverUrl(custom) : generated
}
