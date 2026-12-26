/**
 * How wide the covers of volumes are next to their height. A cover stands whole on the shelf, and its place has to be known
 * before the picture comes, so that nothing moves then: what was seen once is kept.
 */
import { imageSize } from '../../../shared/image-size'
import { shapeOf } from './shelf-plan'

const KEY = 'manga-shelf:cover-shapes'
const MOST = 3000
const SAVE_AFTER_MS = 1200

let kept: Map<string, number> | null = null
function known(): Map<string, number> {
  if (kept) return kept
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    kept = new Map(Array.isArray(saved) ? (saved as [string, number][]).filter((entry) => Array.isArray(entry) && typeof entry[1] === 'number') : [])
  } catch { kept = new Map() }
  return kept
}
let saving = 0
const save = (): void => {
  window.clearTimeout(saving); saving = 0
  try { localStorage.setItem(KEY, JSON.stringify([...known()].slice(-MOST))) } catch { /* seen again next time */ }
}
if (typeof window !== 'undefined') window.addEventListener('pagehide', () => { if (saving) save() })

/** A cover has come. It stands in its own shape from the next time on. */
export function noteShape(url: string, width: number, height: number): void {
  if (!width || !height || known().has(url)) return
  known().set(url, shapeOf(width, height))
  saving ||= window.setTimeout(save, SAVE_AFTER_MS)
}
export const knownShape = (url: string | null): number | null => (url ? known().get(url) ?? null : null)

/** How large a picture is stands in its first bytes. */
const HEAD = 'bytes=0-65535'
/** Looks up the shapes of covers on this PC that were never seen, without opening them: a shelf then stands right from its first moment. */
export async function learnShapes(urls: readonly (string | null)[]): Promise<void> {
  await Promise.all(urls.map(async (url) => {
    if (!isOnDisk(url) || known().has(url)) return
    const answer = await fetch(url, { headers: { Range: HEAD } }).catch(() => null)
    const size = answer?.ok ? imageSize(new Uint8Array(await answer.arrayBuffer())) : null
    if (size) noteShape(url, size.width, size.height)
  }))
}
const FEW = 8
/** The same for covers nobody sees yet, a few at a time while the window has nothing else to do. */
export async function learnLater(urls: readonly (string | null)[]): Promise<void> {
  const unknown = urls.filter((url) => isOnDisk(url) && !known().has(url))
  for (let at = 0; at < unknown.length; at += FEW) {
    await new Promise<void>((done) => { requestIdleCallback(() => done(), { timeout: 2000 }) })
    await learnShapes(unknown.slice(at, at + FEW))
  }
}
/** Covers that somebody or a lookup set, and first pages: a picture of a site may take its time. */
export const isOnDisk = (url: string | null): url is string => !!url && !url.startsWith('manga://web/')
