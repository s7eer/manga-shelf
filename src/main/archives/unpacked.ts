import { createHash, randomUUID } from 'node:crypto'
import { promises as fsp } from 'node:fs'
import { basename, join } from 'node:path'
import { LruIndex } from '../enhance-cache'
import { renamePatiently } from '../flushed'
import { ZipError } from '../zip'

/**
 * Chapters that had to be unpacked (CBR, CB7), one file each in a folder of the
 * app's own. The files read last stay, up to a size limit; the rest is made
 * again when it is needed. File names are hashes, so nothing from an archive
 * ever becomes part of a path.
 *
 * Whoever opens a chapter does not wait until its file is on the drive as well.
 * So one from an earlier run is looked at before it is believed: a power cut
 * leaves its name and its size, and zeros in it.
 */
const GIGABYTE = 1024 ** 3
const NAME = /^[a-f0-9]{40}\.bin$/
/** The drive must keep this much. */
const KEEP_FREE = GIGABYTE

/** Is everything in this file that was unpacked into it? */
export type IsWhole = (path: string) => Promise<boolean>

export class UnpackedChapters {
  private readonly index: LruIndex
  private readonly pending = new Map<string, Promise<string>>()
  /** Files that this run made, or looked at. */
  private readonly trusted = new Set<string>()
  private ready: Promise<void> | null = null

  constructor(private readonly directory: string, capBytes = GIGABYTE) {
    this.index = new LruIndex(capBytes)
  }

  /** Forgets what a killed run left behind and learns what is there. */
  private init(): Promise<void> {
    this.ready ??= (async () => {
      await fsp.mkdir(this.directory, { recursive: true })
      for (const name of await fsp.readdir(this.directory)) {
        const path = join(this.directory, name)
        const stat = await fsp.stat(path).catch(() => null)
        if (NAME.test(name) && stat?.isFile()) this.index.add(name, stat.size, stat.mtimeMs)
        else await fsp.rm(path, { recursive: true, force: true }).catch(() => {})
      }
      await this.remove(this.index.evict())
    })()
    return this.ready
  }

  private nameOf(archive: string, stamp: string): string {
    return `${createHash('sha1').update(`${archive.toLowerCase()}\n${stamp}`).digest('hex')}.bin`
  }

  /** The unpacked file of this version of an archive, or null when it has to be made, for the first time or once more. */
  async find(archive: string, stamp: string, isWhole: IsWhole): Promise<string | null> {
    await this.init()
    const name = this.nameOf(archive, stamp)
    const path = join(this.directory, name)
    if (!this.index.has(name)) return null
    if (!this.trusted.has(name)) {
      const whole = await isWhole(path).catch(() => false)
      // Another reader of this archive may have made it anew meanwhile.
      if (this.pending.has(name)) return null
      if (!whole && !this.trusted.has(name)) {
        this.index.remove(name)
        await this.remove([name])
        return null
      }
      this.trusted.add(name)
    }
    const now = Date.now()
    this.index.touch(name, now)
    // The time of the last use orders the files after a restart too.
    return fsp.utimes(path, now / 1000, now / 1000).then(() => path, () => { this.index.remove(name); return null })
  }

  /** A page of this unpacked file is being read: it stays while others go. False when it is gone. */
  async inUse(path: string): Promise<boolean> {
    if (!this.index.touch(basename(path), Date.now())) return false
    return fsp.access(path).then(() => true, () => false)
  }

  /** The unpacked file; `make` writes it when it is not there. Two readers of one archive wait for the same work. */
  async get(archive: string, stamp: string, expected: number, make: (target: string) => Promise<void>, isWhole: IsWhole): Promise<string> {
    const there = await this.find(archive, stamp, isWhole)
    if (there) return there
    const name = this.nameOf(archive, stamp)
    let work = this.pending.get(name)
    if (!work) {
      work = this.make(name, expected, make).finally(() => this.pending.delete(name))
      this.pending.set(name, work)
    }
    return work
  }

  private async make(name: string, expected: number, make: (target: string) => Promise<void>): Promise<string> {
    await this.room(expected)
    const path = join(this.directory, name)
    const part = `${path}.part`
    try {
      await make(part)
      await renamePatiently(part, path)
    } finally {
      await fsp.rm(part, { force: true }).catch(() => {})
    }
    const { size } = await fsp.stat(path)
    this.trusted.add(name)
    await this.remove(this.index.add(name, size, Date.now()))
    return path
  }

  /** A place to work in for a moment: nothing of it is kept. */
  async aside<T>(expected: number, work: (target: string) => Promise<T>): Promise<T> {
    await this.init()
    await this.room(expected)
    const target = join(this.directory, `${randomUUID()}.part`)
    try {
      return await work(target)
    } finally {
      await fsp.rm(target, { force: true }).catch(() => {})
    }
  }

  /** Twice the size is needed for a moment: the copy that is unpacked, and the result. */
  private async room(expected: number): Promise<void> {
    const free = async (): Promise<number> => fsp.statfs(this.directory).then((stats) => stats.bavail * stats.bsize, () => Infinity)
    if (await free() >= expected * 2 + KEEP_FREE) return
    const names = this.index.names()
    this.index.clear()
    await this.remove(names)
    if (await free() < expected * 2 + KEEP_FREE) throw new ZipError('The disk is full. This chapter has to be unpacked first, which needs some free space.')
  }

  private async remove(names: string[]): Promise<void> {
    for (const name of names) await fsp.rm(join(this.directory, name), { force: true }).catch(() => {})
  }
}
