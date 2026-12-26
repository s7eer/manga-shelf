import { promisify } from 'node:util'
import { crc32, deflateRaw } from 'node:zlib'

/**
 * Writes a ZIP from its first byte to its last, one part after the other, without ever holding all of it in memory.
 * Every part has its size and its checksum in front of it: what was written before an end that never came can still be
 * read (source.ts). zip.ts reads the finished file.
 */

const packed = promisify(deflateRaw)

/** Names are UTF-8. */
const UTF8 = 0x0800
/** From here on a place or a count does not fit into its field any more and is told in the long form (ZIP64). */
const FAR = 0xffffffff
const MANY = 0xffff

const numbers = (length: number, fill: (bytes: Buffer) => void): Buffer => { const bytes = Buffer.alloc(length); fill(bytes); return bytes }

/** The time as a ZIP says it: in steps of two seconds, and never before 1980. */
function stampOf(when: Date): { time: number; date: number } {
  return {
    time: (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1),
    date: (Math.max(0, when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate()
  }
}

export interface ZipWriterOptions {
  when?: Date
  /** Bytes that stand in front of the first part. */
  at?: number
}

export class ZipWriter {
  private at: number
  private readonly stamp: { time: number; date: number }
  private readonly directory: Buffer[] = []

  constructor(private readonly put: (bytes: Uint8Array) => Promise<unknown>, { when = new Date(), at = 0 }: ZipWriterOptions = {}) {
    this.at = at
    this.stamp = stampOf(when)
  }

  /** How far the file has come. */
  get length(): number {
    return this.at
  }

  private async write(bytes: Uint8Array): Promise<void> {
    if (bytes.length) await this.put(bytes)
    this.at += bytes.length
  }

  /** `pack`: text gets much smaller by it. Pictures are packed already. */
  async add(name: string, bytes: Uint8Array, { pack = false }: { pack?: boolean } = {}): Promise<void> {
    const title = Buffer.from(name, 'utf8')
    const crc = crc32(bytes)
    const body = pack ? await packed(bytes) : bytes
    const { time, date } = this.stamp
    /** The fields that stand both in front of the part and in the directory. */
    const facts = numbers(22, (out) => {
      out.writeUInt16LE(UTF8, 0)
      out.writeUInt16LE(pack ? 8 : 0, 2)
      out.writeUInt16LE(time, 4)
      out.writeUInt16LE(date, 6)
      out.writeUInt32LE(crc, 8)
      out.writeUInt32LE(body.length, 12)
      out.writeUInt32LE(bytes.length, 16)
      out.writeUInt16LE(title.length, 20)
    })
    const from = this.at
    const far = from >= FAR
    const needs = far ? 45 : 20
    this.directory.push(Buffer.concat([
      numbers(8, (out) => { out.writeUInt32LE(0x02014b50, 0); out.writeUInt16LE(needs, 4); out.writeUInt16LE(needs, 6) }),
      facts,
      numbers(16, (out) => { out.writeUInt16LE(far ? 12 : 0, 0); out.writeUInt32LE(far ? FAR : from, 12) }),
      title,
      ...(far ? [numbers(12, (out) => { out.writeUInt16LE(1, 0); out.writeUInt16LE(8, 2); out.writeBigUInt64LE(BigInt(from), 4) })] : [])
    ]))
    await this.write(Buffer.concat([
      numbers(6, (out) => { out.writeUInt32LE(0x04034b50, 0); out.writeUInt16LE(needs, 4) }),
      facts, numbers(2, () => {}), title
    ]))
    await this.write(body)
  }

  /** The list of all parts, which every program begins with. */
  async end(): Promise<void> {
    const from = this.at
    for (const entry of this.directory) await this.write(entry)
    const length = this.at - from
    const count = this.directory.length
    if (from >= FAR || length >= FAR || count >= MANY) {
      const record = this.at
      await this.write(numbers(56, (out) => {
        out.writeUInt32LE(0x06064b50, 0)
        out.writeBigUInt64LE(44n, 4)
        out.writeUInt16LE(45, 12)
        out.writeUInt16LE(45, 14)
        out.writeBigUInt64LE(BigInt(count), 24)
        out.writeBigUInt64LE(BigInt(count), 32)
        out.writeBigUInt64LE(BigInt(length), 40)
        out.writeBigUInt64LE(BigInt(from), 48)
      }))
      await this.write(numbers(20, (out) => { out.writeUInt32LE(0x07064b50, 0); out.writeBigUInt64LE(BigInt(record), 8); out.writeUInt32LE(1, 16) }))
    }
    await this.write(numbers(22, (out) => {
      out.writeUInt32LE(0x06054b50, 0)
      out.writeUInt16LE(Math.min(count, MANY), 8)
      out.writeUInt16LE(Math.min(count, MANY), 10)
      out.writeUInt32LE(Math.min(length, FAR), 12)
      out.writeUInt32LE(Math.min(from, FAR), 16)
    }))
  }
}
