import type { FileHandle } from 'node:fs/promises'
import { crc32 } from 'node:zlib'
import { ZipError } from '../zip'
import { readAt, type PackedFile } from './read-at'

/**
 * What a RAR archive (CBR) says about itself, read from its headers: names,
 * sizes, and whether it can be opened at all. Nothing is unpacked here. The
 * formats are described in rarlab.com/technote.htm (RAR 5) and in the technote
 * of RAR 4.
 *
 * `writePlainCopy` makes a copy in which every file has a plain number for a
 * name. Windows' own tar.exe leaves out every file whose name is not in the
 * PC's own alphabet (Arabic, Japanese) and even crashes on it, so it must never
 * see the real names.
 */
export interface RarFile extends PackedFile {
  packed: number
  /** Where the packed bytes begin. */
  data: number
  /** Not packed at all: the bytes can be read straight from the archive. */
  stored: boolean
  encrypted: boolean
  /** Goes on in another file of a set (.part2.rar). */
  split: boolean
  directory: boolean
  /** False when the archive ends before this file does. */
  whole: boolean
  /** The header, as it stands in the archive. */
  header: Buffer
}

export interface RarArchive {
  version: 4 | 5
  /** One block for all files: a file needs everything before it. */
  solid: boolean
  /** Even the names are behind a password. */
  locked: boolean
  /** One of a set of files. */
  volume: boolean
  /** The first header after the signature, needed for a copy. */
  main: Buffer
  files: RarFile[]
}

export const RAR_MAGIC = Buffer.from('526172211a07', 'hex')
const MAGIC4 = Buffer.from('526172211a0700', 'hex')
const MAGIC5 = Buffer.from('526172211a070100', 'hex')
const DAMAGED = 'This archive is damaged. Download it again.'
const MAX_HEADER = 2 * 1024 * 1024
const MAX_FILES = 20_000

/** The numbers of RAR 5: seven bits in a byte, lowest first. */
class Vints {
  constructor(private readonly bytes: Buffer, public at: number) {}

  next(): number {
    let value = 0
    let factor = 1
    for (let i = 0; i < 10; i++) {
      if (this.at >= this.bytes.length) break
      const byte = this.bytes[this.at++]
      value += (byte & 0x7f) * factor
      if (byte < 0x80) return value
      factor *= 128
    }
    throw new ZipError(DAMAGED)
  }
}

const vint = (value: number): Buffer => {
  const out: number[] = []
  do {
    const low = value % 128
    value = Math.floor(value / 128)
    out.push(value ? low | 0x80 : low)
  } while (value)
  return Buffer.from(out)
}
const u32 = (value: number): Buffer => { const bytes = Buffer.alloc(4); bytes.writeUInt32LE(value >>> 0); return bytes }
const plainPath = (name: string): string => name.replace(/\\/g, '/').replace(/\0.*$/s, '')

export async function readRar(file: FileHandle): Promise<RarArchive> {
  const { size } = await file.stat()
  const start = await readAt(file, 0, 8)
  if (start.equals(MAGIC5)) return readRar5(file, size)
  if (start.subarray(0, 7).equals(MAGIC4)) return readRar4(file, size)
  throw new ZipError(DAMAGED)
}

/** The fields every RAR 5 header begins with. */
function openHeader5(header: Buffer): { fields: Vints; type: number; flags: number; extra: number; data: number } {
  const fields = new Vints(header, 4)
  fields.next() // its size
  const type = fields.next()
  const flags = fields.next()
  const extra = flags & 1 ? fields.next() : 0
  const data = flags & 2 ? fields.next() : 0
  return { fields, type, flags, extra, data }
}

