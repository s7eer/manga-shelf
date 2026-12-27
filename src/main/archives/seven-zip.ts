import type { FileHandle } from 'node:fs/promises'
import { crc32, inflateRawSync } from 'node:zlib'
import { ZipError } from '../zip'
import { decodeLzma, decodeLzma2, type Unpacked } from './lzma'
import { readAt, type PackedFile } from './read-at'

/**
 * Reads 7z files (CB7): what is in them, and their blocks unpacked. Stored,
 * Deflate, LZMA and LZMA2 are read; anything else is named in the error. The
 * format is described in 7zFormat.txt of the LZMA SDK.
 */
interface Coder {
  id: string
  props: Uint8Array
}
interface Block {
  coders: Coder[]
  /** Unpacked size after each coder. */
  sizes: number[]
  /** Packed streams it is made of; more than one only in rare methods. */
  packs: number
  firstPack: number
  crc?: number
}
export interface SevenZipFile extends PackedFile {
  /** Which block it lies in (-1: an empty file), and where in the unpacked block. */
  block: number
  offset: number
}
export interface SevenZip {
  files: SevenZipFile[]
  blocks: Block[]
  packSizes: number[]
  packStart: number
}

export const SEVEN_ZIP_MAGIC = Buffer.from('377abcaf271c', 'hex')
const DAMAGED = 'This archive is damaged. Download it again.'
const LOCKED = 'This archive is locked with a password. Unpack it and add the folder.'
const MAX_HEADER = 32 * 1024 * 1024
const MAX_FILES = 20_000
/** A block is unpacked in memory: a larger one would not fit on a small PC. */
export const MAX_BLOCK = 512 * 1024 * 1024
const TOO_LARGE = 'This CB7 is too large to open here. Save it as CBZ and it will work.'

const COPY = '00'
const LZMA2 = '21'
const LZMA = '030101'
const DEFLATE = '040108'
const ENCRYPTED = '06f10701'

class Reader {
  private at = 0
  constructor(readonly bytes: Buffer) {}

  byte(): number {
    if (this.at >= this.bytes.length) throw new ZipError(DAMAGED)
    return this.bytes[this.at++]
  }

  take(length: number): Buffer {
    if (this.at + length > this.bytes.length) throw new ZipError(DAMAGED)
    this.at += length
    return this.bytes.subarray(this.at - length, this.at)
  }

  /** 7z's own number: the first byte says how many follow. */
  number(): number {
    const first = this.byte()
    let mask = 0x80
    let value = 0
    for (let i = 0; i < 8; i++, mask >>= 1) {
      if (!(first & mask)) return value + (first & (mask - 1)) * 2 ** (8 * i)
      value += this.byte() * 2 ** (8 * i)
    }
    return value
  }

  /** A count of things that take at least a byte each somewhere: more than that is damage. */
  count(): number {
    const value = this.number()
    if (value > MAX_FILES * 4) throw new ZipError(DAMAGED)
    return value
  }

  u32(): number {
    return this.take(4).readUInt32LE(0)
  }

  bits(count: number): boolean[] {
    const out: boolean[] = []
    let current = 0
    let mask = 0
    for (let i = 0; i < count; i++) {
      if (!mask) { current = this.byte(); mask = 0x80 }
      out.push(!!(current & mask))
      mask >>= 1
    }
    return out
  }

  /** Bits with a shortcut for "all of them". */
  someBits(count: number): boolean[] {
    return this.byte() ? new Array<boolean>(count).fill(true) : this.bits(count)
  }
}

interface Streams {
  packStart: number
  packSizes: number[]
  blocks: Block[]
  /** Files in each block, and the size of every file. */
  counts: number[]
  sizes: number[]
}

const wholeSize = (block: Block): number => block.sizes[block.sizes.length - 1] ?? 0

function readBlock(r: Reader, firstPack: number): { block: Block; outputs: number } {
  const coders: Coder[] = []
  let inputs = 0
  let outputs = 0
  for (let left = r.count(); left > 0; left--) {
    const flags = r.byte()
    const id = r.take(flags & 15).toString('hex')
    const [ins, outs] = flags & 16 ? [r.number(), r.number()] : [1, 1]
    coders.push({ id, props: flags & 32 ? r.take(r.number()) : new Uint8Array() })
    inputs += ins
    outputs += outs
  }
  for (let pair = 0; pair < outputs - 1; pair++) { r.number(); r.number() }
  const packs = inputs - (outputs - 1)
  if (packs > 1) for (let pack = 0; pack < packs; pack++) r.number()
  return { block: { coders, sizes: [], packs, firstPack }, outputs }
}

