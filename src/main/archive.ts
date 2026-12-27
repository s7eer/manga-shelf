import { promises as fsp } from 'node:fs'
import type { FileHandle } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isPageName } from '../shared/scan-rules'
import { plainNumber, RAR_MAGIC, readRar, writePlainCopy, type RarArchive, type RarFile } from './archives/rar'
import { readAt, type PackedFile } from './archives/read-at'
import { isLocked, MAX_BLOCK, readSevenZip, SEVEN_ZIP_MAGIC, storedBlock, unpackedSize, unpackFile, unpackSevenZip, type SevenZip } from './archives/seven-zip'
import { canOpenRar, tarToZip } from './archives/system-tar'
import { isTarHeader, readTar } from './archives/tar-file'
import { UnpackedChapters } from './archives/unpacked'
import { epubPictures } from './novel/epub'
import { TORN_BYTES } from './picture-kind'
import { openArchive, readEntry, readEntryHead, readZipDirectory, ZipError, type ZipEntry } from './zip'

/**
 * Opens a comic archive of any kind and lists its files like those of a ZIP, so
 * the reader, covers, Enhance, translation and upscaling need to know only one.
 *
 * What an archive is, its first bytes say: many .cbr are ZIP files and the
 * reverse. ZIP and tar are read as they lie, and so are RAR and 7z when their
 * pictures are only stored. Packed ones are unpacked once into a folder of the
 * app's own (archives/unpacked.ts): RAR by the tar.exe of Windows, 7z by our own
 * reader. The folder of the manga is never written to.
 *
 * The archive comes from a stranger: its headers are read first, and it is
 * refused when it is locked, one part of a set, or absurdly large. Of the rest,
 * only pictures are taken.
 */
export interface ArchiveContents {
  entries: ZipEntry[]
  /** Only the names are known: the archive has not been unpacked yet. */
  packed: boolean
  /** The files are in reading order already; their names do not say it. */
  ordered?: boolean
}

const LOCKED = 'This archive is locked with a password. Unpack it and add the folder.'
const PART_OF_SET = 'This is one part of an archive that was split into several files. Unpack them together, then add the folder.'
const TOO_LARGE = 'This archive is too large for one chapter. Unpack it and add the folder.'
const DAMAGED = 'This archive is damaged. Download it again.'
const MEGABYTE = 1024 * 1024
/** All pictures of one archive together. */
const MAX_UNPACKED = 4096 * MEGABYTE
const MAX_PAGES = 5000

let chapters: UnpackedChapters | undefined
let folder = join(tmpdir(), 'manga-shelf-unpacked')

/** Where unpacked chapters are kept: a folder in the app's own data. */
export function setUnpackFolder(directory: string): void {
  folder = directory
  chapters = undefined
}
const unpacked = (): UnpackedChapters => (chapters ??= new UnpackedChapters(folder))

type Kind = 'rar' | '7z' | 'tar' | 'pdf' | 'web' | 'zip'