async function readRar5(file: FileHandle, size: number): Promise<RarArchive> {
  const archive: RarArchive = { version: 5, solid: false, locked: false, volume: false, main: Buffer.alloc(0), files: [] }
  for (let at = 8; at + 7 < size;) {
    const head = new Vints(await readAt(file, at, 16), 4)
    const length = head.next()
    if (length < 2 || length > MAX_HEADER) throw new ZipError(DAMAGED)
    const header = await readAt(file, at, head.at + length)
    // The end is missing: the pages before it can still be read.
    if (header.length < head.at + length) break
    if (crc32(header.subarray(4)) !== header.readUInt32LE(0)) throw new ZipError(DAMAGED)
    const { fields, type, flags, extra, data } = openHeader5(header)
    const dataAt = at + header.length
    if (type === 1) {
      const about = fields.next()
      archive.volume = !!(about & 1)
      archive.solid = !!(about & 4)
      archive.main = header
    } else if (type === 4) { archive.locked = true; break }
    else if (type === 5) break
    else if (type === 2) {
      const fileFlags = fields.next()
      const unpacked = fields.next()
      fields.next() // attributes
      if (fileFlags & 2) fields.at += 4 // time
      if (fileFlags & 4) fields.at += 4 // check sum
      const method = fields.next()
      fields.next() // made on which system
      const nameLength = fields.next()
      const name = header.subarray(fields.at, fields.at + nameLength).toString('utf8')
      archive.files.push({
        name: plainPath(name), size: unpacked, packed: data, data: dataAt, stored: ((method >> 7) & 7) === 0,
        encrypted: extra > 0 && hasEncryptionRecord(header, header.length - extra), split: !!(flags & 0x18),
        directory: !!(fileFlags & 1), whole: dataAt + data <= size, header
      })
      if (archive.files.length > MAX_FILES) throw new ZipError('This archive holds too many files to be a chapter.')
    }
    at = dataAt + data
  }
  return archive
}

function hasEncryptionRecord(header: Buffer, from: number): boolean {
  for (let at = from; at < header.length;) {
    const record = new Vints(header, at)
    const length = record.next()
    const body = record.at
    if (length === 0) return false
    if (record.next() === 1) return true
    at = body + length
  }
  return false
}

async function readRar4(file: FileHandle, size: number): Promise<RarArchive> {
  const archive: RarArchive = { version: 4, solid: false, locked: false, volume: false, main: Buffer.alloc(0), files: [] }
  for (let at = 7; at + 7 <= size;) {
    const head = await readAt(file, at, 7)
    const type = head[2]
    const flags = head.readUInt16LE(3)
    const length = head.readUInt16LE(5)
    if (length < 7) throw new ZipError(DAMAGED)
    const header = await readAt(file, at, length)
    if (header.length < length) break
    let data = flags & 0x8000 && length >= 11 ? header.readUInt32LE(7) : 0
    if (type === 0x73) {
      archive.volume = !!(flags & 1)
      archive.solid = !!(flags & 8)
      archive.locked = !!(flags & 0x80)
      archive.main = header
      if (archive.locked) break
    } else if (type === 0x7b) break
    else if (type === 0x74) {
      if (length < 32 || (crc32(header.subarray(2)) & 0xffff) !== header.readUInt16LE(0)) throw new ZipError(DAMAGED)
      let unpacked = header.readUInt32LE(11)
      const nameLength = header.readUInt16LE(26)
      const nameAt = flags & 0x100 ? 40 : 32
      if (flags & 0x100) {
        data += header.readUInt32LE(32) * 2 ** 32
        unpacked += header.readUInt32LE(36) * 2 ** 32
      }
      archive.files.push({
        name: plainPath(readName4(header.subarray(nameAt, nameAt + nameLength), !!(flags & 0x200))), size: unpacked, packed: data, data: at + length,
        stored: header[25] === 0x30, encrypted: !!(flags & 4), split: !!(flags & 3), directory: (flags & 0xe0) === 0xe0, whole: at + length + data <= size, header
      })
      if (archive.files.length > MAX_FILES) throw new ZipError('This archive holds too many files to be a chapter.')
    }
    at += length + data
  }
  return archive
}

