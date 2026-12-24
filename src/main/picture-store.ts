/**
 * Pictures of sites kept on this computer, in userData/web-pictures. One file for each picture, named by a hash:
 * nothing a site says becomes part of a name. The folder is its own list (a file's time is when it was last used),
 * so there is no list that could be damaged, and reading one picture never waits for the rest to be counted.
 */
import { createHash } from 'node:crypto'
import { promises as fsp } from 'node:fs'
import { join } from 'node:path'
import type { EnhanceCacheStats } from '../shared/types'
import { isWholePicture, PICTURE_TYPES, pictureKind } from './picture-kind'

export interface StoredPicture { bytes: Uint8Array; contentType: string }

export interface PictureStoreOptions {
  directory: string
  /** Never more than this, whatever room there is. */
  capBytes?: number
  /** Free bytes on the drive; null when it cannot be told. */
  freeBytes?: () => Promise<number | null>
  now?: () => number
}

export const DEFAULT_PICTURE_BYTES = 1024 * 1024 * 1024
/** Of what is free on the drive, at most this share. */
const SHARE_OF_FREE = 0.1
/** The room on the drive is looked at again after this many new pictures. */
const LOOK_AGAIN = 50
/** A file's time is moved only when it is older than this: turning back and forth is not worth writing to the disk. */
const TOUCH_MS = 60 * 60_000
const FILE = /^[a-f0-9]{40}$/
/** What a stopped write leaves behind. */
const PART = /^[a-f0-9]{40}\.\d+\.part$/

const fileOf = (name: string): string => createHash('sha1').update(name).digest('hex')

export class PictureStore {
  readonly directory: string
  private readonly cap: number
  private readonly now: () => number
  private readonly freeBytes: () => Promise<number | null>
  /** Every file with its size and its time on the disk; the one used longest ago comes first. */
  private readonly files = new Map<string, { size: number; at: number }>()
  private total = 0
  private room: number
  private written = 0
  private counted: Promise<void> | null = null

  constructor(options: PictureStoreOptions) {
    this.directory = options.directory
    this.cap = options.capBytes ?? DEFAULT_PICTURE_BYTES
    this.room = this.cap
    this.now = options.now ?? Date.now
    this.freeBytes = options.freeBytes ?? (() => fsp.statfs(this.directory).then((drive) => drive.bavail * drive.bsize, () => null))
  }

  /** The picture kept under this name, or null. A damaged file is taken away and counts as missing. */
  async read(name: string): Promise<StoredPicture | null> {
    const file = fileOf(name)
    const bytes = await fsp.readFile(join(this.directory, file)).catch(() => null)
    if (!bytes) return null
    const kind = pictureKind(bytes)
    if (!kind || !isWholePicture(bytes, kind)) {
      await this.remove(file)
      return null
    }
    this.touch(file)
    return { bytes, contentType: PICTURE_TYPES[kind] }
  }

  /** The first bytes of a kept picture, enough to know its size; null when it is not here. */
  async head(name: string, length: number): Promise<Uint8Array | null> {
    const file = await fsp.open(join(this.directory, fileOf(name)), 'r').catch(() => null)
    if (!file) return null
    try {
      const bytes = Buffer.alloc(length)
      return bytes.subarray(0, (await file.read(bytes, 0, length, 0)).bytesRead)
    } catch {
      return null
    } finally {
      await file.close().catch(() => {})
    }
  }

  /** Keep a whole picture. A drive that is full or locked only means that it is fetched again next time. */
  async write(name: string, bytes: Uint8Array): Promise<void> {
    const kind = pictureKind(bytes)
    if (!kind || !isWholePicture(bytes, kind)) return
    await this.count()
    if (this.written++ % LOOK_AGAIN === 0) await this.measure()
    if (bytes.length > this.room) return
    const file = fileOf(name)
    // Written beside its place and moved there: a file that was cut off never carries a real name.
    const part = join(this.directory, `${file}.${this.written}.part`)
    try {
      await fsp.writeFile(part, bytes)
      await fsp.rename(part, join(this.directory, file))
    } catch {
      await fsp.rm(part, { force: true }).catch(() => {})
      return
    }
    this.forget(file)
    this.files.set(file, { size: bytes.length, at: this.now() })
    this.total += bytes.length
    await this.trim()
  }

  async stats(): Promise<EnhanceCacheStats> {
    await this.count()
    await this.measure()
    return { bytes: this.total, count: this.files.size, capBytes: this.room }
  }

  async clear(): Promise<EnhanceCacheStats> {
    await this.count()
    for (const file of [...this.files.keys()]) await this.remove(file)
    return this.stats()
  }

  /** Count what is there, once, and clear away what a stopped write left behind. Anything else in the folder is not ours. */
  private count(): Promise<void> {
    this.counted ??= (async () => {
      await fsp.mkdir(this.directory, { recursive: true }).catch(() => {})
      const found: { file: string; size: number; at: number }[] = []
      for (const file of await fsp.readdir(this.directory).catch(() => [] as string[])) {
        const stat = FILE.test(file) ? await fsp.stat(join(this.directory, file)).catch(() => null) : null
        if (stat?.isFile() && stat.size > 0) found.push({ file, size: stat.size, at: stat.mtimeMs })
        else if (stat?.isFile() || PART.test(file)) await fsp.rm(join(this.directory, file), { force: true }).catch(() => {})
      }
      for (const { file, size, at } of found.sort((a, b) => a.at - b.at)) {
        this.files.set(file, { size, at })
        this.total += size
      }
    })()
    return this.counted
  }

  /** What may be kept now: the cap, and no more than a share of the free drive with what is here counted as free. */
  private async measure(): Promise<void> {
    const free = await this.freeBytes()
    this.room = free === null ? this.cap : Math.min(this.cap, Math.floor((free + this.total) * SHARE_OF_FREE))
    await this.trim()
  }

  private async trim(): Promise<void> {
    for (const file of [...this.files.keys()]) {
      if (this.total <= this.room) return
      await this.remove(file)
    }
  }

  /** Used now, so the last one to go. The file itself is told only once an hour. */
  private touch(file: string): void {
    const known = this.files.get(file)
    const now = this.now()
    const tell = !known || now - known.at > TOUCH_MS
    if (known) {
      this.files.delete(file)
      this.files.set(file, { size: known.size, at: tell ? now : known.at })
    }
    if (tell) void fsp.utimes(join(this.directory, file), now / 1000, now / 1000).catch(() => {})
  }

  private forget(file: string): void {
    this.total -= this.files.get(file)?.size ?? 0
    this.files.delete(file)
  }

  private async remove(file: string): Promise<void> {
    this.forget(file)
    await fsp.rm(join(this.directory, file), { force: true }).catch(() => {})
  }
}
