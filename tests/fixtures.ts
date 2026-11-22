import { crc32, deflateRawSync, deflateSync } from 'node:zlib'

/** A minimal RGB PNG with horizontal stripes (so it compresses but is not blank). */
export function makePng(width: number, height: number, color: [number, number, number] = [200, 60, 40]): Buffer {
  const row = Buffer.alloc(1 + width * 3)
  const raw = Buffer.alloc(row.length * height)
  for (let y = 0; y < height; y++) {
    const stripe = Math.floor(y / 16) % 2 === 0
    for (let x = 0; x < width; x++) {
      row[1 + x * 3] = stripe ? color[0] : 255
      row[2 + x * 3] = stripe ? color[1] : 255
      row[3 + x * 3] = stripe ? color[2] : 255
    }
    row.copy(raw, y * row.length)
  }
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, crc])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8 // bit depth
  header[9] = 2 // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))
  ])
}

export interface ZipInput {
  name: string
  data: Buffer
  /** Deflate this entry (default: stored). */
  deflate?: boolean
}

/** A minimal ZIP writer (stored and deflated entries; optional ZIP64 end records). */
export function makeZip(entries: ZipInput[], options: { zip64?: boolean } = {}): Buffer {
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8')
    const body = entry.deflate ? deflateRawSync(entry.data) : entry.data
    const method = entry.deflate ? 8 : 0
    const crc = crc32(entry.data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x800, 6)
    local.writeUInt16LE(method, 8)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(body.length, 18)
    local.writeUInt32LE(entry.data.length, 22)
    local.writeUInt16LE(name.length, 26)
    locals.push(local, name, body)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0x800, 8)
    central.writeUInt16LE(method, 10)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(body.length, 20)
    central.writeUInt32LE(entry.data.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE(offset, 42)
    centrals.push(central, name)
    offset += local.length + name.length + body.length
  }
  const directory = Buffer.concat(centrals)
  const tail: Buffer[] = []
  if (options.zip64) {
    const eocd64 = Buffer.alloc(56)
    eocd64.writeUInt32LE(0x06064b50, 0)
    eocd64.writeBigUInt64LE(44n, 4)
    eocd64.writeUInt16LE(45, 12)
    eocd64.writeUInt16LE(45, 14)
    eocd64.writeBigUInt64LE(BigInt(entries.length), 24)
    eocd64.writeBigUInt64LE(BigInt(entries.length), 32)
    eocd64.writeBigUInt64LE(BigInt(directory.length), 40)
    eocd64.writeBigUInt64LE(BigInt(offset), 48)
    const locator = Buffer.alloc(20)
    locator.writeUInt32LE(0x07064b50, 0)
    locator.writeBigUInt64LE(BigInt(offset + directory.length), 8)
    locator.writeUInt32LE(1, 16)
    tail.push(eocd64, locator)
  }
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(options.zip64 ? 0xffff : entries.length, 8)
  eocd.writeUInt16LE(options.zip64 ? 0xffff : entries.length, 10)
  eocd.writeUInt32LE(options.zip64 ? 0xffffffff : directory.length, 12)
  eocd.writeUInt32LE(options.zip64 ? 0xffffffff : offset, 16)
  return Buffer.concat([...locals, directory, ...tail, eocd])
}
