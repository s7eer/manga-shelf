import {
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import type { Dirent } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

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

/** Windows cannot fsync a directory; that is a platform limit, not a failed save. */
const DIRECTORY_SYNC_UNSUPPORTED = new Set(['EISDIR', 'EPERM', 'EACCES', 'EINVAL', 'EBADF', 'ENOTSUP', 'ENOSYS', 'ENOTDIR'])

export interface DirectorySyncResult {
  synced: boolean
  supported: boolean
  error?: unknown
}

export function syncDirectory(directory: string): DirectorySyncResult {
  if (process.platform === 'win32') {
    // Windows has no directory fsync. Durability relies on the temp-file fsync,
    // the atomic rename, and reading the file back after the rename.
    return { synced: false, supported: false }
  }
  let fd: number | undefined
  try {
    fd = openSync(directory, 'r')
    fsyncSync(fd)
    return { synced: true, supported: true }
  } catch (error) {
    if (DIRECTORY_SYNC_UNSUPPORTED.has(errorCode(error) ?? '')) {
      return { synced: false, supported: false, error }
    }
    console.error('Directory sync failed for', directory, error)
    return { synced: false, supported: true, error }
  } finally {
    if (fd !== undefined) try { closeSync(fd) } catch { /* ignore */ }
  }
}

/** Test seam: every file operation used by the durable commit protocol. */
export interface DurableIo {
  open(path: string, flags: string): number
  write(fd: number, text: string): void
  fsync(fd: number): void
  close(fd: number): void
  rename(from: string, to: string): void
  readFile(path: string): string
  unlink(path: string): void
  mkdir(path: string): void
  syncDirectory(path: string): DirectorySyncResult
}

export const nodeDurableIo: DurableIo = {
  open: (path, flags) => openSync(path, flags),
  write: (fd, text) => { writeFileSync(fd, text, 'utf8') },
  fsync: (fd) => fsyncSync(fd),
  close: (fd) => closeSync(fd),
  rename: (from, to) => renameWithRetrySync(from, to),
  readFile: (path) => readFileSync(path, 'utf8'),
  unlink: (path) => unlinkSync(path),
  mkdir: (path) => mkdirSync(path, { recursive: true }),
  syncDirectory
}

const ioFrom = (overrides?: Partial<DurableIo>): DurableIo => ({ ...nodeDurableIo, ...overrides })

/** The current library/settings could not be verified on disk after the write. */
export class FileVerificationError extends Error {
  constructor(readonly path: string, detail: string) {
    super(`The file could not be verified after saving (${detail}). The previous copy was kept; try again.`)
    this.name = 'FileVerificationError'
  }
}

/** Another writer already stored a newer generation; never replace it with an older one. */
export class StaleGenerationError extends Error {
  constructor(readonly path: string, readonly generation: number, readonly onDisk: number) {
    super('A newer copy of your library is already on disk, so this older save was not written.')
    this.name = 'StaleGenerationError'
  }
}

/**
 * Generations stay far below Number.MAX_SAFE_INTEGER so the next increment is
 * always exact. A file at or above this bound is renormalised by the stores
 * instead of being rejected, so saving can never wedge.
 */
export const MAX_GENERATION = 2 ** 52

export const isSafeGeneration = (value: unknown): value is number =>
  typeof value === 'number'
  && Number.isFinite(value)
  && Number.isInteger(value)
  && value >= 0
  && value < MAX_GENERATION

/** The outbound generation is checked before anything is written or renamed. */
export class UnsafeGenerationError extends Error {
  constructor(readonly generation: unknown) {
    super('The save generation is invalid, so the existing file was not changed.')
    this.name = 'UnsafeGenerationError'
  }
}

const uniqueTemp = (file: string, kind = 'tmp'): string =>
  `${file}.${process.pid}.${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 8)}.${kind}`

/** Newest first: library.json.bak, library.json.bak2, library.json.bak3. */
export function backupPaths(file: string, generations = 3): string[] {
  const count = Math.max(1, Math.floor(generations))
  return [0, ...Array.from({ length: count - 1 }, (_, index) => index + 2)]
    .map((generation) => generation === 0 ? `${file}.bak` : `${file}.bak${generation}`)
}

const tryRead = (path: string, io: DurableIo): string | null => {
  try {
    return io.readFile(path)
  } catch (error) {
    if (isMissingError(error)) return null
    throw error
  }
}

function readCurrent(file: string, io: DurableIo): string | null {
  let last: unknown
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      return io.readFile(file)
    } catch (error) {
      if (isMissingError(error)) return null
      last = error
      if (!isTransientFsError(error) || attempt === 5) throw error
      sleepSync(60 * (attempt + 1))
    }
  }
  throw last
}

