import { promises as fsp } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { imageSize } from '../shared/image-size'
import { isPageName, naturalCompare } from '../shared/scan-rules'
import type { ImagePage, PageList } from '../shared/types'
import { openArchive, readEntryHead, readZipDirectory, unsupportedReason, ZipError, type ZipEntry } from './zip'

/** Pages of CBZ/ZIP archives and image folders (read-only). */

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
  if (code === 'EACCES' || code === 'EPERM') return new Error('Windows did not allow Manga Shelf to read this chapter.')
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
}

const archiveCache = new Map<string, ArchivePages>()
const ARCHIVE_CACHE_SIZE = 8

async function stampOf(path: string): Promise<string> {
  const stat = await fsp.stat(path)
  if (!stat.isFile()) throw new ZipError('This chapter is not a file.')
  return `${stat.size}:${stat.mtimeMs}`
}

/** The image entries of an archive in reading order (cached per file version). */
export async function archivePages(path: string): Promise<ZipEntry[]> {
  const key = resolve(path).toLowerCase()
  const stamp = await stampOf(path)
  const cached = archiveCache.get(key)
  if (cached && cached.stamp === stamp) {
    archiveCache.delete(key)
    archiveCache.set(key, cached)
    return cached.entries
  }
  const all = await readZipDirectory(path)
  const images = all.filter((entry) => isPageName(entry.name))
  const readable = images.filter((entry) => !unsupportedReason(entry))
  if (images.length && !readable.length) throw new ZipError(unsupportedReason(images[0])!)
  const entries = readable.sort((a, b) => naturalCompare(a.name, b.name))
  archiveCache.set(key, { stamp, entries })
  while (archiveCache.size > ARCHIVE_CACHE_SIZE) archiveCache.delete(archiveCache.keys().next().value as string)
  return entries
}

async function listArchive(path: string): Promise<PageList> {
  const entries = await archivePages(path)
  if (!entries.length) throw new ZipError('This archive has no pages (no JPG, PNG, WebP, GIF or AVIF images).')
  const { handle, size } = await openArchive(path)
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

async function listFolder(folder: string): Promise<PageList> {
  const names = await folderImages(folder)
  if (!names.length) throw new Error('This folder has no pages (no JPG, PNG, WebP, GIF or AVIF images).')
  const pages = await mapLimited(names, CONCURRENCY, async (name): Promise<ImagePage> => {
    const path = join(folder, name)
    try {
      let head = await readHead(path, HEAD_BYTES)
      let dimensions = imageSize(head)
      if (!dimensions && head.length === HEAD_BYTES) {
        head = await readHead(path, HEAD_BYTES_RETRY)
        dimensions = imageSize(head)
      }
      return { url: imagePageUrl(path), ...(dimensions && { width: dimensions.width, height: dimensions.height }) }
    } catch {
      // Unreadable file: still a page; the reader shows a "could not show this page" sheet.
      return { url: imagePageUrl(path) }
    }
  })
  return { pages }
}

export async function listPages(kind: 'zip' | 'images', path: string): Promise<PageList> {
  try {
    if (kind === 'zip') {
      if (!/^\.(cbz|zip)$/i.test(extname(path))) throw new Error('This is not a CBZ or ZIP file.')
      return await listArchive(path)
    }
    return await listFolder(path)
  } catch (error) {
    throw friendlyError(error)
  }
}
