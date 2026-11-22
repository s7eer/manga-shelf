import { mkdirSync, promises as fsp, readdirSync } from 'node:fs'
import { join } from 'node:path'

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
    const target = join(this.directory, name)
    const temp = `${target}.${process.pid}.tmp`
    try {
      await fsp.writeFile(temp, bytes)
      await fsp.rename(temp, target)
    } finally {
      await fsp.unlink(temp).catch(() => {})
    }
    return `manga://thumb/${name}`
  }
}
