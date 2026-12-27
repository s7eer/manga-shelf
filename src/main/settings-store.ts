import { existsSync, readdirSync, renameSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { normalizeDownloadFolders, wasRemoved, workKey, type DownloadFolder } from '../shared/download-folders'
import { readLook, type LookChoice } from '../shared/look/choice'
import type { AppSettings, WindowSettings } from '../shared/types'
import { LANGUAGE_IDS, isLanguageId, type LanguageId } from '../shared/languages/index'
import { isTranslator } from '../shared/translate'
import { readTranslatePrefs, withoutLanguage, type TranslatePrefs } from '../shared/translate-prefs'
import { backupPaths, isMissingError, readTextWithRetry, writeTextDurablySync } from './fs-safe'
import { CarriedFields, type Shape } from './library-carry'

const defaults = (): AppSettings => ({ gpuAcceleration: false, autoLookupOnline: true, autoUpdate: true })

const integer = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value)

type Rectangle = Pick<WindowSettings, 'x' | 'y' | 'width' | 'height'>

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Require at least half of the saved window on a single current work area. */
export function mostlyVisible(bounds: Rectangle, workAreas: Rectangle[]): boolean {
  const area = bounds.width * bounds.height
  return workAreas.some((workArea) => {
    const width = Math.max(0, Math.min(bounds.x + bounds.width, workArea.x + workArea.width) - Math.max(bounds.x, workArea.x))
    const height = Math.max(0, Math.min(bounds.y + bounds.height, workArea.y + workArea.height) - Math.max(bounds.y, workArea.y))
    return width * height >= area / 2
  })
}

/** Where the choices for translations into each language are kept. */
const PREFS_OF: Record<LanguageId, 'translate' | 'translateEn'> = { ar: 'translate', en: 'translateEn' }

function normalizeSettings(raw: unknown): AppSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return defaults()
  const value = raw as Record<string, unknown>
  const settings: AppSettings = {
    gpuAcceleration: value.gpuAcceleration === true,
    // On by default; only an explicit false turns it off.
    autoLookupOnline: value.autoLookupOnline !== false,
    autoUpdate: value.autoUpdate !== false
  }
  if (typeof value.anilistClientId === 'string' && /^\d{1,20}$/.test(value.anilistClientId)) {
    settings.anilistClientId = value.anilistClientId
  }
  if (typeof value.anilistUserName === 'string' && value.anilistUserName.trim()) {
    settings.anilistUserName = value.anilistUserName.trim().slice(0, 40)
  }
  if (typeof value.anilistUserId === 'number' && Number.isSafeInteger(value.anilistUserId) && value.anilistUserId > 0) {
    settings.anilistUserId = value.anilistUserId
  }
  if (typeof value.autoImportFolder === 'string' && value.autoImportFolder) settings.autoImportFolder = value.autoImportFolder
  if (Array.isArray(value.autoImportKnown)) {
    settings.autoImportKnown = value.autoImportKnown.filter((name): name is string => typeof name === 'string').slice(0, 10_000)
  }
  const downloadFolders = normalizeDownloadFolders(value.downloadFolders)
  if (downloadFolders.length) settings.downloadFolders = downloadFolders
  if (typeof value.webDownloadFolder === 'string' && value.webDownloadFolder) {
    settings.webDownloadFolder = value.webDownloadFolder
    if (integer(value.webDownloadDrive)) settings.webDownloadDrive = value.webDownloadDrive
  }
  if (isObject(value.downloadMappings)) {
    const mappings: Record<string, string> = {}
    for (const [name, id] of Object.entries(value.downloadMappings)) {
      if (typeof name !== 'string' || typeof id !== 'string' || !name || !id) continue
      mappings[name.slice(0, 200)] = id.slice(0, 200)
      if (Object.keys(mappings).length >= 5000) break
    }
    if (Object.keys(mappings).length) settings.downloadMappings = mappings
  }
  if (typeof value.upscaleOutputFolder === 'string' && value.upscaleOutputFolder) {
    settings.upscaleOutputFolder = value.upscaleOutputFolder
  }
  if (typeof value.weeklyBackupFolder === 'string' && value.weeklyBackupFolder) settings.weeklyBackupFolder = value.weeklyBackupFolder
  if (value.upscaleModel === 'animevideov3' || value.upscaleModel === 'x4plus-anime') {
    settings.upscaleModel = value.upscaleModel
  }
  if (value.enhanceWhileReading === true) settings.enhanceWhileReading = true
  if (value.lightMode === 'on' || value.lightMode === 'off') settings.lightMode = value.lightMode
  if (isObject(value.look)) settings.look = readLook(value.look)
  if (value.animeStops === false) settings.animeStops = false
  if (integer(value.keepAhead) && value.keepAhead >= 0 && value.keepAhead <= 50) settings.keepAhead = value.keepAhead
  if (isTranslator(value.translator)) settings.translator = value.translator
  for (const language of LANGUAGE_IDS) {
    const name = PREFS_OF[language], kept = value[name]
    if (isObject(kept)) settings[name] = withoutLanguage(readTranslatePrefs({ ...kept, language }))
  }
  if (isLanguageId(value.translateInto) && value.translateInto !== 'ar') settings.translateInto = value.translateInto
  if (value.upscaleFor === 1080 || value.upscaleFor === 1440 || value.upscaleFor === 2160) settings.upscaleFor = value.upscaleFor
  const window = value.window
  if (window && typeof window === 'object' && !Array.isArray(window)) {
    const bounds = window as Record<string, unknown>
    if (integer(bounds.x) && integer(bounds.y) && integer(bounds.width) && integer(bounds.height)
      && bounds.width >= 720 && bounds.height >= 560) {
      settings.window = {
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
        maximized: bounds.maximized === true
      }
    }
  }
  return settings
}

