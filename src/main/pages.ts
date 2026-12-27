import { promises as fsp } from 'node:fs'
import { join, resolve } from 'node:path'
import { imageSize } from '../shared/image-size'
import { ARCHIVE_FILE, isPageName, naturalCompare, PAGED_FILE } from '../shared/scan-rules'
import type { ImagePage, PageList } from '../shared/types'
import { readArchive, stillUnpacked, unpackPage } from './archive'
import { openArchive, readEntry, readEntryHead, unsupportedReason, ZipError, type ZipEntry } from './zip'

/** Pages of archives (CBZ, CBR, CB7, CBT) and image folders (read-only). */

const HEAD_BYTES = 64 * 1024
/** JPEGs with a big EXIF block (embedded thumbnails) put the frame header later. */
const HEAD_BYTES_RETRY = 512 * 1024
const CONCURRENCY = 8

export const zipPageUrl = (archive: string, index: number): string => `manga://zip/${encodeURIComponent(archive)}/${index}`
export const imagePageUrl = (path: string): string => `manga://img/${encodeURIComponent(path)}`

/** A message people can understand for anything that goes wrong opening a chapter. */
export function friendlyError(error: unknown): Error {
  if (error instanceof ZipError) return error
  const code = (error as NodeJS.ErrnoException | undefined)?.code
  if (code === 'ENOENT' || code === 'ENOTDIR') return new Error('This chapter can no longer be found. Was it moved or deleted?')
  if (code === 'EACCES' || code === 'EPERM') return new Error('Windows did not allow Manga Shelf to read this chapter. Check its permissions.')
  if (code === 'EBUSY') return new Error('This chapter is in use by another program. Try again in a moment.')
  if (error instanceof Error && error.message.startsWith('This ')) return error
  return new Error('This chapter could not be read.')
}

async function mapLimited<T, R>(items: T[], limit: number, run: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const index = next++
      results[index] = await run(items[index], index)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}

/* ---------- archives ---------- */

interface ArchivePages {
  /** File identity when listed; a changed file is listed again. */
  stamp: string
  /** Image entries in reading order; the page URL index points into this list. */
  entries: ZipEntry[]
  /** Only the names are known: the archive was not unpacked, because nobody reads it yet. */
  packed: boolean
  /** Archives and PDFs that lie in this one: a whole series in one file. */
  inside: number
}

const archiveCache = new Map<string, ArchivePages>()
const ARCHIVE_CACHE_SIZE = 8

async function stampOf(path: string): Promise<string> {
  const stat = await fsp.stat(path)
  if (!stat.isFile()) throw new ZipError('This chapter is not a file.')
  return `${stat.size}:${stat.mtimeMs}`
}

async function pagesOfArchive(path: string, unpack: boolean): Promise<ArchivePages> {
  const key = resolve(path).toLowerCase()
  const stamp = await stampOf(path)
  const cached = archiveCache.get(key)
  if (cached && cached.stamp === stamp && (!unpack || !cached.packed) && await stillUnpacked(cached.entries)) {
    archiveCache.delete(key)
    archiveCache.set(key, cached)
    return cached
  }
  const { entries: all, packed, ordered } = await readArchive(path, unpack)
  const images = all.filter((entry) => isPageName(entry.name))
  const readable = images.filter((entry) => !unsupportedReason(entry))
  if (images.length && !readable.length) throw new ZipError(unsupportedReason(images[0])!)
  const found: ArchivePages = {
    stamp, packed, entries: ordered ? readable : readable.sort((a, b) => naturalCompare(a.name, b.name)),
    inside: all.filter(({ name }) => ARCHIVE_FILE.test(name) || /\.pdf$/i.test(name)).length
  }
  archiveCache.set(key, found)
  while (archiveCache.size > ARCHIVE_CACHE_SIZE) archiveCache.delete(archiveCache.keys().next().value as string)
  return found
}

/** The image entries of an archive in reading order (cached per file version). */
export const archivePages = async (path: string): Promise<ZipEntry[]> => (await pagesOfArchive(path, true)).entries

