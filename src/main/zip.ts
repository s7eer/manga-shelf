import { createReadStream, promises as fsp } from 'node:fs'
import { PassThrough, pipeline, Transform, type Readable } from 'node:stream'
import { constants as zlibConstants, createInflateRaw, inflateRawSync } from 'node:zlib'

/**
 * A small read-only ZIP reader (CBZ files are ZIP archives). It reads the central
 * directory and individual entries with file-handle range reads, so an archive is
 * never loaded into memory as a whole. Stored (0) and deflated (8) entries are
 * supported, plus ZIP64 archives. Nothing is ever written.
 */

export interface ZipEntry {
  /** Path inside the archive, with forward slashes. */
  name: string
  method: number
  flags: number
  compressedSize: number
  /** Uncompressed size. */
  size: number
  /** Offset of the local file header. */
  localOffset: number
  /** Where the bytes really lie, when that is not the archive itself (an unpacked CBR, see archive.ts). */
  file?: string
  /** Offset of the bytes, when it is known without a local header (RAR, 7z and tar). */
  dataStart?: number
  /** The checksum of the uncompressed bytes, for whoever wants to be sure of them. */
  crc?: number
}

/** A problem with the archive itself; the message is safe to show to people. */
export class ZipError extends Error {}

const DAMAGED = 'This archive is damaged or is not a ZIP/CBZ file. Download it again.'
const SIG_EOCD = 0x06054b50
const SIG_EOCD64 = 0x06064b50
const SIG_LOCATOR64 = 0x07064b50
const SIG_CENTRAL = 0x02014b50
const SIG_LOCAL = 0x04034b50
/** Archives with a bigger central directory than this are refused (≈ 600 000 entries). */
const MAX_DIRECTORY_BYTES = 64 * 1024 * 1024
/** No single page may inflate to more than this (zip-bomb guard). */
export const MAX_ENTRY_BYTES = 512 * 1024 * 1024

type Handle = Awaited<ReturnType<typeof fsp.open>>

async function readAt(handle: Handle, position: number, length: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length)
  let done = 0
  while (done < length) {
    const { bytesRead } = await handle.read(buffer, done, length - done, position + done)
    if (bytesRead === 0) break
    done += bytesRead
  }
  return done === length ? buffer : buffer.subarray(0, done)
}

const u64 = (buffer: Buffer, at: number): number => Number(buffer.readBigUInt64LE(at))

const utf8 = new TextDecoder('utf-8', { fatal: true })
function decodeName(raw: Buffer, isUtf8: boolean): string {
  if (isUtf8) return raw.toString('utf8')
  try {
    // Many tools write UTF-8 without setting the flag; fall back to Latin-1 otherwise.
    return utf8.decode(raw)
  } catch {
    return raw.toString('latin1')
  }
}

/** Read the central directory of the archive at `path`. Throws ZipError for damaged archives. */
export async function readZipDirectory(path: string): Promise<ZipEntry[]> {
  const handle = await fsp.open(path, 'r')
  try {
    return await readDirectory(handle)
  } finally {
    await handle.close().catch(() => {})
  }
}