const isValid = (validate: ((text: string) => boolean) | undefined, text: string): boolean => {
  if (!validate) return text.length > 0
  try {
    return validate(text)
  } catch {
    return false
  }
}

/** Write a complete file to a verified temp path, fsync it, and return the temp path. */
function writeVerifiedTemp(file: string, text: string, io: DurableIo, validate?: (text: string) => boolean): string {
  const temp = uniqueTemp(file)
  let fd: number | undefined
  try {
    fd = io.open(temp, 'w')
    io.write(fd, text)
    io.fsync(fd)
    io.close(fd)
    fd = undefined
    const written = readCurrent(temp, io)
    if (written === null || written !== text) throw new FileVerificationError(file, 'the written copy did not match')
    if (validate && !isValid(validate, written)) {
      throw new FileVerificationError(file, 'the written data did not pass its check')
    }
    return temp
  } catch (error) {
    try { io.unlink(temp) } catch { /* never created */ }
    throw error
  } finally {
    if (fd !== undefined) try { io.close(fd) } catch { /* ignore */ }
  }
}

/** Rename a verified temp into place, then read it back and check the bytes. */
function finalizeVerifiedFile(file: string, temp: string, text: string, io: DurableIo, validate?: (text: string) => boolean): void {
  io.rename(temp, file)
  const readBack = readCurrent(file, io)
  if (readBack === null || readBack !== text) throw new FileVerificationError(file, 'the renamed copy did not match')
  if (validate && !isValid(validate, readBack)) {
    throw new FileVerificationError(file, 'the saved data did not pass its check')
  }
}

/** Write a complete file, fsync it, verify the bytes, then atomically rename it. */
function writeVerifiedFile(file: string, text: string, io: DurableIo, validate?: (text: string) => boolean): void {
  const temp = writeVerifiedTemp(file, text, io, validate)
  try {
    finalizeVerifiedFile(file, temp, text, io, validate)
  } finally {
    try { io.unlink(temp) } catch { /* already renamed or never created */ }
  }
}

/**
 * Keep up to `backupGenerations` verified copies. The current main file is
 * parsed/validated first; damaged or empty bytes are never copied over a good
 * backup. A failure to keep the required newest backup fails the save.
 *
 * Rotation is transactional: every new generation is first written and
 * verified under a temporary name, only then is it renamed into place (oldest
 * first), and stale generations are deleted last. A failed rename therefore
 * cannot leave a gap or destroy the previous copy, and a backup that fails
 * validation is skipped instead of being promoted.
 */
