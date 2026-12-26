/** The look of the app (shared/look): what was chosen, what Windows says, and the ground of the window before anything is drawn in it. */
import type { App, BrowserWindow, Clipboard, IpcMain, NativeTheme, SystemPreferences } from 'electron'
import { lookOf, readLook, type LookChoice, type LookState, type WindowsLook } from '../shared/look/choice'
import { isHex } from '../shared/look/colour'
import type { Ground } from '../shared/look/designs'
import { fromLine, type OwnDesign } from '../shared/look/own-design'
import { flowOf } from '../shared/look/palette'

interface Setting { get(): LookChoice | undefined; set(choice: LookChoice): void }

/** Test hook (development builds only): the accent colour Windows would say. */
const pretended = (app: App): string | undefined => (app.isPackaged ? undefined : process.env.MANGA_SHELF_ACCENT)

export class Look {
  private contrast = false

  constructor(
    private readonly app: App, private readonly theme: NativeTheme, private readonly system: SystemPreferences,
    private readonly clipboard: Clipboard, private readonly setting: Setting, private readonly windows: () => BrowserWindow[]
  ) {}

  state(): LookState {
    return { choice: readLook(this.setting.get()), windows: this.fromWindows() }
  }

  /** What stands behind the page. With a contrast theme the page has the ground of Windows. */
  ground(): string {
    const { windows } = this.state()
    return windows.contrast ? (windows.dark ? '#000000' : '#ffffff') : this.now().bg
  }

  private now(): Ground {
    const { choice, windows } = this.state()
    return lookOf(choice, windows.dark, { windows: null, work: null }).ground
  }

  /** What somebody has copied, if it is a design. Nothing else of it reaches the window. */
  private async pasted(): Promise<OwnDesign | null> {
    return fromLine(await this.clipboard.readText(), 'own-pasted')
  }

  register(ipcMain: IpcMain): void {
    this.frame()
    ipcMain.on('look:now', (event) => { event.returnValue = this.state() })
    // A window has one colour behind its page. Where two flow into each other, the page has them before its own script runs.
    ipcMain.on('look:flow', (event) => { event.returnValue = this.state().windows.contrast ? 'none' : flowOf(this.now()) })
    ipcMain.handle('look:paste', () => this.pasted())
    ipcMain.handle('look:set', (_event, choice: unknown) => {
      this.setting.set(readLook(choice))
      this.changed()
      return this.state()
    })
    this.theme.on('updated', () => {
      if (this.contrast !== this.theme.shouldUseHighContrastColors) this.frame()
      this.tell()
    })
    this.system.on('accent-color-changed', () => this.tell())
  }

  /** Somebody chose, or the settings came out of a backup. */
  changed(): void {
    this.frame()
    this.tell()
  }

  private fromWindows(): WindowsLook {
    let colour = pretended(this.app) ?? null
    try { colour ??= `#${this.system.getAccentColor().slice(0, 6).toLowerCase()}` } catch { /* it has none to give */ }
    return { dark: this.theme.shouldUseDarkColors, contrast: this.theme.shouldUseHighContrastColors, colour: isHex(colour) ? colour : null }
  }

  /** The frame Windows draws around the window goes with the design. */
  private frame(): void {
    const choice = readLook(this.setting.get())
    this.contrast = this.theme.shouldUseHighContrastColors
    const source = choice.follow || this.contrast ? 'system' : lookOf(choice, true, { windows: null, work: null }).ground.light ? 'light' : 'dark'
    if (this.theme.themeSource !== source) this.theme.themeSource = source
  }

  private tell(): void {
    const state = this.state(), ground = this.ground()
    for (const win of this.windows()) {
      if (win.isDestroyed()) continue
      win.setBackgroundColor(ground)
      win.webContents.send('look:changed', state)
    }
  }
}
