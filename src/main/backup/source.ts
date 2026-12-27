import { promises as fsp } from 'node:fs'
import { dirname, join } from 'node:path'
import { crc32 } from 'node:zlib'
import { COVER_NAME } from '../covers'
import { errorCode } from '../fs-safe'
import { openArchive, readEntry, readZipDirectory, unsupportedReason, ZipError, type ZipEntry } from '../zip'
import { PARTS } from './parts'

/**
 * Where a backup is read from: its file, also one that was cut off or is damaged, or the data folder of a version that
 * made no backups. Only names are known here; what a part has to look like is checked by open.ts.
 */
export interface BackupSource {
  readonly path: string
  /** The parts in it, with forward slashes. */
  readonly names: ReadonlySet<string>
  /** Its end is missing or damaged: these are the parts that stood in front of it. */
  readonly cut: boolean
  /** How large a part is when it is unpacked; 0 for one that is not there. */
  size(name: string): number
  /** The bytes of a part. Null when it is not there, damaged, or larger than `most`; a drive that is gone is an error. */
  read(name: string, most: number): Promise<Buffer | null>
}

/** Something about a backup that a person has to hear, in a sentence for them. */
export class BackupError extends Error {}

export const NOT_A_BACKUP = 'This is not a backup of Manga Shelf.'

/** More parts than anybody's library has. */
const MOST_PARTS = 500_000

/** From the front, part after part, without the list at the end. */
async function readForward(path: string): Promise<ZipEntry[]> {
  const { handle, size: end } = await openArchive(path)
  const read = async (length: number, at: number): Promise<Buffer | null> => {
    const bytes = Buffer.alloc(length)
    return (await handle.read(bytes, 0, length, at)).bytesRead === length ? bytes : null
  }
  try {
    const entries: ZipEntry[] = []
    for (let at = 0; entries.length < MOST_PARTS;) {
      const head = await read(30, at)
      // Bit 3: the sizes stand only behind the part. No backup is written like that.
      if (!head || head.readUInt32LE(0) !== 0x04034b50 || head.readUInt16LE(6) & 8) break
      const [compressedSize, size] = [head.readUInt32LE(18), head.readUInt32LE(22)]
      const name = await read(head.readUInt16LE(26), at + 30)
      const next = at + 30 + head.readUInt16LE(26) + head.readUInt16LE(28) + compressedSize
      if (!name || next > end) break
      entries.push({ name: name.toString('utf8'), method: head.readUInt16LE(8), flags: head.readUInt16LE(6), compressedSize, size, localOffset: at, crc: head.readUInt32LE(14) })
      at = next
    }
    return entries
  } finally {
    await handle.close().catch(() => {})
  }
}

/** Somebody looked into it and packed it anew: then everything lies in a folder. */
function folderOf(names: readonly string[]): string {
  const heads = names.filter((name) => /(?:^|\/)(?:backup|library)\.json$/.test(name)).sort((a, b) => a.split('/').length - b.split('/').length)
  const folder = heads.length ? heads[0].slice(0, heads[0].lastIndexOf('/') + 1) : ''
  return folder === 'again/' ? '' : folder
}

/** A problem of the drive and not of the file. */
const isDriveProblem = (error: unknown): boolean => /^E[A-Z]+$/.test(errorCode(error) ?? '')

export async function openBackupFile(path: string): Promise<BackupSource> {
  let entries: ZipEntry[]
  let cut = false
  try {
    entries = await readZipDirectory(path)
  } catch (error) {
    if (!(error instanceof ZipError)) throw error
    entries = await readForward(path)
    cut = true
  }
  const folder = folderOf(entries.map(({ name }) => name))
  const parts = new Map<string, ZipEntry>()
  for (const entry of entries) {
    const name = entry.name.slice(folder.length)
    if (name && entry.name.startsWith(folder) && !parts.has(name)) parts.set(name, entry)
  }
  if (!parts.size) throw new BackupError(NOT_A_BACKUP)
  return {
    path, cut, names: new Set(parts.keys()),
    size: (name) => parts.get(name)?.size ?? 0,
    async read(name, most) {
      const entry = parts.get(name)
      if (!entry || entry.size > most || unsupportedReason(entry)) return null
      try {
        const bytes = await readEntry(path, entry)
        return bytes.length === entry.size && crc32(bytes) === entry.crc ? bytes : null
      } catch (error) {
        if (isDriveProblem(error)) throw error
        return null
      }
    }
  }
}

const KEPT_JSON = /^[a-f0-9]{40}\.json$/
/** The folders of the data folder that belong in a backup, and what their files are called. */
const FOLDERS: [folder: string, file: RegExp][] = [
  ['covers', COVER_NAME], ['translations', KEPT_JSON], ['translations/mends', KEPT_JSON], ['translations/novels', KEPT_JSON], ['translations/names', KEPT_JSON], ['translations/names/en', KEPT_JSON]
]

/**
 * The app's data folder itself: 1.9.5 and older make no backups, but whoever still has the old disk has this. `library`
 * is its library.json, or one of the copies beside it.
 */
export async function openDataFolder(library: string): Promise<BackupSource> {
  const folder = dirname(library)
  const sizes = new Map<string, number>()
  const places = new Map<string, string>()
  const add = async (name: string, path: string): Promise<void> => {
    const stat = await fsp.stat(path).catch(() => null)
    if (stat?.isFile()) { sizes.set(name, stat.size); places.set(name, path) }
  }
  await fsp.access(library)
  await add('library.json', library)
  for (const name of [PARTS.settings, PARTS.sites, PARTS.reminders, PARTS.saved, PARTS.known]) await add(name, join(folder, name))
  for (const [inside, file] of FOLDERS) {
    const names = await fsp.readdir(join(folder, inside)).catch(() => [])
    for (const name of names) if (file.test(name)) await add(`${inside}/${name}`, join(folder, inside, name))
  }
  return {
    path: library, cut: false, names: new Set(places.keys()),
    size: (name) => sizes.get(name) ?? 0,
    async read(name, most) {
      const path = places.get(name)
      if (!path || sizes.get(name)! > most) return null
      return fsp.readFile(path)
    }
  }
}
