import { realpathSync } from 'node:fs'
import { basename } from 'node:path'
import type { App, BrowserWindow, IpcMain } from 'electron'
import { fileOfChapter, openedKey, type GivenFiles } from '../../shared/opened'
import { isTranslationFile } from '../../shared/translation-ending'
import { filesOnCommandLine, wordsWithoutFiles } from './command-line'
import { filesOfScan, lookAtFiles, type LookedAt } from './look-at-files'
import { OpenedPlaces } from './opened-places'

/** What one start of the program was given. A second start hands this to the first one. */
export interface Given {
  files: string[]
  /** When that start was (ms). */
  startedAt: number
}

/**
 * For several files Windows starts the program once for each, one right after the other. They reach the first one when each
 * has loaded, on a slow PC seconds apart, so the time of their start says that they belong together. By hand nobody opens
 * two files as fast as this.
 */
const TOGETHER_MS = 600
/** Those that load side by side arrive close to each other: the first look waits for them this long. */
const QUIET_MS = 150
const TOO_LONG_MS = 60_000

interface Options {
  given: Given
  /** The command line of this start without its files. */
  words?: string[]
  places: OpenedPlaces
  look(paths: string[]): Promise<LookedAt>
  /** Something is there for the window to take. */
  tell(): void
}

export class OpenedFiles {
  private batch: { id: number; paths: string[]; starts: number[]; fresh: boolean; last: number } | null = null
  /** The files that may be read, besides those of the library: what was given, and what belongs to it. */
  private readonly allowed = new Set<string>()
  /** Ends the look that is going on. */
  private leave: (() => void) | undefined

  constructor(private readonly options: Options) {
    this.give(options.given)
  }

  /** What this start was given: `requestSingleInstanceLock` hands it to the program that runs already. */
  get given(): Given { return this.options.given }
  /** For `app.relaunch`, which of itself would open those files once more, whatever was read since. */
  get words(): string[] | undefined { return this.options.words }

  /** Another start of the program came with this. */
  give(raw: unknown): void {
    const { files, startedAt } = (raw ?? {}) as Partial<Given>
    const paths = (Array.isArray(files) ? files : []).filter((path): path is string => typeof path === 'string' && !!path)
    if (!paths.length) return
    const now = Date.now()
    const at = typeof startedAt === 'number' && Number.isFinite(startedAt) ? startedAt : now
    if (this.batch?.starts.some((start) => Math.abs(start - at) <= TOGETHER_MS)) {
      const known = new Set(this.batch.paths.map(openedKey))
      const more = paths.filter((path) => !known.has(openedKey(path)))
      Object.assign(this.batch, { paths: [...this.batch.paths, ...more], starts: [...this.batch.starts, at], fresh: this.batch.fresh || more.length > 0, last: now })
      if (!more.length) return
    } else {
      this.batch = { id: (this.batch?.id ?? 0) + 1, paths, starts: [at], fresh: true, last: now }
      // What was opened before may lie on a drive that takes its time: this one does not wait for it.
      this.leave?.()
    }
    this.options.tell()
  }

  allows(path: string): boolean {
    const key = openedKey(path)
    if (this.allowed.has(key)) return true
    // Of a whole drive only what lies on it, and not what lies in its folders.
    for (const folder of this.allowed) if (key.startsWith(`${folder}\\`) && (folder.length > 2 || !key.includes('\\', 3))) return true
    return false
  }

  /** Looks at everything that came in together, once more when a part of it is only here now. */
  async take(): Promise<GivenFiles | null> {
    if (!this.batch?.fresh) return null
    for (;;) {
      await new Promise((done) => setTimeout(done, Math.max(0, this.batch!.last + QUIET_MS - Date.now())))
      const { id, paths } = this.batch
      this.batch.fresh = false
      const left = new Promise<null>((done) => { this.leave = () => done(null) })
      const looked = await Promise.race([this.look([...paths]), left])
      if (!looked || this.batch.fresh) continue
      const { known, ...found } = looked
      const sizes = new Map(known.map(({ path, size }) => [openedKey(path), size]))
      const works = found.works.map((work) => {
        const files = filesOfScan(work.scan)
        for (const file of [...files, ...(work.scan.loose ? [] : [work.scan.rootPath])]) this.allowed.add(openedKey(file))
        const own = [...new Set(work.scan.chapters.map((chapter) => fileOfChapter(work.scan, chapter).path))]
        return { ...work, places: this.options.places.of(own.map((path) => ({ path, size: sizes.get(openedKey(path)) }))) }
      })
      return { ...found, id, works }
    }
  }

  private look(paths: string[]): Promise<LookedAt> {
    let timer: NodeJS.Timeout | undefined
    const failed = (message: string): LookedAt => ({
      works: [], shelves: [], known: [], translations: paths.filter(isTranslationFile),
      problems: paths.filter((path) => !isTranslationFile(path)).map((path) => ({ name: basename(path) || path, message }))
    })
    return Promise.race([
      this.options.look(paths).catch((error) => { console.error('What was given to the program could not be looked at', error); return failed('It could not be read. Check that its drive is connected and try again.') }),
      new Promise<LookedAt>((done) => { timer = setTimeout(() => done(failed('It is taking too long to respond. Check that its drive is connected and try again.')), TOO_LONG_MS) })
    ]).finally(() => clearTimeout(timer))
  }

  register(ipcMain: IpcMain): void {
    ipcMain.on('opened:name', (event) => { event.returnValue = this.batch?.fresh ? basename(this.batch.paths[0]) || this.batch.paths[0] : null })
    ipcMain.handle('opened:take', () => this.take())
    ipcMain.handle('opened:again', () => { if (this.batch) { this.batch.fresh = true; this.options.tell() } })
    ipcMain.on('opened:remember', (_event, place: unknown) => {
      const path = (place as { path?: unknown } | null)?.path
      if (typeof path === 'string' && this.allows(path)) this.options.places.remember(place)
    })
  }

  flush(): void { this.options.places.flush() }
}

const pathsOf = (app: App, names: ('downloads' | 'desktop' | 'documents' | 'pictures' | 'home' | 'temp')[]): string[] =>
  names.flatMap((name) => { try { return [app.getPath(name)] } catch { return [] } })

/** What this start of the program was given, and everything around it. */
export function openedFiles(app: App, userData: string, window: () => BrowserWindow | null): OpenedFiles {
  const temporary = pathsOf(app, ['temp'])
  // Windows often gives this one with a name of eight letters.
  const whole = temporary.flatMap((path) => { try { return [realpathSync.native(path)] } catch { return [] } })
  const folders = { everything: pathsOf(app, ['downloads', 'desktop', 'documents', 'pictures', 'home']), temporary: [...temporary, ...whole] }
  const started = { packaged: app.isPackaged, appPath: app.getAppPath(), cwd: process.cwd() }
  const files = new OpenedFiles({
    given: { files: filesOnCommandLine(process.argv, started), startedAt: process.getCreationTime() ?? Date.now() },
    words: wordsWithoutFiles(process.argv, started),
    places: new OpenedPlaces(userData),
    look: (paths) => lookAtFiles(paths, folders),
    tell: () => { const win = window(); if (win && !win.isDestroyed()) win.webContents.send('opened:given') }
  })
  // The windows are closed by then, and have said their last place.
  app.on('will-quit', () => files.flush())
  return files
}