function readStreams(r: Reader): Streams {
  const s: Streams = { packStart: 0, packSizes: [], blocks: [], counts: [], sizes: [] }
  let id = r.number()
  if (id === 6) {
    s.packStart = r.number()
    const count = r.count()
    for (id = r.number(); id !== 0; id = r.number()) {
      if (id === 9) for (let i = 0; i < count; i++) s.packSizes.push(r.number())
      else if (id === 10) for (const has of r.someBits(count)) { if (has) r.u32() }
      else throw new ZipError(DAMAGED)
    }
    id = r.number()
  }
  if (id === 7) {
    if (r.number() !== 11) throw new ZipError(DAMAGED)
    const count = r.count()
    if (r.byte()) throw new ZipError(DAMAGED)
    const outputs: number[] = []
    for (let i = 0, firstPack = 0; i < count; i++) {
      const read = readBlock(r, firstPack)
      s.blocks.push(read.block)
      outputs.push(read.outputs)
      firstPack += read.block.packs
    }
    for (id = r.number(); id !== 0; id = r.number()) {
      if (id === 12) s.blocks.forEach((block, i) => { for (let o = 0; o < outputs[i]; o++) block.sizes.push(r.number()) })
      else if (id === 10) {
        const has = r.someBits(count)
        s.blocks.forEach((block, i) => { if (has[i]) block.crc = r.u32() })
      } else throw new ZipError(DAMAGED)
    }
    id = r.number()
  }
  s.counts = s.blocks.map(() => 1)
  let sized = false
  if (id === 8) {
    for (id = r.number(); id !== 0; id = r.number()) {
      if (id === 13) s.counts = s.blocks.map(() => r.count())
      else if (id === 9) {
        sized = true
        s.blocks.forEach((block, i) => {
          let left = wholeSize(block)
          for (let file = 1; file < s.counts[i]; file++) { const size = r.number(); s.sizes.push(size); left -= size }
          if (s.counts[i]) s.sizes.push(left)
        })
      } else if (id === 10) {
        // Check sums of the files: those of blocks with one file and a sum of their own are left out.
        const missing = s.counts.reduce((sum, files, i) => sum + (files === 1 && s.blocks[i].crc !== undefined ? 0 : files), 0)
        for (const has of r.someBits(missing)) if (has) r.u32()
      } else throw new ZipError(DAMAGED)
    }
    r.number() // the end mark of the streams
  }
  if (!sized) s.blocks.forEach((block, i) => { if (s.counts[i] === 1) s.sizes.push(wholeSize(block)) })
  return s
}

/**
 * One block unpacked: every file in it is a slice of the result. With `wanted`
 * only its first bytes: they need nothing of what comes behind them.
 */
async function unpackBlock(file: FileHandle, archive: Pick<SevenZip, 'packSizes' | 'packStart'>, block: Block, wanted = Infinity): Promise<Unpacked> {
  if (block.coders.some((coder) => coder.id === ENCRYPTED)) throw new ZipError(LOCKED)
  if (block.packs !== 1) throw new ZipError('This CB7 is packed in a way Manga Shelf cannot open. Save it as CBZ and it will work.')
  const start = archive.packStart + archive.packSizes.slice(0, block.firstPack).reduce((sum, size) => sum + size, 0)
  const packed = archive.packSizes[block.firstPack]
  if (packed > MAX_BLOCK || block.sizes.some((size) => size > MAX_BLOCK)) throw new ZipError(TOO_LARGE)
  // LZMA never makes data more than a little longer, so this much holds the wanted beginning.
  const alone = block.coders.length === 1 && (block.coders[0].id === LZMA || block.coders[0].id === LZMA2) && wanted < block.sizes[0]
  const bytes = await readAt(file, start, alone ? Math.min(packed, Math.ceil(wanted * 1.05) + 1024 * 1024) : packed)
  let result: Unpacked = { data: bytes, whole: bytes.length }
  for (const [index, coder] of block.coders.entries()) {
    const size = alone ? wanted : block.sizes[index]
    if (coder.id === COPY) continue
    if (coder.id === LZMA2) result = await decodeLzma2(result.data, size)
    else if (coder.id === LZMA) result = await decodeLzma(result.data, coder.props, size)
    else if (coder.id === DEFLATE) {
      const data = inflateRawSync(result.data, { maxOutputLength: size + 1 })
      result = { data, whole: data.length }
    } else throw new ZipError('This CB7 is packed in a way Manga Shelf cannot open. Save it as CBZ and it will work.')
  }
  return result
}

