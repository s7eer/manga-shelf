import { mkdirSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { writeFlushed } from './flushed'

const NAME = /^[A-Za-z0-9_.-]+\.webp$/
const MAX_BYTES = 8 * 1024 * 1024

/** WebP covers under userData/thumbnails, reused across runs. */
export class ThumbnailStore {
  constructor(readonly directory: string) {
    mkdirSync(directory, { recursive: true })
  }

  list(): string[] {
    try {
      return readdirSync(this.directory).filter((name) => NAME.test(name))
    } catch {
      return []
    }
  }

  async save(name: string, bytes: Uint8Array): Promise<string> {
    if (!NAME.test(name)) throw new Error('Invalid thumbnail name')
    if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0 || bytes.byteLength > MAX_BYTES) {
      throw new Error('Invalid thumbnail data')
    }
    await writeFlushed(join(this.directory, name), bytes)
    return `manga://thumb/${name}`
  }
}
