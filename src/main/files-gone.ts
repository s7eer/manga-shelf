/**
 * Which files of the library are still where it knows them. Asked before chapters are taken in a second time: the
 * library's own may have been moved, and then the new ones are the work itself (shared/found-again.ts).
 *
 * A work has hundreds of files in one folder, so folders are read, not files asked for. A drive that is not connected
 * is asked about once (drives.ts), and everything on it is away and not gone.
 */
import { promises as fsp } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import type { FileState } from '../shared/found-again'
import { drives } from './drives'

export interface FileStatesOptions {
  /** Test seams. */
  isThere?: (path: string) => Promise<boolean>
  list?: (folder: string) => Promise<string[]>
  /** A drive that has not answered by then counts as not connected, for somebody waits for a dialog. One that sleeps takes up to ten seconds. */
  patienceMs?: number
}

/** Folders that are read together: a question to the disk holds one of the four threads that also read the pages. */
const AT_ONCE = 2

/** What lies in a folder; null when it is there but says nothing about itself, and then nobody claims that something is gone. */
async function namesIn(folder: string, list: (folder: string) => Promise<string[]>): Promise<ReadonlySet<string> | null> {
  try {
    return new Set((await list(folder)).map((name) => name.toLowerCase()))
  } catch (error) {
    return /^ENO(?:ENT|TDIR)$/.test((error as NodeJS.ErrnoException).code ?? '') ? new Set() : null
  }
}

/** The answer, or `false` when it takes too long. */
function inTime(answer: Promise<boolean>, ms: number): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined
  return Promise.race([answer, new Promise<boolean>((done) => { timer = setTimeout(() => done(false), ms) })]).finally(() => clearTimeout(timer))
}

export async function fileStates(
  paths: readonly string[], { isThere = (path) => drives.isThere(path), list = (folder) => fsp.readdir(folder), patienceMs }: FileStatesOptions = {}
): Promise<FileState[]> {
  const states: FileState[] = paths.map(() => 'there')
  const folders = new Map<string, { folder: string; files: number[] }>()
  for (const [index, path] of paths.entries()) {
    const folder = dirname(resolve(path))
    const known = folders.get(folder.toLowerCase())
    if (known) known.files.push(index)
    else folders.set(folder.toLowerCase(), { folder, files: [index] })
  }
  const line = [...folders.values()]
  const work = async (): Promise<void> => {
    for (let next = line.shift(); next; next = line.shift()) {
      const connected = await (patienceMs === undefined ? isThere(next.folder) : inTime(isThere(next.folder), patienceMs))
      const names = connected ? await namesIn(next.folder, list) : new Set<string>()
      if (names) for (const index of next.files) if (!names.has(basename(paths[index]).toLowerCase())) states[index] = connected ? 'gone' : 'away'
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, work))
  return states
}
