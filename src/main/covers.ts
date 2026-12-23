import { createHash } from 'node:crypto'
import { mkdirSync, promises as fsp } from 'node:fs'
import { extname, join, resolve } from 'node:path'

const IMAGE_EXT = /\.(jpe?g|png|webp|gif|avif)$/i
export const COVER_NAME = /^[A-Za-z0-9_.-]+\.(jpe?g|png|webp|gif|avif)$/i
const MAX_BYTES = 25 * 1024 * 1024
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

export interface CoverCandidate {
  volume: number
  path: string
  file: string
}

/** Volume number from an image file name: "vol01.jpg", "Volume 4.png", "Tokyo Ghoul re v12.webp", "7.jpg". */
export function volumeFromFileName(file: string): number | null {
  const stem = file.replace(IMAGE_EXT, '')
  const tagged = /(?:^|[^a-z])(?:vol(?:ume)?|v)[\s._-]*(\d{1,4})(?!\d)/i.exec(stem)
  const match = tagged ?? /(\d{1,4})(?!.*\d)/.exec(stem)
  if (!match) return null
  const n = Number(match[1])
  return Number.isInteger(n) && n > 0 ? n : null
}

/** File extension for image bytes by their signature, or null when they are not a supported image. */
export function imageExtension(bytes: Uint8Array): '.jpg' | '.png' | '.webp' | '.gif' | null {
  const at = (offset: number, ...values: number[]) => values.every((value, i) => bytes[offset + i] === value)
  if (bytes.length < 12) return null
  if (at(0, 0xff, 0xd8, 0xff)) return '.jpg'
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return '.png'
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return '.webp'
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return '.gif'
  return null
}

/**
 * Custom volume covers, copied into userData/covers. The originals the user picks
 * (and the manga folders) are only read, never changed.
 */
export class CoverStore {
  constructor(readonly directory: string) {
    mkdirSync(directory, { recursive: true })
  }

  async importImage(seriesId: string, volume: number, source: string): Promise<string> {
    if (!/^[A-Za-z0-9-]+$/.test(seriesId)) throw new Error('Invalid series')
    const path = resolve(source)
    const ext = extname(path).toLowerCase()
    if (!IMAGE_EXT.test(ext)) throw new Error('Choose a JPG, PNG, WebP, GIF or AVIF image.')
    const stat = await fsp.stat(path)
    if (!stat.isFile() || stat.size === 0 || stat.size > MAX_BYTES) throw new Error('The image is empty or larger than 25 MB.')
    return this.store(seriesId, volume, await fsp.readFile(path), ext === '.jpeg' ? '.jpg' : ext)
  }

  /** Store downloaded image bytes (the type is read from the bytes, never trusted from a URL). */
  async importBytes(seriesId: string, volume: number, bytes: Uint8Array): Promise<string> {
    const ext = imageExtension(bytes)
    if (!ext || bytes.length > MAX_BYTES) throw new Error('Not an image')
    return this.store(seriesId, volume, bytes, ext)
  }

  /** The pixel width of a stored JPEG cover, or null for anything else. */
  async jpegWidth(name: string): Promise<number | null> {
    if (!/^[A-Za-z0-9-]+_v\d+_[a-f0-9]+\.jpg$/.test(name)) return null
    const bytes = await fsp.readFile(join(this.directory, name)).catch(() => null)
    if (!bytes) return null
    for (let at = 2; at + 9 < bytes.length;) {
      if (bytes[at] !== 0xff) { at++; continue }
      const marker = bytes[at + 1]
      if (marker >= 0xc0 && marker <= 0xc3) return bytes.readUInt16BE(at + 7)
      at += marker === 0xff ? 1 : 2 + bytes.readUInt16BE(at + 2)
    }
    return null
  }

  private async store(seriesId: string, volume: number, bytes: Uint8Array, ext: string): Promise<string> {
    if (!/^[A-Za-z0-9-]+$/.test(seriesId)) throw new Error('Invalid series')
    if (!Number.isInteger(volume) || volume < 1 || volume > 9999) throw new Error('Invalid volume')
    const hash = createHash('sha1').update(bytes).digest('hex').slice(0, 10)
    const name = `${seriesId}_v${volume}_${hash}${ext}`
    const target = join(this.directory, name)
    const temp = `${target}.${process.pid}.tmp`
    try {
      await fsp.writeFile(temp, bytes)
      await fsp.rename(temp, target)
    } finally {
      await fsp.unlink(temp).catch(() => {})
    }
    return name
  }

  /** One image per volume number from a folder (first by natural order wins). */
  async scanFolder(folder: string): Promise<CoverCandidate[]> {
    const entries = await fsp.readdir(resolve(folder), { withFileTypes: true })
    const files = entries.filter((e) => e.isFile() && IMAGE_EXT.test(e.name)).map((e) => e.name).sort(collator.compare)
    const byVolume = new Map<number, CoverCandidate>()
    for (const file of files) {
      const volume = volumeFromFileName(file)
      if (volume && !byVolume.has(volume)) byVolume.set(volume, { volume, file, path: join(resolve(folder), file) })
    }
    return [...byVolume.values()].sort((a, b) => a.volume - b.volume)
  }

  async remove(name: string): Promise<void> {
    if (!COVER_NAME.test(name)) return
    await fsp.unlink(join(this.directory, name)).catch(() => {})
  }
}
