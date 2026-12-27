/**
 * A backup that was opened, from the first look to the last file. Looking changes nothing. Bringing it back goes in this
 * order: first what takes long, covers and translations, which nobody sees until a library names their works; then the library,
 * in one step, and the small things right after it. Nothing is waited for between these, so an app that is closed too early
 * shows that nothing was brought back.
 */
import { promises as fsp } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import type { BackupPlaces, BackupProgress, BackupSummary, WindowChoices } from '../../shared/backup'
import { LANGUAGE_IDS, type LanguageId } from '../../shared/languages/index'
import { isLoose } from '../../shared/loose-files'
import type { AppSettings, Library } from '../../shared/types'
import { workKey } from '../../shared/download-folders'
import type { ReminderStore } from '../calendar/reminder-store'
import type { CoverStore } from '../covers'
import { isTable, tableIn } from '../feed/known-works'
import { writeFlushed } from '../flushed'
import { writeTextDurablySync } from '../fs-safe'
import type { LibraryStore } from '../library-store'
import { KIND_BYTES, pictureKind } from '../picture-kind'
import { readSavedList, type SavedChapters } from '../saved-chapters'
import type { SettingsStore } from '../settings-store'
import type { SiteManager } from '../sites'
import type { TranslationPlaces } from '../translation-places'
import type { WorkNames } from '../work-names'
import { findPlaces, type Disk } from './find-places'
import { joinLibraries, lostBy, worksHere, type JoinedLibrary } from './join-library'
import { foldersIn, joinSettings } from './join-settings'
import { openBackup, type OpenedBackup } from './open'
import { COVERS, coverFiles, KEPT_TEXT, MOST, PARTS, TEXT_FOLDERS, TRANSLATED } from './parts'
import { foldersToShow, mainPlacesLost, placesIn, samePath, Settler, type Place } from './places'
import { sizeWords } from './save'
import { BackupError } from './source'

/** The parts of the app that take in what is theirs. */
export interface Stores {
  userData: string
  version: string
  library: LibraryStore
  settings: SettingsStore
  covers: CoverStore
  sites: Pick<SiteManager, 'bringIn'>
  reminders: ReminderStore
  names: WorkNames
  translated: TranslationPlaces
  saved: SavedChapters
  /** The folder of the Windows user. */
  home: string
  disk: Disk
  /** Bytes that are free for the data folder, null when nobody knows. */
  free?(folder: string): Promise<number | null>
}

export interface BroughtBack {
  /** What belongs into the window's own storage. */
  choices: WindowChoices
  /** What the person should hear once the window has loaded everything again. */
  notice: string
}

/** Works of both that are asked where they lie. */
const NEIGHBOURS = 20
/** Folders of the settings and of downloaded chapters are looked for this long. A share that is switched off takes twenty seconds to say so. */
const PATIENCE_MS = 5000
/** The drive keeps this much for what the app writes next. */
const KEEP_FREE = 20_000_000
const freeOn = (folder: string): Promise<number | null> => fsp.statfs(folder).then((drive) => drive.bavail * drive.bsize, () => null)

const count = (number: number, word: string): string => `${number.toLocaleString('en-US')} ${word}${number === 1 ? '' : 's'}`
const list = (words: readonly string[]): string => new Intl.ListFormat('en').format(words)
/** The accounts that are connected here, by the names a person knows them by. */
export const signInsOf = (settings: SettingsStore): string[] => [...(settings.hasAniListToken() ? ['AniList'] : []), ...(settings.hasComicVineKey() ? ['ComicVine'] : [])]
const isFresh = (library: Library): boolean => !library.series.length && !library.followed.length

export class BringBack {
  private readonly places: Place[]
  /** The folders the library here speaks of, and the works in each of them. */
  private readonly ours: ReadonlyMap<string, readonly string[]>
  private found: ReadonlyMap<Place, string> | null = null
  /** The library of the backup with the paths of this PC, as far as folders were found. */
  private settled: { settler: Settler; library: Library; lost: Set<string>; gone: Set<string> } | null = null

  private constructor(private readonly backup: OpenedBackup, private readonly stores: Stores) {
    const { library } = backup.library.stored
    const own = this.own()
    const here = worksHere(own, library)
    this.ours = new Map(placesIn(own).map(({ path, works }) => [path.toLowerCase(), works]))
    // A work that is here has its folder, and nobody is asked for the old one. Unless both are the same: then it may be gone here too.
    this.places = placesIn(library).map((place) => (place.works.every((id) => here.has(id)) && !this.isOurs(place) ? { ...place, extra: true as const } : place))
  }