/** Encrypted ComicVine key as stored in settings.json (base64 of safeStorage output). */
const keyBlob = (raw: unknown): string | undefined => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const value = (raw as Record<string, unknown>).comicVineKey
  return typeof value === 'string' && /^[A-Za-z0-9+/=]{8,4096}$/.test(value) ? value : undefined
}

/** Encrypted AniList token (a JWT encrypted by safeStorage, stored as base64). */
const tokenBlob = (raw: unknown): string | undefined => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const value = (raw as Record<string, unknown>).anilistToken
  return typeof value === 'string' && /^[A-Za-z0-9+/=]{8,8192}$/.test(value) ? value : undefined
}

/**
 * What the file holds and this version did not take over (settings of a newer version, and new words or
 * shapes in those it knows) is kept as it is and written back, but never shown to the window: one of them
 * could be a secret this version does not know. The sign-ins it knows have a place of their own.
 */
const SHAPE: Shape = { names: () => ['settings'], skip: ['comicVineKey', 'anilistToken'] }

const fields: Record<keyof AppSettings, true> = {
  gpuAcceleration: true, window: true, autoImportFolder: true, autoImportKnown: true, downloadFolders: true,
  webDownloadFolder: true, webDownloadDrive: true, downloadMappings: true, upscaleOutputFolder: true,
  weeklyBackupFolder: true, upscaleModel: true, autoLookupOnline: true, autoUpdate: true, enhanceWhileReading: true,
  translator: true, translateInto: true, translate: true, translateEn: true, upscaleFor: true, lightMode: true, look: true, animeStops: true, keepAhead: true,
  anilistClientId: true, anilistUserName: true, anilistUserId: true
}

/** A single odd value is no damage. A file with nothing we recognise may belong to something else. */
const parseSettings = (text: string): 'foreign' | { settings: AppSettings; carried: CarriedFields; key?: string; token?: string } | null => {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return null
  }
  if (!isObject(raw)) return null
  const names = Object.keys(raw)
  if (names.length && !names.some((name) => Object.hasOwn(fields, name) || SHAPE.skip?.includes(name))) return 'foreign'
  const settings = normalizeSettings(raw)
  return { settings, carried: new CarriedFields(raw, settings, undefined, SHAPE), key: keyBlob(raw), token: tokenBlob(raw) }
}

