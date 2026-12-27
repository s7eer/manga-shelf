/**
 * Writes a backup: everything into one file, beside the place it is meant for, read back to the last byte, and only then
 * put in its place in one step. Whatever goes wrong, an older file of that name is still there.
 */
import { promises as fsp, unlinkSync } from 'node:fs'
import type { FileHandle } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import type { BackupProgress, SavedBackup, WindowChoices } from '../../shared/backup'
import type { AppSettings } from '../../shared/types'
import { COVER_NAME } from '../covers'
import { flush } from '../flushed'
import { errorCode, isMissingError, isTransientFsError } from '../fs-safe'
import { parseStoredLibrary } from '../library-store'
import { pictureKind } from '../picture-kind'
import { isTable } from '../feed/known-works'
import { normalizeSites } from '../site-store'
import { APP, COVERS, coverFiles, FORMAT, KEPT_TEXT, MOST, PARTS, TEXT_FOLDERS, TRANSLATED } from './parts'
import { BackupError, openBackupFile } from './source'
import { ZipWriter } from './zip-writer'

export interface WhatToSave {
  userData: string
  /** The text of library.json. */
  library: string
  settings: AppSettings
  choices: WindowChoices
  /** Which chapter each translation belongs to (translation-places.ts). Null when nothing is translated. */
  translated?: string | null
  /** This version of the app. */
  version: string
  /** Which accounts are connected here, by name: their sign-ins are not in the backup, and the person is told so when it is brought back. */
  signIns?: string[]
}

type Writing = Pick<FileHandle, 'write' | 'appendFile'>

export interface SaveOptions {
  onProgress?(progress: BackupProgress): void
  /** How often that is told at most (ms). */
  everyMs?: number
  signal?: AbortSignal
  /** Leaves the drive to others in between: nobody waits for one that is made by itself. */
  gently?: boolean
  /** Test seams. `free`: bytes that are free for a file in this folder, null when nobody knows. */
  free?(folder: string): Promise<number | null>
  readFile?(path: string): Promise<Buffer>
  write?(handle: Writing, bytes: Uint8Array): Promise<unknown>
}

const EVERY_MS = 150
/** Files that are being written, each under the name it has until it is whole. */
const unfinished = new Set<string>()
/** The app closes: half a backup is of no use to anybody. */
export function dropUnfinished(): void {
  for (const path of unfinished) try { unlinkSync(path) } catch { /* It is written over, or cleared away, the next time. */ }
}
const BREATH_AFTER = 4 * 1024 * 1024
const BREATH_MS = 25

const sleep = (ms: number): Promise<void> => new Promise((done) => { setTimeout(done, ms) })
const freeOn = (folder: string): Promise<number | null> => fsp.statfs(folder).then((drive) => drive.bavail * drive.bsize, () => null)

/** "96 MB". */
export function sizeWords(bytes: number): string {
  const [size, unit] = bytes >= 1e9 ? [bytes / 1e9, 'GB'] : bytes >= 1e6 ? [bytes / 1e6, 'MB'] : [Math.max(1, bytes / 1e3), 'KB']
  return `${unit === 'GB' && size < 10 ? size.toFixed(1) : Math.round(size)} ${unit}`
}

/** Another program looks into a file for a moment: a virus scanner, the program of a cloud folder. */
async function patiently<T>(work: () => Promise<T>, tries: number, wait: number): Promise<T> {
  for (let count = 1; ; count++) {
    try {
      return await work()
    } catch (error) {
      if (!isTransientFsError(error) || count >= tries) throw error
      await sleep(wait * count)
    }
  }
}

/** Settings without the account, whose sign-in is not in a backup, and without the place of the window, which belongs to the PC. */
function settingsToSave({ anilistUserName: _name, anilistUserId: _id, window: _window, ...settings }: AppSettings): object {
  // No secret stands among them. Should one ever be put there by mistake, its name keeps it out of here.
  return Object.fromEntries(Object.entries(settings).filter(([name]) => !/token|secret|password|key$/i.test(name)))
}

/** The parts that are small and written by the app itself, as text. One that is not there, or cannot be read, is left out. */
async function smallParts(userData: string): Promise<[name: string, text: string][]> {
  const read = async (name: string, check: (raw: unknown) => object | null): Promise<[string, string][]> => {
    for (const file of [name, `${name}.bak`]) {
      try {
        const value = check(JSON.parse(await fsp.readFile(join(userData, file), 'utf8')))
        if (value) return [[name, JSON.stringify(value)]]
      } catch { /* The copy beside it, or none. */ }
    }
    return []
  }
  const asItIs = (raw: unknown): object | null => (typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? raw : null)
  return [
    // Only what this version knows of a site: what a later one keeps there could be a sign-in.
    ...await read(PARTS.sites, (raw) => (asItIs(raw) ? { version: 1, ...normalizeSites(raw) } : null)),
    ...await read(PARTS.reminders, asItIs),
    ...await read(PARTS.saved, asItIs),
    ...await read(PARTS.known, (raw) => (isTable(raw) ? raw : null))
  ]
}

interface FileToSave { name: string; path: string; bytes: number; pack: boolean }

