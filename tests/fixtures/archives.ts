/**
 * Small archives for tests, made here so that no strange file lies in the repo:
 * RAR 4 and 5 (stored, and really packed with plain Huffman codes), tar, and
 * 7z through the tar.exe of Windows. Used by the unit tests and by
 * tests/e2e/more-files.mjs, so only types that Node can strip.
 */
import { spawnSync } from 'node:child_process'
import { crc32 } from 'node:zlib'

export interface ArchiveFile {
  name: string
  data: Buffer
  /** Pack it instead of storing it. */
  packed?: boolean
  encrypted?: boolean
  /** Needs the files before it. */
  solid?: boolean
  /** A size that is not true. */
  size?: number
}

const u16 = (value: number): Buffer => { const bytes = Buffer.alloc(2); bytes.writeUInt16LE(value & 0xffff); return bytes }
const u32 = (value: number): Buffer => { const bytes = Buffer.alloc(4); bytes.writeUInt32LE(value >>> 0); return bytes }
const vint = (value: number): Buffer => {
  const out: number[] = []
  do { const low = value % 128; value = Math.floor(value / 128); out.push(value ? low | 0x80 : low) } while (value)
  return Buffer.from(out)
}

/** `bits` as text ("0101"), then the bytes of `data` right behind them. */
function withBits(bits: string, data: Buffer): { bytes: Buffer; usedInLast: number } {
  const full = Math.floor(bits.length / 8)
  const rest = bits.length % 8
  const head = Buffer.from(Array.from({ length: full }, (_, i) => parseInt(bits.slice(i * 8, i * 8 + 8), 2)))
  if (!rest) return { bytes: Buffer.concat([head, data]), usedInLast: 8 }
  const tail = Buffer.alloc(data.length + 1)
  tail[0] = parseInt(bits.slice(full * 8).padEnd(8, '0'), 2)
  for (let i = 0; i < data.length; i++) {
    tail[i] |= data[i] >> rest
    tail[i + 1] = (data[i] << (8 - rest)) & 0xff
  }
  return { bytes: Buffer.concat([head, tail]), usedInLast: rest }
}

/** Code lengths 0 and 8 get one bit each: then 256 letters of eight bits are a complete code, and packed data is the data itself. */
const LENGTHS = '0001' + '0000'.repeat(7) + '0001' + '0000'.repeat(11)
const letters = (others: number): string => '1'.repeat(256) + '0'.repeat(others)

function pack5(data: Buffer): Buffer {
  const { bytes, usedInLast } = withBits(LENGTHS + letters(174), data)
  const flags = 0x80 | 0x40 | (2 << 3) | (usedInLast - 1)
  const size = Buffer.from([bytes.length & 0xff, (bytes.length >> 8) & 0xff, bytes.length >> 16])
  return Buffer.concat([Buffer.from([flags, 0x5a ^ flags ^ size[0] ^ size[1] ^ size[2]]), size, bytes])
}
/**
 * RAR 4 also needs a sign for "end of the block": letters 0 to 254 take eight
 * bits, letter 255 and the end take nine.
 */
function pack4(data: Buffer): Buffer {
  const bits: string[] = ['00', '0010' + '0000'.repeat(7) + '0001' + '0010' + '0000'.repeat(10), '0'.repeat(255), '1111', '10'.repeat(147)]
  for (const byte of data) bits.push(byte < 255 ? byte.toString(2).padStart(8, '0') : '111111110')
  bits.push('111111111', '01') // the end of the file, and a new table for the next one
  const all = bits.join('')
  return Buffer.from(Array.from({ length: Math.ceil(all.length / 8) }, (_, i) => parseInt(all.slice(i * 8, i * 8 + 8).padEnd(8, '0'), 2)))
}

function block5(type: number, flags: number, fields: Buffer, extra = Buffer.alloc(0), data: Buffer | null = null): Buffer {
  const all = flags | (extra.length ? 1 : 0) | (data ? 2 : 0)
  const body = Buffer.concat([vint(type), vint(all), ...(extra.length ? [vint(extra.length)] : []), ...(data ? [vint(data.length)] : []), fields, extra])
  const sized = Buffer.concat([vint(body.length), body])
  return Buffer.concat([u32(crc32(sized)), sized, ...(data ? [data] : [])])
}

export function makeRar5(files: ArchiveFile[], options: { solid?: boolean; volume?: boolean } = {}): Buffer {
  const parts = [Buffer.from('526172211a070100', 'hex'), block5(1, 0, vint((options.solid ? 4 : 0) | (options.volume ? 1 : 0)))]
  for (const file of files) {
    const name = Buffer.from(file.name, 'utf8')
    const lock = Buffer.concat([vint(1), vint(0), vint(0), Buffer.alloc(1, 15), Buffer.alloc(32, 7)])
    const method = (file.packed ? 1 << 7 : 0) | (file.solid ? 0x40 : 0) | (5 << 10)
    const fields = Buffer.concat([vint(4), vint(file.size ?? file.data.length), vint(0x20), u32(crc32(file.data)), vint(method), vint(0), vint(name.length), name])
    parts.push(block5(2, 0, fields, file.encrypted ? Buffer.concat([vint(lock.length), lock]) : undefined, file.packed ? pack5(file.data) : file.data))
  }
  parts.push(block5(5, 0, vint(0)))
  return Buffer.concat(parts)
}

