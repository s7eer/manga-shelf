import { createHash, randomUUID } from 'node:crypto'
import { promises as fsp } from 'node:fs'
import { join } from 'node:path'
import { readOpenBook, type OpenBookPages } from '../shared/open-book'

/** Works whose last pages are kept: the one that lies open on Home, and those under the covers of its library. */
const KEPT = 24

/**
 * The last pages read of each work, kept as small pictures so Home shows them at
 * once, also without a connection or with the drive unplugged. Lives in userData;
 * manga folders are never written to.
 */
export class OpenBookStore {
  constructor(private readonly directory: string) {}

  async load(seriesId: unknown): Promise<OpenBookPages | null> {
    if (typeof seriesId !== 'string' || !seriesId) return null
    try {
      const saved = JSON.parse(await fsp.readFile(this.fileFor(seriesId), 'utf8')) as { key?: unknown; latest?: unknown; earlier?: unknown; next?: unknown }
      const bytes = (value: unknown): Uint8Array | null => (typeof value === 'string' ? new Uint8Array(Buffer.from(value, 'base64')) : null)
      return readOpenBook({ key: saved.key, latest: bytes(saved.latest), earlier: bytes(saved.earlier), next: bytes(saved.next) })
    } catch {
      return null
    }
  }

  async save(seriesId: unknown, value: unknown): Promise<void> {
    const pages = readOpenBook(value)
    if (typeof seriesId !== 'string' || !seriesId || !pages) throw new Error('Not the pages of a series.')
    const text = (bytes: Uint8Array | null): string | null => bytes && Buffer.from(bytes).toString('base64')
    await fsp.mkdir(this.directory, { recursive: true })
    const file = this.fileFor(seriesId)
    const temporary = `${file}.${randomUUID()}.tmp`
    await fsp.writeFile(temporary, JSON.stringify({ key: pages.key, latest: text(pages.latest), earlier: text(pages.earlier), next: text(pages.next) }), 'utf8')
    await fsp.rename(temporary, file)
    await this.trim()
  }

  private async trim(): Promise<void> {
    const names = (await fsp.readdir(this.directory)).filter((name) => name.endsWith('.json'))
    if (names.length <= KEPT) return
    const files = await Promise.all(names.map(async (name) => {
      const path = join(this.directory, name)
      return { path, at: await fsp.stat(path).then((stat) => stat.mtimeMs, () => 0) }
    }))
    for (const { path } of files.sort((a, b) => b.at - a.at).slice(KEPT)) await fsp.rm(path, { force: true })
  }

  private fileFor(seriesId: string): string {
    return join(this.directory, `${createHash('sha256').update(seriesId).digest('hex').slice(0, 32)}.json`)
  }
}
