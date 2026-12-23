import { useEffect, useState, useSyncExternalStore, type RefObject } from 'react'
import type { Chapter, Series } from '../../../shared/types'
import type { Volume } from '../../../shared/volumes'
import { documentPool, openDocument, type OpenedDocument } from './documents'
import { chapterSourceUrl, imagePages, isImageSource, renderImagePage } from './sources'

/** Width of a normal cover thumbnail (used by shelf cards and the hero's base layer). */
export const THUMB_WIDTH = 480
/** Width of the sharper hero backdrop; the hero art box is roughly 750 px wide. */
export const HERO_THUMB_WIDTH = 1280

/** Which render of page 1 to cache: the 480 px `cover` or the 1280 px `hero` backdrop. */
export type ThumbnailSize = 'cover' | 'hero'

const THUMB_WIDTHS: Record<ThumbnailSize, number> = {
  cover: THUMB_WIDTH,
  hero: HERO_THUMB_WIDTH
}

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

/** Shared file stem; the size suffix is appended by `thumbName`. */
const thumbStem = (seriesId: string, chapter: Chapter): string =>
  `${seriesId}_${chapter.key.replace(/[^A-Za-z0-9.-]/g, '_')}_${hash(chapter.file)}`

/**
 * Cached file name for a chapter's page-1 render.
 * `cover` keeps the original `<series>_<key>_<hash>.webp` name byte-for-byte, while
 * `hero` appends `_hero` to the same stem (e.g. `<series>_<key>_<hash>_hero.webp`).
 */
export const thumbName = (seriesId: string, chapter: Chapter, size: ThumbnailSize = 'cover'): string =>
  size === 'hero' ? `${thumbStem(seriesId, chapter)}_hero.webp` : `${thumbStem(seriesId, chapter)}.webp`

export const thumbUrl = (name: string): string => `manga://thumb/${name}`

type PageCountListener = (seriesId: string, chapterKey: string, pageCount: number) => void
let onPageCount: PageCountListener | null = null
export const setPageCountListener = (listener: PageCountListener | null) => { onPageCount = listener }

let chain: Promise<unknown> = Promise.resolve()
const pending = new Map<string, Promise<string | null>>()

/**
 * Render page 1 at 480 px wide (`cover`, the default) or 1280 px wide (`hero`),
 * store it as WebP in userData/thumbnails, and reuse it. Both sizes share the same
 * global serial chain, so generation stays lazy and never runs two renders at once.
 */
export function ensureThumbnail(series: Series, chapter: Chapter, size: ThumbnailSize = 'cover'): Promise<string | null> {
  const name = thumbName(series.id, chapter, size)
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
      return save(await renderImagePage(url, 1, THUMB_WIDTHS[size], { maxEdge: 4096, placeholderOnError: false }))
    }
    const render = async (doc: OpenedDocument['doc']): Promise<string> => {
      onPageCount?.(series.id, chapter.key, doc.numPages)
      const page = await doc.getPage(1)
      try {
        const base = page.getViewport({ scale: 1 })
        const viewport = page.getViewport({ scale: THUMB_WIDTHS[size] / base.width })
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
 * URL of a chapter's page-1 thumbnail. `size` defaults to the 480 px `cover`, so
 * existing three-argument calls are unchanged; pass `'hero'` for the 1280 px
 * backdrop. Generation starts only once `ref` is on screen (or immediately when
 * no ref is given), and only for the selected size.
 */
export function useThumbnail(
  series: Series | undefined,
  chapter: Chapter | undefined,
  ref?: RefObject<Element | null>,
  size: ThumbnailSize = 'cover'
): string | null {
  useThumbVersion()
  // A web work is not on disk: the site's own cover stands in for page 1.
  const web = series?.web
  const name = series && chapter && !web ? thumbName(series.id, chapter, size) : null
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
    void ensureThumbnail(series, chapter, size)
  }, [visible, series, chapter, name, size])

  if (web) return web.thumbnail && chapter ? `manga://web/${encodeURIComponent(web.thumbnail)}` : null
  return name && known.has(name) ? thumbUrl(name) : null
}

export const customCoverUrl = (name: string): string => `manga://cover/${encodeURIComponent(name)}`

/**
 * Cover for a volume: the user's custom image if one is set, otherwise page 1 of
 * the volume's first chapter (generated lazily as a thumbnail).
 */
export function useVolumeCover(
  series: Series | undefined,
  volume: Volume | undefined,
  ref?: RefObject<Element | null>,
  size: ThumbnailSize = 'cover'
): string | null {
  const custom = volume ? series?.customCovers?.[String(volume.number)] : undefined
  const generated = useThumbnail(series, custom ? undefined : volume?.chapters[0], ref, size)
  return custom ? customCoverUrl(custom) : generated
}