/** What the first bytes say. Everything unknown goes to the ZIP reader, which also finds a ZIP behind other bytes. */
export function kindOfArchive(head: Buffer): Kind {
  if (head.subarray(0, RAR_MAGIC.length).equals(RAR_MAGIC)) return 'rar'
  if (head.subarray(0, SEVEN_ZIP_MAGIC.length).equals(SEVEN_ZIP_MAGIC)) return '7z'
  if (head.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf'
  if (/^\s*<(?:!doctype html|html|head)/i.test(head.subarray(0, 200).toString('latin1'))) return 'web'
  return isTarHeader(head) ? 'tar' : 'zip'
}

/**
 * The files of an archive. With `unpack: false` an archive that would have to
 * be unpacked only gives its names, which is enough to count pages.
 */
export async function readArchive(path: string, unpack = true): Promise<ArchiveContents> {
  // A manga sold as a book: its pages are pictures, in the order the book shows them.
  if (/\.epub$/i.test(path)) return { entries: await epubPictures(path), packed: false, ordered: true }
  const file = await fsp.open(path, 'r')
  try {
    switch (kindOfArchive(await readAt(file, 0, 512))) {
      case 'rar': return await openRar(path, file, unpack)
      case '7z': return await openSevenZip(path, file, unpack)
      case 'tar': return { entries: (await readTar(file)).map((entry) => lying(entry, entry.data)), packed: false }
      case 'pdf': throw new ZipError('This file is a PDF with the name of an archive. Rename it so that it ends in .pdf.')
      case 'web': throw new ZipError('This file is a web page, not a comic: its download went wrong. Download it again.')
    }
  } finally {
    await file.close().catch(() => {})
  }
  return { entries: await readZipDirectory(path), packed: false }
}

/**
 * One page of an archive that has to be unpacked, without the rest of it. The
 * shelf wants a cover from each volume: unpacking them all for that would write
 * gigabytes, and push out the chapters that are being read.
 */
export async function unpackPage(path: string, name: string): Promise<Buffer> {
  const file = await fsp.open(path, 'r')
  try {
    const page = kindOfArchive(await readAt(file, 0, 512)) === 'rar' ? await rarPage(file, name) : await sevenZipPage(file, name)
    if (!page) throw new ZipError(DAMAGED)
    return page
  } finally {
    await file.close().catch(() => {})
  }
}

/** False when these entries point into an unpacked file that was cleared away since. Marks it as used otherwise. */
export async function stillUnpacked(entries: ZipEntry[]): Promise<boolean> {
  const file = entries.find((entry) => entry.file)?.file
  return !file || unpacked().inUse(file)
}

/** A file whose bytes lie in one piece, in the archive itself or in `file`. */
const lying = ({ name, size }: PackedFile, dataStart: number, file?: string): ZipEntry =>
  ({ name, size, compressedSize: size, method: 0, flags: 0, localOffset: 0, dataStart, ...(file ? { file } : {}) })
/** A page the archive names but does not have: the reader says so in its place, and the pages after it keep theirs. */
const lost = ({ name }: PackedFile, file?: string): ZipEntry => lying({ name, size: 0 }, 0, file)
const namesOnly = (files: PackedFile[]): ArchiveContents => ({ entries: files.map((entry) => lying(entry, 0)), packed: true })

const pagesOf = <T extends PackedFile>(files: T[]): T[] => files.filter((entry) => entry.size > 0 && isPageName(entry.name))

/** Refuses what no chapter looks like, before anything is unpacked. */
function checkSize(pages: PackedFile[]): number {
  const total = pages.reduce((sum, page) => sum + page.size, 0)
  if (pages.length > MAX_PAGES || total > MAX_UNPACKED) throw new ZipError(TOO_LARGE)
  return total
}

const isBlank = (bytes: Buffer): boolean => bytes.every((byte) => byte === 0)
/** The beginning of each page and the end of the file: a power cut leaves zeros from some point on, or in all of it. */
async function isWholeCopy(path: string, pages: ZipEntry[]): Promise<boolean> {
  const { handle, size } = await openArchive(path)
  try {
    if (isBlank(await readAt(handle, Math.max(0, size - TORN_BYTES), TORN_BYTES))) return false
    for (const page of pages) if (page.size > 0 && (page.dataStart ?? 0) < size && isBlank(await readEntryHead(handle, size, page, 16))) return false
    return true
  } finally {
    await handle.close()
  }
}

/** Tells one version of a file from the next, like the page lists do. */
async function stampOf(file: FileHandle): Promise<string> {
  const { size, mtimeMs } = await file.stat()
  return `${size}:${mtimeMs}`
}

/* ---------- RAR ---------- */

async function rarPages(file: FileHandle): Promise<{ archive: RarArchive; pages: RarFile[] }> {
  const archive = await readRar(file)
  const pages = pagesOf(archive.files.filter((entry) => !entry.directory))
  if (archive.locked || pages.some((page) => page.encrypted)) throw new ZipError(LOCKED)
  if (archive.volume || pages.some((page) => page.split)) throw new ZipError(PART_OF_SET)
  return { archive, pages }
}

/** What the program needs to give these pages. In an archive packed as one block that is every file up to the last of them. */
function neededFor(archive: RarArchive, pages: RarFile[]): RarFile[] {
  if (archive.version === 4 && archive.solid) {
    throw new ZipError('This CBR is packed as one block, which Windows cannot open. Save it as CBZ and it will work.')
  }
  const last = pages[pages.length - 1]
  return (archive.solid ? archive.files.slice(0, archive.files.indexOf(last) + 1).filter((entry) => !entry.directory) : pages).filter((entry) => entry.whole)
}

async function rarPage(file: FileHandle, name: string): Promise<Buffer | null> {
  const { archive, pages } = await rarPages(file)
  const page = pages.find((entry) => entry.name === name)
  if (!page?.whole) return null
  const keep = neededFor(archive, [page])
  return unpacked().aside(checkSize(keep), async (target) => {
    await unpackRar(file, archive, keep, target)
    const wanted = plainNumber(keep.indexOf(page))
    const entry = (await readZipDirectory(target)).find((found) => found.name === wanted)
    return entry && entry.size === page.size ? readEntry(target, entry) : null
  })
}

async function openRar(path: string, file: FileHandle, unpack: boolean): Promise<ArchiveContents> {
  const { archive, pages } = await rarPages(file)
  if (pages.every((page) => page.stored)) {
    return { entries: pages.map((page) => (page.whole && page.packed === page.size ? lying(page, page.data) : lost(page))), packed: false }
  }
  const total = checkSize(pages)
  const stamp = await stampOf(file)
  const isWhole = async (copy: string): Promise<boolean> => isWholeCopy(copy, await readZipDirectory(copy))
  if (!unpack && !(await unpacked().find(path, stamp, isWhole))) return namesOnly(pages)
  const keep = neededFor(archive, pages)
  const result = await unpacked().get(path, stamp, total, (target) => unpackRar(file, archive, keep, target), isWhole)
  const found = new Map((await readZipDirectory(result)).map((entry) => [entry.name, entry]))
  return {
    entries: pages.map((page) => {
      const entry = found.get(plainNumber(keep.indexOf(page)))
      return entry && entry.size === page.size ? { ...entry, name: page.name, file: result } : lost(page)
    }),
    packed: false
  }
}

async function unpackRar(file: FileHandle, archive: RarArchive, keep: RarFile[], target: string): Promise<void> {
  const copy = `${target}.rar`
  try {
    const out = await fsp.open(copy, 'w')
    try {
      await writePlainCopy(file, archive, keep, out)
    } finally {
      await out.close()
    }
    const size = keep.reduce((sum, entry) => sum + entry.size, 0)
    // A slow drive gets a second for every 5 MB; a ZIP adds less than 1 KB for each file.
    const result = await tarToZip(copy, target, { bytes: size + keep.length * 1024 + MEGABYTE, ms: 60_000 + size / 5000 })
    if (result === 'done') return
    if (result === 'too-large') throw new ZipError(DAMAGED)
    if (result === 'too-slow') throw new ZipError('This archive took too long to unpack. Unpack it with another program and add the folder.')
    if (!(await canOpenRar())) {
      throw new ZipError('The Windows on this PC cannot open RAR archives. Unpack the file with 7-Zip or WinRAR and add the folder, or save it as CBZ.')
    }
    // Some pages may still have come out whole: then those are shown.
    const some = await readZipDirectory(target).catch(() => [])
    if (!some.length) throw new ZipError(DAMAGED)
  } finally {
    await fsp.rm(copy, { force: true }).catch(() => {})
  }
}

/* ---------- 7z ---------- */

async function sevenZipPage(file: FileHandle, name: string): Promise<Buffer | null> {
  const archive = await readSevenZip(file)
  if (isLocked(archive)) throw new ZipError(LOCKED)
  const page = pagesOf(archive.files).find((entry) => entry.name === name)
  return page ? unpackFile(file, archive, page) : null
}

async function openSevenZip(path: string, file: FileHandle, unpack: boolean): Promise<ArchiveContents> {
  const archive = await readSevenZip(file)
  const pages = pagesOf(archive.files)
  if (isLocked(archive)) throw new ZipError(LOCKED)
  const blocks = [...new Set(pages.map((page) => page.block))].sort((a, b) => a - b)
  const direct = blocks.map((block) => storedBlock(archive, block))
  if (direct.every((start) => start !== null)) {
    const starts = new Map(blocks.map((block, index) => [block, direct[index]!]))
    return { entries: pages.map((page) => lying(page, starts.get(page.block)! + page.offset)), packed: false }
  }
  checkSize(pages)
  const total = blocks.reduce((sum, block) => sum + unpackedSize(archive, block), 0)
  if (total > MAX_UNPACKED || blocks.some((block) => unpackedSize(archive, block) > MAX_BLOCK)) throw new ZipError(TOO_LARGE)
  const starts = new Map<number, number>()
  blocks.reduce((at, block) => { starts.set(block, at); return at + unpackedSize(archive, block) }, 0)
  const pagesIn = (copy: string): ZipEntry[] => pages.map((page) => lying(page, starts.get(page.block)! + page.offset, copy))
  const stamp = await stampOf(file)
  const isWhole = (copy: string): Promise<boolean> => isWholeCopy(copy, pagesIn(copy))
  if (!unpack && !(await unpacked().find(path, stamp, isWhole))) return namesOnly(pages)
  const result = await unpacked().get(path, stamp, total, (target) => writeBlocks(file, archive, blocks, target), isWhole)
  const { size: written } = await fsp.stat(result)
  return { entries: pagesIn(result).map((page) => (page.dataStart! + page.size <= written ? page : lost(page))), packed: false }
}

async function writeBlocks(file: FileHandle, archive: SevenZip, blocks: number[], target: string): Promise<void> {
  const out = await fsp.open(target, 'w')
  try {
    await unpackSevenZip(file, archive, blocks, out)
    if ((await out.stat()).size === 0) throw new ZipError(DAMAGED)
  } finally {
    await out.close()
  }
}
