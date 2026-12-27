/**
 * What is seen in a picture: its shape, where its faces are, how bright each part of it is. Each picture is looked at once
 * and what was seen is kept, so that it stands right from the first moment the next time. A few come at the same time, and
 * they are looked at beside the window (look-beside.ts).
 */
import { useCallback, useEffect, useSyncExternalStore, type RefObject } from 'react'
import { useNetworkReturn } from '../state/network'
import { movesFor, whenStill } from '../state/page-moves'
import { COPY, webImageSrc } from '../state/web-image'
import type { LookedAt, PictureFacts } from './look-at'
import { lookBeside } from './look-beside'

export type { PictureFacts }
/** 'gone' = it did not come. */
type Known = PictureFacts | 'gone' | null

const KEY = 'manga-shelf:pictures'
/** Goes up when pictures are looked at in another way: each is looked at once more. */
const EYES = 1
/** Pictures that are remembered: more than the walls of a visit show, or half of them would be opened and looked at anew each day. */
const MOST = 1500
/** So many come at the same time, and fewer while the page scrolls: much of what is passed is gone again before it is here. */
const AT_ONCE = 8, WHILE_MOVING = 3
/** One that has not come after so long keeps no other from coming any more: its site may be silent. */
const PATIENCE_MS = 2000
/** They are written down together, once no other has come for so long. */
const SAVE_AFTER_MS = 3000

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
/** While the page scrolls, pictures that come are shown a few at a time: each one alone has the window laid out and drawn once more. */
const TOGETHER_MS = 120
const news = new Set<string>()
let telling = 0
function tell(src: string): void {
  news.add(src)
  telling ||= window.setTimeout(() => {
    const all = [...news]
    news.clear()
    telling = 0
    for (const one of all) listeners.get(one)?.forEach((listener) => listener())
  }, movesFor() ? TOGETHER_MS : 0)
}
const stateOf = (src: string | null): Known => (src ? known().get(src) ?? (isGone(src) ? 'gone' : null) : null)

/** The name of a picture from the web, as the site has it, and how wide it was asked for. */
const fromWeb = (src: string): { url: string; width: number } | null => {
  const [, url, width] = /^manga:\/\/web\/([^?]+)(?:\?w=(\d+))?$/.exec(src) ?? []
  return url ? { url: decodeURIComponent(url), width: Number(width ?? 0) } : null
}
/** Opens the picture of a site itself, not a copy of it, and hands its smaller copies over to be kept. */
async function lookAtCard(url: string, signal: AbortSignal): Promise<LookedAt> {
  const looked = await lookBeside({ src: webImageSrc(url), name: url, copies: true }, signal)
  await Promise.all(looked.copies.map(({ width, bytes }) => window.mangaShelf.keepSmallerPicture(url, width, bytes)))
  return looked
}
async function look(src: string, signal: AbortSignal): Promise<void> {
  const web = fromWeb(src)
  const { facts } = await (web?.width === COPY.card ? lookAtCard(web.url, signal) : lookBeside({ src, name: web?.url ?? src, copies: false }, signal))
  known().set(src, facts)
  window.clearTimeout(saving)
  saving = window.setTimeout(save, SAVE_AFTER_MS)
}

/** Covers that came larger than a strip needs them: they were looked at before there were copies. Theirs are made when nothing has moved for a while, one after another. */
const uncopied = new Set<string>(), asked = new Set<string>()
const COPY_AFTER_MS = 4000, BETWEEN_MS = 80
let copying = 0
async function copyNext(): Promise<void> {
  const [url] = uncopied, rests = movesFor() || busy ? COPY_AFTER_MS : BETWEEN_MS
  copying = 0
  if (!url) return
  if (rests === BETWEEN_MS) {
    uncopied.delete(url)
    await lookAtCard(url, new AbortController().signal).catch(() => { /* It is shown as it is again. */ })
  }
  copying ||= window.setTimeout(() => void copyNext(), rests)
}
/** For a picture that stands in a strip: `wide` is how wide it came. */
export function cameWide(src: string, wide: number): void {
  const web = fromWeb(src)
  if (web?.width !== COPY.strip || wide < COPY.strip * 1.5 || asked.has(web.url)) return
  asked.add(web.url)
  uncopied.add(web.url)
  copying ||= window.setTimeout(() => void copyNext(), COPY_AFTER_MS)
}

/** Who waits for a picture: the elements it is for, null where it does not matter where that stands. */
const wanted = new Map<string, (Element | null)[]>()
const queue: string[] = []
const underway = new Map<string, AbortController>()