/** RAR 4 keeps a name in the alphabet of the PC that made it, and behind it the same name in Unicode, packed. */
function readName4(raw: Buffer, unicode: boolean): string {
  const zero = raw.indexOf(0)
  if (!unicode || zero < 0) return decodeOldName(raw)
  const plain = raw.subarray(0, zero)
  const packed = raw.subarray(zero + 1)
  let name = ''
  let at = 1
  let flags = 0
  let bits = 0
  const high = packed[0] << 8
  while (at < packed.length && name.length < 2048) {
    if (!bits) { flags = packed[at++]; bits = 8 }
    const kind = (flags >> 6) & 3
    if (kind === 0) name += String.fromCharCode(packed[at++])
    else if (kind === 1) name += String.fromCharCode(packed[at++] + high)
    else if (kind === 2) { name += String.fromCharCode(packed[at] + (packed[at + 1] << 8)); at += 2 }
    else {
      const length = packed[at++]
      const add = length & 0x80 ? packed[at++] : 0
      for (let left = (length & 0x7f) + 2; left > 0; left--) {
        const sign = plain[name.length] ?? 0
        name += String.fromCharCode(length & 0x80 ? ((sign + add) & 0xff) + high : sign)
      }
    }
    flags = (flags << 2) & 0xff
    bits -= 2
  }
  return name
}

function decodeOldName(raw: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(raw)
  } catch {
    return new TextDecoder('windows-1256').decode(raw)
  }
}

/** The same header with another name (plain letters), and its check sums made anew. */
function renamed(version: 4 | 5, header: Buffer, name: string): Buffer {
  const label = Buffer.from(name, 'latin1')
  if (version === 4) {
    const flags = header.readUInt16LE(3) & ~0x200
    const nameAt = flags & 0x100 ? 40 : 32
    const out = Buffer.concat([header.subarray(0, nameAt), label, header.subarray(nameAt + header.readUInt16LE(26))])
    out.writeUInt16LE(flags, 3)
    out.writeUInt16LE(out.length, 5)
    out.writeUInt16LE(label.length, 26)
    out.writeUInt16LE(crc32(out.subarray(2)) & 0xffff, 0)
    return out
  }
  const { fields, type, flags, data } = openHeader5(header)
  const from = fields.at
  const fileFlags = fields.next()
  fields.next()
  fields.next()
  if (fileFlags & 2) fields.at += 4
  if (fileFlags & 4) fields.at += 4
  fields.next()
  fields.next()
  // The extra area (times, hashes) is left out: only the packed bytes and their check sum matter here.
  const body = Buffer.concat([vint(type), vint(flags & ~1), ...(flags & 2 ? [vint(data)] : []), header.subarray(from, fields.at), vint(label.length), label])
  const sized = Buffer.concat([vint(body.length), body])
  return Buffer.concat([u32(crc32(sized)), sized])
}

/** The name a file has in the copy: its place in the list. */
export const plainNumber = (index: number): string => `${String(index + 1).padStart(5, '0')}.jpg`

/** Copies the archive with only `keep` in it, each file under its `plainNumber`. */
export async function writePlainCopy(file: FileHandle, archive: RarArchive, keep: RarFile[], out: FileHandle): Promise<void> {
  const chunk = Buffer.alloc(1024 * 1024)
  await out.write(archive.version === 5 ? MAGIC5 : MAGIC4)
  await out.write(archive.main)
  for (const [index, entry] of keep.entries()) {
    await out.write(renamed(archive.version, entry.header, plainNumber(index)))
    for (let left = entry.packed, at = entry.data; left > 0;) {
      const { bytesRead } = await file.read(chunk, 0, Math.min(chunk.length, left), at)
      if (!bytesRead) return
      await out.write(chunk, 0, bytesRead)
      at += bytesRead
      left -= bytesRead
    }
  }
  if (archive.version === 4) {
    await out.write(Buffer.from('c43d7b00400700', 'hex')) // the end mark, always the same
    return
  }
  const end = Buffer.from([3, 5, 0, 0])
  await out.write(Buffer.concat([u32(crc32(end)), end]))
}