function rotateBackups(
  file: string,
  currentText: string | null,
  newText: string,
  options: DurableWriteOptions,
  io: DurableIo
): boolean {
  if (options.backup === false) return false
  const keep = Math.max(1, Math.floor(options.backupGenerations ?? 3))
  const paths = backupPaths(file, keep)
  const newest = paths[0]

  if (currentText === null) {
    // No main file yet: start a verified backup from the new bytes so even the
    // first save has something to recover from. Never replace a valid existing one.
    const existing = tryRead(newest, io)
    if (existing !== null && isValid(options.validate, existing)) return true
    writeVerifiedFile(newest, newText, io, options.validate)
    return true
  }

  if (!currentText.trim() || !isValid(options.validate, currentText)) {
    // The current file is damaged or zero-length. Keep every existing backup
    // exactly as it is; only seed one if none exists at all.
    console.error('Not rotating backups because the current file did not pass validation:', file)
    const existing = tryRead(newest, io)
    if (existing === null) {
      writeVerifiedFile(newest, newText, io, options.validate)
      return true
    }
    return false
  }

  const existingNewest = tryRead(newest, io)
  if (existingNewest === currentText) {
    // The backup already is this generation (e.g. the first save seeded it).
    return true
  }

  // Build the complete new set in memory first. Only valid existing
  // generations are promoted; damaged ones are skipped, never copied upward.
  const nextSet: string[] = [currentText]
  for (let index = 0; index < paths.length && nextSet.length < keep; index++) {
    let text: string | null
    try {
      text = tryRead(paths[index], io)
    } catch (error) {
      console.error('A backup generation could not be read and was skipped', paths[index], error)
      continue
    }
    if (text === null || !text.trim() || !isValid(options.validate, text)) {
      if (text !== null) console.error('A backup generation did not pass validation and was skipped', paths[index])
      continue
    }
    if (nextSet.includes(text)) continue
    nextSet.push(text)
  }

  // Write and verify every generation under a temporary name before touching
  // the real backup files.
  const prepared: { temp: string; target: string }[] = []
  try {
    for (let index = 0; index < nextSet.length; index++) {
      prepared.push({ temp: writeVerifiedTemp(paths[index], nextSet[index], io, options.validate), target: paths[index] })
    }
    // Rename oldest first. Every target is replaced by already verified bytes,
    // so an interruption at any point leaves a complete, valid set behind.
    for (let index = prepared.length - 1; index >= 0; index--) {
      io.rename(prepared[index].temp, prepared[index].target)
    }
    // Only after every rename succeeded may the oldest generations go away.
    for (let index = nextSet.length; index < paths.length; index++) {
      try {
        io.unlink(paths[index])
      } catch (error) {
        if (!isMissingError(error)) throw error
      }
    }
  } finally {
    for (const item of prepared) {
      try { io.unlink(item.temp) } catch { /* already renamed or never created */ }
    }
  }
  return true
}

export interface DurableWriteOptions {
  /** Keep `<file>.bak`, `.bak2`, `.bak3` (default true). */
  backup?: boolean
  /** How many verified backup generations to keep (default 3, minimum 1). */
  backupGenerations?: number
  /**
   * Return false for a damaged/zero-length copy. A file that fails this check
   * is never rotated over a good backup, and a save that fails this check is
   * refused.
   */
  validate?: (text: string) => boolean
  /** Return false to abandon this write (e.g. a newer save already happened). */
  shouldWrite?: () => boolean
  /** Monotonic generation stored in the file; older generations never win. */
  generation?: number
  /** Read the generation from an existing file (undefined when it has none). */
  readGeneration?: (text: string) => number | undefined
  /** Test seam: replace file operations. */
  io?: Partial<DurableIo>
  /** Test seam: called after the temp file is synced, before the final rename. */
  beforeRename?: () => void
  /** Test seam: called after the final rename, before the verification read. */
  afterRename?: () => void
}

export interface DurableWriteResult {
  wrote: boolean
  generation?: number
  backupCreated: boolean
  directorySynced: boolean
  verified: boolean
}

const nothingWritten = (directorySynced = false): DurableWriteResult =>
  ({ wrote: false, backupCreated: false, directorySynced, verified: false })

/**
 * One commit protocol for every save path. It is synchronous on purpose: the
 * async save queues this function, so an async rename can never be in flight
 * while the quit-time sync save runs. Both paths therefore share exactly the
 * same generation, backup, rename and verification rules.
 */
