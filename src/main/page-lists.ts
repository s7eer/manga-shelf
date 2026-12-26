/**
 * The page addresses of the chapters that were opened, one small file each in userData/web-chapters. Resuming a chapter
 * then starts on its pages, whose pictures are on the disk too (picture-store.ts), and works without a connection.
 */
import { createHash } from 'node:crypto'
import { promises as fsp } from 'node:fs'
import { join } from 'node:path'
import type { SourceChapterPages } from '../shared/sources'

/** Chapters remembered beside the held ones; the ones opened longest ago leave first. */
const KEPT = 300
const MOST_PAGES = 2000

export interface KeptPages { at: number; value: SourceChapterPages }

/** The same page under another address: some sites hand out a new server and token every time. */
export const samePicture = (a: string, b: string): boolean => {
  const tail = (url: string): string => { try { return new URL(url).pathname.split('/').slice(-2).join('/') } catch { return url } }
  return a === b || tail(a) === tail(b)
}

type Size = { width: number; height: number } | null
const readSize = (value: unknown): Size => {
  const { width, height } = (value ?? {}) as { width?: unknown; height?: unknown }
  return typeof width === 'number' && typeof height === 'number' && width > 0 && height > 0 ? { width, height } : null
}

/** What is in a file, or null when it is not a chapter's list. */
function readList(text: string, chapterUrl: string): SourceChapterPages | null {
  const raw = JSON.parse(text) as { chapterUrl?: unknown; images?: unknown; sizes?: unknown }
  if (raw?.chapterUrl !== chapterUrl || !Array.isArray(raw.images) || !raw.images.length || raw.images.length > MOST_PAGES) return null
  if (!raw.images.every((image): image is string => typeof image === 'string' && /^https?:\/\//i.test(image))) return null
  const sizes = Array.isArray(raw.sizes) && raw.sizes.length === raw.images.length ? raw.sizes.map(readSize) : null
  return { chapterUrl, images: raw.images, ...(sizes ? { sizes } : {}) }
}

export interface PageListOptions {
  most?: number
  /** Somebody will say which chapters are held, and after a start none leaves before that. */
  holds?: boolean
  /** The addresses a chapter had before its site moved. What was opened under one of them is still here. */
  earlier?: (chapterUrl: string) => string[]
}

export class PageLists {
  private written = 0
  private readonly most: number
  /** Files of chapters that somebody is about to read (keep-ahead.ts); null while it is not known yet which those are. */
  private held: Set<string> | null

  constructor(private readonly directory: string, private readonly options: PageListOptions = {}) {
    this.most = options.most ?? KEPT
    this.held = options.holds ? null : new Set()
  }

  /** The lists of these chapters stay, however long ago they came. */
  hold(chapterUrls: string[]): void {
    this.held = new Set(chapterUrls.map((url) => this.fileFor(url)))
  }

  async read(chapterUrl: string): Promise<KeptPages | null> {
    for (const url of [chapterUrl, ...this.options.earlier?.(chapterUrl) ?? []]) {
      try {
        const file = this.fileFor(url)
        const [text, stat] = await Promise.all([fsp.readFile(file, 'utf8'), fsp.stat(file)])
        const value = readList(text, url)
        if (value) return { at: stat.mtimeMs, value: { ...value, chapterUrl } }
      } catch { /* It was not opened under this address, or its file is damaged. */ }
    }
    return null
  }

  async clear(): Promise<void> {
    await fsp.rm(this.directory, { recursive: true, force: true }).catch(() => {})
  }

  /** Remember a chapter. When that is not possible, its site is asked next time, as always. */
  async write(value: SourceChapterPages): Promise<void> {
    const file = this.fileFor(value.chapterUrl)
    const part = `${file}.${++this.written}.part`
    try {
      await fsp.mkdir(this.directory, { recursive: true })
      await fsp.writeFile(part, JSON.stringify(value), 'utf8')
      await fsp.rename(part, file)
      if (this.written % 20 === 1) await this.trim()
    } catch {
      await fsp.rm(part, { force: true }).catch(() => {})
    }
  }

  private async trim(): Promise<void> {
    const { held } = this
    if (!held) return
    const paths = (await fsp.readdir(this.directory)).map((name) => join(this.directory, name)).filter((path) => !held.has(path))
    const files = await Promise.all(paths.map(async (path) => ({ path, at: await fsp.stat(path).then((stat) => stat.mtimeMs, () => 0) })))
    for (const { path } of files.sort((a, b) => b.at - a.at).slice(this.most)) await fsp.rm(path, { force: true })
  }

  private fileFor(chapterUrl: string): string {
    return join(this.directory, `${createHash('sha1').update(chapterUrl).digest('hex')}.json`)
  }
}
