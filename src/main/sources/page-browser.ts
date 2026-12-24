/**
 * The hidden browser: opens a site's page the way a browser would and returns
 * its finished HTML. It is kept apart from the app: its own in-memory session,
 * sandboxed, no preload, no windows, downloads or permissions, and no way to
 * reach this computer or the home network.
 */
import { BrowserWindow, session, type Session } from 'electron'
import { LookupError } from '../lookup'
import type { PagePurpose } from '../../shared/sites'
import { MAX_PAGE_LETTERS, pageScript } from './page-script'

const LOAD_TIMEOUT_MS = 25_000
const TOTAL_TIMEOUT_MS = 65_000
/** The window is closed after this long without work, to give its memory back. */
const IDLE_MS = 60_000
/** A page that was read must make room for an empty one this fast, or its window is closed. */
const EMPTY_MS = 3000
/** The reading script runs beside the page's own scripts, which can neither see nor change it (0 is theirs, 999 is Electron's). */
const OWN_WORLD = 1007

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
  private emptied: Promise<unknown> = Promise.resolve()

  /** `allows` decides for every request, redirects included (see address-guard.ts). */
  constructor(private readonly allows: (url: string) => Promise<boolean>) {}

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
    await timeout(this.emptied, EMPTY_MS).catch(() => this.close())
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
    const html: unknown = await webContents.executeJavaScriptInIsolatedWorld(OWN_WORLD, [{ code: pageScript(purpose) }], true)
    // The page has been read: an empty one ends its scripts and timers, which would go on computing for as long as the window lives.
    this.emptied = webContents.loadURL('about:blank').catch(() => undefined)
    this.idle = setTimeout(() => this.close(), IDLE_MS)
    this.idle.unref?.()
    return typeof html === 'string' ? html.slice(0, MAX_PAGE_LETTERS) : ''
  }

  private create(): BrowserWindow {
    const partition = session.fromPartition('manga-sites', { cache: false })
    this.restrict(partition)
    const window = new BrowserWindow({
      show: false, width: 1280, height: 1600, skipTaskbar: true,
      // Offscreen keeps drawing, so pages that load pictures on scroll do load them.
      webPreferences: { session: partition, offscreen: true, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false, disableDialogs: true }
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
      if (heavy || /^file:/i.test(details.url)) return answer({ cancel: true })
      if (!/^(?:https?|wss?):/i.test(details.url)) return answer({ cancel: false })
      void this.allows(details.url).then((fine) => answer({ cancel: !fine }), () => answer({ cancel: true }))
    })
  }

  close(): void {
    clearTimeout(this.idle)
    const window = this.window
    this.window = null
    this.emptied = Promise.resolve()
    if (window && !window.isDestroyed()) window.destroy()
  }
}
