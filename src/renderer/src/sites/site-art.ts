/**
 * The picture of each site on the plate and in the sheet: a cover of what it lists newest. It is kept small in the app itself,
 * so every site has its picture from the first moment and without a connection.
 */
import { useEffect, useMemo, useSyncExternalStore } from 'react'
import type { FeedWork } from '../../../shared/feed'
import { isWithin } from '../../../shared/last-read'
import type { SourceId } from '../../../shared/sources'
import { COVER } from '../components/SitePicture'
import { smallSize } from '../home/faces'
import { lookFor } from '../home/looks'
import { hasBackend } from '../state/library'
import { webImageSrc } from '../state/sources'

const KEY = 'manga-shelf:site-art'
/** Covers to try before giving up: some never load. */
const TRIES = 3
/** Enough for the tallest slice on a dense screen. */
const WIDTH = 220
/** A picture is made anew when it is older than this. */
const DAY = 24 * 3_600_000

export interface SiteArt {
  /** The cover it was made from. */
  from: string
  at?: number
  /** Small pictures as data: addresses. The first one counts. */
  pictures: string[]
  /** Where its face is, in hundredths. */
  look?: [x: number, y: number]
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

async function small(url: string): Promise<Pick<SiteArt, 'pictures' | 'look'> | null> {
  try {
    const response = await fetch(webImageSrc(url, COVER.card))
    if (!response.ok) return null
    const bitmap = await createImageBitmap(await response.blob()), shape = bitmap.height / bitmap.width
    const canvas = document.createElement('canvas')
    canvas.width = Math.min(WIDTH, bitmap.width)
    canvas.height = Math.min(Math.round(canvas.width * shape), WIDTH * 2)
    const context = canvas.getContext('2d')!
    context.imageSmoothingQuality = 'high'
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.width * shape)
    const { width, height } = smallSize(canvas.width / canvas.height), copy = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!
    copy.drawImage(canvas, 0, 0, width, height)
    bitmap.close()
    const { x, y } = lookFor(copy.getImageData(0, 0, width, height).data, width, height)
    return { pictures: [canvas.toDataURL('image/webp', 0.8)], look: [Math.round(x), Math.round(y)] }
  } catch {
    return null
  }
}

export function forgetArt(site: SourceId): void {
  const { [site]: gone, ...rest } = current()
  if (gone) change(rest)
}

const idle = (): Promise<void> => new Promise((done) => { requestIdleCallback(() => done(), { timeout: 2000 }) })
let making = false
/** One after the other, while nothing else is to do. Two sites do not get the same cover. */
async function make(covers: ReadonlyMap<SourceId, string[]>): Promise<void> {
  if (making) return
  making = true
  const used = new Set(Object.values(current()).map(({ from }) => from))
  for (const [site, all] of covers) {
    const old = current()[site]
    if (old && isWithin(old.at ?? 0, DAY)) continue
    for (const from of all.filter((cover) => cover === old?.from || !used.has(cover)).slice(0, TRIES)) {
      await idle()
      const picture = await small(from)
      if (!picture) continue
      used.add(from)
      change({ ...current(), [site]: { from, at: Date.now(), ...picture } })
      break
    }
  }
  making = false
}

/** The pictures of all sites. They are made from these works, the newest first. */
export function useSiteArt(works: readonly FeedWork[] | null): Art {
  const known = useSyncExternalStore((listener) => { listeners.add(listener); return () => { listeners.delete(listener) } }, current)
  // One that changes would jump: what is drawn stays until the page is opened again.
  const first = useMemo(current, [])
  useEffect(() => {
    if (!hasBackend() || !works?.length) return
    const covers = new Map<SourceId, string[]>()
    for (const { places, thumbnail } of [...works].sort((a, b) => (b.time ?? 0) - (a.time ?? 0))) {
      const site = places[0]?.sourceId
      if (site && thumbnail) covers.set(site, [...(covers.get(site) ?? []), thumbnail])
    }
    void make(covers)
  }, [works])
  return useMemo(() => ({ ...known, ...first }), [known, first])
}
