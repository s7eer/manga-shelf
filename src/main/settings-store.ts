import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { AppSettings, WindowSettings } from '../shared/types'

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
  if (typeof value.autoImportFolder === 'string' && value.autoImportFolder) settings.autoImportFolder = value.autoImportFolder
  if (Array.isArray(value.autoImportKnown)) {
    settings.autoImportKnown = value.autoImportKnown.filter((name): name is string => typeof name === 'string').slice(0, 10_000)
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

/** settings.json in userData; loaded before ready and saved with a temp file + rename. */
export class SettingsStore {
  readonly file: string
  private settings = defaults()

  constructor(directory: string) {
    this.file = join(directory, 'settings.json')
  }

  load(): AppSettings {
    if (existsSync(this.file)) {
      try {
        this.settings = normalizeSettings(JSON.parse(readFileSync(this.file, 'utf8')))
      } catch (error) {
        console.error('settings.json could not be read', error)
        this.settings = defaults()
      }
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

  private save(next: AppSettings): AppSettings {
    mkdirSync(dirname(this.file), { recursive: true })
    const temp = `${this.file}.${process.pid}.tmp`
    try {
      writeFileSync(temp, JSON.stringify(next, null, 1), 'utf8')
      renameSync(temp, this.file)
    } catch (error) {
      try { unlinkSync(temp) } catch { /* ignore */ }
      throw error
    }
    this.settings = next
    return this.get()
  }
}
