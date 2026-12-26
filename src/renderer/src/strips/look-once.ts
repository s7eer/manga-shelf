/**
 * What is seen in a picture: its shape, where its faces are, how bright each part of it is. Each picture is looked at once
 * and what was seen is kept, so that it stands right from the first moment the next time. A few come at the same time, and
 * they are looked at one after another while the window has nothing else to do.
 */
import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { keepSmaller } from '../components/SitePicture'
import { smallSize } from '../home/faces'
import { lookByEye, lookFor, type Look } from '../home/looks'
import { lightOf, type Light } from '../home/number-light'
import { useNetworkReturn } from '../state/network'

export interface PictureFacts extends Look, Light {
  /** Its width next to its height, and its width in px. */
  ratio: number
  size: number
}
/** 'gone' = it did not come. */
type Known = PictureFacts | 'gone' | null

const KEY = 'manga-shelf:pictures'
/** Goes up when pictures are looked at in another way: each is looked at once more. */
const EYES = 1
/** Pictures that are remembered. */
const MOST = 600
const AT_ONCE = 8
const SAVE_AFTER_MS = 1500

let kept: Map<string, PictureFacts> | null = null
function known(): Map<string, PictureFacts> {
  if (kept) return kept
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as { eyes?: number; pictures?: [string, PictureFacts][] }
    kept = new Map(saved.eyes === EYES && Array.isArray(saved.pictures) ? saved.pictures : [])
  } catch { kept = new Map() }
  return kept
}
let saving = 0
const save = (): void => {
  window.clearTimeout(saving); saving = 0
  try { localStorage.setItem(KEY, JSON.stringify({ eyes: EYES, pictures: [...known()].slice(-MOST) })) } catch { /* looked at again next time */ }
}
if (typeof window !== 'undefined') window.addEventListener('pagehide', () => { if (saving) save() })

/** Pictures that did not come, and when. For this long nobody asks for them again, unless the network was away. */
const gone = new Map<string, number>()
const GONE_FOR_MS = 5 * 60_000
const isGone = (src: string): boolean => Date.now() - (gone.get(src) ?? -Infinity) < GONE_FOR_MS
const listeners = new Map<string, Set<() => void>>()
const tell = (src: string): void => listeners.get(src)?.forEach((listener) => listener())
const stateOf = (src: string | null): Known => (src ? known().get(src) ?? (isGone(src) ? 'gone' : null) : null)

/** The name of a picture from the web, as the site has it, and how wide it was asked for. */
const fromWeb = (src: string): { url: string; width: number } | null => {
  const [, url, width] = /^manga:\/\/web\/([^?]+)(?:\?w=(\d+))?$/.exec(src) ?? []
  return url ? { url: decodeURIComponent(url), width: Number(width ?? 0) } : null
}
const idle = (): Promise<void> => new Promise((done) => { requestIdleCallback(() => done(), { timeout: 300 }) })
let turn: Promise<unknown> = Promise.resolve()

async function look(src: string): Promise<void> {
  const answer = await fetch(src)
  if (!answer.ok) throw new Error(`The picture did not come (${answer.status})`)
  const bitmap = await createImageBitmap(await answer.blob())
  const mine = turn.then(idle).then(() => {
    const ratio = bitmap.width / bitmap.height, { width, height } = smallSize(ratio), web = fromWeb(src)
    const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!
    context.imageSmoothingQuality = 'medium'
    context.drawImage(bitmap, 0, 0, width, height)
    // An enormous original: the next time a smaller copy comes.
    if (web?.width && bitmap.width > web.width * 2) keepSmaller(web.url, web.width)
    const { data } = context.getImageData(0, 0, width, height), facts = { ...(lookByEye(web?.url ?? src) ?? lookFor(data, width, height)), ratio, size: bitmap.width, ...lightOf(data, width, height) }
    bitmap.close()
    known().set(src, facts)
    saving ||= window.setTimeout(save, SAVE_AFTER_MS)
  })
  turn = mine.catch(() => {})
  await mine
}

const wanted = new Map<string, number>()
const queue: string[] = []
const underway = new Set<string>()
function next(): void {
  while (underway.size < AT_ONCE && queue.length) {
    const src = queue.shift()!
    // Nobody waits for it any more, or it is here.
    if (!wanted.has(src) || underway.has(src) || stateOf(src)) continue
    underway.add(src)
    void look(src).catch(() => { gone.set(src, Date.now()) }).finally(() => { underway.delete(src); tell(src); next() })
  }
}
/** Ask for a look at a picture, and give back how to stop waiting for it. */
function ask(src: string): () => void {
  const count = wanted.get(src) ?? 0
  wanted.set(src, count + 1)
  if (!count) { queue.push(src); next() }
  return () => {
    const left = (wanted.get(src) ?? 1) - 1
    if (left) wanted.set(src, left); else wanted.delete(src)
  }
}

/** What is seen in this picture; null while nobody looked, 'gone' when it did not come. It is asked for again when the network is back. */
export function usePicture(src: string | null): Known {
  const seen = useSyncExternalStore(useCallback((listener: () => void) => {
    if (!src) return () => {}
    const all = listeners.get(src) ?? new Set()
    listeners.set(src, all.add(listener))
    return () => { all.delete(listener); if (!all.size && listeners.get(src) === all) listeners.delete(src) }
  }, [src]), () => stateOf(src))
  const there = !!seen && seen !== 'gone'
  useEffect(() => (src && !there ? ask(src) : undefined), [src, there])
  useNetworkReturn(seen === 'gone', () => { gone.delete(src!); queue.push(src!); tell(src!); next() })
  return seen
}

/** The width of a picture from the web next to its height, if it was looked at before in any size. */
export function shapeSeen(url: string): number | null {
  const src = `manga://web/${encodeURIComponent(url)}`
  return [`${src}?w=480`, `${src}?w=720`, src].map((one) => known().get(one)?.ratio).find((ratio) => ratio !== undefined) ?? null
}

/** The first of these pictures that comes: key art, or else the cover. `gone` = there is none, or none came. */
export function useFirstPicture(first: string | null, second: string | null): { src: string | null; facts: PictureFacts | null; gone: boolean } {
  const one = usePicture(first), other = usePicture(!first || one === 'gone' ? second : null)
  if (one && one !== 'gone') return { src: first, facts: one, gone: false }
  if (other && other !== 'gone') return { src: second, facts: other, gone: false }
  return { src: null, facts: null, gone: (!first || one === 'gone') && (!second || other === 'gone') }
}
