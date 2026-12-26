/** Opens a backup and checks what is in it. Nothing in the app is changed by looking. */
import { promises as fsp } from 'node:fs'
import { join } from 'node:path'
import type { BackupHolds, WindowChoices } from '../../shared/backup'
import { readReminder } from '../../shared/calendar/reminders'
import { isShelved } from '../../shared/web-series'
import { isHomeName } from '../address-guard'
import { NewerLibraryError, readLibrary, type ReadLibrary } from '../library-store'
import { normalizeSites } from '../site-store'
import { APP, COVERS, FORMAT, isCover, MOST, PARTS } from './parts'
import { BackupError, NOT_A_BACKUP, openBackupFile, openDataFolder, type BackupSource } from './source'

export interface OpenedBackup {
  source: BackupSource
  savedAt: number | null
  version: string | null
  newer: boolean
  library: ReadLibrary
  /** As they stand in the file, without sign-ins. Null when they are not there or damaged. */
  settings: object | null
  sites: unknown
  reminders: unknown
  saved: unknown
  choices: WindowChoices
  /** Covers of its library that are in the file. */
  covers: string[]
  missingCovers: number
  cut: boolean
  /** Parts that are in the file and cannot be read, in a word. */
  damaged: string[]
  /** Accounts that were connected there. */
  signIns: string[]
  holds: BackupHolds
}

const NEWER = 'A newer Manga Shelf made this backup, and this version cannot read it. Get the update first (Settings, Updates), then restore it.'
const DAMAGED = 'This backup is damaged, and the library in it cannot be read. Try an older one.'

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** "\\nas\manga", also as "\\?\UNC\nas\manga". */
const COMPUTER = /^[\\/]{2}(?:[?.][\\/]unc[\\/])?([^\\/]+)/i
/**
 * A file from somewhere can name a folder on a computer on the internet, and Windows would introduce itself there as soon as the
 * app looks for it. Such a path loses its beginning: it still says where that was, and leads nowhere. Whoever really has a computer
 * of that name shows the folder.
 */
function atHome(_key: string, value: unknown): unknown {
  if (typeof value !== 'string' || !/^[\\/]{2}/.test(value) || /^[\\/]{2}[?.][\\/][a-z]:[\\/]/i.test(value)) return value
  const computer = COMPUTER.exec(value)?.[1] ?? ''
  // Windows takes a bare number for an address too.
  return /^(?:[?.]?|0x[\da-f]+|\d+)$/i.test(computer) || !isHomeName(computer) ? value.replace(/^[\\/]+(?:[?.][\\/]+)?(?:unc[\\/]+)?/i, '') : value
}

/** Is version `one` later than `two`? */
export function isLater(one: string, two: string): boolean {
  const [a, b] = [one, two].map((version) => version.split(/[.-]/).map((part) => Number.parseInt(part, 10) || 0))
  for (let index = 0; index < Math.max(a.length, b.length); index++) if ((a[index] ?? 0) !== (b[index] ?? 0)) return (a[index] ?? 0) > (b[index] ?? 0)
  return false
}

async function openSource(path: string): Promise<BackupSource> {
  if ((await fsp.stat(path)).isDirectory()) return openDataFolder(join(path, PARTS.library))
  const handle = await fsp.open(path, 'r')
  try {
    // The library file of an old data folder begins like every text of that kind; a backup never does.
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(64), 0, 64, 0)
    if (buffer.toString('utf8', 0, bytesRead).replace(/^\uFEFF/, '').trimStart().startsWith('{')) return await openDataFolder(path)
  } finally {
    await handle.close().catch(() => {})
  }
  return openBackupFile(path)
}

async function libraryIn(source: BackupSource): Promise<ReadLibrary> {
  let isThere = false
  for (const name of [PARTS.library, PARTS.again]) {
    isThere ||= source.names.has(name)
    const bytes = await source.read(name, MOST.library)
    if (!bytes) continue
    try {
      return readLibrary(bytes.toString('utf8'), atHome)
    } catch (error) {
      if (error instanceof NewerLibraryError) throw new BackupError(NEWER)
    }
  }
  throw new BackupError(isThere && (source.names.has(PARTS.about) || /library/i.test(source.path)) ? DAMAGED : NOT_A_BACKUP)
}

/** `ownVersion`: of this app. */
export async function openBackup(path: string, ownVersion?: string): Promise<OpenedBackup> {
  const source = await openSource(path)
  const damaged: string[] = []
  const json = async (name: string, word: string): Promise<unknown> => {
    if (!source.names.has(name)) return null
    try {
      const bytes = await source.read(name, MOST.part)
      if (bytes) return JSON.parse(bytes.toString('utf8'), atHome)
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error
    }
    damaged.push(word)
    return null
  }
  const about = await json(PARTS.about, 'backup')
  const isOurs = isObject(about) && about.app === APP
  if (isOurs && typeof about.format === 'number' && about.format > FORMAT) throw new BackupError(NEWER)
  const library = await libraryIn(source)
  const { library: { series, followed, bookmarks }, savedAt } = library.stored

  const rawSettings = await json(PARTS.settings, 'settings')
  const { comicVineKey, anilistToken, anilistUserName: _name, anilistUserId: _id, window: _window, ...settings } = isObject(rawSettings) ? rawSettings : {}
  const sites = await json(PARTS.sites, 'sites')
  const reminders = await json(PARTS.reminders, 'reminders')
  const saved = await json(PARTS.saved, 'downloads')
  const choices = await json(PARTS.choices, 'window')
  const named = new Set(series.flatMap(({ customCovers }) => Object.values(customCovers ?? {})))
  const covers = [...named].filter((name) => isCover(`${COVERS}/${name}`) && source.names.has(`${COVERS}/${name}`))
  const version = isOurs && typeof about.version === 'string' ? about.version : null
  const signIns = isOurs && Array.isArray(about.signIns) ? about.signIns.filter((name): name is string => typeof name === 'string') : [...(anilistToken ? ['AniList'] : []), ...(comicVineKey ? ['ComicVine'] : [])]
  return {
    source, version, library, sites, reminders, saved, covers, damaged, signIns,
    savedAt: isOurs && typeof about.savedAt === 'number' ? about.savedAt : savedAt ?? null,
    newer: version !== null && ownVersion !== undefined && isLater(version, ownVersion),
    settings: isObject(rawSettings) ? settings : null,
    choices: Object.fromEntries(Object.entries(isObject(choices) ? choices : {}).filter((entry): entry is [string, string] => typeof entry[1] === 'string')),
    missingCovers: named.size - covers.length,
    cut: source.cut,
    holds: {
      works: series.filter(isShelved).length, chapters: series.filter(isShelved).reduce((sum, { chapters }) => sum + chapters.length, 0),
      followed: followed.length, bookmarks: Object.values(bookmarks).reduce((sum, list) => sum + list.length, 0), covers: covers.length,
      sites: normalizeSites(sites).sites.length, reminders: isObject(reminders) && Array.isArray(reminders.works) ? reminders.works.filter((entry) => readReminder(entry)).length : 0
    }
  }
}
