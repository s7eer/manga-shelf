import { useEffect, useState, useSyncExternalStore, type RefObject } from 'react'
import type { Chapter, Series } from '../../../shared/types'
import type { Volume } from '../../../shared/volumes'
import { documentPool, openDocument, type OpenedDocument } from './documents'
import { chapterSourceUrl, imagePages, isImageSource, renderImagePage } from './sources'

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

/** Cached file name for a chapter's page-1 render. */
export const thumbName = (seriesId: string, chapter: Chapter): string =>
  `${seriesId}_${chapter.key.replace(/[^A-Za-z0-9.-]/g, '_')}_${hash(chapter.file)}.webp`

export const thumbUrl = (name: string): string => `manga://thumb/${name}`

type PageCountListener = (seriesId: string, chapterKey: string, pageCount: number) => void
let onPageCount: PageCountListener | null = null
export const setPageCountListener = (listener: PageCountListener | null) => { onPageCount = listener }

let chain: Promise<unknown> = Promise.resolve()
const pending = new Map<string, Promise<string | null>>()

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
      // CBZ/ZIP and image folders: page 1 decoded straight to the thumbnail width.
      onPageCount?.(series.id, chapter.key, (await imagePages(url)).length)
      return save(await renderImagePage(url, 1, THUMB_WIDTH, { maxEdge: 4096, placeholderOnError: false }))
    }
    const render = async (doc: OpenedDocument['doc']): Promise<string> => {
      onPageCount?.(series.id, chapter.key, doc.numPages)
      const page = await doc.getPage(1)
      try {
        const base = page.getViewport({ scale: 1 })
        const viewport = page.getViewport({ scale: THUMB_WIDTH / base.width })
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

/**
 * URL of a chapter's page-1 thumbnail. Generation starts only once `ref` is on
 * screen (or immediately when no ref is given).
 */
export function useThumbnail(
  series: Series | undefined,
  chapter: Chapter | undefined,
  ref?: RefObject<Element | null>
): string | null {
  useThumbVersion()
  // A web work is not on disk: the site's own cover stands in for page 1.
  const web = series?.web
  const name = series && chapter && !web ? thumbName(series.id, chapter) : null
  const [visible, setVisible] = useState(!ref)

  useEffect(() => {
    if (!ref) return
    const element = ref.current
    if (!element) return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setVisible(true)
        observer.disconnect()
      }
    }, { rootMargin: '200px' })
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref, name])

  useEffect(() => {
    if (!visible || !series || !chapter || !name || known.has(name) || !window.mangaShelf?.saveThumbnail) return
    void ensureThumbnail(series, chapter)
  }, [visible, series, chapter, name])

  if (web) return web.thumbnail && chapter ? `manga://web/${encodeURIComponent(web.thumbnail)}` : null
  return name && known.has(name) ? thumbUrl(name) : null
}

export const customCoverUrl = (name: string): string => `manga://cover/${encodeURIComponent(name)}`

/** A cover file wider than this is far larger than any card. */
const CARD_COVER_MAX = 640
/** Cover files that were looked at in this session and need no small copy. */
const smallEnough = new Set<string>()
const smallCopy = (cover: string): string => `${cover}.webp`

/**
 * Covers can be 1400 pixels wide (see sharp-covers.ts), and sixty of those on a page
 * take a weak PC seconds to draw. A copy as wide as a thumbnail is made once, one at a
 * time after everything that is waiting, and is used from the next visit on.
 */
function shrinkCover(cover: string): void {
  const name = smallCopy(cover)
  if (known.has(name) || smallEnough.has(cover) || pending.has(name) || !window.mangaShelf?.saveThumbnail) return
  const job = chain.then(async () => {
    const bitmap = await createImageBitmap(await (await fetch(customCoverUrl(cover))).blob())
    try {
      if (bitmap.width <= CARD_COVER_MAX) { smallEnough.add(cover); return null }
      const canvas = new OffscreenCanvas(THUMB_WIDTH, Math.round(bitmap.height * THUMB_WIDTH / bitmap.width))
      const context = canvas.getContext('2d')!
      context.imageSmoothingQuality = 'high'
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.86 })
      await window.mangaShelf.saveThumbnail(name, new Uint8Array(await blob.arrayBuffer()))
      known.add(name)
    } finally {
      bitmap.close()
    }
    return null
  }).catch((error) => {
    console.warn('A small copy of a cover could not be made', cover, error)
    smallEnough.add(cover)
    return null
  }).finally(() => pending.delete(name))
  chain = job
  pending.set(name, job)
}

/**
 * The picture that stands for a work on its card: the cover of its first volume, in a
 * size that suits a card. Null while there is none, and for a novel without a cover.
 */
export function useWorkCover(series: Series, ref: RefObject<Element | null>): string | null {
  const volume = Object.keys(series.customCovers ?? {}).map(Number).sort((a, b) => a - b)[0]
  const cover = volume === undefined ? undefined : series.customCovers![String(volume)]
  const first = series.chapters[0]
  const drawn = useThumbnail(series, cover || first?.kind === 'text' ? undefined : first, ref)
  // Decided when the card appears: a picture is not swapped under somebody's eyes.
  const [shrunk] = useState(() => (cover && known.has(smallCopy(cover)) ? cover : null))
  useEffect(() => {
    const element = ref.current
    if (!cover || !element) return
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return
      observer.disconnect()
      shrinkCover(cover)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [cover, ref])
  if (!cover) return drawn
  return cover === shrunk ? thumbUrl(smallCopy(cover)) : customCoverUrl(cover)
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
  const custom = volume ? series?.customCovers?.[String(volume.number)] : undefined
  const generated = useThumbnail(series, custom ? undefined : volume?.chapters[0], ref)
  return custom ? customCoverUrl(custom) : generated
}
