/**
 * One work was shown where it lies now. Whoever buys a larger drive moves the whole shelf, and must not show forty
 * folders one by one: the works that lay beside it, and are not found any more, are looked for as far from it as before.
 */
import { isLoose } from '../../../shared/loose-files'
import { moveDoubts, otherPlaces } from '../../../shared/moved-work'
import type { ScanResult, Series } from '../../../shared/types'
import { lostFilesOf, takeAgain, type Doing, type Moved } from '../state/found-again'
import { scanWork } from '../state/scan-work'

/** Works that are looked at together. */
const AT_ONCE = 4

/** The works that lost their files, each with what is in the place where it should be now. Nothing is found on a doubt. */
async function findOthers(works: readonly Series[], old: string, now: string): Promise<{ series: Series; scan: ScanResult }[]> {
  const local = works.filter((series) => !series.web)
  const states = await window.mangaShelf.fileStates(local.map(({ rootPath }) => rootPath), true)
  // The folder of single files can be there without them.
  const away = local.filter((series, index) => states[index] !== 'there' || isLoose(series))
  const wanted = away.flatMap((series) => otherPlaces(series.rootPath, old, now).map((place) => ({ series, place })))
  if (!wanted.length) return []
  const there = await window.mangaShelf.fileStates(wanted.map(({ place }) => place), true)
  const line = wanted.filter((_, index) => there[index] === 'there')
  const lost = await lostFilesOf([...new Set(line.map(({ series }) => series))], true)
  const found = new Map<Series, ScanResult>()
  const look = async (): Promise<void> => {
    for (let next = line.shift(); next; next = line.shift()) {
      const { series, place } = next
      if (found.has(series) || !lost.get(series.id)?.all) continue
      const scan = await scanWork(series, undefined, place).catch(() => null)
      if (scan?.chapters.length && !found.has(series) && moveDoubts(series, scan, works) === null) found.set(series, scan)
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, look))
  return [...found].map(([series, scan]) => ({ series, scan }))
}

/** Reads the works that lay beside this one from their new places too. */
export async function moveOthers(actions: Doing, works: readonly Series[], old: string, now: string): Promise<Moved[]> {
  const found = await findOthers(works, old, now).catch((error) => { console.error('Looking for the other works failed', error); return [] })
  const lost = await lostFilesOf(found.map(({ series }) => series), true)
  return found.map(({ series, scan }) => takeAgain(actions, scan, { series, whole: true, lost: lost.get(series.id)! }))
}