  private isOurs({ path }: Place): boolean {
    return this.ours.has(path.toLowerCase())
  }

  static async open(path: string, stores: Stores): Promise<BringBack> {
    return new BringBack(await openBackup(path, stores.version), stores)
  }

  /** The library here; an empty one when nobody can read it: then a backup is what is needed. */
  private own(): Library {
    return this.stores.library.load().library
  }

  summary(): BackupSummary {
    const { savedAt, version, holds, newer, missingCovers, cut } = this.backup
    return { savedAt, version, holds, newer, missingCovers, cut, isFresh: isFresh(this.own()) }
  }

  /** Looks for the folders of its works, in `search` too when somebody has shown it. */
  async look(search?: string): Promise<BackupPlaces> {
    const { disk, home } = this.stores
    const other = this.backup.library.stored.library
    const own = this.own()
    const here = worksHere(own, other)
    const known = new Map(this.found ?? [])
    // Where a work of both lies here tells where its neighbours are. A few are enough.
    let told = 0
    for (const theirs of other.series) {
      const mine = here.get(theirs.id)
      if (told >= NEIGHBOURS || !mine || mine.web || isLoose(mine) || samePath(mine.rootPath, theirs.rootPath)) continue
      told++
      const place = this.places.find(({ path }) => samePath(path, theirs.rootPath))
      if (place && !known.has(place) && await disk.list(mine.rootPath).catch(() => null)) known.set(place, mine.rootPath)
    }
    const near = own.series.filter((series) => !series.web).map(({ rootPath }) => rootPath)
    this.found = await findPlaces(this.places, { disk, home, near, known, search, ...(search ? { patience: 45_000 } : {}) })
    this.settled = null
    const { ids, added } = this.join(own)
    const fresh = new Set(added)
    const isHere = (id: string): boolean => !fresh.has(ids.get(id)!)
    return {
      folders: foldersToShow(other, this.places.filter((place) => this.isOurs(place) || !place.works.every(isHere)), this.found),
      known: other.series.filter(({ id }) => isHere(id)).length
    }
  }

  private settle(): NonNullable<BringBack['settled']> {
    if (this.settled) return this.settled
    const other = this.backup.library.stored.library
    const found = this.found ?? new Map()
    const settler = new Settler(this.places, found)
    return (this.settled = { settler, library: settler.library(other), lost: mainPlacesLost(other, this.places, found), gone: settler.gone(other) })
  }

  private join(own: Library): JoinedLibrary {
    const { library, lost, gone } = this.settle()
    const joined = joinLibraries(this.withFolders(own), library, { lost, gone })
    const less = lostBy(own, joined.library)
    if (!less) return joined
    console.error('Restoring the backup would have lost', less)
    throw new BackupError('This backup could not be put together with your library, so nothing was changed.')
  }

  /** Works that are here while their folder is not, as when the backup was brought back before the manga was copied: what was found now is their folder too. */
  private withFolders(own: Library): Library {
    const { settler } = this.settle()
    const moved = new Set(this.places.flatMap((place) => { const here = this.found?.get(place); return here && !samePath(here, place.path) ? this.ours.get(place.path.toLowerCase()) ?? [] : [] }))
    return moved.size ? { ...own, series: own.series.map((series) => (moved.has(series.id) ? settler.moved(series) : series)) } : own
  }

