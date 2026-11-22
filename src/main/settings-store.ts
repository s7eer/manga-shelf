import { renameSync } from 'node:fs'
import { join } from 'node:path'
import type { AppSettings, WindowSettings } from '../shared/types'
import { isMissingError, readTextWithRetry, writeTextDurablySync } from './fs-safe'

const defaults = (): AppSettings => ({ gpuAcceleration: false, autoLookupOnline: true })

const integer = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value)

type Rectangle = Pick<WindowSettings, 'x' | 'y' | 'width' | 'height'>

/** Require at least half of the saved window on a single current work area. */
export function mostlyVisible(bounds: Rectangle, workAreas: Rectangle[]): boolean {
  const area = bounds.width * bounds.height
  return workAreas.some((workArea) => {
    const width = Math.max(0, Math.min(bounds.x + bounds.width, workArea.x + workArea.width) - Math.max(bounds.x, workArea.x))
    const height = Math.max(0, Math.min(bounds.y + bounds.height, workArea.y + workArea.height) - Math.max(bounds.y, workArea.y))
    return width * height >= area / 2
  })
}

function normalizeSettings(raw: unknown): AppSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return defaults()
  const value = raw as Record<string, unknown>
  const settings: AppSettings = {
    gpuAcceleration: value.gpuAcceleration === true,
    // On by default; only an explicit false turns it off.
    autoLookupOnline: value.autoLookupOnline !== false
  }
  if (typeof value.autoImportFolder === 'string' && value.autoImportFolder) settings.autoImportFolder = value.autoImportFolder
  if (Array.isArray(value.autoImportKnown)) {
    settings.autoImportKnown = value.autoImportKnown.filter((name): name is string => typeof name === 'string').slice(0, 10_000)
  }
  if (typeof value.upscaleOutputFolder === 'string' && value.upscaleOutputFolder) {
    settings.upscaleOutputFolder = value.upscaleOutputFolder
  }
  if (value.upscaleModel === 'animevideov3' || value.upscaleModel === 'x4plus-anime') {
    settings.upscaleModel = value.upscaleModel
  }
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

/**
 * settings.json in userData; loaded before ready and saved durably (temp file,
 * fsync, rename, with the previous copy kept as settings.json.bak).
 * The ComicVine key is kept only in encrypted form and never returned by get().
 */
export class SettingsStore {
  readonly file: string
  private settings = defaults()
  private comicVineKey: string | undefined
  /** A transient read failure means the file must not be overwritten. */
  private blocked = false

  constructor(directory: string) {
    this.file = join(directory, 'settings.json')
  }

  load(): AppSettings {
    let text: string
    try {
      text = readTextWithRetry(this.file)
    } catch (error) {
      if (isMissingError(error)) {
        this.settings = defaults()
        return this.get()
      }
      // Locked or inaccessible: keep defaults in memory for this run, but never
      // write over the real file until it can be read.
      console.error('settings.json could not be read', error)
      this.blocked = true
      this.settings = defaults()
      return this.get()
    }

    if (text.trim() === '') {
      // A zero-length file is a power-cut artefact; prefer the previous copy.
      this.quarantine()
      const backup = this.loadBackup()
      this.settings = backup?.settings ?? defaults()
      this.comicVineKey = backup?.key
      if (backup) this.restore(backup.text)
      return this.get()
    }

    try {
      const raw: unknown = JSON.parse(text)
      this.settings = normalizeSettings(raw)
      this.comicVineKey = keyBlob(raw)
    } catch (error) {
      console.error('settings.json was damaged; keeping it aside', error)
      this.quarantine()
      const backup = this.loadBackup()
      this.settings = backup?.settings ?? defaults()
      this.comicVineKey = backup?.key
      if (backup) this.restore(backup.text)
    }
    return this.get()
  }

  get(): AppSettings {
    return {
      ...this.settings,
      window: this.settings.window && { ...this.settings.window },
      ...(this.settings.autoImportKnown && { autoImportKnown: [...this.settings.autoImportKnown] })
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

  setAutoLookupOnline(on: boolean): AppSettings {
    return this.save({ ...this.settings, autoLookupOnline: on })
  }

  /** Point auto-import at a folder, or turn it off with null (forgets imported names). */
  setAutoImportFolder(folder: string | null): AppSettings {
    const next: AppSettings = { ...this.settings }
    delete next.autoImportFolder
    delete next.autoImportKnown
    if (folder) next.autoImportFolder = folder
    return this.save(next)
  }

  setAutoImportKnown(names: string[]): void {
    if (!this.settings.autoImportFolder) return
    this.save({ ...this.settings, autoImportKnown: names })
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
  }

  /** Best effort: a damaged settings file is kept for support, never silently replaced. */
  private quarantine(): void {
    try {
      renameSync(this.file, `${this.file}.corrupt-${Date.now()}`)
    } catch { /* missing or locked; the backup path below still applies */ }
  }

  private loadBackup(): { text: string; settings: AppSettings; key?: string } | null {
    let text: string
    try {
      text = readTextWithRetry(`${this.file}.bak`)
    } catch (error) {
      if (!isMissingError(error)) this.blocked = true
      return null
    }
    if (text.trim() === '') return null
    try {
      const raw: unknown = JSON.parse(text)
      return { text, settings: normalizeSettings(raw), key: keyBlob(raw) }
    } catch {
      return null
    }
  }

  private restore(text: string): void {
    try {
      writeTextDurablySync(this.file, text, { backup: false })
    } catch (error) {
      console.error('Could not restore settings.json from its backup', error)
    }
  }

  private save(next: AppSettings, comicVineKey: string | null = this.comicVineKey ?? null): AppSettings {
    if (this.blocked) throw new Error('Settings are temporarily unavailable because the settings file is in use.')
    writeTextDurablySync(this.file, JSON.stringify(comicVineKey ? { ...next, comicVineKey } : next, null, 1))
    this.settings = next
    this.comicVineKey = comicVineKey ?? undefined
    return this.get()
  }
}