export const isValidSettingsText = (text: string): boolean => {
  const parsed = parseSettings(text)
  return !!parsed && parsed !== 'foreign'
}

interface SettingsBackup {
  text: string
  settings: AppSettings
  carried: CarriedFields
  key?: string
  token?: string
}

/**
 * settings.json in userData; loaded before ready and saved durably (temp file,
 * fsync, rename, with up to three validated backup generations).
 * The ComicVine key is kept only in encrypted form and never returned by get().
 */
export class SettingsStore {
  readonly file: string
  private settings = defaults()
  private comicVineKey: string | undefined
  private anilistToken: string | undefined
  /** What a newer version put into the file, written back with every change. */
  private carried = new CarriedFields()
  /** A transient read failure means the file must not be overwritten. */
  private blocked = false
  /** The file and every copy of it were damaged: everything is as at the first start. */
  private lost = false
  private restored = false

  constructor(directory: string) {
    this.file = join(directory, 'settings.json')
  }

  load(): AppSettings {
    let text: string
    try {
      text = readTextWithRetry(this.file)
    } catch (error) {
      if (isMissingError(error)) {
        // The main file may have been lost while a valid backup survives.
        return this.recoverFromBackup()
      }
      // Locked or inaccessible: keep defaults in memory for this run, but never
      // write over the real file until it can be read.
      console.error('settings.json could not be read', error)
      this.blocked = true
      this.settings = defaults()
      return this.get()
    }

    const parsed = text.trim() === '' ? null : parseSettings(text)
    if (!parsed || parsed === 'foreign') {
      // Also a zero-length file, which a power cut leaves behind: the previous copy is better.
      console.error('settings.json was damaged; keeping it aside')
      this.quarantine()
      const recovered = this.recoverFromBackup()
      this.lost = !existsSync(this.file)
      this.restored = parsed === 'foreign' && !this.lost
      return recovered
    }

    this.settings = parsed.settings
    this.carried = parsed.carried
    this.comicVineKey = parsed.key
    this.anilistToken = parsed.token
    this.blocked = false
    return this.get()
  }

  private recoverFromBackup(): AppSettings {
    const backup = this.loadBackup()
    if (backup) {
      this.settings = backup.settings
      this.carried = backup.carried
      this.comicVineKey = backup.key
      this.anilistToken = backup.token
      this.restore(backup.text)
      return this.get()
    }
    this.settings = defaults()
    this.carried = new CarriedFields()
    this.comicVineKey = undefined
    this.anilistToken = undefined
    return this.get()
  }

  /** What the person should hear about their settings, once. */
  takeNotice(): string | undefined {
    if (this.restored) {
      this.restored = false
      return 'A different settings file was found. The latest good copy was restored.'
    }
    if (!this.lost) return undefined
    this.lost = false
    return 'Your settings were damaged and were reset. Choose your folders again in Settings › Library.'
  }

  get(): AppSettings {
    return {
      ...this.settings,
      window: this.settings.window && { ...this.settings.window },
      ...(this.settings.autoImportKnown && { autoImportKnown: [...this.settings.autoImportKnown] }),
      ...(this.settings.downloadFolders && {
        downloadFolders: this.settings.downloadFolders.map((folder) => ({ ...folder }))
      }),
      ...(this.settings.downloadMappings && { downloadMappings: { ...this.settings.downloadMappings } })
    }
  }

  setGpuAcceleration(on: boolean): AppSettings {
    return this.save({ ...this.settings, gpuAcceleration: on })
  }

  /** Where upscaled editions go; empty/null restores the default next to Pictures. */
  setUpscaleOutputFolder(folder: string | null): AppSettings {
    const next: AppSettings = { ...this.settings }
    delete next.upscaleOutputFolder
    if (folder) next.upscaleOutputFolder = folder
    return this.save(next)
  }

