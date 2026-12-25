import { createHash } from 'node:crypto'
import { promises as fsp } from 'node:fs'
import { join } from 'node:path'
import type { EnhanceCacheStats } from '../shared/types'
import { readAt } from './archives/read-at'
import { renamePatiently } from './flushed'
import { AFTER_END, isWholePicture, KIND_BYTES, pictureKind } from './picture-kind'

/**
 * Cache of enhanced pages in userData/enhance-cache. Every file is named after a
 * hash of what it was made from, so the folder needs no index file that could
 * be damaged: the size cap and least-recently-used order are rebuilt from the
 * files themselves (their modification time is bumped whenever a page is used).
 */

const MEGABYTE = 1024 * 1024
/** About 1.5 GB of enhanced pages by default. */
export const DEFAULT_ENHANCE_CACHE_BYTES = 1536 * MEGABYTE
/** Bump when the way enhanced pages are made changes, so old files are not reused. */
const KEY_VERSION = 1
export const ENHANCE_FILE = /^[a-f0-9]{40}\.jpg$/

export interface EnhanceKeyInput {
  /** Absolute path of the PDF, archive or image the page comes from. */
  sourcePath: string
  /** Identity of that file, so an edited file is enhanced again. */
  size: number
  mtimeMs: number
  page: number
  model: string
  scale: number
}

/** Stable cache file name for one page of one file version. */
export function enhanceCacheName(input: EnhanceKeyInput): string {
  const text = JSON.stringify([
    KEY_VERSION,
    input.sourcePath.toLowerCase(),
    input.size,
    Math.round(input.mtimeMs),
    input.page,
    input.model,
    input.scale
  ])
  return `${createHash('sha1').update(text).digest('hex')}.jpg`
}

interface Entry {
  size: number
  lastUsed: number
}

/** Size-capped LRU bookkeeping (no file system access; unit-tested on its own). */
export class LruIndex {
  private readonly entries = new Map<string, Entry>()
  private total = 0

  constructor(readonly capBytes: number) {}

  get bytes(): number {
    return this.total
  }

  get count(): number {
    return this.entries.size
  }

  has(name: string): boolean {
    return this.entries.has(name)
  }

  names(): string[] {
    return [...this.entries.keys()]
  }

  /** Record a use; returns false for an unknown name. */
  touch(name: string, now: number): boolean {
    const entry = this.entries.get(name)
    if (!entry) return false
    entry.lastUsed = now
    return true
  }

  /** Add (or replace) an entry and return the names evicted to stay under the cap. */
  add(name: string, size: number, lastUsed: number, protect: ReadonlySet<string> = new Set()): string[] {
    this.remove(name)
    this.entries.set(name, { size: Math.max(0, size), lastUsed })
    this.total += Math.max(0, size)
    return this.evict(new Set([...protect, name]))
  }

  remove(name: string): boolean {
    const entry = this.entries.get(name)
    if (!entry) return false
    this.entries.delete(name)
    this.total -= entry.size
    return true
  }

  clear(): void {
    this.entries.clear()
    this.total = 0
  }

  /**
   * Drop least recently used entries until the total fits the cap. Protected
   * names (the page just added, pages on screen) are kept even if that means
   * staying over the cap for a moment.
   */
  evict(protect: ReadonlySet<string> = new Set()): string[] {
    if (this.total <= this.capBytes) return []
    const oldest = [...this.entries.entries()]
      .filter(([name]) => !protect.has(name))
      .sort((a, b) => a[1].lastUsed - b[1].lastUsed)
    const removed: string[] = []
    for (const [name] of oldest) {
      if (this.total <= this.capBytes) break
      this.remove(name)
      removed.push(name)
    }
    return removed
  }
}