  async bring(onProgress?: (progress: BackupProgress) => void): Promise<BroughtBack> {
    if (!this.found) await this.look()
    const { library, settings, covers, sites, reminders, saved, userData, free = freeOn } = this.stores
    const { source } = this.backup
    const before = this.own()
    const wasFresh = isFresh(before)
    const planned = this.join(before)
    const wanted = new Set(planned.library.series.flatMap(coverFiles))
    const pictures: string[] = []
    for (const name of this.backup.covers) if (wanted.has(name) && !await isPicture(join(covers.directory, name))) pictures.push(name)
    const total = [...pictures.map((name) => `${COVERS}/${name}`), ...TEXT_FOLDERS.flatMap((folder) => this.textsIn(folder))].reduce((sum, name) => sum + source.size(name), 0)
    const room = await free(userData)
    const drive = /^[a-z](?=:)/i.exec(userData)?.[0].toUpperCase()
    if (room !== null && room < total + KEEP_FREE) throw new BackupError(`Manga Shelf needs ${sizeWords(total + KEEP_FREE)} free${drive ? ` on Drive ${drive}:` : ''} to restore this backup, but only ${sizeWords(room)} is free there. Free some space, then try again.`)

    const { here, away } = await this.otherFolders()
    const table = await this.tableToBring()

    const written: string[] = []
    const left = [...this.backup.damaged]
    const part = async (word: string, work: () => unknown): Promise<void> => {
      try { await work() } catch (error) { console.error(`The ${word} of the backup could not be taken over`, error); left.push(word) }
    }
    let done = 0
    const taken = (name: string): void => { done += source.size(name); onProgress?.({ done, total }) }
    let damagedCovers = 0
    let joined = planned
    const changed = JSON.stringify(planned.library) !== JSON.stringify(before)
    try {
      for (const name of pictures) {
        const bytes = await source.read(`${COVERS}/${name}`, MOST.cover)
        // One that is damaged is left out: page 1 stands for it on the shelf.
        const isOne = bytes && await covers.bringIn(name, bytes).catch((error: unknown) => { if (error instanceof Error && error.message === 'Not a cover') return null; throw error })
        if (isOne === null) damagedCovers++
        else written.push(name)
        taken(`${COVERS}/${name}`)
      }
      await part('your saved names', () => this.bringNames(planned, taken))
      await part('translations', () => this.bringTranslations(taken))
      // Nothing in it that is not here already: then there is nothing to write, and no copy to keep.
      if (changed || library.hasLaterOf(this.backup.library, planned.library)) library.bringIn(this.backup.library, (own) => (joined = this.join(own)).library)
    } catch (error) {
      for (const name of written) await covers.takeBack(name)
      throw error
    }

    const { ids, added, further, library: now } = joined
    const works = new Map(now.series.map((series) => [series.id, series]))
    // From here to the end nothing waits for a drive or a file.
    await part('settings', () => {
      if (!this.backup.settings) return
      const comeback = added.flatMap((id) => { const { title, aliases = [], downloadSource } = works.get(id)!; return [title, ...aliases, ...(downloadSource ? [downloadSource.name] : [])].map((name) => [name, id] as const) })
      settings.bringIn(this.backup.settings, (own, theirs) => joinSettings(own, theirs, { ids, here, away, isFresh: wasFresh, names: comeback }))
    })
    await part('sites', () => sites.bringIn(this.backup.sites))
    await part('reminders', () => reminders.bringIn(this.backup.reminders))
    await part('the list of known series', () => { if (table) writeTextDurablySync(join(userData, PARTS.known), table, { backup: false }) })
    // By the folder of the work: a work that was only read says nothing of them in the library.
    await part('downloads', () => saved.bringIn(this.backup.saved, (path) => { const folder = here.get(dirname(path)); return folder ? join(folder, basename(path)) : null }))

    const manyWorks = (number: number, one: string, more: string): string[] => (number ? [`${number.toLocaleString('en-US')} series ${number === 1 ? one : more}`] : [])
    const came = list([
      ...manyWorks(added.filter((id) => works.get(id)?.web?.shelved !== false).length, 'was added', 'were added'),
      ...manyWorks(further.length, 'has more progress than before', 'have more progress than before'),
      ...manyWorks(before.series.filter(({ id, rootPath }) => works.get(id)?.rootPath !== rootPath).length, 'has its folder again', 'have their folder again')
    ])
    const lostCovers = damagedCovers + (this.backup.cut ? this.backup.missingCovers : 0)
    const accounts = this.backup.signIns.filter((account) => !signInsOf(settings).includes(account))
    const weekly = (this.backup.settings as Partial<AppSettings> | null)?.weeklyBackupFolder
    return {
      choices: this.backup.choices,
      notice: [
        wasFresh ? `Your library is back: ${this.backup.holds.works.toLocaleString('en-US')} series.`
          : !changed ? 'All series in that backup were here already.'
            : `Restored${came ? `: ${came}` : ''}. What you had before is kept in Settings, Library, under “Go back to an older copy”.`,
        lostCovers ? `${count(lostCovers, 'cover')} ${lostCovers === 1 ? 'was' : 'were'} missing or damaged in the file.` : '',
        left.length ? `Not restored, because the file is damaged there or the disk refused it: ${list([...new Set(left)])}.` : '',
        accounts.length ? `Sign in to ${list(accounts)} again in Settings, Accounts.` : '',
        weekly && !settings.get().weeklyBackupFolder ? 'Choose the folder of your weekly backup again in Settings, Library.' : ''
      ].filter(Boolean).join(' ')
    }
  }