/** The list of files. The list itself is often packed too. */
export async function readSevenZip(file: FileHandle): Promise<SevenZip> {
  const { size: fileSize } = await file.stat()
  const start = await readAt(file, 0, 32)
  if (start.length < 32 || !start.subarray(0, 6).equals(SEVEN_ZIP_MAGIC)) throw new ZipError(DAMAGED)
  const at = Number(start.readBigUInt64LE(12))
  const size = Number(start.readBigUInt64LE(20))
  if (size === 0) return { files: [], blocks: [], packSizes: [], packStart: 32 }
  if (size > MAX_HEADER || 32 + at + size > fileSize) throw new ZipError(DAMAGED)
  let header = await readAt(file, 32 + at, size)
  if (crc32(header) !== start.readUInt32LE(28)) throw new ZipError(DAMAGED)
  let r = new Reader(header)
  let id = r.number()
  for (let depth = 0; id === 23 && depth < 4; depth++) {
    const s = readStreams(r)
    const block = s.blocks[0]
    if (!block || wholeSize(block) > MAX_HEADER) throw new ZipError(DAMAGED)
    const { data } = await unpackBlock(file, { packSizes: s.packSizes, packStart: 32 + s.packStart }, block)
    header = Buffer.from(data.buffer, data.byteOffset, data.byteLength)
    if (block.crc !== undefined && crc32(header) !== block.crc) throw new ZipError(DAMAGED)
    r = new Reader(header)
    id = r.number()
  }
  if (id !== 1) throw new ZipError(DAMAGED)
  let streams: Streams = { packStart: 0, packSizes: [], blocks: [], counts: [], sizes: [] }
  id = r.number()
  if (id === 2) {
    for (let property = r.number(); property !== 0; property = r.number()) r.take(r.number())
    id = r.number()
  }
  if (id === 3) { readStreams(r); id = r.number() }
  if (id === 4) { streams = readStreams(r); id = r.number() }
  return {
    files: id === 5 ? readFiles(r, streams) : [],
    blocks: streams.blocks, packSizes: streams.packSizes, packStart: 32 + streams.packStart
  }
}

function readFiles(r: Reader, streams: Streams): SevenZipFile[] {
  const count = r.number()
  if (count > MAX_FILES) throw new ZipError('This archive holds too many files to be a chapter.')
  let empty = new Array<boolean>(count).fill(false)
  let names: string[] = []
  for (let type = r.number(); type !== 0; type = r.number()) {
    const part = new Reader(r.take(r.number()))
    if (type === 14) empty = part.bits(count)
    else if (type === 17) {
      if (part.byte()) throw new ZipError(DAMAGED)
      names = part.bytes.subarray(1).toString('utf16le').split('\0')
    }
  }
  const files: SevenZipFile[] = []
  let stream = 0
  let block = 0
  let inBlock = 0
  let offset = 0
  for (let i = 0; i < count; i++) {
    const name = (names[i] ?? '').replace(/\\/g, '/')
    if (empty[i]) { files.push({ name, size: 0, block: -1, offset: 0 }); continue }
    while (block < streams.counts.length && inBlock >= streams.counts[block]) { block++; inBlock = 0; offset = 0 }
    const size = streams.sizes[stream] ?? 0
    files.push({ name, size, block, offset })
    offset += size
    stream++
    inBlock++
  }
  return files
}

/** Where a block's bytes lie in the archive when it is only stored; null when it has to be unpacked. */
export function storedBlock(archive: SevenZip, index: number): number | null {
  const block = archive.blocks[index]
  if (!block || block.packs !== 1 || !block.coders.every((coder) => coder.id === COPY)) return null
  return archive.packStart + archive.packSizes.slice(0, block.firstPack).reduce((sum, size) => sum + size, 0)
}

export const isLocked = (archive: SevenZip): boolean => archive.blocks.some((block) => block.coders.some((coder) => coder.id === ENCRYPTED))

/** Unpacks blocks one after the other into `target`; gives where each begins and how much of it is good. */
export async function unpackSevenZip(file: FileHandle, archive: SevenZip, blocks: number[], target: FileHandle): Promise<void> {
  for (const index of blocks) {
    const { data, whole } = await unpackBlock(file, archive, archive.blocks[index])
    await target.write(data, 0, whole)
    // Behind the damage nothing may be found in the wrong place.
    if (whole < wholeSize(archive.blocks[index])) return
  }
}

/** One file alone, or null when it is damaged. What lies behind it in its block is left packed. */
export async function unpackFile(file: FileHandle, archive: SevenZip, { block, offset, size }: SevenZipFile): Promise<Buffer | null> {
  const { data, whole } = await unpackBlock(file, archive, archive.blocks[block], offset + size)
  return offset + size <= whole ? Buffer.from(data.subarray(offset, offset + size)) : null
}

export const unpackedSize = (archive: SevenZip, index: number): number => wholeSize(archive.blocks[index])
