/**
 * Which folder the enlarged pages of a chapter go to. The output folder is the
 * person's own choice and may hold anything: other scans of the same work, or a
 * second work with the same title. A folder counts as a chapter's own only when
 * the library says so; every other folder with something in it is left alone.
 */
import { promises as fsp } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import type { Library } from '../shared/types'
import { UPSCALED_VARIANT_NAME } from '../shared/variants'

export interface ChapterRef { seriesId: string; chapterKey: string }

/** Is this folder one that OneDrive sends to its cloud? It says itself where it is; the name is for a program that was started without knowing. */
function isInOneDrive(path: string, env: NodeJS.ProcessEnv): boolean {
  const inside = `${resolve(path).toLowerCase()}\\`
  return /\\onedrive(?: - [^\\]+)?\\/.test(inside)
    || [env.OneDrive, env.OneDriveConsumer, env.OneDriveCommercial].some((root) => !!root && inside.startsWith(`${resolve(root).toLowerCase()}\\`))
}

/**
 * Where enlarged chapters go as long as nobody has chosen a folder: beside Pictures. On new PCs Windows keeps Pictures in
 * OneDrive, and there a few chapters would fill what it holds for free. Then they go beside the person's other folders.
 */
export const defaultOutputRoot = ({ pictures, home, env }: { pictures: string; home: string; env: NodeJS.ProcessEnv }): string =>
  join(isInOneDrive(pictures, env) ? home : dirname(pictures), 'Manga Shelf Upscaled')

const SCRATCH = '.upscaling'

const keyOf = (path: string): string => resolve(path).toLowerCase()

/** Every folder of enlarged pages the library knows, and the chapters it belongs to. */
function knownFolders(library: Library): Map<string, ChapterRef[]> {
  const known = new Map<string, ChapterRef[]>()
  for (const series of library.series) {
    for (const chapter of [...series.chapters, ...(series.away ?? [])]) {
      const path = chapter.variants.find((variant) => variant.name === UPSCALED_VARIANT_NAME)?.absolutePath
      if (path) known.set(keyOf(path), [...(known.get(keyOf(path)) ?? []), { seriesId: series.id, chapterKey: chapter.key }])
    }
  }
  return known
}

/** True when this folder holds the enlarged pages of this chapter and of no other. */
export function isOwnFolder(library: Library, path: string, chapter: ChapterRef): boolean {
  const owners = knownFolders(library).get(keyOf(path)) ?? []
  return owners.length > 0 && owners.every((owner) => owner.seriesId === chapter.seriesId && owner.chapterKey === chapter.chapterKey)
}

/** Nothing there, or an empty folder (scratch of a job that was cut off does not count). */
export async function isFree(path: string): Promise<boolean> {
  try {
    return (await fsp.readdir(path)).every((name) => name === SCRATCH)
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT'
  }
}

/** "Chapter 1", "Chapter 1 (2)", "Chapter 1 (3)", …: the first of them with nothing in it. */
export async function freeFolder(path: string, taken: (path: string) => boolean = () => false): Promise<string> {
  for (let number = 1; ; number++) {
    const candidate = number === 1 ? path : `${path} (${number})`
    if (!taken(candidate) && (await isFree(candidate))) return candidate
  }
}

export interface FolderQuestion extends ChapterRef {
  outputRoot: string
  /** Names already made safe for Windows. */
  seriesName: string
  chapterName: string
  /** Chapters that wait or run: their folders are promised, though nothing is in them yet. */
  waiting: (ChapterRef & { outputDir: string })[]
}

/** The folder for one chapter: its own from last time, else a free one in the folder of its work. */
export async function chooseFolder(library: Library, question: FolderQuestion): Promise<string> {
  const { outputRoot, seriesName, chapterName, seriesId, chapterKey, waiting } = question
  const known = knownFolders(library)
  for (const job of waiting) known.set(keyOf(job.outputDir), [...(known.get(keyOf(job.outputDir)) ?? []), job])

  /** A work's folder may be used when it is new, or when what is known in it is this work's. */
  const isWorkFolder = async (path: string): Promise<boolean> => {
    const inside = [...known].filter(([folder]) => dirname(folder) === keyOf(path)).flatMap(([, owners]) => owners)
    return inside.length ? inside.every((owner) => owner.seriesId === seriesId) : isFree(path)
  }
  const plain = join(resolve(outputRoot), seriesName)
  // The end of a series' id is random: enough to tell two works of one title apart.
  const seriesDir = (await isWorkFolder(plain)) ? plain : `${plain} (${seriesId.replace(/[^\w-]/g, '').slice(-6)})`
  const wanted = join(seriesDir, chapterName)
  if (isOwnFolder(library, wanted, { seriesId, chapterKey })) return wanted
  return freeFolder(wanted, (path) => known.has(keyOf(path)))
}

/** The scratch folder of a job: always beside its result, never read from the saved queue. */
export const workFolderOf = (outputDir: string, jobId: string): string => join(dirname(outputDir), SCRATCH, jobId)

/** A result folder is always `<output>/<work>/<chapter>`. */
export const isResultFolder = (outputRoot: string, outputDir: string): boolean =>
  keyOf(dirname(dirname(resolve(outputDir)))) === keyOf(outputRoot) && basename(outputDir) !== SCRATCH && keyOf(outputDir) !== keyOf(outputRoot)