async function filesToSave(userData: string, library: string): Promise<FileToSave[]> {
  const files: Omit<FileToSave, 'bytes'>[] = []
  for (const folder of TEXT_FOLDERS) {
    const names = await fsp.readdir(join(userData, folder)).catch(() => [])
    files.push(...names.filter((name) => KEPT_TEXT.test(name)).sort().map((name) => ({ name: `${folder}/${name}`, path: join(userData, folder, name), pack: true })))
  }
  const covers = new Set(parseStoredLibrary(library).library.series.flatMap(coverFiles))
  files.push(...[...covers].filter((name) => COVER_NAME.test(name)).map((name) => ({ name: `${COVERS}/${name}`, path: join(userData, COVERS, name), pack: false })))
  const found: FileToSave[] = []
  for (const file of files) {
    const stat = await fsp.stat(file.path).catch(() => null)
    if (stat?.isFile() && stat.size > 0 && stat.size <= (file.pack ? MOST.text : MOST.cover)) found.push({ ...file, bytes: stat.size })
  }
  return found
}

/** After a power cut Windows can leave a file that has its size and nothing in it. Week by week it would push the good one out of the backups. */
const isHollow = (bytes: Buffer, { pack }: FileToSave): boolean => (pack ? bytes[0] !== 0x7b : !pictureKind(bytes))

/** Everything that was written can be read, with its checksum. */
async function isWhole(path: string, names: readonly string[]): Promise<boolean> {
  const source = await openBackupFile(path).catch(() => null)
  if (!source || source.cut || source.names.size !== names.length) return false
  for (const name of names) if (!await source.read(name, Number.MAX_SAFE_INTEGER)) return false
  return true
}

export async function saveBackup(target: string, { userData, library, settings, choices, version, translated, signIns = [] }: WhatToSave, options: SaveOptions = {}): Promise<SavedBackup> {
  const { onProgress, everyMs = EVERY_MS, signal, gently = false, free = freeOn, readFile = (path) => fsp.readFile(path), write = (handle, bytes) => handle.appendFile(bytes) } = options
  const about = { app: APP, format: FORMAT, version, savedAt: Date.now(), ...(signIns.length ? { signIns } : {}) }
  const texts: [string, string][] = [
    [PARTS.about, JSON.stringify(about, null, 1)], [PARTS.library, library], [PARTS.settings, JSON.stringify(settingsToSave(settings), null, 1)], [PARTS.choices, JSON.stringify(choices)],
    ...await smallParts(userData), ...(translated ? [[TRANSLATED, translated] as [string, string]] : [])
  ]
  const files = await filesToSave(userData, library)
  const total = [...texts.map(([, text]) => Buffer.byteLength(text)), ...files.map(({ bytes }) => bytes), Buffer.byteLength(library)].reduce((sum, bytes) => sum + bytes, 0)
  const folder = dirname(target)
  const room = await free(folder)
  if (room !== null && room < total) throw new BackupError(`The backup needs ${sizeWords(total)}, and only ${sizeWords(room)} is free there. Choose another drive, or free some space.`)

  const temp = join(folder, `~${basename(target)}.tmp`)
  const names: string[] = []
  let left = 0
  let done = 0
  let toldAt = 0
  let breathAt = 0
  const handle = await fsp.open(temp, 'w').catch((error) => {
    if (/^(?:EPERM|EACCES|EROFS)$/.test(errorCode(error) ?? '')) throw new BackupError('Windows does not allow writing there. Choose another folder.')
    throw error
  })
  unfinished.add(temp)
  try {
    const zip = new ZipWriter((bytes) => write(handle, bytes))
    const add = async (name: string, bytes: Buffer, pack: boolean): Promise<void> => {
      if (signal?.aborted) throw new BackupError('The backup was stopped before it was complete.')
      await zip.add(name, bytes, { pack })
      names.push(name)
      done += bytes.length
      if (Date.now() - toldAt >= everyMs) { toldAt = Date.now(); onProgress?.({ done: Math.min(done, total), total }) }
      if (gently && zip.length - breathAt > BREATH_AFTER) { breathAt = zip.length; await sleep(BREATH_MS) }
    }
    for (const [name, text] of texts) await add(name, Buffer.from(text), true)
    for (const file of files) {
      const { name, path, pack } = file
      const bytes = await patiently(() => readFile(path), 3, 150).then((read) => {
        if (isHollow(read, file)) throw new Error('There is nothing in it')
        return read
      }).catch((error) => {
        // Cleared away meanwhile: then the library does not need it any more.
        if (!isMissingError(error)) { left++; console.error('A file could not be read for the backup', path, error) }
        return null
      })
      if (bytes) await add(name, bytes, pack)
    }
    await add(PARTS.again, Buffer.from(library), true)
    await zip.end()
    await flush(handle)
    await handle.close()
    if (!await isWhole(temp, names)) throw new BackupError('The backup could not be read back after writing, so it was not kept. Try another drive or folder.')
    await patiently(() => fsp.rename(temp, target), 8, 150)
    onProgress?.({ done: total, total })
    return { path: target, bytes: zip.length, left }
  } catch (error) {
    await handle.close().catch(() => {})
    await patiently(() => fsp.rm(temp, { force: true }), 5, 100).catch(() => {})
    throw error
  } finally {
    unfinished.delete(temp)
  }
}
