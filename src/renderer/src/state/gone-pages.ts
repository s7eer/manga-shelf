/**
 * Works whose site says that it has no such page any more. Nothing new will be found there, so their bells go by the day of
 * the calendar again. Kept in the window's own storage: when that is lost, the next look says it once more.
 */
const KEY = 'manga-shelf.gone-pages'
const MOST = 500

let gone: Set<string> | null = null
function known(): Set<string> {
  if (gone) return gone
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '[]')
    gone = new Set((Array.isArray(raw) ? raw : []).filter((url): url is string => typeof url === 'string'))
  } catch { gone = new Set() }
  return gone
}

export const isGone = (url: string): boolean => known().has(url)

/** What the last look at a page said. A site in trouble says nothing about it. */
export function notePageThere(url: string, isThere: boolean): void {
  if (isGone(url) !== isThere) return
  if (isThere) known().delete(url)
  else known().add(url)
  try { window.localStorage.setItem(KEY, JSON.stringify([...known()].slice(-MOST))) } catch { /* It is only asked again. */ }
}
