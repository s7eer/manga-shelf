/**
 * Works that cannot be read now, and why: a USB drive that is not plugged in, or a folder that is gone from a drive that is
 * there. For a drive nobody has to do anything but connect it, unless Windows gives it another letter.
 */
import { useEffect, useState } from 'react'
import type { Series } from '../../../shared/types'
import { hasBackend, useLibrary } from '../state/library'

export interface Away {
  drives: { name: string; works: Series[] }[]
  /** Their folder is not there, and its drive is. */
  gone: Series[]
}

const LETTER = /^[a-z]:/i
/** "Drive E:", or the name of a share on the network. */
export const driveName = (path: string): string => (LETTER.test(path) ? `Drive ${path.slice(0, 2).toUpperCase()}` : /^\\\\[^\\]+\\[^\\]+/.exec(path)?.[0] ?? path)

export async function whyAway(works: readonly Series[]): Promise<Away> {
  const states = await window.mangaShelf.fileStates(works.map(({ rootPath }) => rootPath), true).catch(() => [])
  const drives = new Map<string, Series[]>()
  const gone: Series[] = []
  for (const [index, series] of works.entries()) {
    const name = driveName(series.rootPath)
    if (states[index] === 'away') drives.set(name, [...(drives.get(name) ?? []), series])
    else gone.push(series)
  }
  return { drives: [...drives].map(([name, works]) => ({ name, works })), gone }
}

/** When their drive has another letter now: its name, which of these works lie there, and where the first of them does. */
export async function underOtherLetter(works: readonly Series[]): Promise<{ works: Series[]; place: string; name: string } | null> {
  const statesOf = (paths: string[]) => window.mangaShelf.fileStates(paths, true).catch(() => [])
  const under = (letter: string, { rootPath }: Series): string => `${letter}${rootPath.slice(1)}`
  for (const series of works.slice(0, 3)) {
    if (!LETTER.test(series.rootPath)) continue
    const letters = [...'CDEFGHIJKLMNOPQRSTUVWXYZAB']
    const states = await statesOf(letters.map((letter) => under(letter, series)))
    const letter = letters.find((_, index) => states[index] === 'there')
    if (!letter) continue
    const there = await statesOf(works.map((work) => under(letter, work)))
    const found = works.filter((_, index) => there[index] === 'there')
    if (found.length) return { works: found, place: under(letter, found[0]), name: `drive ${letter}:` }
  }
  return null
}

/** For a reader that cannot open a chapter: the name of the drive, when it is only not connected. `lost`: the chapter did not open. */
export function useAwayDrive(series: Series | undefined, lost: boolean): string | null {
  const [away, setAway] = useState<string | null>(null)
  const { missingSeries } = useLibrary()
  const missing = !!series && missingSeries.has(series.id)
  useEffect(() => {
    if (!lost || !missing || !hasBackend()) { setAway(null); return }
    let open = true
    void whyAway([series]).then(({ drives }) => { if (open) setAway(drives[0]?.name ?? null) })
    return () => { open = false }
  }, [lost, missing, series?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  return away
}
