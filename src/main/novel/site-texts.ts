/**
 * Texts of novel chapters that were read on a site, kept so that a chapter opens
 * again at once and without a connection. Two folders: `read` is limited and
 * forgets what was not opened for longest; `saved` holds downloaded chapters and
 * is never cleaned by itself, and so does `pictures` with what is drawn in them. A
 * file that cannot be read counts as missing.
 */
import { createHash } from 'node:crypto'
import { promises as fsp } from 'node:fs'
import { join } from 'node:path'
import { isPictureInText, NOVEL_LIMITS, type NovelBlock, type NovelMark, type NovelText } from '../../shared/novel'
import type { SourceChapter } from '../../shared/sources'
import { writeFlushed } from '../flushed'
import { isWholePicture, PICTURE_TYPES, pictureKind } from '../picture-kind'
import type { KeptList } from '../sources/base'
import { hasUncertainLock, markUncertainLock } from '../sources/structure'
import { withoutFalseHeadings } from './headings'
import { withoutWalls } from './walls'

/** About two thousand chapters. */
const READ_BYTES = 60 * 1024 * 1024
const LISTS_BYTES = 20 * 1024 * 1024

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= NOVEL_LIMITS.blockChars

function readBlock(raw: unknown): NovelBlock | null {
  if (!isObject(raw)) return null
  if (raw.k === 'break') return { k: 'break' }
  if (raw.k === 'h') return isText(raw.t) ? { k: 'h', t: raw.t } : null
  if (raw.k === 'img') {
    if (typeof raw.src !== 'string' || !(/^manga:\/\/(?:web|novel)\//.test(raw.src) || isPictureInText(raw.src))) return null
    const size = (value: unknown): number | undefined => (typeof value === 'number' && value > 0 && value < 100_000 ? value : undefined)
    return { k: 'img', src: raw.src, ...(typeof raw.alt === 'string' ? { alt: raw.alt } : {}), ...(size(raw.w) ? { w: size(raw.w) } : {}), ...(size(raw.h) ? { h: size(raw.h) } : {}) }
  }
  if ((raw.k !== 'p' && raw.k !== 'quote') || !isText(raw.t)) return null
  const { length } = raw.t
  const marks = Array.isArray(raw.m) ? raw.m.filter((mark): mark is NovelMark => Array.isArray(mark) && mark.length === 3
    && Number.isInteger(mark[0]) && Number.isInteger(mark[1]) && mark[0] >= 0 && mark[0] < mark[1] && mark[1] <= length && (mark[2] === 'b' || mark[2] === 'i')) : []
  return { k: raw.k, t: raw.t, ...(marks.length ? { m: marks } : {}) }
}

/** A chapter's text from a file of ours, or null when anything about it is wrong. */
export function readNovelText(raw: unknown): NovelText | null {
  if (!isObject(raw) || typeof raw.title !== 'string' || !Array.isArray(raw.blocks) || raw.blocks.length > NOVEL_LIMITS.blocksPerChapter) return null
  const blocks = raw.blocks.map(readBlock)
  if (!blocks.length || blocks.includes(null)) return null
  // One that an earlier version kept can still be a single line, or a single title.
  return { title: raw.title, blocks: withoutWalls(withoutFalseHeadings(blocks as NovelBlock[])), lang: typeof raw.lang === 'string' ? raw.lang : null, dir: raw.dir === 'rtl' ? 'rtl' : 'ltr' }
}

/** Small JSON files named by a hash of an address: nothing a site says goes into a file name. */
class KeptFolder {
  private bytes = -1
  private queue: Promise<unknown> = Promise.resolve()

  constructor(private readonly folder: string, private readonly capBytes: number | null) {}

  private path(address: string): string {
    return join(this.folder, `${createHash('sha1').update(address).digest('hex')}.json`)
  }

  async get(address: string): Promise<unknown> {
    const file = this.path(address)
    try {
      const value: unknown = JSON.parse(await fsp.readFile(file, 'utf8'))
      // Used now: the last to be forgotten.
      if (this.capBytes !== null) void fsp.utimes(file, new Date(), new Date()).catch(() => undefined)
      return value
    } catch {
      return null
    }
  }

  async has(address: string): Promise<boolean> {
    return (await fsp.stat(this.path(address)).catch(() => null))?.isFile() === true
  }

  /** One after the other, and whoever asked is told when it did not work. */
  set(address: string, value: unknown): Promise<void> {
    const work = this.queue.then(async () => {
      const file = this.path(address)
      const text = JSON.stringify(value)
      await fsp.mkdir(this.folder, { recursive: true })
      await writeFlushed(file, text)
      await this.clean(Buffer.byteLength(text))
    })
    this.queue = work.catch(() => undefined)
    return work
  }

  /** For what is only convenient to have: a full drive must not stop anybody from reading. */
  try(address: string, value: unknown): Promise<void> {
    return this.set(address, value).catch((error) => console.error('A chapter could not be kept', error))
  }

  private async clean(added: number): Promise<void> {
    if (this.capBytes === null) return
    if (this.bytes >= 0) this.bytes += added
    if (this.bytes >= 0 && this.bytes <= this.capBytes) return
    const names = await fsp.readdir(this.folder)
    const files = (await Promise.all(names.map(async (name) => {
      const stat = await fsp.stat(join(this.folder, name)).catch(() => null)
      return stat ? { name, size: stat.size, used: stat.mtimeMs } : null
    }))).filter((file) => file !== null).sort((a, b) => a.used - b.used)
    this.bytes = files.reduce((sum, file) => sum + file.size, 0)
    // Down to nine tenths, so this does not run again for the next chapter.
    for (const file of files) {
      if (this.bytes <= this.capBytes * 0.9 && this.bytes <= this.capBytes) break
      await fsp.rm(join(this.folder, file.name), { force: true })
      this.bytes -= file.size
    }
  }
}

/** The pictures of saved chapters, by the addresses their site has for them. */
class KeptPictures {
  /** The names of the files: every cover and page the window shows is looked for here first. */
  private names: Promise<Set<string>> | null = null

  constructor(private readonly folder: string) {}

  private all(): Promise<Set<string>> {
    return (this.names ??= fsp.readdir(this.folder).then((names) => new Set(names), () => new Set()))
  }

  async get(url: string): Promise<{ bytes: Uint8Array; contentType: string } | null> {
    const name = nameOf(url)
    if (!(await this.all()).has(name)) return null
    const bytes = await fsp.readFile(join(this.folder, name)).catch(() => null)
    const kind = bytes && pictureKind(bytes)
    return kind && isWholePicture(bytes, kind) ? { bytes, contentType: PICTURE_TYPES[kind] } : null
  }

  async set(url: string, bytes: Uint8Array): Promise<void> {
    const kind = pictureKind(bytes)
    if (!kind || !isWholePicture(bytes, kind)) return
    const name = nameOf(url)
    await fsp.mkdir(this.folder, { recursive: true })
    await fsp.writeFile(join(this.folder, `${name}.tmp`), bytes)
    await fsp.rename(join(this.folder, `${name}.tmp`), join(this.folder, name))
    ;(await this.all()).add(name)
  }
}
const nameOf = (url: string): string => createHash('sha1').update(url).digest('hex')

export class SiteTexts {
  private readonly pictures: KeptPictures
  private readonly read: KeptFolder
  private readonly saved: KeptFolder
  private readonly lists: KeptFolder

  /** `earlier`: the addresses a page had before its site moved. What was kept under one of them is still found. */
  constructor(directory: string, private readonly options: { readBytes?: number; earlier?: (url: string) => string[] } = {}) {
    this.read = new KeptFolder(join(directory, 'read'), options.readBytes ?? READ_BYTES)
    this.saved = new KeptFolder(join(directory, 'saved'), null)
    this.pictures = new KeptPictures(join(directory, 'pictures'))
    this.lists = new KeptFolder(join(directory, 'lists'), LISTS_BYTES)
  }

  async get(url: string): Promise<NovelText | null> {
    for (const at of this.every(url)) {
      const text = readNovelText(await this.saved.get(at)) ?? readNovelText(await this.read.get(at))
      if (text) return text
    }
    return null
  }

  private every(url: string): string[] {
    return [url, ...this.options.earlier?.(url) ?? []]
  }

  keep(url: string, text: NovelText): Promise<void> {
    return this.read.try(url, text)
  }

  /** Fails when it cannot be written: a chapter that is called saved has to be there. */
  pin(url: string, text: NovelText): Promise<void> {
    return this.saved.set(url, text)
  }

  async isSaved(url: string): Promise<boolean> {
    for (const at of this.every(url)) if (await this.saved.has(at)) return true
    return false
  }

  /** A picture of a downloaded chapter; null when it is not here, or not whole. */
  picture(url: string): Promise<{ bytes: Uint8Array; contentType: string } | null> {
    return this.pictures.get(url)
  }

  savePicture(url: string, bytes: Uint8Array): Promise<void> {
    return this.pictures.set(url, bytes)
  }

  /** A work's whole chapter list as it was last seen (long lists take many requests). */
  async list(workUrl: string): Promise<KeptList | null> {
    const raw = await this.lists.get(workUrl)
    if (!isObject(raw) || !Array.isArray(raw.chapters)) return null
    const chapters = raw.chapters.flatMap((item): SourceChapter[] => {
      if (!isObject(item) || typeof item.url !== 'string' || !/^https?:\/\//i.test(item.url) || typeof item.title !== 'string') return []
      const chapter: SourceChapter = {
        url: item.url, title: item.title, number: typeof item.number === 'number' && Number.isFinite(item.number) ? item.number : null,
        dateText: typeof item.dateText === 'string' ? item.dateText : null, ...(typeof item.volume === 'string' ? { volume: item.volume } : {}),
        ...(item.locked === true ? { locked: true as const } : {}), ...(typeof item.language === 'string' ? { language: item.language } : {})
      }
      if (item.unsure === true) markUncertainLock(chapter)
      return [chapter]
    })
    return chapters.length ? {
      chapters, total: typeof raw.total === 'number' && Number.isInteger(raw.total) ? raw.total : chapters.length,
      ...(typeof raw.readAt === 'number' && Number.isFinite(raw.readAt) ? { readAt: raw.readAt } : {})
    } : null
  }

  keepList(workUrl: string, list: KeptList): Promise<void> {
    return this.lists.try(workUrl, { version: 1, ...list, chapters: list.chapters.map((chapter) => (hasUncertainLock(chapter) ? { ...chapter, unsure: true } : chapter)) })
  }
}