/** What is further from the screen than so many heights of the window was scrolled past. It is asked for when it is near again. */
const NEAR = 1
/** How far something is from the screen, in heights of the window. */
function awayOf(element: Element | null): number {
  if (!element) return 0
  const { top, bottom } = element.getBoundingClientRect()
  return Math.max(0, -bottom, top - window.innerHeight) / window.innerHeight
}
/** The next picture to look at: first of all what is on the screen, in the order in which it was asked for. Null when all of it is far away. */
function nearest(): string | null {
  let best = -1, least = Infinity
  for (let at = 0; at < queue.length && least > 0; at++) {
    const away = Math.min(...(wanted.get(queue[at]) ?? [null]).map(awayOf))
    if (away < least) { best = at; least = away }
  }
  return least > NEAR ? null : queue.splice(best, 1)[0]
}
/** After any of these something else can stand on the screen: a plate that is closed brings up what was below it. */
const MOVES = ['scroll', 'resize', 'click', 'keyup'] as const, MOVED_MS = 100
let waits = false
/** Everything that is asked for is far away: look again when something has moved. */
function wakeOnMove(): void {
  if (waits) return
  waits = true
  const wake = (): void => {
    for (const name of MOVES) window.removeEventListener(name, wake, true)
    window.setTimeout(() => { waits = false; next() }, MOVED_MS)
  }
  for (const name of MOVES) window.addEventListener(name, wake, { capture: true, passive: true })
}

/** How many of those on their way hold up the others. */
let busy = 0
/** More begin once the page stands still. */
let isHeld = false
function next(): void {
  while (busy < AT_ONCE && queue.length) {
    if (busy >= WHILE_MOVING && movesFor()) {
      if (!isHeld) { isHeld = true; whenStill(() => { isHeld = false; next() }) }
      return
    }
    const src = nearest()
    if (!src) return wakeOnMove()
    // Nobody waits for it any more, or it is here.
    if (!wanted.has(src) || underway.has(src) || stateOf(src)) continue
    const control = new AbortController(), { signal } = control
    underway.set(src, control)
    busy++
    let holds = true
    const letBy = (): void => { if (holds) { holds = false; busy-- } }
    const late = window.setTimeout(() => { letBy(); next() }, PATIENCE_MS)
    void look(src, signal).catch(() => { if (!signal.aborted) gone.set(src, Date.now()) }).finally(() => {
      window.clearTimeout(late)
      letBy()
      underway.delete(src)
      // Somebody came back for it before it had stopped.
      if (signal.aborted && wanted.has(src)) queue.push(src)
      tell(src)
      next()
    })
  }
}
/** Ask for a look at a picture, and give back how to stop waiting for it. */
function ask(src: string, element: Element | null): () => void {
  const waiting = wanted.get(src)
  if (waiting) waiting.push(element)
  else { wanted.set(src, [element]); queue.push(src); next() }
  return () => {
    const left = wanted.get(src)
    left?.splice(left.indexOf(element), 1)
    if (left?.length) return
    wanted.delete(src)
    // The page was left: what still comes would only take the line from what is looked at now. Asked when the page has changed, since a strip can also be drawn anew.
    queueMicrotask(() => { if (!wanted.has(src)) underway.get(src)?.abort() })
  }
}

/** What is seen in this picture; null while nobody looked, 'gone' when it did not come. It is asked for again when the network is back. `on`: what it is for. */
export function usePicture(src: string | null, on?: RefObject<Element | null>): Known {
  const seen = useSyncExternalStore(useCallback((listener: () => void) => {
    if (!src) return () => {}
    const all = listeners.get(src) ?? new Set()
    listeners.set(src, all.add(listener))
    return () => { all.delete(listener); if (!all.size && listeners.get(src) === all) listeners.delete(src) }
  }, [src]), () => stateOf(src))
  const there = !!seen && seen !== 'gone'
  useEffect(() => (src && !there ? ask(src, on?.current ?? null) : undefined), [src, there, on])
  useNetworkReturn(seen === 'gone', () => { gone.delete(src!); queue.push(src!); tell(src!); next() })
  return seen
}

/** The width of a picture from the web next to its height, if it was looked at before in any size. */
export function shapeSeen(url: string): number | null {
  const src = `manga://web/${encodeURIComponent(url)}`
  return [`${src}?w=480`, `${src}?w=720`, src].map((one) => known().get(one)?.ratio).find((ratio) => ratio !== undefined) ?? null
}

/** The picture did not come when it was asked for, and is not asked again for a while. */
export function pictureGone(url: string): boolean {
  const src = `manga://web/${encodeURIComponent(url)}`
  return [`${src}?w=480`, `${src}?w=720`, src].some((one) => isGone(one))
}

/** The first of these pictures that comes: key art, or else the cover. `gone` = there is none, or none came. */
export function useFirstPicture(first: string | null, second: string | null, on?: RefObject<Element | null>): { src: string | null; facts: PictureFacts | null; gone: boolean } {
  const one = usePicture(first, on), other = usePicture(!first || one === 'gone' ? second : null, on)
  if (one && one !== 'gone') return { src: first, facts: one, gone: false }
  if (other && other !== 'gone') return { src: second, facts: other, gone: false }
  return { src: null, facts: null, gone: (!first || one === 'gone') && (!second || other === 'gone') }
}
