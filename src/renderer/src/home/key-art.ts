/** The wide picture of each work on Home: the key art AniList has of it, or else its cover. */
import { useEffect, useRef, useState } from 'react'
import { nameMatches } from '../../../shared/auto-lookup'
import type { AniListMedia, AniListMetadata } from '../../../shared/anilist'
import { isWithin } from '../../../shared/last-read'
import type { Series } from '../../../shared/types'
import { lookupNumbers, lookupTitle } from '../../../shared/web-series'
import { namesOf } from '../library/work-facts'
import { pictureFailed } from '../pdf/thumbnails'
import { hasBackend, useLibrary } from '../state/library'
import { useNetworkReturn } from '../state/network'
import { webImageSrc } from '../state/sources'
import { smallSize } from './faces'
import type { Seen } from './framing'
import { lookByEye, lookFor, type Look } from './looks'
import { lightOf, type Light } from './number-light'

export interface Art extends Look, Light {
  url: string
  /** Its width next to its height. */
  ratio: number
  /** A cover stands in: an upright picture, not a wide one. */
  isCover: boolean
}
type Facts = Omit<Art, 'url' | 'isCover'>

const KEY = 'manga-shelf:key-art'
/** Goes up when pictures are looked at in another way: what was seen before is forgotten, and each is looked at once more. */
const EYES = 2
/** Pictures and works that are remembered. */
const MOST = 80
const WEEK = 7 * 24 * 60 * 60_000
interface Kept {
  /** What was seen in a picture, by its address. */
  pictures: Record<string, Facts>
  /** Works AniList was asked about only for their picture; null = it has none, or knows no such name. */
  works: Record<string, { banner: string | null; at: number }>
}
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

function read(): Kept {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    if (isObject(saved) && isObject(saved.pictures) && isObject(saved.works)) return { pictures: saved.eyes === EYES ? saved.pictures : {}, works: saved.works } as Kept
  } catch { /* as if nothing was seen yet */ }
  return { pictures: {}, works: {} }
}
let kept: Kept | null = null
const known = (): Kept => (kept ??= read())
const newest = <T,>(entries: Record<string, T>): Record<string, T> => Object.fromEntries(Object.entries(entries).slice(-MOST))
function keep(change: Partial<Kept>): void {
  const now = known()
  kept = { pictures: newest({ ...now.pictures, ...change.pictures }), works: newest({ ...now.works, ...change.works }) }
  try { localStorage.setItem(KEY, JSON.stringify({ eyes: EYES, ...kept })) } catch { /* looked at again next time */ }
  tell()
}
const listeners = new Set<() => void>()
const tell = (): void => { for (const listener of listeners) listener() }

/** Wide pictures that did not come: their cover stands in until the network is back. */
const broken = new Set<string>()
const looking = new Map<string, Promise<void>>()

/** Look at a picture once: its shape, where its faces are, how bright each part of it is. */
function lookAt(address: string, source: string): Promise<void> {
  let job = looking.get(address)
  if (!job) {
    job = (async () => {
      const answer = await fetch(source)
      if (!answer.ok) {
        pictureFailed(source)
        throw new Error(`The picture did not come (${answer.status})`)
      }
      const bitmap = await createImageBitmap(await answer.blob())
      const ratio = bitmap.width / bitmap.height
      const { width, height } = smallSize(ratio)
      const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!
      context.imageSmoothingQuality = 'medium'
      context.drawImage(bitmap, 0, 0, width, height)
      bitmap.close()
      const { data } = context.getImageData(0, 0, width, height)
      keep({ pictures: { [address]: { ...(lookByEye(address) ?? lookFor(data, width, height)), ratio, ...lightOf(data, width, height) } } })
    })().finally(() => looking.delete(address))
    looking.set(address, job)
  }
  return job
}

export const bannerOf = (series: Series | null): string | null =>
  (series && (series.anilist?.more?.bannerUrl ?? known().works[series.id]?.banner)) || null

/** The cover that stands in for each work without key art, by its id: only the place that draws it knows its address. */
const standIns = new Map<string, string>()

