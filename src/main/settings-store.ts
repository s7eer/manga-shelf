import { renameSync } from 'node:fs'
import { join } from 'node:path'
import type { AppSettings, WindowSettings } from '../shared/types'
import { isMissingError, readTextWithRetry, writeTextDurablySync } from './fs-safe'

const defaults = (): AppSettings => ({ gpuAcceleration: false })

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
  const settings: AppSettings = { gpuAcceleration: value.gpuAcceleration === true }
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

/**
 * settings.json in userData; loaded before ready and saved durably (temp file,
 * fsync, rename, with the previous copy kept as settings.json.bak).
 */
export class SettingsStore {
  readonly file: string
  private settings = defaults()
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
      this.settings = backup ?? defaults()
      if (backup) this.restore(backup)
      return this.get()
    }

    try {
      this.settings = normalizeSettings(JSON.parse(text))
    } catch (error) {
      console.error('settings.json was damaged; keeping it aside', error)
      this.quarantine()
      const backup = this.loadBackup()
      this.settings = backup ?? defaults()
      if (backup) this.restore(backup)
    }
    return this.get()
  }

  get(): AppSettings {
    return { ...this.settings, window: this.settings.window && { ...this.settings.window } }
  }

  setGpuAcceleration(on: boolean): AppSettings {
    return this.save({ ...this.settings, gpuAcceleration: on })
  }

  setWindow(window: WindowSettings): void {
    this.save({ ...this.settings, window })
  }

  /** Best effort: a damaged settings file is kept for support, never silently replaced. */
  private quarantine(): void {
    try {
      renameSync(this.file, `${this.file}.corrupt-${Date.now()}`)
    } catch { /* missing or locked; the backup path below still applies */ }
  }

  private loadBackup(): AppSettings | null {
    let text: string
    try {
      text = readTextWithRetry(`${this.file}.bak`)
    } catch (error) {
      if (!isMissingError(error)) this.blocked = true
      return null
    }
    if (text.trim() === '') return null
    try {
      return normalizeSettings(JSON.parse(text))
    } catch {
      return null
    }
  }

  private restore(settings: AppSettings): void {
    try {
      writeTextDurablySync(this.file, JSON.stringify(settings, null, 1), { backup: false })
    } catch (error) {
      console.error('Could not restore settings.json from its backup', error)
    }
  }

  private save(next: AppSettings): AppSettings {
    if (this.blocked) throw new Error('Settings are temporarily unavailable because the settings file is in use.')
    writeTextDurablySync(this.file, JSON.stringify(next, null, 1))
    this.settings = next
    return this.get()
  }
}