async function readDirectory(handle: Handle): Promise<ZipEntry[]> {
  const { size: fileSize } = await handle.stat()
  if (fileSize < 22) throw new ZipError(DAMAGED)
  const tailLength = Math.min(fileSize, 22 + 0xffff)
  const tailStart = fileSize - tailLength
  const tail = await readAt(handle, tailStart, tailLength)
  let eocd = -1
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tail.readUInt32LE(i) === SIG_EOCD) { eocd = i; break }
  }
  if (eocd < 0) throw new ZipError(DAMAGED)

  let count = tail.readUInt16LE(eocd + 10)
  let directorySize = tail.readUInt32LE(eocd + 12)
  let directoryOffset = tail.readUInt32LE(eocd + 16)
  if (count === 0xffff || directorySize === 0xffffffff || directoryOffset === 0xffffffff) {
    const locatorAt = eocd - 20
    if (locatorAt >= 0 && tail.readUInt32LE(locatorAt) === SIG_LOCATOR64) {
      const eocd64Offset = u64(tail, locatorAt + 8)
      const eocd64 = await readAt(handle, eocd64Offset, 56)
      if (eocd64.length < 56 || eocd64.readUInt32LE(0) !== SIG_EOCD64) throw new ZipError(DAMAGED)
      count = u64(eocd64, 32)
      directorySize = u64(eocd64, 40)
      directoryOffset = u64(eocd64, 48)
    }
  }
  if (count === 0) return []
  if (directorySize > MAX_DIRECTORY_BYTES || directoryOffset + directorySize > fileSize) throw new ZipError(DAMAGED)

  const directory = await readAt(handle, directoryOffset, directorySize)
  const entries: ZipEntry[] = []
  let at = 0
  for (let i = 0; i < count; i++) {
    if (at + 46 > directory.length || directory.readUInt32LE(at) !== SIG_CENTRAL) throw new ZipError(DAMAGED)
    const flags = directory.readUInt16LE(at + 8)
    const method = directory.readUInt16LE(at + 10)
    let compressedSize = directory.readUInt32LE(at + 20)
    let size = directory.readUInt32LE(at + 24)
    const nameLength = directory.readUInt16LE(at + 28)
    const extraLength = directory.readUInt16LE(at + 30)
    const commentLength = directory.readUInt16LE(at + 32)
    let localOffset = directory.readUInt32LE(at + 42)
    const nameStart = at + 46
    const extraStart = nameStart + nameLength
    const next = extraStart + extraLength + commentLength
    if (next > directory.length) throw new ZipError(DAMAGED)

    // ZIP64 extended information: only the fields that overflowed are present, in this order.
    if (size === 0xffffffff || compressedSize === 0xffffffff || localOffset === 0xffffffff) {
      let extra = extraStart
      while (extra + 4 <= extraStart + extraLength) {
        const id = directory.readUInt16LE(extra)
        const length = directory.readUInt16LE(extra + 2)
        if (id === 0x0001) {
          let field = extra + 4
          const end = field + length
          if (size === 0xffffffff && field + 8 <= end) { size = u64(directory, field); field += 8 }
          if (compressedSize === 0xffffffff && field + 8 <= end) { compressedSize = u64(directory, field); field += 8 }
          if (localOffset === 0xffffffff && field + 8 <= end) { localOffset = u64(directory, field) }
          break
        }
        extra += 4 + length
      }
    }

    const name = decodeName(directory.subarray(nameStart, extraStart), (flags & 0x800) !== 0).replace(/\\/g, '/')
    if (!name.endsWith('/')) entries.push({ name, method, flags, compressedSize, size, localOffset, crc: directory.readUInt32LE(at + 16) })
    at = next
  }
  return entries
}

/** Why an entry cannot be read, or null when it can. */
export function unsupportedReason(entry: ZipEntry): string | null {
  if (entry.flags & 0x1) return 'This archive is password protected.'
  if (entry.method !== 0 && entry.method !== 8) return 'This archive uses a compression method Manga Shelf cannot read.'
  if (entry.size > MAX_ENTRY_BYTES) return 'A page in this archive is too large.'
  return null
}

/** Absolute offset of the entry's compressed data (after its local header). */
async function dataOffset(handle: Handle, entry: ZipEntry, fileSize: number): Promise<number> {
  if (entry.dataStart !== undefined) {
    if (entry.dataStart + entry.compressedSize > fileSize) throw new ZipError(DAMAGED)
    return entry.dataStart
  }
  const header = await readAt(handle, entry.localOffset, 30)
  if (header.length < 30 || header.readUInt32LE(0) !== SIG_LOCAL) throw new ZipError(DAMAGED)
  const start = entry.localOffset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28)
  if (start + entry.compressedSize > fileSize) throw new ZipError(DAMAGED)
  return start
}