/** What is known of the pictures of works at this moment: the wide one, or the cover that stands in for it. Looks again when more is known. */
export function useSeen(): (series: Series) => Seen {
  const [, again] = useState(0)
  useEffect(() => {
    const listener = () => again((turn) => turn + 1)
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  }, [])
  return (series) => {
    const banner = bannerOf(series), wide = banner && !broken.has(banner) ? banner : null
    return known().pictures[wide ?? standIns.get(series.id) ?? ''] ?? (wide ? { x: 50, ratio: 4.75 } : { x: 50, y: 34, ratio: 0.68 })
  }
}

/** What to draw for a work. Null while nothing is known of its picture. `cover` = the address its cover has on this page. */
export function useArt(series: Series | null, cover: string | null): Art | null {
  const [, again] = useState(0)
  useEffect(() => {
    const listener = () => again((turn) => turn + 1)
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  }, [])
  const banner = bannerOf(series)
  const wide = banner && !broken.has(banner) ? banner : null
  useNetworkReturn(!!banner && !wide, () => { broken.delete(banner!); tell() })
  const address = wide ?? cover
  const source = wide ? webImageSrc(wide) : cover
  const facts = address ? known().pictures[address] : undefined
  const standIn = series && !wide && cover ? series.id : null
  useEffect(() => {
    if (!standIn || standIns.get(standIn) === cover) return
    standIns.set(standIn, cover!)
    tell()
  }, [standIn, cover])
  useEffect(() => {
    if (!address || !source || facts || !hasBackend()) return
    void lookAt(address, source).catch(() => {
      if (!wide || broken.has(wide)) return
      broken.add(wide)
      tell()
    })
  }, [address, source, facts, wide])
  return facts && source ? { ...facts, url: source, isCover: !wide } : null
}

/** The candidate that has one of the work's names. A name that only looks alike would hang a stranger's picture there. */
export function sameWork(names: readonly string[], candidates: readonly AniListMedia[]): AniListMedia | AniListMetadata | null {
  return candidates.find((media) => [media.title, media.romaji, media.english, media.native, ...media.synonyms].some((name) => !!name && nameMatches(name, ...names))) ?? null
}

/** After the page has been drawn. */
const ASK_AFTER_MS = 1200

/**
 * Ask AniList for the key art of the works on this page that have none yet: in one request for those it knows already,
 * by name for the others, each once a week. Nothing is asked when "Look up new series online" is off.
 */
export function useMissingArt(works: readonly Series[]): void {
  const { updateSeries, seriesById } = useLibrary()
  const latest = useRef(works)
  latest.current = works
  const ids = works.map((series) => series.id).join('|')
  useEffect(() => {
    if (!hasBackend()) return
    let gone = false
    const timer = window.setTimeout(async () => {
      const bare = latest.current.filter((series) => !series.anilist?.more && !bannerOf(series))
      const unasked = bare.filter((series) => !series.anilist && !isWithin(known().works[series.id]?.at ?? 0, WEEK))
      const linked = bare.filter((series) => series.anilist)
      if ((!linked.length && !unasked.length) || (await window.mangaShelf.getSettings().catch(() => null))?.autoLookupOnline === false) return
      if (linked.length) {
        const answer = await window.mangaShelf.getAniListMore([...new Set(linked.map((series) => series.anilist!.id))]).catch(() => null)
        if (answer?.ok) for (const { id } of linked) {
          const anilist = seriesById(id)?.anilist
          const more = anilist && answer.value[String(anilist.id)]
          if (more) updateSeries(id, { anilist: { ...anilist, more } })
        }
      }
      for (const series of unasked) {
        if (gone) return
        const found = await window.mangaShelf.lookupAniList({ title: lookupTitle(series), chapterNumbers: lookupNumbers(series) }).catch(() => null)
        // No answer is no answer: asked again the next time.
        if (!found?.ok) return
        const media = found.value.match ?? sameWork(namesOf(series), found.value.candidates)
        const more = media && (media.more ?? await window.mangaShelf.getAniListMore([media.id]).then((answer) => (answer.ok ? answer.value[String(media.id)] : null), () => null))
        keep({ works: { [series.id]: { banner: more?.bannerUrl ?? null, at: Date.now() } } })
      }
    }, ASK_AFTER_MS)
    return () => { gone = true; window.clearTimeout(timer) }
  }, [ids, seriesById, updateSeries])
}