export function writeTextDurablySync(file: string, text: string, options: DurableWriteOptions = {}): DurableWriteResult {
  const io = ioFrom(options.io)
  const directory = dirname(file)

  // Verify the generation before anything is written. Waiting for the
  // post-rename validation would reject a save that already replaced the file
  // and could never advance again.
  if (options.generation !== undefined && !isSafeGeneration(options.generation)) {
    throw new UnsafeGenerationError(options.generation)
  }

  if (options.shouldWrite && !options.shouldWrite()) return nothingWritten()

  io.mkdir(directory)
  const temp = uniqueTemp(file)
  let fd: number | undefined
  try {
    const current = readCurrent(file, io)
    const onDisk = current !== null && options.readGeneration ? options.readGeneration(current) : undefined
    if (options.generation !== undefined && onDisk !== undefined && options.generation <= onDisk) {
      throw new StaleGenerationError(file, options.generation, onDisk)
    }

    fd = io.open(temp, 'w')
    io.write(fd, text)
    io.fsync(fd)
    io.close(fd)
    fd = undefined

    if (options.shouldWrite && !options.shouldWrite()) return nothingWritten()

    let backupCreated = false
    if (options.backup !== false) {
      backupCreated = rotateBackups(file, current, text, options, io)
      const backupSync = io.syncDirectory(directory)
      if (backupSync.supported && !backupSync.synced) {
        console.error('Directory sync after the backup write failed for', directory, backupSync.error)
      }
    }

    if (options.shouldWrite && !options.shouldWrite()) return nothingWritten()

    options.beforeRename?.()
    if (options.shouldWrite && !options.shouldWrite()) return nothingWritten()

    io.rename(temp, file)
    const directorySync = io.syncDirectory(directory)
    if (directorySync.supported && !directorySync.synced) {
      console.error('Directory sync after the rename failed for', directory, directorySync.error)
    }

    options.afterRename?.()
    const readBack = readCurrent(file, io)
    if (readBack === null || readBack !== text) throw new FileVerificationError(file, 'the renamed copy did not match')
    if (options.validate && !isValid(options.validate, readBack)) {
      throw new FileVerificationError(file, 'the saved data did not pass its check')
    }

    return {
      wrote: true,
      generation: options.generation,
      backupCreated,
      directorySynced: directorySync.synced,
      verified: true
    }
  } finally {
    if (fd !== undefined) try { io.close(fd) } catch { /* ignore */ }
    try { io.unlink(temp) } catch { /* already renamed or never created */ }
  }
}

export interface StorageCleanupOptions {
  /** Newest quarantine files to keep per base name (default 5). */
  keepQuarantine?: number
  /** Delete *.tmp older than this (default 1 day). */
  tempMaxAgeMs?: number
  now?: number
  /**
   * Validate a quarantined (or current) file. Survivors are chosen from valid
   * copies first, and a library is never trimmed while no valid main/backup
   * exists. Default: non-empty JSON.
   */
  isValidSurvivor?: (baseName: string, text: string) => boolean
}

export interface StorageCleanupResult {
  removedQuarantine: string[]
  removedTemps: string[]
  errors: unknown[]
}

/** `library.json.corrupt-1700000000000-1` → `library.json`. */
const QUARANTINE_NAME = /^(.+)\.corrupt-\d+(?:-\d+)?$/

const defaultIsValidSurvivor = (_baseName: string, text: string): boolean => {
  if (!text.trim()) return false
  try {
    JSON.parse(text)
    return true
  } catch {
    return false
  }
}

/**
 * Bounded retention for the temp and quarantine files in one directory
 * (userData). It never recurses and never looks outside the folder it is given.
 *
 * Quarantine files are grouped by their base name (library.json and
 * settings.json are independent budgets). Valid copies are preferred as
 * survivors, and library quarantine files are kept in full whenever no valid
 * main or backup exists, so cleanup can never delete the only salvageable copy.
 */
