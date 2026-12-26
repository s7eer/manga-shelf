/**
 * Files that are on the drive before they count. Windows notes the name and the size of a file at once, and writes what is
 * in it some seconds later: when the power goes in between, the file is there, as large as it should be, and full of
 * zeros. So what a person would miss is sent to the drive first and gets its name afterwards. What can be made again need
 * not be, as long as whoever reads it looks whether it is whole.
 */
import { randomUUID } from 'node:crypto'
import { promises as fsp } from 'node:fs'
import type { FileHandle } from 'node:fs/promises'
import { join } from 'node:path'
import { errorCode, isMissingError, isTransientFsError } from './fs-safe'

const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))

/** A virus scanner or the indexer holds a fresh file for a moment: what fails for such a reason is tried a few times, for two seconds in all. */
async function patiently<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await run()
    } catch (error) {
      if (attempt >= 5 || !isTransientFsError(error)) throw error
      await pause(150 * (attempt + 1))
    }
  }
}

/** Only a missing file means there is nothing to keep. */
export async function readIfPresent(path: string): Promise<string | null> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fsp.readFile(path, 'utf8')
    } catch (error) {
      if (isMissingError(error)) return null
      if (attempt >= 5) throw error
      await pause(60 * (attempt + 1))
    }
  }
}

export const renamePatiently = (from: string, to: string): Promise<void> => patiently(() => fsp.rename(from, to))

/** What Windows answers for a drive that cannot flush (some shares on the network), or a file that is in use. What was written is there all the same, as far as anybody can know. */
const CANNOT_FLUSH = new Set(['EINVAL', 'ENOTSUP', 'ENOSYS', 'EISDIR', 'EBADF', 'EPERM', 'EACCES', 'EBUSY'])
const unlessItCannot = (error: unknown): void => { if (!CANNOT_FLUSH.has(errorCode(error) ?? '')) throw error }
export const flush = (file: FileHandle): Promise<void> => file.sync().catch(unlessItCannot)

/** Sends to the drive what was written to a file. Fails when the drive did not take it, or when the file is gone. */
export async function flushFile(path: string): Promise<void> {
  const file = await patiently(() => fsp.open(path, 'r+')).catch(unlessItCannot)
  if (!file) return
  try {
    await flush(file)
  } finally {
    await file.close()
  }
}

/** The same for every file in a folder, one after the other: four threads do all the reading and writing of the app, and a page that is read must not wait for them. */
export async function flushFolder(folder: string): Promise<void> {
  for (const entry of await fsp.readdir(folder, { withFileTypes: true })) if (entry.isFile()) await flushFile(join(folder, entry.name))
}

/** So many first bytes tell: no picture, note or list of the app begins with as many zeros. */
const FIRST_BYTES = 12

/** Is this what a power cut left of a file that was not on the drive yet? */
export async function isBlankFile(path: string): Promise<boolean> {
  const file = await fsp.open(path, 'r').catch(() => null)
  if (!file) return false
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(FIRST_BYTES), 0, FIRST_BYTES, 0)
    return buffer.subarray(0, bytesRead).every((byte) => byte === 0)
  } finally {
    await file.close()
  }
}

/** For what the app keeps and can do without: a file of zeros goes, so that it is made anew. True when it went. */
export async function removeIfBlank(path: string): Promise<boolean> {
  if (!(await isBlankFile(path))) return false
  return fsp.rm(path, { force: true }).then(() => true, () => false)
}

/** Writes a file whole or not at all: beside its place, then to the drive, and only then under its name. */
export async function writeFlushed(path: string, data: string | Uint8Array): Promise<void> {
  const temporary = `${path}.${randomUUID()}.tmp`
  try {
    const file = await fsp.open(temporary, 'w')
    try {
      await file.writeFile(data)
      await flush(file)
    } finally {
      await file.close()
    }
    await renamePatiently(temporary, path)
  } catch (error) {
    await fsp.rm(temporary, { force: true }).catch(() => {})
    throw error
  }
}

/** A copy under another name, whole or not at all. Nothing happens where there is one already, or nothing to copy. */
export async function copyFlushed(from: string, to: string): Promise<void> {
  const data = await fsp.readFile(from).catch(() => null)
  if (data && !(await fsp.stat(to).catch(() => null))) await writeFlushed(to, data)
}
