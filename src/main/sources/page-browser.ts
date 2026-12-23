/**
 * The hidden browser: opens a site's page the way a browser would and returns
 * its finished HTML. It is kept apart from the app: its own in-memory session,
 * sandboxed, no preload, no windows, downloads or permissions, and no way to
 * reach this computer or the home network.
 */
import { BrowserWindow, session, type Session } from 'electron'
import { LookupError } from '../lookup'
import type { PagePurpose } from '../../shared/sites'
import { siteOrigin } from './detect-site'
import { pageScript } from './page-script'

const LOAD_TIMEOUT_MS = 25_000
const TOTAL_TIMEOUT_MS = 65_000
/** The window is closed after this long without work, to give its memory back. */
const IDLE_MS = 60_000

const timeout = <T>(work: Promise<T>, ms: number): Promise<T> => {
  let timer: NodeJS.Timeout
  return Promise.race([
    work,
    new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new LookupError('timeout')), ms) })
  ]).finally(() => clearTimeout(timer))
}

export class PageBrowser {
  private window: BrowserWindow | null = null
  private chain: Promise<unknown> = Promise.resolve()
  private idle: NodeJS.Timeout | undefined
  private purpose: PagePurpose = 'list'

  /** `allow` lets a test open a site on this computer. */
  constructor(private readonly allow: (url: string) => boolean = () => false) {}

  /** One page at a time: a queue, so the app never holds more than one of these windows. */
  render = (url: string, purpose: PagePurpose): Promise<string> => {
    const run = this.chain.then(() => timeout(this.open(url, purpose), TOTAL_TIMEOUT_MS)).catch((error) => {
      this.close()
      throw error
    })
    this.chain = run.catch(() => undefined)
    return run
  }

  private async open(url: string, purpose: PagePurpose): Promise<string> {
    clearTimeout(this.idle)
    this.purpose = purpose
    const { webContents } = this.window ??= this.create()
    await timeout(new Promise<void>((resolve, reject) => {
      const done = (work: () => void) => {
        webContents.off('dom-ready', ready)
        webContents.off('did-fail-load', failed)
        work()
      }
      const ready = () => done(resolve)
      const failed = (_event: unknown, code: number, text: string, _url: string, mainFrame: boolean) => {
        // -3 is a redirect replacing the first request, not a failure.
        if (mainFrame && code !== -3) done(() => reject(new TypeError(`net::${text}`)))
      }
      webContents.on('dom-ready', ready)
      webContents.on('did-fail-load', failed)
      webContents.loadURL(url).catch(() => undefined)
    }), LOAD_TIMEOUT_MS)
    const html: unknown = await webContents.executeJavaScript(pageScript(purpose), true)
    this.idle = setTimeout(() => this.close(), IDLE_MS)
    this.idle.unref?.()
    return typeof html === 'string' ? html : ''
  }

  private create(): BrowserWindow {
    const partition = session.fromPartition('manga-sites', { cache: false })
    this.restrict(partition)
    const window = new BrowserWindow({
      show: false, width: 1280, height: 1600, skipTaskbar: true,
      // Offscreen keeps drawing, so pages that load pictures on scroll do load them.
      webPreferences: { session: partition, offscreen: true, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false }
    })
    window.webContents.setFrameRate(10)
    window.webContents.setAudioMuted(true)
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    window.webContents.on('will-prevent-unload', (event) => event.preventDefault())
    window.on('closed', () => { if (this.window === window) this.window = null })
    return window
  }

  private restrict(partition: Session): void {
    // The app's own name in the user agent makes some sites serve a page without content.
    partition.setUserAgent(partition.getUserAgent().replace(/\s(?:Electron|manga-shelf|MangaShelf|Manga Shelf)\/\S+/gi, ''), 'ar,en;q=0.8')
    partition.setPermissionRequestHandler((_contents, _permission, answer) => answer(false))
    partition.setPermissionCheckHandler(() => false)
    partition.on('will-download', (event) => event.preventDefault())
    partition.webRequest.onBeforeRequest((details, answer) => {
      const heavy = details.resourceType === 'media' || details.resourceType === 'font' ||
        (details.resourceType === 'image' && this.purpose !== 'chapter' && this.purpose !== 'list')
      const web = /^(?:https?|wss?):/i.test(details.url)
      const reachable = !web || this.allow(details.url) || siteOrigin(details.url.replace(/^ws/i, 'http')) !== null
      answer({ cancel: heavy || !reachable || /^file:/i.test(details.url) })
    })
  }

  close(): void {
    clearTimeout(this.idle)
    const window = this.window
    this.window = null
    if (window && !window.isDestroyed()) window.destroy()
  }
}
