/**
 * The picture of each site on the strip: covers of what it lists newest. They are kept small in
 * the app itself, so the strip is full of pictures from the first moment and without a connection.
 */
import { useEffect, useSyncExternalStore } from 'react'
import type { SourceId, SourceInfo, SourceMangaSummary } from '../../../shared/sources'
import { COVER } from '../components/SitePicture'
import { hasBackend } from '../state/library'
import { webImageSrc } from '../state/sources'

const KEY = 'manga-shelf:site-art'
const PICTURES = 2
/** Covers to try before giving up: some never load. */
const TRIES = 6
/** Enough for the tallest panel on a dense screen. */
const WIDTH = 300
/** Sites asked at the same time for their first picture. */
const AT_ONCE = 3

interface SiteArt {
  /** The first cover when these were made: the same one means nothing is new. */
  from: string
  /** Small pictures as data: addresses. */
  pictures: string[]
}
type Art = Record<string, SiteArt>

const isArt = (value: unknown): value is SiteArt => {
  const art = value as SiteArt | null
  return !!art && typeof art.from === 'string' && Array.isArray(art.pictures) && art.pictures.every((picture) => typeof picture === 'string' && picture.startsWith('data:image/'))
}
const read = (): Art => {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return saved && typeof saved === 'object' ? Object.fromEntries(Object.entries(saved).filter(([, value]) => isArt(value))) : {}
  } catch {
    return {}
  }
}

let art: Art | null = null
const listeners = new Set<() => void>()
const current = (): Art => (art ??= read())

function change(next: Art): void {
  art = next
  try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* the pictures are only kept until the app closes */ }
  for (const listener of listeners) listener()
}

async function small(url: string): Promise<string | null> {
  try {
    const response = await fetch(webImageSrc(url, COVER.card))
    if (!response.ok) return null
    const bitmap = await createImageBitmap(await response.blob())
    const canvas = document.createElement('canvas')
    canvas.width = Math.min(WIDTH, bitmap.width)
    canvas.height = Math.min(Math.round(canvas.width * bitmap.height / bitmap.width), WIDTH * 2)
    const context = canvas.getContext('2d')!
    context.imageSmoothingQuality = 'high'
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.width * bitmap.height / bitmap.width)
    bitmap.close()
    return canvas.toDataURL('image/webp', 0.8)
  } catch {
    return null
  }
}

/** Make a site's pictures from the works it just listed. */
export async function rememberArt(site: SourceId, works: SourceMangaSummary[]): Promise<void> {
  const covers = works.flatMap((work) => work.thumbnail ?? []).slice(0, TRIES)
  if (!covers.length || covers[0] === current()[site]?.from) return
  const pictures: string[] = []
  for (const cover of covers) {
    const picture = pictures.length < PICTURES ? await small(cover) : null
    if (picture) pictures.push(picture)
  }
  if (pictures.length) change({ ...current(), [site]: { from: covers[0], pictures } })
}

export function forgetArt(site: SourceId): void {
  const { [site]: gone, ...rest } = current()
  if (gone) change(rest)
}

/** Asked for once in a run: a site that is down is not asked again and again. */
const tried = new Set<SourceId>()

export function useSiteArt(sources: SourceInfo[], active: SourceId | null, load: (site: SourceId) => Promise<unknown>): Art {
  const known = useSyncExternalStore((listener) => { listeners.add(listener); return () => { listeners.delete(listener) } }, current)
  useEffect(() => {
    if (!hasBackend()) return
    let stopped = false
    // The site on screen is loading its works already, and brings its picture with them.
    const queue = sources.map((source) => source.id).filter((id) => id !== active && !tried.has(id) && !current()[id])
    const work = async () => {
      for (let site = queue.shift(); site && !stopped; site = queue.shift()) {
        tried.add(site)
        await load(site)
      }
    }
    for (let i = 0; i < AT_ONCE; i++) void work()
    return () => { stopped = true }
  // Only a change of the list starts a new round; choosing another site does not.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sources])
  return known
}