/** Both ends of the picture are there: a power cut leaves zeros from some point on, or in all of the file. */
async function isWhole(path: string): Promise<boolean> {
  const file = await fsp.open(path, 'r')
  try {
    const { size } = await file.stat()
    const kind = pictureKind(await readAt(file, 0, KIND_BYTES))
    return kind === 'jpeg' || kind === 'png' ? isWholePicture(await readAt(file, Math.max(0, size - AFTER_END), AFTER_END), kind) : kind !== null
  } finally {
    await file.close()
  }
}

export interface EnhanceCacheOptions {
  directory: string
  capBytes?: number
  now?: () => number
}

export class EnhanceCache {
  readonly directory: string
  private readonly index: LruIndex
  private readonly now: () => number
  /** Files that this run made, or looked at. */
  private readonly trusted = new Set<string>()
  private ready: Promise<void> | null = null

  constructor(options: EnhanceCacheOptions) {
    this.directory = options.directory
    this.index = new LruIndex(options.capBytes ?? DEFAULT_ENHANCE_CACHE_BYTES)
    this.now = options.now ?? Date.now
  }

  /** Scan the folder once: forget stray partial files, rebuild the LRU, enforce the cap. */
  init(): Promise<void> {
    this.ready ??= this.scan()
    return this.ready
  }

  private async scan(): Promise<void> {
    await fsp.mkdir(this.directory, { recursive: true })
    const names = await fsp.readdir(this.directory).catch(() => [] as string[])
    const evicted: string[] = []
    for (const name of names) {
      const path = join(this.directory, name)
      if (!ENHANCE_FILE.test(name)) {
        // Partial output from a run that was interrupted; the work folder is rebuilt per run.
        await fsp.rm(path, { recursive: true, force: true }).catch(() => {})
        continue
      }
      const stat = await fsp.stat(path).catch(() => null)
      if (!stat?.isFile() || stat.size === 0) {
        await fsp.rm(path, { force: true }).catch(() => {})
        continue
      }
      evicted.push(...this.index.add(name, stat.size, stat.mtimeMs))
    }
    await this.unlink([...evicted, ...this.index.evict()])
  }

  pathOf(name: string): string {
    if (!ENHANCE_FILE.test(name)) throw new Error('Invalid enhanced page name.')
    return join(this.directory, name)
  }

  /** The cached file for this name (and mark it used), or null. */
  async lookup(name: string): Promise<string | null> {
    await this.init()
    if (!this.index.has(name)) return null
    const path = this.pathOf(name)
    if (!this.trusted.has(name)) {
      if (!(await isWhole(path).catch(() => false)) && !this.trusted.has(name)) {
        this.index.remove(name)
        await this.unlink([name])
        return null
      }
      this.trusted.add(name)
    }
    const now = this.now()
    this.index.touch(name, now)
    // Keep the LRU order across restarts; a failed touch only affects ordering.
    const seconds = now / 1000
    await fsp.utimes(path, seconds, seconds).catch(async (error: NodeJS.ErrnoException) => {
      if (error?.code === 'ENOENT') this.index.remove(name)
    })
    return this.index.has(name) ? path : null
  }

  /** Move a finished file into the cache and evict old pages (never those in `protect`). */
  async put(name: string, file: string, protect: ReadonlySet<string> = new Set()): Promise<string> {
    await this.init()
    const target = this.pathOf(name)
    const stat = await fsp.stat(file)
    if (!stat.isFile() || stat.size === 0) throw new Error('The enhanced page is empty.')
    await fsp.rm(target, { force: true }).catch(() => {})
    await renamePatiently(file, target)
    this.trusted.add(name)
    await this.unlink(this.index.add(name, stat.size, this.now(), protect))
    return target
  }

  async clear(): Promise<EnhanceCacheStats> {
    await this.init()
    const names = this.index.names()
    this.index.clear()
    await this.unlink(names)
    return this.stats()
  }

  stats(): EnhanceCacheStats {
    return { bytes: this.index.bytes, count: this.index.count, capBytes: this.index.capBytes }
  }

  private async unlink(names: string[]): Promise<void> {
    for (const name of names) await fsp.rm(join(this.directory, name), { force: true }).catch(() => {})
  }
}
