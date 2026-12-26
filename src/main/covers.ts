import { createHash } from 'node:crypto'
import { mkdirSync, promises as fsp, readdirSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { plainEnding } from '../shared/scan-rules'
import type { Library } from '../shared/types'
import { writeFlushed } from './flushed'
import { isWholePicture, PICTURE_ENDINGS, pictureKind } from './picture-kind'

const IMAGE_EXT = /\.(jpe?g|jfif|jpe|png|webp|gif|avif)$/i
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

/** HEIC and AVIF come in the same kind of box; its first bytes name what is in it. "mif1" can be either, and then the list behind it tells. */
function isHeic(bytes: Uint8Array): boolean {
  const text = (from: number, to: number): string => String.fromCharCode(...bytes.subarray(from, to))
  if (text(4, 8) !== 'ftyp') return false
  const [brand, size] = [text(8, 12), (bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]]
  return /^(?:hei|hev)/.test(brand) || (/^m[is]f1$/.test(brand) && !text(16, Math.min(Math.max(16, size), 200)).includes('avi'))
}

/** How `store` names a cover. Any other name in a library is not one of these files. */
const STORED = /[\w-]+_v\d+_[a-f0-9]{10}\.(?:jpg|png|webp|gif|avif)/
/** Every cover a library file speaks of. */
export const coversNamedIn = (text: string): Set<string> => new Set([...text.matchAll(new RegExp(`"(${STORED.source})"`, 'g'))].map(([, name]) => name))

/** Covers that were let go of, by name; beside them, so that the list goes wherever they go. */
const LET_GO = 'replaced.json'

/** What tells one picture from another in the name of its file. */
const signOf = (bytes: Uint8Array): string => createHash('sha1').update(bytes).digest('hex').slice(0, 10)
/** Is this the file of a cover that was made of these bytes? */
export const isCoverMadeOf = (name: string, bytes: Uint8Array): boolean => name.replace(/\.[a-z]+$/i, '').endsWith(`_${signOf(bytes)}`)

/**
 * Custom volume covers, copied into userData/covers. The originals the user picks
 * (and the manga folders) are only read, never changed.
 *
 * A cover that is replaced is not deleted: the copies of the library (library-copies.ts) name it, and somebody who goes
 * back to one of them wants to see it. It is let go of, and cleared away once no library names it any more.
 */
export class CoverStore {
  /** Reads and writes of the list, one after the other. */
  private work: Promise<unknown> = Promise.resolve()

  constructor(readonly directory: string) {
    mkdirSync(directory, { recursive: true })
  }

  /** Covers a library names and that are not on the disk. None when the folder cannot be read: then nobody can say. */
  missingOf(library: Pick<Library, 'series'>): string[] {
    let there: Set<string>
    try {
      there = new Set(readdirSync(this.directory))
    } catch {
      return []
    }
    return library.series.flatMap(({ customCovers, awayCovers }) => [...Object.values(customCovers ?? {}), ...Object.values(awayCovers ?? {})]).filter((name) => !there.has(name))
  }

  private inTurn<T>(run: () => Promise<T>): Promise<T> {
    const turn = this.work.then(run, run)
    this.work = turn.catch(() => {})
    return turn
  }

  private async letGoOf(): Promise<string[]> {
    const text = await fsp.readFile(join(this.directory, LET_GO), 'utf8').catch(() => '[]')
    try {
      const names: unknown = JSON.parse(text)
      return Array.isArray(names) ? names.filter((name): name is string => typeof name === 'string') : []
    } catch {
      return []
    }
  }

  private async keepList(names: string[]): Promise<void> {
    const target = join(this.directory, LET_GO)
    if (!names.length) return void await fsp.unlink(target).catch(() => {})
    await writeFlushed(target, JSON.stringify(names))
  }

  /** The library does not need this cover any more. */
  letGo(name: string): Promise<void> {
    return this.inTurn(async () => {
      const names = await this.letGoOf()
      if (new RegExp(`^${STORED.source}$`).test(name) && !names.includes(name)) await this.keepList([...names, name])
    })
  }

  /** Deletes the covers that were let go of and that `inUse` does not know any more, neither in the library nor in a copy of it. */
  clear(inUse: (names: string[]) => Promise<Set<string>>): Promise<void> {
    return this.inTurn(async () => {
      const names = await this.letGoOf()
      if (!names.length) return
      const used = await inUse(names).catch((error) => { console.error('Old covers could not be cleared away', error); return null })
      if (!used) return
      for (const name of names) if (!used.has(name)) await this.remove(name)
      const left = names.filter((name) => used.has(name))
      if (left.length < names.length) await this.keepList(left)
    })
  }

  async importImage(seriesId: string, volume: number, source: string): Promise<string> {
    if (!/^[A-Za-z0-9-]+$/.test(seriesId)) throw new Error('Invalid series')
    const path = resolve(source)
    const ext = plainEnding(extname(path))
    if (!IMAGE_EXT.test(ext)) throw new Error('Choose a JPG, PNG, WebP, GIF or AVIF image.')
    const stat = await fsp.stat(path)
    if (!stat.isFile() || stat.size === 0 || stat.size > MAX_BYTES) throw new Error('The image is empty or larger than 25 MB.')
    const bytes = await fsp.readFile(path)
    // The name may lie: an iPhone photo that was sent on as "IMG_1234.jpg", the page of a site that was saved as "cover.jpg".
    const kind = isHeic(bytes) ? null : pictureKind(bytes)
    if (!kind) throw new Error(isHeic(bytes) ? 'This is a photo of an iPhone (HEIC), which Manga Shelf cannot show. Save it as a JPG or PNG first.' : 'This file is no picture that Manga Shelf can show. Choose a JPG, PNG, WebP, GIF or AVIF image.')
    if (!isWholePicture(bytes, kind)) throw new Error('This picture is not complete. Perhaps it was not downloaded to the end.')
    return this.store(seriesId, volume, bytes, PICTURE_ENDINGS[kind])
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
    const name = `${seriesId}_v${volume}_${signOf(bytes)}${ext}`
    await this.put(name, bytes)
    return name
  }

  /** A cover out of a backup, under the name its library knows it by. False when it is here already. */
  async bringIn(name: string, bytes: Uint8Array): Promise<boolean> {
    if (!COVER_NAME.test(name) || !pictureKind(bytes) || bytes.length > MAX_BYTES) throw new Error('Not a cover')
    // Not by its size alone: a power cut leaves files that have one and nothing in them.
    const isHere = await fsp.readFile(join(this.directory, name)).then((own) => own.equals(bytes), () => false)
    if (isHere) await this.wantAgain(name)
    else await this.put(name, bytes)
    return !isHere
  }

  /** One that was brought in a moment ago, and that no library came to name. */
  takeBack(name: string): Promise<void> {
    return this.remove(name)
  }

  private async put(name: string, bytes: Uint8Array): Promise<void> {
    await writeFlushed(join(this.directory, name), bytes)
    await this.wantAgain(name)
  }

  /** It may be one that was replaced before: then it is not cleared away. */
  private wantAgain(name: string): Promise<void> {
    return this.inTurn(async () => {
      const names = await this.letGoOf()
      if (names.includes(name)) await this.keepList(names.filter((other) => other !== name))
    }).catch((error) => console.error('The list of old covers could not be changed', error))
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

  private async remove(name: string): Promise<void> {
    if (!COVER_NAME.test(name)) return
    await fsp.unlink(join(this.directory, name)).catch(() => {})
  }
}
