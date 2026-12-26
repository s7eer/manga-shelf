import { promises as fsp } from 'node:fs'
import { basename, join } from 'node:path'
import { openedKey, readOpenedPlace, type OpenedPlace } from '../../shared/opened'
import { isMissingError, readTextWithRetry, writeTextDurablySync } from '../fs-safe'

/** So many files are remembered, those that were read last. */
const MOST = 1000
/** A place moves with every page: it is written down once somebody rests, and when the app closes. */
const WRITE_MS = 1500

export interface KnownFile {
  path: string
  /** Absent for a folder, and for a file nobody has looked at. */
  size?: number
}

/**
 * Where reading stopped in files that are not in the library, in opened.json. Nothing else needs this file: without it
 * they open at their beginning.
 */
export class OpenedPlaces {
  readonly file: string
  private known: Map<string, OpenedPlace> | null = null
  private timer: NodeJS.Timeout | undefined

  constructor(directory: string, private readonly writeMs = WRITE_MS) {
    this.file = join(directory, 'opened.json')
  }

  /** What is remembered of these files. One that has another size now is another file; one that was moved is known by its name and size. */
  of(files: readonly KnownFile[]): OpenedPlace[] {
    const places = this.load()
    return files.flatMap(({ path, size }) => {
      const here = places.get(openedKey(path))
      if (here) return isOther(here, size) ? [] : [here]
      if (size === undefined) return []
      const name = basename(path).toLowerCase()
      const moved = [...places.values()].find((place) => place.size === size && basename(place.path).toLowerCase() === name)
      return moved ? [{ ...moved, path }] : []
    })
  }

  remember(raw: unknown): void {
    const place = readOpenedPlace(raw)
    if (!place) return
    const key = openedKey(place.path)
    const places = this.load()
    const old = places.get(key)
    // The last ones stand at the end.
    places.delete(key)
    places.set(key, place.size === undefined && old?.size !== undefined ? { ...place, size: old.size } : place)
    for (const first of places.keys()) {
      if (places.size <= MOST) break
      places.delete(first)
    }
    this.writeSoon()
    if (places.get(key)!.size === undefined) void this.measure(key, place.path)
  }

  /** Write now what is still waiting: the app closes. */
  flush(): void {
    if (!this.timer) return
    clearTimeout(this.timer)
    this.timer = undefined
    try {
      writeTextDurablySync(this.file, JSON.stringify({ version: 1, files: [...this.load().values()] }), { backup: false })
    } catch (error) {
      console.error('The places in opened files could not be saved', error)
    }
  }

  private async measure(key: string, path: string): Promise<void> {
    const stat = await fsp.stat(path).catch(() => null)
    const place = this.load().get(key)
    if (!stat?.isFile() || !place || place.size !== undefined) return
    place.size = stat.size
    this.writeSoon()
  }

  private writeSoon(): void {
    this.timer ??= setTimeout(() => this.flush(), this.writeMs)
  }

  private load(): Map<string, OpenedPlace> {
    if (this.known) return this.known
    let files: unknown
    try {
      files = (JSON.parse(readTextWithRetry(this.file)) as { files?: unknown } | null)?.files
    } catch (error) {
      if (!isMissingError(error)) console.error('The places in opened files could not be read', error)
    }
    const places = (Array.isArray(files) ? files : []).flatMap((entry) => readOpenedPlace(entry) ?? [])
    return (this.known = new Map(places.sort((a, b) => a.at - b.at).slice(-MOST).map((place) => [openedKey(place.path), place])))
  }
}

/** A book that has grown is still the same: its chapters are found by their names. */
const isOther = ({ path, size: before }: OpenedPlace, size: number | undefined): boolean =>
  before !== undefined && size !== undefined && before !== size && !/\.(?:epub|txt)$/i.test(path)