export interface EntryLocation {
  /** Absolute offset of the compressed data. */
  start: number
}

export async function locateEntry(path: string, entry: ZipEntry): Promise<EntryLocation> {
  const reason = unsupportedReason(entry)
  if (reason) throw new ZipError(reason)
  const handle = await fsp.open(entry.file ?? path, 'r')
  try {
    const { size } = await handle.stat()
    return { start: await dataOffset(handle, entry, size) }
  } finally {
    await handle.close().catch(() => {})
  }
}

/** Stops a stream after `limit` bytes. */
function limitTo(limit: number): Transform {
  let seen = 0
  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      if (seen >= limit) return callback()
      const room = limit - seen
      seen += chunk.length
      callback(null, chunk.length > room ? chunk.subarray(0, room) : chunk)
    }
  })
}

/**
 * Stream an entry's uncompressed bytes. For stored entries an inclusive byte
 * range (`start`/`end` of the uncompressed data) may be given. Errors (a damaged
 * archive, a file that disappeared) end the returned stream with an error; they
 * never throw out of band.
 */
export async function openEntryStream(archive: string, entry: ZipEntry, range?: { start: number; end: number }): Promise<Readable> {
  const { start } = await locateEntry(archive, entry)
  const path = entry.file ?? archive
  if (entry.method === 0) {
    const from = start + (range?.start ?? 0)
    const to = start + (range ? range.end : entry.size - 1)
    if (entry.size === 0) return emptyStream()
    return createReadStream(path, { start: from, end: to })
  }
  const output = new PassThrough()
  if (entry.compressedSize === 0) { output.end(); return output }
  pipeline(
    createReadStream(path, { start, end: start + entry.compressedSize - 1 }),
    createInflateRaw(),
    limitTo(Math.min(entry.size, MAX_ENTRY_BYTES)),
    output,
    () => { /* errors reach `output`; nothing else to clean up */ }
  )
  return output
}

function emptyStream(): Readable {
  const empty = new PassThrough()
  empty.end()
  return empty
}

/** The whole entry as a buffer (for small entries and tests). */
export async function readEntry(path: string, entry: ZipEntry): Promise<Buffer> {
  const stream = await openEntryStream(path, entry)
  const chunks: Buffer[] = []
  for await (const chunk of stream) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks)
}

/**
 * The first `maxBytes` uncompressed bytes of an entry (for reading image headers),
 * or fewer if the entry is shorter. Returns an empty buffer when the data is unreadable.
 */
export async function readEntryHead(handle: Handle, fileSize: number, entry: ZipEntry, maxBytes: number): Promise<Buffer> {
  if (unsupportedReason(entry)) return Buffer.alloc(0)
  try {
    const start = await dataOffset(handle, entry, fileSize)
    if (entry.method === 0) return await readAt(handle, start, Math.min(maxBytes, entry.size))
    // Image data barely compresses, so maxBytes of input gives about maxBytes of output.
    const compressed = await readAt(handle, start, Math.min(entry.compressedSize, maxBytes + 1024))
    const inflate = (input: Buffer) => inflateRawSync(input, { finishFlush: zlibConstants.Z_SYNC_FLUSH, maxOutputLength: 32 * 1024 * 1024 })
    let inflated: Buffer
    try {
      inflated = inflate(compressed)
    } catch {
      // Unusually compressible data would inflate past the cap: a smaller slice still holds the header.
      inflated = inflate(compressed.subarray(0, 4096))
    }
    return inflated.subarray(0, maxBytes)
  } catch {
    return Buffer.alloc(0)
  }
}

export async function openArchive(path: string): Promise<{ handle: Handle; size: number }> {
  const handle = await fsp.open(path, 'r')
  try {
    const { size } = await handle.stat()
    return { handle, size }
  } catch (error) {
    await handle.close().catch(() => {})
    throw error
  }
}