/** One page by its number, from 0, without unpacking the others: for covers. Null when there is no such page. */
export async function pageAlone(path: string, index: number): Promise<{ name: string; bytes: Buffer } | null> {
  const { entries, packed } = await pagesOfArchive(path, false)
  const entry = entries[index]
  if (!entry) return null
  return { name: entry.name, bytes: packed ? await unpackPage(path, entry.name) : await readEntry(path, entry) }
}

async function listArchive(path: string, unpack: boolean): Promise<PageList> {
  const { entries, packed, inside } = await pagesOfArchive(path, unpack)
  if (!entries.length && inside) throw new ZipError(`This archive holds ${inside === 1 ? 'another file' : `${inside} other files`} with pages, and none itself. Unpack it into a folder, then add that folder.`)
  if (!entries.length) throw new ZipError('This archive has no pages (no JPG, PNG, WebP, GIF or AVIF images).')
  if (packed) return { pages: entries.map((_, index) => ({ url: `${zipPageUrl(path, index)}?alone` })), packed }
  const { handle, size } = await openArchive(entries.find((entry) => entry.file)?.file ?? path)
  try {
    const pages = await mapLimited(entries, CONCURRENCY, async (entry, index): Promise<ImagePage> => {
      let dimensions = imageSize(await readEntryHead(handle, size, entry, HEAD_BYTES))
      if (!dimensions && entry.size > HEAD_BYTES) dimensions = imageSize(await readEntryHead(handle, size, entry, HEAD_BYTES_RETRY))
      return { url: zipPageUrl(path, index), ...(dimensions && { width: dimensions.width, height: dimensions.height }) }
    })
    return { pages }
  } finally {
    await handle.close().catch(() => {})
  }
}

/* ---------- image folders ---------- */

/** Image file names directly inside `folder`, in reading order. */
export async function folderImages(folder: string): Promise<string[]> {
  const entries = await fsp.readdir(folder, { withFileTypes: true })
  return entries
    .filter((entry) => entry.isFile() && isPageName(entry.name))
    .map((entry) => entry.name)
    .sort(naturalCompare)
}

async function readHead(path: string, bytes: number): Promise<Buffer> {
  const handle = await fsp.open(path, 'r')
  try {
    const buffer = Buffer.alloc(bytes)
    const { bytesRead } = await handle.read(buffer, 0, bytes, 0)
    return buffer.subarray(0, bytesRead)
  } finally {
    await handle.close().catch(() => {})
  }
}

/** How large the picture in a file is, as its first bytes say it; null when they do not. */
export async function pictureFileSize(path: string): Promise<{ width: number; height: number } | null> {
  const head = await readHead(path, HEAD_BYTES)
  const size = imageSize(head) ?? (head.length === HEAD_BYTES ? imageSize(await readHead(path, HEAD_BYTES_RETRY)) : null)
  return size && { width: size.width, height: size.height }
}

async function listFolder(folder: string): Promise<PageList> {
  const names = await folderImages(folder)
  if (!names.length) throw new Error('This folder has no pages (no JPG, PNG, WebP, GIF or AVIF images).')
  const pages = await mapLimited(names, CONCURRENCY, async (name): Promise<ImagePage> => {
    const path = join(folder, name)
    try {
      return { url: imagePageUrl(path), ...await pictureFileSize(path) }
    } catch {
      // Unreadable file: still a page; the reader shows a "could not show this page" sheet.
      return { url: imagePageUrl(path) }
    }
  })
  return { pages }
}

/**
 * `quietly` is for work in the background, such as counting pages on the shelf:
 * an archive that would have to be unpacked for it is left packed.
 */
export async function listPages(kind: 'zip' | 'images', path: string, quietly = false): Promise<PageList> {
  try {
    if (kind === 'zip') {
      if (!PAGED_FILE.test(path)) throw new Error('This is not a comic archive.')
      return await listArchive(path, !quietly)
    }
    return await listFolder(path)
  } catch (error) {
    throw friendlyError(error)
  }
}