  /**
   * Where the folders of the settings and of downloaded chapters are here; null for those that are not. `away`: folders the
   * settings here name, that are not here, and that the backup finds in another place.
   */
  private async otherFolders(): Promise<{ here: Map<string, string | null>; away: Set<string> }> {
    const { settings, disk, home } = this.stores
    const { settler } = this.settle()
    const savedIn = (readSavedList(this.backup.saved) ?? []).flatMap(({ folder, better }) => [folder, better].flatMap((path) => (path ? [dirname(path)] : [])))
    let timer: NodeJS.Timeout | undefined
    const late = new Promise<null>((done) => { timer = setTimeout(() => done(null), PATIENCE_MS) })
    const soon: Pick<Disk, 'list'> = { list: (path) => Promise.race([disk.list(path).catch(() => null), late]) }
    const here = new Map<string, string | null>()
    for (const path of new Set([...foldersIn(this.backup.settings), ...savedIn])) here.set(path, await settler.folder(path, soon, home))
    const away = new Set<string>()
    for (const path of foldersIn(settings.get())) if (here.get(path) && await soon.list(path) === null) away.add(path)
    clearTimeout(timer)
    return { here, away }
  }

  private async bringNames({ library, ids }: JoinedLibrary, taken: (path: string) => void): Promise<void> {
    const { names } = this.stores
    const folderOf = (language: LanguageId): string => (language === 'ar' ? TEXT_FOLDERS[0] : `${TEXT_FOLDERS[0]}/${language}`)
    for (const language of LANGUAGE_IDS) await this.texts(folderOf(language), (raw) => names.bringIn(raw, language), taken)
    // The names of a work stand under its title: one that is called differently here gets them too.
    const works = new Map(library.series.map((series) => [series.id, series]))
    for (const theirs of this.backup.library.stored.library.series) {
      const mine = works.get(ids.get(theirs.id)!)
      if (mine && workKey(mine.title) !== workKey(theirs.title)) await names.carry(theirs.title, mine.title)
    }
  }

  private async bringTranslations(taken: (path: string) => void): Promise<void> {
    const { userData, translated } = this.stores
    const folders = TEXT_FOLDERS.filter((folder) => folder !== TEXT_FOLDERS[0] && !folder.startsWith(`${TEXT_FOLDERS[0]}/`))
    for (const folder of folders) await this.texts(folder, (raw, name) => keepText(join(userData, folder), name, raw), taken)
    await translated.bringIn(await this.json(TRANSLATED))
  }

  /** The table of known works of the other PC, where there is none here. */
  private async tableToBring(): Promise<string | null> {
    const raw = await this.json(PARTS.known)
    return isTable(raw) && !await tableIn(this.stores.userData) ? JSON.stringify(raw) : null
  }

  private textsIn(folder: string): string[] {
    return [...this.backup.source.names].filter((path) => path.startsWith(`${folder}/`) && KEPT_TEXT.test(path.slice(folder.length + 1)))
  }

  /** Every text of one folder in the backup. One that is damaged is passed over. */
  private async texts(folder: string, take: (raw: unknown, name: string) => Promise<unknown>, taken: (path: string) => void): Promise<void> {
    for (const path of this.textsIn(folder)) {
      const raw = await this.json(path)
      if (raw && typeof raw === 'object') await take(raw, path.slice(folder.length + 1))
      taken(path)
    }
  }

  /** Null for a part that is not there or damaged. */
  private async json(path: string): Promise<unknown> {
    const bytes = await this.backup.source.read(path, MOST.text)
    try { return bytes && JSON.parse(bytes.toString('utf8')) } catch { return null }
  }
}

/** Is a picture there, and not only a file? After a power cut Windows can leave one that has its size and nothing in it: then it is brought back. */
async function isPicture(path: string): Promise<boolean> {
  const handle = await fsp.open(path, 'r').catch(() => null)
  if (!handle) return false
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(KIND_BYTES), 0, KIND_BYTES, 0)
    return pictureKind(buffer.subarray(0, bytesRead)) !== null
  } catch {
    return false
  } finally {
    await handle.close().catch(() => {})
  }
}

/** A translated chapter that is not here yet, or cannot be read any more. */
async function keepText(folder: string, name: string, raw: unknown): Promise<void> {
  const target = join(folder, name)
  if (await fsp.readFile(target, 'utf8').then((text) => !!JSON.parse(text)).catch(() => false)) return
  await fsp.mkdir(dirname(target), { recursive: true })
  await writeFlushed(target, JSON.stringify(raw))
}