  setUpscaleModel(model: AppSettings['upscaleModel']): AppSettings {
    return this.save({ ...this.settings, upscaleModel: model })
  }

  /** Reader toggle "Enhance"; off is stored by leaving the field out. */
  setEnhanceWhileReading(on: boolean): AppSettings {
    const next: AppSettings = { ...this.settings }
    delete next.enhanceWhileReading
    if (on) next.enhanceWhileReading = true
    return this.save(next)
  }

  /** How translated chapters sound and look: in this language, or in the one that is chosen. */
  translatePrefs(language: LanguageId = this.settings.translateInto ?? 'ar'): TranslatePrefs {
    return readTranslatePrefs({ ...this.settings[PREFS_OF[language]], language })
  }

  /** Chooses the language of `prefs`, and saves the choices for it. Every other language keeps its own. */
  setTranslatePrefs(prefs: TranslatePrefs): AppSettings {
    const next = readTranslatePrefs(prefs), { translateInto: _before, ...others } = this.settings
    return this.save({ ...others, [PREFS_OF[next.language]]: withoutLanguage(next), ...(next.language === 'ar' ? {} : { translateInto: next.language }) })
  }

  /** The language of translations in a new app, where nobody has chosen one yet. */
  startWith(language: LanguageId): void {
    if (language !== 'ar') this.save({ ...this.settings, translateInto: language })
  }

  /** The screen pages are upscaled for; null follows the screen the app is on. */
  setUpscaleFor(height: AppSettings['upscaleFor'] | null): AppSettings {
    const next: AppSettings = { ...this.settings }
    delete next.upscaleFor
    if (height) next.upscaleFor = height
    return this.save(next)
  }

  /** Absent = the app decides by the PC. */
  setLightMode(lightMode: AppSettings['lightMode']): AppSettings {
    return this.save({ ...this.settings, lightMode })
  }

  /** The design of the app and its colour. */
  setLook(look: LookChoice): AppSettings {
    return this.save({ ...this.settings, look })
  }

  /** A mark where the anime of a work stopped; on is stored by leaving the field out. */
  setAnimeStops(on: boolean): AppSettings {
    const next: AppSettings = { ...this.settings }
    delete next.animeStops
    if (!on) next.animeStops = false
    return this.save(next)
  }

  /** Chapters kept ahead of their reader; undefined = the usual number. */
  setKeepAhead(count: number | undefined): AppSettings {
    const next: AppSettings = { ...this.settings }
    delete next.keepAhead
    if (count !== undefined) next.keepAhead = count
    return this.save(next)
  }

  /** Where a backup is written once a week; null for none. */
  setWeeklyBackupFolder(folder: string | null): AppSettings {
    const next: AppSettings = { ...this.settings }
    delete next.weeklyBackupFolder
    if (folder) next.weeklyBackupFolder = folder
    return this.save(next)
  }

  /** Which AI account translates chapters. */
  setTranslator(translator: AppSettings['translator']): AppSettings {
    return this.save({ ...this.settings, translator })
  }

  setAutoLookupOnline(on: boolean): AppSettings {
    return this.save({ ...this.settings, autoLookupOnline: on })
  }

  setAutoUpdate(on: boolean): AppSettings {
    return this.save({ ...this.settings, autoUpdate: on })
  }

  /** Point auto-import at a folder, or turn it off with null. Forgets imported names, unless it is the `same` folder at another place. */
  setAutoImportFolder(folder: string | null, same = false): AppSettings {
    const next: AppSettings = { ...this.settings }
    delete next.autoImportFolder
    if (!same) delete next.autoImportKnown
    if (folder) next.autoImportFolder = folder
    return this.save(next)
  }

  setAutoImportKnown(names: string[]): void {
    if (!this.settings.autoImportFolder) return
    this.save({ ...this.settings, autoImportKnown: names })
  }

