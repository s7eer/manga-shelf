import { closeSync, copyFileSync, fsyncSync, mkdirSync, openSync, promises as fsp, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import type { FileHandle } from 'node:fs/promises'
import { dirname } from 'node:path'

/** File operations can fail transiently while antivirus, Search or OneDrive holds a file. */
const TRANSIENT_CODES = new Set(['EBUSY', 'EPERM', 'EACCES', 'EAGAIN', 'EMFILE', 'ENFILE', 'EIO'])

export function errorCode(error: unknown): string | undefined {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code
    if (typeof code === 'string') return code
  }
  return undefined
}

export const isMissingError = (error: unknown): boolean => errorCode(error) === 'ENOENT'
export const isTransientFsError = (error: unknown): boolean => {
  const code = errorCode(error)
  return code !== undefined && TRANSIENT_CODES.has(code)
}

/** Synchronous pause used by the load path (which runs before the window exists). */
export const sleepSync = (ms: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

export interface ReadRetryOptions {
  /** Test seam; defaults to fs.readFileSync(path, 'utf8'). */
  read?: (path: string) => string
  /** Test seam; defaults to a synchronous sleep. */
  wait?: (ms: number) => void
  attempts?: number
}

/**
 * Read UTF-8 text, retrying transient lock errors. A genuinely missing file or
 * a real permission problem is thrown immediately; the caller decides whether
 * that means "no file yet" or "do not touch this file".
 */
export function readTextWithRetry(path: string, options: ReadRetryOptions = {}): string {
  const read = options.read ?? ((file: string) => readFileSync(file, 'utf8'))
  const wait = options.wait ?? sleepSync
  const attempts = options.attempts ?? 6
  let last: unknown
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      return read(path)
    } catch (error) {
      last = error
      if (!isTransientFsError(error) || attempt === attempts - 1) throw error
      wait(60 * (attempt + 1))
    }
  }
  throw last
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function renameWithRetry(from: string, to: string): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      await fsp.rename(from, to)
      return
    } catch (error) {
      if (!isTransientFsError(error) || attempt >= 5) throw error
      await sleep(40 * (attempt + 1))
    }
  }
}

function renameWithRetrySync(from: string, to: string): void {
  for (let attempt = 0; ; attempt++) {
    try {
      renameSync(from, to)
      return
    } catch (error) {
      if (!isTransientFsError(error) || attempt >= 5) throw error
      sleepSync(40 * (attempt + 1))
    }
  }
}

/** Windows refuses fsync on a directory handle; that is harmless, so ignore it. */
async function syncDirectory(directory: string): Promise<void> {
  let handle: FileHandle | undefined
  try {
    handle = await fsp.open(directory, 'r')
    await handle.sync()
  } catch { /* not supported on this platform/filesystem */ } finally {
    await handle?.close().catch(() => {})
  }
}

function syncDirectorySync(directory: string): void {
  let fd: number | undefined
  try {
    fd = openSync(directory, 'r')
    fsyncSync(fd)
  } catch { /* not supported on this platform/filesystem */ } finally {
    if (fd !== undefined) try { closeSync(fd) } catch { /* ignore */ }
  }
}

/**
 * Keep the previous good copy as `<file>.bak`. Best effort: a locked backup
 * must not stop the new data from being written.
 */
async function backupCurrent(file: string): Promise<void> {
  const backup = `${file}.bak`
  try {
    const stat = await fsp.stat(file)
    if (!stat.isFile() || stat.size === 0) return
  } catch (error) {
    if (isMissingError(error)) return
    throw error
  }
  const temp = `${backup}.${process.pid}.tmp`
  try {
    await fsp.copyFile(file, temp)
    const handle = await fsp.open(temp, 'r+')
    try { await handle.sync() } finally { await handle.close() }
    await renameWithRetry(temp, backup)
  } finally {
    await fsp.unlink(temp).catch(() => {})
  }
}

function backupCurrentSync(file: string): void {
  const backup = `${file}.bak`
  const temp = `${backup}.${process.pid}.tmp`
  try {
    copyFileSync(file, temp)
  } catch (error) {
    if (isMissingError(error)) return
    throw error
  }
  try {
    const fd = openSync(temp, 'r+')
    try { fsyncSync(fd) } finally { closeSync(fd) }
    renameWithRetrySync(temp, backup)
  } finally {
    try { unlinkSync(temp) } catch { /* ignore */ }
  }
}

export interface DurableWriteOptions {
  /** Keep the previous file as `<file>.bak` (default true). */
  backup?: boolean
  /** Return false to abandon this write (e.g. a newer save already happened). */
  shouldWrite?: () => boolean
}

/**
 * Write text so that a crash/power cut leaves either the old file or the new
 * one, never a truncated file: write a temp file, fsync it, keep a backup of
 * the old file, atomically rename, then fsync the directory.
 */
export async function writeTextDurably(file: string, text: string, options: DurableWriteOptions = {}): Promise<void> {
  const directory = dirname(file)
  await fsp.mkdir(directory, { recursive: true })
  const temp = `${file}.${process.pid}.tmp`
  let handle: FileHandle | undefined
  try {
    handle = await fsp.open(temp, 'w')
    await handle.writeFile(text, 'utf8')
    await handle.sync()
    await handle.close()
    handle = undefined
    if (options.shouldWrite && !options.shouldWrite()) return
    if (options.backup !== false) {
      try { await backupCurrent(file) } catch (error) { console.error('Could not keep a backup of', file, error) }
    }
    if (options.shouldWrite && !options.shouldWrite()) return
    await renameWithRetry(temp, file)
    await syncDirectory(directory)
  } finally {
    await handle?.close().catch(() => {})
    await fsp.unlink(temp).catch(() => {})
  }
}

/** Synchronous variant used by the final save while the window is closing. */
export function writeTextDurablySync(file: string, text: string, options: DurableWriteOptions = {}): void {
  const directory = dirname(file)
  mkdirSync(directory, { recursive: true })
  const temp = `${file}.${process.pid}.sync.tmp`
  let fd: number | undefined
  try {
    fd = openSync(temp, 'w')
    writeFileSync(fd, text, 'utf8')
    fsyncSync(fd)
    closeSync(fd)
    fd = undefined
    if (options.shouldWrite && !options.shouldWrite()) return
    if (options.backup !== false) {
      try { backupCurrentSync(file) } catch (error) { console.error('Could not keep a backup of', file, error) }
    }
    if (options.shouldWrite && !options.shouldWrite()) return
    renameWithRetrySync(temp, file)
    syncDirectorySync(directory)
  } finally {
    if (fd !== undefined) try { closeSync(fd) } catch { /* ignore */ }
    try { unlinkSync(temp) } catch { /* already renamed or never created */ }
  }
}