export function cleanupStorage(directory: string, options: StorageCleanupOptions = {}): StorageCleanupResult {
  const result: StorageCleanupResult = { removedQuarantine: [], removedTemps: [], errors: [] }
  const dir = resolve(directory)
  const keep = Math.max(0, Math.floor(options.keepQuarantine ?? 5))
  const maxAge = Math.max(0, options.tempMaxAgeMs ?? 24 * 60 * 60 * 1000)
  const now = options.now ?? Date.now()
  const isValid = options.isValidSurvivor ?? defaultIsValidSurvivor

  let entries: Dirent[]
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch (error) {
    if (!isMissingError(error)) result.errors.push(error)
    return result
  }

  const quarantine = new Map<string, { path: string; mtimeMs: number }[]>()
  const staleTemps: { path: string; mtimeMs: number }[] = []

  for (const entry of entries) {
    if (!entry.isFile()) continue
    const path = join(dir, entry.name)
    let stat: { mtimeMs: number }
    try {
      stat = statSync(path)
    } catch (error) {
      if (!isMissingError(error)) result.errors.push(error)
      continue
    }
    const match = QUARANTINE_NAME.exec(entry.name)
    if (match) {
      const group = quarantine.get(match[1]) ?? []
      group.push({ path, mtimeMs: stat.mtimeMs })
      quarantine.set(match[1], group)
    }
    if (entry.name.endsWith('.tmp') && now - stat.mtimeMs > maxAge) staleTemps.push({ path, mtimeMs: stat.mtimeMs })
  }

  /** True when the base file or any of its backup generations still validates. */
  const hasValidCurrentCopy = (baseName: string): boolean => {
    const candidates = [join(dir, baseName), ...backupPaths(join(dir, baseName), 3)]
    for (const candidate of candidates) {
      let text: string
      try {
        text = readFileSync(candidate, 'utf8')
      } catch {
        continue // missing or unreadable: not a survivor we can rely on
      }
      try {
        if (isValid(baseName, text)) return true
      } catch {
        // A validator that throws means "not valid".
      }
    }
    return false
  }

  const isValidFile = (baseName: string, path: string): boolean => {
    try {
      return isValid(baseName, readFileSync(path, 'utf8'))
    } catch {
      return false
    }
  }

  for (const [baseName, group] of quarantine) {
    group.sort((a, b) => b.mtimeMs - a.mtimeMs)
    const hasCurrent = hasValidCurrentCopy(baseName)
    // A library with no valid main or backup: every quarantined copy is
    // potentially the only salvageable data, so delete nothing at all.
    if (baseName === 'library.json' && !hasCurrent) continue

    const protectedNewest = baseName === 'library.json' && group.length > 0
    const survivors = new Set<string>()
    if (protectedNewest) survivors.add(group[0].path)

    // Prefer valid copies over damaged ones, newest first; different backups
    // hold different generations, so a valid older copy is worth keeping.
    const ranked = group.map((entry) => ({ entry, valid: isValidFile(baseName, entry.path) }))
    const byPreference = [
      ...ranked.filter((item) => item.valid),
      ...ranked.filter((item) => !item.valid)
    ]
    const budget = Math.max(keep, survivors.size)
    for (const item of byPreference) {
      if (survivors.size >= budget) break
      survivors.add(item.entry.path)
    }

    for (const entry of group) {
      if (survivors.has(entry.path)) continue
      try {
        unlinkSync(entry.path)
        result.removedQuarantine.push(entry.path)
      } catch (error) {
        if (!isMissingError(error)) result.errors.push(error)
      }
    }
  }
  for (const stale of staleTemps) {
    try {
      unlinkSync(stale.path)
      result.removedTemps.push(stale.path)
    } catch (error) {
      if (!isMissingError(error)) result.errors.push(error)
    }
  }
  for (const error of result.errors) console.error('Could not clean up an old storage file', error)
  return result
}