  /** Add (or update the layout of) a download folder. */
  addDownloadFolder(folder: DownloadFolder): AppSettings {
    const existing = (this.settings.downloadFolders ?? []).filter(
      (item) => item.path.toLowerCase() !== folder.path.toLowerCase()
    )
    return this.save({ ...this.settings, downloadFolders: normalizeDownloadFolders([...existing, folder]) })
  }

  /** Where chapters downloaded from web sources are written, and the number of its drive; null clears it. */
  setWebDownloadFolder(folder: string | null, drive?: number | null): AppSettings {
    const next: AppSettings = { ...this.settings }
    delete next.webDownloadFolder
    delete next.webDownloadDrive
    if (folder) next.webDownloadFolder = folder
    if (folder && drive) next.webDownloadDrive = drive
    return this.save(next)
  }

  /** Update the detected layout of an existing folder (an empty folder got content). */
  setDownloadFolderLayout(path: string, layout: DownloadFolder['layout']): AppSettings {
    const folders = (this.settings.downloadFolders ?? []).map((item) =>
      item.path.toLowerCase() === path.toLowerCase() ? { ...item, layout } : item
    )
    return this.save({ ...this.settings, downloadFolders: folders })
  }

  removeDownloadFolder(path: string): AppSettings {
    const next: AppSettings = { ...this.settings }
    const folders = (this.settings.downloadFolders ?? []).filter((item) => item.path.toLowerCase() !== path.toLowerCase())
    delete next.downloadFolders
    if (folders.length) next.downloadFolders = folders
    return this.save(next)
  }

  /** Forget every remembered download choice (the user wants to be asked again). Works that were removed stay out. */
  clearDownloadMappings(): AppSettings {
    const { downloadMappings = {}, ...next }: AppSettings = this.settings
    const removed = Object.fromEntries(Object.entries(downloadMappings).filter(([name]) => wasRemoved(name, downloadMappings)))
    return this.save({ ...next, ...(Object.keys(removed).length ? { downloadMappings: removed } : {}) })
  }

  /** Remember an ambiguous download → library choice. */
  setDownloadMapping(name: string, seriesId: string): AppSettings {
    const key = workKey(name)
    if (!key || !seriesId) return this.get()
    return this.save({
      ...this.settings,
      downloadMappings: { ...(this.settings.downloadMappings ?? {}), [key]: seriesId }
    })
  }

  setWindow(window: WindowSettings): void {
    this.save({ ...this.settings, window })
  }

  hasComicVineKey(): boolean {
    return !!this.comicVineKey
  }

  /** The encrypted key (base64), for the main process to decrypt. */
  comicVineKeyBlob(): string | undefined {
    return this.comicVineKey
  }

  setComicVineKeyBlob(blob: string | null): void {
    if (blob !== null && !keyBlob({ comicVineKey: blob })) throw new Error('Invalid key data')
    this.save(this.settings, blob)
    if (blob === null) this.forgetInCopies('comicVineKey')
  }

  hasAniListToken(): boolean {
    return !!this.anilistToken
  }

  /** The encrypted AniList token (base64), for the main process to decrypt. */
  anilistTokenBlob(): string | undefined {
    return this.anilistToken
  }

  setAniListTokenBlob(blob: string | null): void {
    if (blob !== null && !tokenBlob({ anilistToken: blob })) throw new Error('Invalid AniList login data')
    this.save(this.settings, this.comicVineKey ?? null, blob)
    if (blob === null) this.forgetInCopies('anilistToken')
  }

  /** Signing out means everywhere: the older copies of this file still hold what was signed in with. */
  private forgetInCopies(name: 'anilistToken' | 'comicVineKey'): void {
    const own = basename(this.file)
    for (const copy of readdirSync(dirname(this.file)).filter((file) => file.startsWith(`${own}.`) && !file.endsWith('.tmp'))) {
      const path = join(dirname(this.file), copy)
      try {
        const text = readTextWithRetry(path)
        // By its text, not its structure: a damaged copy that was kept aside holds it as well.
        const clean = text.replace(new RegExp(`("${name}"\\s*:\\s*")[^"]*`, 'g'), '$1')
        if (clean !== text) writeTextDurablySync(path, clean, { backup: false })
      } catch (error) {
        console.error('A copy of the settings could not be cleared of a sign-in', path, error)
      }
    }
  }

