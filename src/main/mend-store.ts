/**
 * Keeps the mended lines of translated chapters (shared/mends.ts), a small file for each. It is called like the file of the translation it belongs to,
 * so it is found wherever that one is: after a site or a folder has moved, and out of a backup.
 */
import { existsSync, mkdirSync, promises as fsp } from 'node:fs'
import { join } from 'node:path'
import { readMends, type Mend } from '../shared/mends'
import type { LanguageId } from '../shared/languages/index'
import { copyFlushed, readIfPresent, writeFlushed } from './flushed'
import { fileOrEarlier } from './earlier-file'
import { KeptFile } from './kept-file'

const isBook = (raw: unknown): boolean => Array.isArray((raw as { mends?: unknown } | null)?.mends)

export class MendStore {
  /** One that another program held while it was read must not be written over, so it is remembered. */
  private readonly files = new Map<string, KeptFile>()

  constructor(private readonly directory: string) {}

  /** `names`: what the file of the translation is called, and what it was called before its site moved. */
  private file(names: readonly string[]): KeptFile {
    const path = fileOrEarlier(names.map((name) => join(this.directory, name))), file = this.files.get(path) ?? new KeptFile(path, isBook)
    this.files.set(path, file)
    return file
  }

  read(names: readonly string[], pageCount: number, language: LanguageId = 'ar'): Mend[] {
    return readMends((this.file(names).read().raw as { mends?: unknown } | undefined)?.mends, pageCount, language)
  }

  /** Throws when it cannot be written; what was kept stays then. */
  async write(names: readonly string[], pageCount: number, mends: readonly Mend[]): Promise<void> {
    if (!mends.length) return this.forget(names)
    mkdirSync(this.directory, { recursive: true })
    this.file(names).write({ version: 1, pageCount, mends })
  }

  async forget(names: readonly string[]): Promise<void> {
    for (const name of names) for (const ending of ['', '.bak']) await fsp.rm(join(this.directory, `${name}${ending}`), { force: true })
  }

  /** The translation is kept under another name from now on. Mended lines that are there already stay. Throws when they cannot go along; they stay where they are then. */
  async move(from: string, to: string): Promise<void> {
    // Fails while another program holds the file. Its copy is older, and only stands in for one that is damaged.
    await readIfPresent(join(this.directory, from))
    const { raw } = this.file([from]).read()
    if (raw !== undefined && !existsSync(join(this.directory, to))) await writeFlushed(join(this.directory, to), JSON.stringify(raw))
    await this.forget([from])
  }

  async copy(from: readonly string[], to: string): Promise<void> {
    await copyFlushed(this.file(from).path, join(this.directory, to))
  }
}