function block4(type: number, flags: number, fields: Buffer): Buffer {
  const head = Buffer.concat([Buffer.from([type]), u16(flags), u16(7 + fields.length), fields])
  return Buffer.concat([u16(crc32(head)), head])
}

export function makeRar4(files: ArchiveFile[], options: { solid?: boolean } = {}): Buffer {
  const parts = [Buffer.from('526172211a0700', 'hex'), block4(0x73, options.solid ? 8 : 0, Buffer.alloc(6))]
  for (const file of files) {
    const data = file.packed ? pack4(file.data) : file.data
    // A name that is not plain letters is written as UTF-8, which the Unicode flag without a second name says.
    const plain = /^[\x20-\x7e]*$/.test(file.name)
    const name = Buffer.from(file.name.replace(/\//g, '\\'), 'utf8')
    const fields = Buffer.concat([u32(data.length), u32(file.size ?? file.data.length), Buffer.from([2]), u32(crc32(file.data)), u32(0x59998800),
      Buffer.from([29, file.packed ? 0x33 : 0x30]), u16(name.length), u32(0x20), name])
    // 0x80: a dictionary of 1 MB
    parts.push(block4(0x74, 0x8000 | 0x80 | (plain ? 0 : 0x200) | (file.solid ? 0x10 : 0) | (file.encrypted ? 4 : 0), fields), data)
  }
  parts.push(block4(0x7b, 0x4000, Buffer.alloc(0)))
  return Buffer.concat(parts)
}

/** A plain tar; a long or an Arabic name goes into an entry of its own, as programs do. */
export function makeTar(files: ArchiveFile[]): Buffer {
  const entry = (name: string, type: string, data: Buffer): Buffer => {
    const head = Buffer.alloc(512)
    head.write(name.slice(0, 99), 0, 'latin1')
    head.write('0000644\0', 100); head.write('0000000\0', 108); head.write('0000000\0', 116)
    head.write(`${data.length.toString(8).padStart(11, '0')}\0`, 124); head.write('00000000000\0', 136); head.write('        ', 148)
    head.write(type, 156); head.write('ustar\0' + '00', 257)
    head.write(`${head.reduce((sum, byte) => sum + byte, 0).toString(8).padStart(6, '0')}\0 `, 148)
    return Buffer.concat([head, data, Buffer.alloc((512 - (data.length % 512)) % 512)])
  }
  const parts = files.flatMap((file) => {
    if (/^[\x20-\x7e]{1,99}$/.test(file.name)) return [entry(file.name, '0', file.data)]
    let line = ` path=${file.name}\n`
    let length = Buffer.byteLength(line) + 1
    while (Buffer.byteLength(`${length}${line}`) !== length) length++
    line = `${length}${line}`
    return [entry('header', 'x', Buffer.from(line, 'utf8')), entry('file', '0', file.data)]
  })
  return Buffer.concat([...parts, Buffer.alloc(1024)])
}

/**
 * A 7z with one block for all files and names of any alphabet. LZMA2 may hold
 * pieces that are not packed, which is all this writes; really packed ones come
 * from `make7z`.
 */
export function makePlain7z(files: ArchiveFile[]): Buffer {
  const data = Buffer.concat(files.map((file) => file.data))
  const pieces: Buffer[] = []
  for (let at = 0; at < data.length; at += 65536) {
    const piece = data.subarray(at, at + 65536)
    pieces.push(Buffer.from([at ? 2 : 1, (piece.length - 1) >> 8, (piece.length - 1) & 255]), piece)
  }
  const packed = Buffer.concat([...pieces, Buffer.from([0])])
  const number = (value: number): Buffer => { const bytes = Buffer.alloc(9); bytes[0] = 0xff; bytes.writeBigUInt64LE(BigInt(value), 1); return bytes }
  const id = (...bytes: number[]): Buffer => Buffer.from(bytes)
  const names = Buffer.concat([id(0), Buffer.from(files.map((file) => `${file.name}\0`).join(''), 'utf16le')])
  const header = Buffer.concat([
    id(1, 4),
    id(6), number(0), id(1), id(9), number(packed.length), id(0),
    id(7, 11, 1, 0, 1, 0x21, 0x21, 1, 24), id(12), number(data.length), id(0),
    id(8, 13), number(files.length), id(9), ...files.slice(0, -1).map((file) => number(file.data.length)), id(0),
    id(0, 5), number(files.length), id(17), number(names.length), names, id(0, 0)
  ])
  const start = Buffer.concat([Buffer.alloc(16), u32(crc32(header))])
  start.writeBigUInt64LE(BigInt(packed.length), 0)
  start.writeBigUInt64LE(BigInt(header.length), 8)
  return Buffer.concat([Buffer.from('377abcaf271c0004', 'hex'), u32(crc32(start)), start, packed, header])
}

/** A 7z made by Windows from the files in `folder` (plain names only); false when its tar.exe cannot. */
export function make7z(folder: string, target: string, method: 'lzma1' | 'lzma2' | 'store' | 'deflate' | 'bzip2' = 'lzma2'): boolean {
  const made = spawnSync('C:\\Windows\\System32\\tar.exe', ['-cf', target, '--format', '7zip', '--options', `7zip:compression=${method}`, '*'], { cwd: folder, windowsHide: true })
  return made.status === 0
}