  /** Client id of the reader's AniList app; digits only. null removes it. */
  setAniListClientId(clientId: string | null): AppSettings {
    const next: AppSettings = { ...this.settings }
    delete next.anilistClientId
    if (clientId) next.anilistClientId = clientId
    return this.save(next)
  }

  /** Remember (or forget with null) the connected AniList account name and id. */
  setAniListAccount(name: string | null, id: number | null): AppSettings {
    const next: AppSettings = { ...this.settings }
    delete next.anilistUserName
    delete next.anilistUserId
    if (name && id) {
      next.anilistUserName = name.slice(0, 40)
      next.anilistUserId = id
    }
    return this.save(next)
  }

  /** A damaged settings file is kept for support, never silently replaced. */
  private quarantine(): void {
    const base = `${this.file}.corrupt-${Date.now()}`
    let aside = base
    for (let suffix = 1; existsSync(aside); suffix++) aside = `${base}-${suffix}`
    try {
      renameSync(this.file, aside)
    } catch (error) {
      // Missing or locked; the backup path below still applies, but never hide it.
      if (!isMissingError(error)) console.error('Could not keep the damaged settings file aside', error)
    }
  }

  private loadBackup(): SettingsBackup | null {
    let readFailure = false
    for (const path of backupPaths(this.file, 3)) {
      let text: string
      try {
        text = readTextWithRetry(path)
      } catch (error) {
        if (!isMissingError(error)) {
          console.error('A settings backup could not be read', path, error)
          readFailure = true
        }
        continue
      }
      if (text.trim() === '') continue
      const parsed = parseSettings(text)
      if (!parsed || parsed === 'foreign') {
        console.error('A settings backup did not pass its schema check', path)
        continue
      }
      return { text, ...parsed }
    }
    if (readFailure) this.blocked = true
    return null
  }

  private restore(text: string): void {
    try {
      writeTextDurablySync(this.file, text, { backup: false, validate: isValidSettingsText })
      this.blocked = false
    } catch (error) {
      // Never overwrite a file we could not restore from: the backup is still there.
      console.error('Could not restore settings.json from its backup', error)
      this.blocked = true
    }
  }

  /**
   * The settings of a backup are brought back: `join` makes one of them and of those that are here. Sign-ins are never
   * among them. What only a later version understands of the backup's is written along, and stays from then on.
   */
  bringIn(raw: unknown, join: (own: AppSettings, theirs: AppSettings) => AppSettings): AppSettings {
    if (!isObject(raw)) return this.get()
    const theirs = normalizeSettings(raw)
    const later = new CarriedFields(raw, theirs, undefined, SHAPE)
    this.save(join(this.get(), theirs), undefined, undefined, later)
    return this.load()
  }

  private save(
    next: AppSettings,
    comicVineKey: string | null = this.comicVineKey ?? null,
    anilistToken: string | null = this.anilistToken ?? null,
    others?: CarriedFields
  ): AppSettings {
    if (this.blocked) throw new Error('Settings are unavailable right now because another program is using the settings file.')
    const whole = structuredClone(next)
    this.carried.putBack(whole)
    others?.putBack(whole)
    const stored = {
      ...whole,
      ...(comicVineKey ? { comicVineKey } : {}),
      ...(anilistToken ? { anilistToken } : {})
    }
    const text = JSON.stringify(stored, null, 1)
    writeTextDurablySync(this.file, text, { validate: isValidSettingsText, backupGenerations: 3 })
    this.settings = next
    this.comicVineKey = comicVineKey ?? undefined
    this.anilistToken = anilistToken ?? undefined
    return this.get()
  }
}
