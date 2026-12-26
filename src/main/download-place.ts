/**
 * The folder that chapters from sites are saved in is the person's own choice, and can be changed. The one before goes
 * on being looked through for what lies in it, unless it is gone and nothing of the library lies there: then it would
 * only be missed, with a message at every start.
 */
import { promises as fsp } from 'node:fs'
import { samePath } from '../shared/download-folders'
import type { Library } from '../shared/types'
import { drives, type Drives } from './drives'
import { isPathInside } from './upscaler'

/** Does anything the library knows lie in this folder, whether it is there at the moment or not? */
export function holdsWorks({ series }: Pick<Library, 'series'>, folder: string): boolean {
  const lies = (path: string | undefined): boolean => !!path && (samePath(folder, path) || isPathInside(folder, path))
  return series.some((work) => (!work.web && lies(work.rootPath)) || [...work.chapters, ...(work.away ?? [])]
    .some((chapter) => lies(chapter.absolutePath) || chapter.variants.some((variant) => lies(variant.absolutePath))))
}

/** Is the folder there? A computer on the network that does not answer in time is not gone. */
export function isThere(folder: string, withinMs = 3000): Promise<boolean> {
  const answer = drives.isThere(folder).then((drive) => drive && fsp.stat(folder).then((stat) => stat.isDirectory(), () => false))
  return Promise.race([answer, new Promise<boolean>((done) => { setTimeout(() => done(true), withinMs).unref() })])
}

/** The number the drive of a folder got when it was formatted: Windows gives it other letters, but not another number. Null when the folder is not there, or takes too long to answer. */
export function driveNumber(folder: string, withinMs = 3000, places: Pick<Drives, 'isThere'> = drives): Promise<number | null> {
  const answer = places.isThere(folder).then((there) => (there ? fsp.stat(folder).then((stat) => (stat.isDirectory() ? stat.dev : null), () => null) : null))
  return Promise.race([answer, new Promise<null>((done) => { setTimeout(() => done(null), withinMs).unref() })])
}

/**
 * A USB drive gets another letter now and then: the folder is looked for at the same place on the drive with this number. A
 * copy of it on another drive, such as a backup, is not the folder somebody chose.
 */
export async function withOtherLetter(folder: string, drive: number, numberOf: (folder: string) => Promise<number | null> = driveNumber): Promise<string | null> {
  const own = /^([a-z]):/i.exec(folder)?.[1].toUpperCase()
  if (!own) return null
  for (const letter of 'CDEFGHIJKLMNOPQRSTUVWXYZAB') {
    const at = `${letter}${folder.slice(1)}`
    if (letter !== own && await numberOf(at) === drive) return at
  }
  return null
}

/** The folder before the chosen one is no use to anybody any more. */
export const isLeftOver = async (before: string, library: Pick<Library, 'series'>): Promise<boolean> =>
  !holdsWorks(library, before) && !(await isThere(before))
