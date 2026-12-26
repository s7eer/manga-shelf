import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeTheme, net, Notification, powerMonitor, powerSaveBlocker, safeStorage, screen, session, shell, systemPreferences } from 'electron'
import { randomUUID } from 'node:crypto'
import { promises as fsp } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { installProtocol, registerScheme } from './protocol'
import { LibraryStore, parseStoredLibrary, prepareLibraryForSave } from './library-store'
import { dataFolderProblem, ownDataFolder } from './data-folder'
import { cleanupStorage } from './fs-safe'
import { isValidSettingsText, SettingsStore } from './settings-store'
import { leastSize, placeAgain } from './window-place'
import { scanEditionFolder, scanFolder } from './scanner'
import { normalizeEditionFolders, editionKeys } from '../shared/editions'
import { ThumbnailStore } from './thumbnails'
import { COVER_NAME, CoverStore } from './covers'
import { setUnpackFolder } from './archive'
import { readBookChapter } from './novel/files'
import { friendlyError, listPages } from './pages'
import { scanChosen, withCovers } from './add-files'
import { AutoImporter } from './auto-import'
import { realDisk } from './backup/find-places'
import { registerBackup } from './backup/ipc'
import { areWatchesResting, restWatches } from './folder-watch'
import { FolderLookout } from './folder-lookout'
import { FolderRound } from './folder-round'
import { driveNumber, isLeftOver, isThere, withOtherLetter } from './download-place'
import { WatchedFolders } from './watched-folders'
import { partIn } from '../shared/more-folders'
import { fileStates } from './files-gone'
import { detectDownloadLayout, DownloadWatcher } from './download-watch'
import { OnlineLookup, classifyError } from './lookup'
import { fixtureFetcher } from './lookup-fixtures'
import { isOnlyInOtherLetters } from '../shared/names-online'
import { lookupFailure, plausibleComicVineKey, type ComicVineStatus, type LookupResult, type OnlineSearch } from '../shared/online'
import { ANILIST_GRAPHQL, ANILIST_MIN_INTERVAL_MS, anilistAuthorizeUrl, type AniListProgressInput, type AniListQuery, type AniListStatus } from '../shared/anilist'
import { AniListClient, AniListService } from './anilist'
import { createSourceConnector, createSourceConnectors } from './sources'
import { SourceService } from './sources/service'
import { MostReadFile } from './most-read'
import { PageBrowser } from './sources/page-browser'
import { SiteManager } from './sites'
import { registerSiteIpc } from './site-ipc'
import { SITE_LIST_ADDRESS, SiteListKeeper } from './site-list'
import { SiteNetwork } from './site-network'
import { SourceDownloadManager } from './source-downloads'
import { registerLightMode } from './light-mode'
import { Look } from './look'
import { registerWebPictures } from './web-pictures-ipc'
import type { KeepAhead } from './keep-ahead'
import { registerKeepAhead } from './keep-ahead-ipc'
import { RANK } from './web-pictures'
import { SavedChapters } from './saved-chapters'
import { registerMovedSaved } from './moved-saved'
import { Stories } from './stories'
import { isSavedHere, withWorks } from './saved-works'
import { SiteTexts } from './novel/site-texts'
import { bringsSomething, StayAwake } from './stay-awake'
import { registerDownloadIpc } from './source-download-ipc'
import { withMovedSites, type SiteMove } from '../shared/site-moves'
import { isPathInside, resolveUpscalerLocation, UpscalerEngine } from './upscaler'
import { defaultOutputRoot } from './upscale-folders'
import { UpscaleJobManager } from './upscale-jobs'
import { EnhanceCache } from './enhance-cache'
import { prepareCover } from './cover-image'
import { OpenBookStore } from './open-book'
import { openedFiles } from './opened/opened-files'
import { registerPagePictures } from './page-picture'
import { registerTranslation } from './translate-ipc'
import { registerTextMenu, tellTextMenu } from './text-menu'
import { registerNovelIpc } from './novel-ipc'
import { registerAnimeStops } from './anime/ipc'
import { AnimeStops } from './anime/service'
import { AnimeStore } from './anime/store'
import { UPDATES_HOST } from './calendar/ask-updates'
import { PoliteAsker } from './calendar/asker'
import { registerCalendar } from './calendar/ipc'
import { ReminderStore } from './calendar/reminder-store'
import { CalendarService } from './calendar/service'
import { CalendarStore } from './calendar/store'
import { calendarFetch } from './calendar/network'
import { registerFeed } from './feed/ipc'
import { knownWorks } from './feed/known-works'
import { FeedService } from './feed/service'
import { ChapterNumbers } from './feed/chapter-numbers'
import { NumberRules } from './feed/number-rules'
import { NumberStore } from './feed/number-store'
import { FeedStore } from './feed/store'
import { DEFAULT_TRANSLATE_PREFS } from '../shared/translate-prefs'
import { TRANSLATION_ENDING } from '../shared/translation-ending'
import { isScreen, screenClass, type ScreenHeight } from '../shared/upscale-size'
import { EnhanceManager } from './enhance'
import { describeError } from '../shared/errors'
import { isLoose } from '../shared/loose-files'
import { foldersToWatch, samePath } from '../shared/download-folders'
import { lacks } from '../shared/download-import'
import { nameKey } from '../shared/title-key'
import { createUpdateRuntime, type UpdateRuntime } from './update-runtime'
import { isPortable } from './updates'
import type {
  EditionFolder,
  EditionFolderStatus,
  Library,
  ScanResult,
  UpscaleJobState,
  UpscalePdfPageRequest,
  UpscalePdfPageResult,
  UpscaleSettings,
  UpscalerModelChoice
} from '../shared/types'

// The library, the settings and everything else that is kept. MANGA_SHELF_USER_DATA names another folder for it.
const ownFolder = ownDataFolder({ isPackaged: app.isPackaged, root: app.getAppPath(), asked: process.env.MANGA_SHELF_USER_DATA })
if (ownFolder) app.setPath('userData', ownFolder)
if (ownFolder && !process.env.MANGA_SHELF_USER_DATA) console.log(`Manga Shelf from the source keeps its library in ${ownFolder}. The installed app has its own.`)

const userDataPath = app.getPath('userData')
const settings = new SettingsStore(userDataPath)
const startupSettings = settings.load()

registerScheme()

// Software compositing by default. Measured on a 2560x1440 screen, flipping all of
// ch1 in fullscreen: GPU compositing peaked at ~1.5 GB (Chromium's GPU process keeps
// large raster caches for big screens), software at ~0.8 GB with a steady 60 fps flip.
// Settings or MANGA_SHELF_GPU can enable GPU compositing on the next launch.
if (!startupSettings.gpuAcceleration && !process.env.MANGA_SHELF_GPU) app.disableHardwareAcceleration()

// Diagnostics only.
if (process.env.MANGA_SHELF_EXPOSE_GC) app.commandLine.appendSwitch('js-flags', '--expose-gc')
for (const flag of (process.env.MANGA_SHELF_FLAGS ?? '').split(' ').filter(Boolean)) {
  const [name, value] = flag.split('=')
  app.commandLine.appendSwitch(name, value)
}

const isDev = !app.isPackaged && !!process.env.ELECTRON_RENDERER_URL
/** E2E switch: keep folder watching out of the mid-read deletion test (ignored in packaged builds). */
const watchFolders = !(process.env.MANGA_SHELF_WATCH === 'off' && !app.isPackaged)
/** E2E switch: do not really open a browser when a link is clicked. */
const externalLinksEnabled = process.env.MANGA_SHELF_OPEN_EXTERNAL !== 'off' || app.isPackaged

/** Positive number from an environment variable, with a safe fallback. */
/** Test hook (development builds only): a server on this computer answers as fake-site.com and second-fake-site.com. */
const fakeSite = app.isPackaged ? undefined : process.env.MANGA_SHELF_FAKE_SITE || undefined

/** Look-ups of works. No cookie is taken or sent: Wikipedia, for one, would know this PC again for a year. */
const askWithoutCookies = (url: string, init: RequestInit): Promise<Response> => net.fetch(url, { ...init, cache: 'no-store', credentials: 'omit' })

/** Requests of the web sources. MANGA_SHELF_SOURCES_OFF keeps offline suites and an offline launch off the network. */
const siteNetwork = new SiteNetwork({ fakeSite, offline: process.env.MANGA_SHELF_SOURCES_OFF === '1', homeSites: () => siteManager?.homeSites() ?? [] })

function envNumber(name: string, fallback: number): number {
  const raw = process.env[name]
  if (raw === undefined || raw === '') return fallback
  const value = Number(raw)
  return Number.isFinite(value) && value >= 0 ? value : fallback
}

/** Only AniList pages may be opened from the app. */
const isAniListUrl = (url: string): boolean => /^https:\/\/(?:[a-z0-9-]+\.)?anilist\.co(?:[/?#]|$)/i.test(url)

function openAniListPage(url: string): void {
  if (!isAniListUrl(url)) return
  if (!externalLinksEnabled) return
  void shell.openExternal(url).catch((error) => console.error('Could not open the AniList page', error))
}

const CSP = [
  "default-src 'self'",
  isDev ? "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'" : "script-src 'self'",
  isDev ? "style-src 'self' 'unsafe-inline'" : "style-src 'self'",
  "img-src 'self' manga: data: blob:",
  "font-src 'self' data:",
  isDev ? "connect-src 'self' manga: ws://localhost:* http://localhost:*" : "connect-src 'self' manga:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-src 'none'"
].join('; ')

let store: LibraryStore
let thumbnails: ThumbnailStore
let covers: CoverStore
let lookup: OnlineLookup
let anilist: AniListService
let anilistClient: AniListClient
let sourceService: SourceService
let siteManager: SiteManager
let siteList: SiteListKeeper
const pageBrowser = new PageBrowser(siteNetwork.guard.allows)
let sourceDownloads: SourceDownloadManager
/** Chapters downloaded from works on sites: which are on disk, and to which work they belong. */
let savedChapters: SavedChapters
let siteTexts: SiteTexts
/** The next chapters of what is being read on sites are here before anybody asks for them. */
let keepAhead: KeepAhead | undefined
let calendar: CalendarService | undefined
let feed: FeedService | undefined
let numbers: ChapterNumbers | undefined
let backups: ReturnType<typeof registerBackup> | undefined
/** A downloaded chapter of a work on a site that was upscaled is read from its better pages. */
const notedUpscales = new Set<string>()
function noteUpscaled(jobs: UpscaleJobState[]): void {
  const fresh = jobs.filter((job) => job.status === 'done' && !notedUpscales.has(job.id))
  if (!fresh.length) return
  const { series } = store.load().library
  for (const job of fresh) {
    notedUpscales.add(job.id)
    const work = series.find((entry) => entry.id === job.seriesId)
    const chapter = work?.web && work.chapters.find((entry) => entry.key === job.chapterKey)
    if (chapter) savedChapters.upscaled(chapter.file, job.outputDir)
  }
}
const downloads = new Map<string, AbortController>()
let upscaler: UpscalerEngine
let upscaleJobs: UpscaleJobManager
let enhanceCache: EnhanceCache
let enhance: EnhanceManager
let stopTranslation: (() => void) | undefined
let defaultUpscaleRoot = ''
let rendererReady = false
let mainWindow: BrowserWindow | null = null
const look = new Look(app, nativeTheme, systemPreferences, clipboard, { get: () => settings.get().look, set: (choice) => { settings.setLook(choice) } }, () => (mainWindow ? [mainWindow] : []))
let updateRuntime: UpdateRuntime | undefined
let restartOnQuit = false
let quitSettingsSaved = true
/** The last quit-time save that failed; Retry re-commits exactly this payload. */
let pendingFinalSave: { raw: unknown; allowEmpty: boolean } | null = null
let finalSaveError: unknown = null
/** Set only after the user explicitly chose "Quit without saving". */
let quitWithoutSaving = false
let saveFailureDialogOpen = false
/** Titles of the series in the library, for loose files in a download folder that say nothing but a title and a number. */
const libraryTitles = new Set<string>()
/** Which titles of the library are one story, for the names book. */
const stories = new Stories()
const allowedRoots = new Set<string>()
/** Root folders of the series in the library (allowedRoots also holds folders scanned but not added). */
const libraryRoots = new Set<string>()
/** How long the last look through each folder took (ms). */
const lookTook = new Map<string, number>()
/** The library whose folders are watched, and those folders, whether they are there or not. */
let watched: { library: Library; roots: Map<string, string> } | null = null

const rootKey = (path: string) => {
  const full = resolve(path).toLowerCase()
  return full.endsWith(sep) ? full : full + sep
}
/** Where upscaled editions go: the chosen folder, or "Manga Shelf Upscaled" next to Pictures (see upscale-folders.ts). */
const upscaleOutputRoot = (): string =>
  resolve(settings.get().upscaleOutputFolder ?? defaultUpscaleRoot)
const upscaleModelChoice = (): UpscalerModelChoice =>
  settings.get().upscaleModel === 'x4plus-anime' ? 'x4plus-anime' : 'animevideov3'
/** The screen the app is on, in its real pixels. */
const ownScreen = (): ScreenHeight => {
  const win = BrowserWindow.getAllWindows()[0]
  const { size, scaleFactor } = win && !win.isDestroyed() ? screen.getDisplayMatching(win.getBounds()) : screen.getPrimaryDisplay()
  return screenClass(size.width * scaleFactor, size.height * scaleFactor)
}
const upscaleModelConfig = () => ({
  ...(upscaleModelChoice() === 'x4plus-anime'
    ? { model: 'realesrgan-x4plus-anime' as const, scale: 4 as const }
    : { model: 'realesr-animevideov3' as const, scale: 2 as const }),
  screen: settings.get().upscaleFor ?? ownScreen()
})

/** The window reads this folder again. `changed`: which files and chapter folders in it, as far as that is known. */
const tellFolder = (rootPath: string, changed: string[] = []) => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('library:folder-changed', rootPath, changed)
}

const trackRoots = (library: Library) => {
  const roots = new Map<string, string>()
  const downloadRoots = new Set((settings.get().downloadFolders ?? []).map((folder) => rootKey(folder.path)))
  allowedRoots.clear()
  libraryRoots.clear()
  libraryTitles.clear()
  for (const series of library.series) {
    // A work read from a site has no folder to allow or watch.
    if (series.web) continue
    const key = rootKey(series.rootPath)
    allowedRoots.add(key)
    libraryRoots.add(key)
    for (const name of [series.title, ...(series.aliases ?? [])]) libraryTitles.add(nameKey(name))
    // Download folders belong to the download watcher: watching a series folder
    // inside one as a library folder could swallow the "new chapter" notification,
    // and a flat series shares its root with every other flat series.
    const insideDownloadFolder = series.downloadSource?.layout === 'flat'
      || [...downloadRoots].some((root) => key.startsWith(root))
    if (!insideDownloadFolder) roots.set(key, series.rootPath)
    // More folders that belong to the work are looked at like its own.
    for (const folder of series.folders ?? []) {
      allowedRoots.add(rootKey(folder))
      if (![...downloadRoots].some((root) => rootKey(folder).startsWith(root))) roots.set(rootKey(folder), folder)
    }
    // Edition folders live outside the series folder but must still be readable.
    for (const edition of series.editions ?? []) {
      allowedRoots.add(rootKey(edition.path))
    }
    // Upscaled editions and downloaded chapters live outside the series folder
    // but must still be readable.
    for (const chapter of series.chapters) {
      if (chapter.absolutePath) {
        allowedRoots.add(rootKey(chapter.absolutePath))
        allowedRoots.add(rootKey(dirname(chapter.absolutePath)))
      }
      for (const variant of chapter.variants) {
        if (!variant.absolutePath) continue
        allowedRoots.add(rootKey(variant.absolutePath))
        // Also allow the parent, so an absolute file (not just a folder) is readable.
        allowedRoots.add(rootKey(dirname(variant.absolutePath)))
      }
    }
  }
  // Download folders are read-only sources, never watched as library folders.
  for (const folder of foldersToWatch(settings.get())) allowedRoots.add(rootKey(folder.path))
  // The output folder is allowed so the reader can open upscaled pages.
  if (defaultUpscaleRoot) allowedRoots.add(rootKey(upscaleOutputRoot()))
  if (!watchFolders) return
  watched = { library, roots }
  // This runs with every save: a folder that is not there is left to the lookout.
  watchedFolders.track(roots)
}
/** These are not where the library knows them. Their works say so at once, and they are looked for from now on. */
const missFolders = (rootPaths: string[]) => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('library:folders-gone', rootPaths)
  folderLookout.lookFor(rootPaths)
}
const watchedFolders = new WatchedFolders({
  tell: tellFolder,
  gone: missFolders,
  isAway: (rootPath) => folderLookout.isAway(rootPath),
  lookTook: (key) => lookTook.get(key) ?? 0,
  everyMs: envNumber('MANGA_SHELF_LOOK_AGAIN_MS', 15_000)
})
/** A drive that is plugged in after the start, or comes back, is noticed here: nothing can watch a folder that is not there. */
const folderLookout: FolderLookout = new FolderLookout({
  wanted: (folder) => !!watched?.roots.has(rootKey(folder)),
  found: (folders) => {
    if (watched) trackRoots(watched.library)
    for (const rootPath of folders) tellFolder(rootPath)
  },
  everyMs: envNumber('MANGA_SHELF_LOOK_AGAIN_MS', 15_000)
})
/** What came into a folder while the app was closed is found here: after the start, and when a work is opened. */
const folderRound = new FolderRound({
  worksIn: (rootPath) => {
    const key = rootKey(rootPath)
    if (!watched?.roots.has(key)) return []
    return watched.library.series.flatMap((series) => {
      if (series.web || isLoose(series)) return []
      return rootKey(series.rootPath) === key ? [series] : series.folders?.some((folder) => rootKey(folder) === key) ? [partIn(series, rootPath)] : []
    })
  },
  tell: tellFolder,
  gone: () => void watchedFolders.check()
})
let coverTimer: NodeJS.Timeout | undefined
/** Some time after the start, and after the last cover was replaced: by then the library is saved, and no notice offers an Undo any more. */
function clearCoversSoon(): void {
  clearTimeout(coverTimer)
  coverTimer = setTimeout(() => void covers.clear((names) => store.namesInUse(names)), envNumber('MANGA_SHELF_CLEAR_COVERS_MS', 60_000))
  coverTimer.unref()
}

/** The folders of the library, what was read last first. */
function foldersByReading(): string[] {
  if (!watched) return []
  const { library: { series, progress }, roots } = watched
  const readAt = new Map<string, number>()
  for (const { id, rootPath, folders = [], addedAt } of series) for (const folder of [rootPath, ...folders]) readAt.set(rootKey(folder), Math.max(readAt.get(rootKey(folder)) ?? 0, progress[id]?.updatedAt ?? 0, addedAt / 1000))
  return [...roots].sort(([a], [b]) => (readAt.get(b) ?? 0) - (readAt.get(a) ?? 0)).map(([, rootPath]) => rootPath)
}
let firstRound: NodeJS.Timeout | undefined
/** Folder after folder: once the window has drawn Home, and from then on whenever the person comes back to it. */
let wentRound = false
function goRoundFolders(): void {
  clearTimeout(firstRound)
  firstRound = setTimeout(() => { wentRound = true; void folderRound.go(foldersByReading()) }, envNumber('MANGA_SHELF_FIRST_ROUND_MS', 3000))
  firstRound.unref()
}

/** So many works are looked at now and then while the person is in another program and sees the shelf beside it. */
const GLANCE_AT = 12
const GLANCE_MS = 20_000
let coming: NodeJS.Timeout | undefined
let glances: NodeJS.Timeout | undefined
/** Nothing of the person's folders is held open while they are in another program: Windows could neither rename nor eject it (folder-watch.ts). */
function setHere(here: boolean): void {
  if (areWatchesResting() !== here) return
  restWatches(!here)
  clearInterval(glances)
  if (here) { if (wentRound) void folderRound.go(foldersByReading()); return }
  glances = setInterval(() => void folderRound.glance(foldersByReading().slice(0, GLANCE_AT)), GLANCE_MS)
  glances.unref()
}
/** Somebody who only passes by with Alt+Tab opens and closes nothing. */
function personComes(here: boolean): void {
  clearTimeout(coming)
  coming = setTimeout(() => setHere(here), here ? 100 : 300)
}
const isAllowedFile = (path: string) => {
  // With the separator behind it: a folder of pictures that is a work itself is allowed as well as what lies in it.
  const full = rootKey(path)
  for (const root of allowedRoots) if (full.startsWith(root)) return true
  return opened.allows(path)
}

/** Folders of the auto-import folder that look like photos or papers. */
let leftOutOfImport: string[] = []
function leaveOut(names: string[]): void {
  if (names.join('|') === leftOutOfImport.join('|')) return
  leftOutOfImport = names
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('auto-import:left-out', names)
}
const autoImporter = new AutoImporter({
  isInLibrary: (path) => libraryRoots.has(rootKey(path)),
  isOwnChapter: (path) => isSavedHere(savedChapters, path, settings.get().webDownloadFolder, (workUrl) => watched?.library.series.some((series) => series.web?.url === workUrl) === true),
  scan: (path) => scanChosen([path], covers),
  known: () => settings.get().autoImportKnown ?? [],
  saveKnown: (names) => {
    try { settings.setAutoImportKnown(names) } catch (error) { console.error('Saving auto-import state failed', error) }
  },
  onImport: (scan) => {
    allowedRoots.add(rootKey(scan.rootPath))
    libraryRoots.add(rootKey(scan.rootPath))
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('library:auto-import', scan)
  },
  onLeftOut: leaveOut,
  debounceMs: process.env.MANGA_SHELF_AUTO_IMPORT_DEBOUNCE ? Number(process.env.MANGA_SHELF_AUTO_IMPORT_DEBOUNCE) : undefined
})

async function setAutoImportFolder(folder: string | null, same = false) {
  if (folder) {
    const full = resolve(folder)
    const stat = await fsp.stat(full).catch(() => null)
    if (!stat?.isDirectory()) throw new Error('That folder could not be found.')
    folder = full
  }
  const saved = settings.setAutoImportFolder(folder, same)
  leaveOut([])
  autoImporter.start(saved.autoImportFolder ?? null)
  return saved
}

/**
 * Where chapters downloaded from web sources are written. The watcher looks
 * through it for what the app made itself, and for nothing else: whoever chose
 * "Pictures" or a USB drive only said where to save (foldersToWatch). What the
 * folder before could not take goes on in this one. When it is the `same` folder,
 * moved with everything in it, the library and auto-import follow it.
 */
async function setWebDownloadFolder(folder: string | null, same = false) {
  if (folder) {
    const full = resolve(folder)
    const stat = await fsp.stat(full).catch(() => null)
    if (!stat?.isDirectory()) throw new Error('That folder could not be found.')
    folder = full
  }
  const { webDownloadFolder: before, downloadFolders = [], autoImportFolder } = settings.get()
  const moved = !!folder && !!before && (same || await isMovedDownloads(before, folder))
  settings.setWebDownloadFolder(folder, folder ? await driveNumber(folder) : null)
  if (folder) {
    const listed = downloadFolders.find((entry) => before && samePath(entry.path, before))
    if (moved) {
      await takeAlong(before, folder)
      if (listed) {
        settings.removeDownloadFolder(listed.path)
        settings.addDownloadFolder({ ...listed, path: folder })
      }
      if (autoImportFolder && (samePath(autoImportFolder, before) || isPathInside(before, autoImportFolder))) {
        await setAutoImportFolder(join(folder, relative(before, autoImportFolder)), true).catch(() => undefined)
      }
    } else if (listed && !samePath(listed.path, folder) && watched && await isLeftOver(listed.path, watched.library)) settings.removeDownloadFolder(listed.path)
    allowedRoots.add(rootKey(folder))
    restartDownloadWatcher()
    sourceDownloads.folderChanged()
    void findMovedWorks()
  }
  return settings.get()
}

/** What lay in the one folder and lies in the other by now is looked for there from now on: saved chapters, and works in the folder itself. */
async function takeAlong(from: string, to: string): Promise<void> {
  const left = await savedChapters.follow(from, to)
  for (const { rootPath, folders = [], web } of watched?.library.series ?? []) for (const path of web ? [] : [rootPath, ...folders]) {
    if (isPathInside(from, path) && !(await isThere(join(to, relative(from, path))))) left.push(path)
  }
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('download:moved', from, to, left)
}

/** Works that were put into the folder for downloads one by one, while their old folders are gone. */
async function findMovedWorks(): Promise<void> {
  const { webDownloadFolder } = settings.get()
  try {
    if (webDownloadFolder) for (const [from, to] of await savedChapters.movedInto(webDownloadFolder)) await takeAlong(from, to)
  } catch (error) {
    console.error('Works that were moved could not be looked for', error)
  }
}

/** The folder for downloads is gone, and this is the very same one at another place. */
const isMovedDownloads = async (before: string, now: string, byNotes = false): Promise<boolean> =>
  !samePath(before, now) && !(await isThere(before)) && savedChapters.isMoved(before, now, byNotes)

/** A USB drive gets another letter now and then: the folder for downloads is found there by itself. */
async function findDownloadsAgain(): Promise<void> {
  const { webDownloadFolder: folder, webDownloadDrive: drive } = settings.get()
  if (!folder) return
  const number = await driveNumber(folder)
  if (number && number === drive) return
  const now = drive ? await withOtherLetter(folder, drive) : null
  if (now) await setWebDownloadFolder(now, true)
  else if (number) settings.setWebDownloadFolder(folder, number)
}

/**
 * Download folders (HakuNeko, Mihon/Tachiyomi, Suwayomi, …). The watcher only
 * reads; new complete chapters are reported once and added by the renderer.
 */
function createDownloadWatcher(): DownloadWatcher {
  return new DownloadWatcher({
    getFolders: () => foldersToWatch(settings.get()),
    own: savedChapters,
    joins: (seriesPath) => lacks(watched?.library.series ?? [], seriesPath, settings.get().downloadMappings),
    isInLibrary: (title) => libraryTitles.has(nameKey(title)),
    onThere: ({ path }) => { if (samePath(path, settings.get().webDownloadFolder ?? '')) sourceDownloads.folderChanged() },
    onSeries: (event) => {
      allowedRoots.add(rootKey(event.folder))
      allowedRoots.add(rootKey(event.seriesPath))
      void withWorks(savedChapters, event.chapters).then((chapters) => {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('download:series', { ...event, chapters })
      })
    },
    onFolders: (statuses) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('download:folders', statuses)
    },
    onLayoutChange: (path, layout) => {
      try {
        settings.setDownloadFolderLayout(path, layout)
      } catch (error) {
        console.error('Saving the detected download layout failed', error)
      }
    }
  })
}

let downloadWatch: DownloadWatcher | null = null

function restartDownloadWatcher(): void {
  if (!downloadWatch) downloadWatch = createDownloadWatcher()
  downloadWatch.start()
}

/** Download folder paths must exist and be readable before they are saved. */
async function validatedDownloadFolder(path: string): Promise<string> {
  const full = resolve(path)
  const stat = await fsp.stat(full).catch(() => null)
  if (!stat?.isDirectory()) throw new Error('That folder could not be found.')
  return full
}

function persistWindowBounds(win: BrowserWindow): boolean {

  try {
    settings.setWindow({ ...win.getNormalBounds(), maximized: win.isMaximized() })
    return true
  } catch (error) {
    console.error('Saving window bounds failed', error)
    return false
  }
}

function requestRestart(): void {
  restartOnQuit = true
  // Use the same window close path as a normal quit to flush progress and settings.
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close()
  else app.quit()
}

function focusMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  if (!mainWindow.isVisible()) mainWindow.show()
  mainWindow.moveTop()
  mainWindow.focus()
}

/** Root paths that are missing now; the shelf marks those series instead of showing a raw 404. */
async function missingSeriesFor(library: Library): Promise<string[]> {
  const own = library.series.filter((series) => !series.web)
  // The shelf does not wait longer than this for a share that is asleep: the lookout tells when it has answered.
  const away = await folderLookout.missing(own.map((series) => series.rootPath), 3000)
  return own.filter((series) => away.has(series.rootPath)).map((series) => series.id)
}

/** A disconnected network share must return control to the dialog instead of freezing it. */
function withTimeout<T>(work: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  return Promise.race([
    work,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), ms)
    })
  ]).finally(() => clearTimeout(timer))
}

/**
 * Tell the renderer its latest change is still unsaved. The in-window
 * save-error notice ("Your progress isn't being saved") then has a Retry.
 */
function notifyFinalSaveFailure(win: BrowserWindow): void {
  if (win.isDestroyed()) return
  try {
    win.webContents.send('library:final-save-failed', describeError(finalSaveError))
  } catch (error) {
    console.error('Could not notify the window about the failed final save', error)
  }
}

/**
 * The quit-time save failed. Keep the window open (the beforeunload/unload
 * event is prevented) and offer three explicit choices: retry the save, return
 * to the open window, or quit and lose the latest change.
 */
async function showFinalSaveFailure(win: BrowserWindow): Promise<void> {
  if (saveFailureDialogOpen || win.isDestroyed()) return
  saveFailureDialogOpen = true
  try {
    const { response } = await dialog.showMessageBox(win, {
      type: 'error',
      title: 'Manga Shelf',
      message: 'Manga Shelf could not save your reading progress.',
      detail: `${describeError(finalSaveError)}\n\nYour latest changes are still in this window. Retry the save, keep the app open to try again later, or quit and lose the latest changes.`,
      buttons: ['Retry', 'Keep the app open', 'Quit without saving'],
      defaultId: 0,
      cancelId: 1,
      noLink: true
    })
    if (win.isDestroyed()) return
    if (response === 0) {
      const pending = pendingFinalSave
      try {
        if (pending) {
          const library = prepareLibraryForSave(pending.raw)
          store.saveSync(library, { allowEmpty: pending.allowEmpty })
          pendingFinalSave = null
          finalSaveError = null
        }
        quitSettingsSaved = persistWindowBounds(win)
        win.destroy()
      } catch (error) {
        finalSaveError = error
        notifyFinalSaveFailure(win)
        // Offer all three choices again, without ever trapping the user in a
        // modal that has no way back to the open window.
        queueMicrotask(() => { void showFinalSaveFailure(win) })
      }
      return
    }
    if (response === 1) {
      restartOnQuit = false
      // Cancel the quit and return to the window. The exact payload stays
      // pending, so the next close retries it; the notice explains why.
      if (win.isMinimized()) win.restore()
      if (!win.isVisible()) win.show()
      win.focus()
      notifyFinalSaveFailure(win)
      return
    }
    // The user explicitly chose to lose the latest changes.
    quitWithoutSaving = true
    restartOnQuit = false
    win.destroy()
  } catch (error) {
    restartOnQuit = false
    console.error('The final-save failure dialog could not be shown', error)
  } finally {
    saveFailureDialogOpen = false
  }
}

function createWindow(): void {
  const saved = settings.get().window
  const restored = saved ? placeAgain(saved, screen.getAllDisplays().map(({ workArea }) => workArea)) : null
  const least = leastSize((restored ? screen.getDisplayMatching(restored) : screen.getPrimaryDisplay()).workArea)
  const win = new BrowserWindow({
    width: 1320,
    height: 920,
    ...restored,
    minWidth: least.width,
    minHeight: least.height,
    show: false,
    backgroundColor: look.ground(),
    title: 'Manga Shelf',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      webSecurity: true
    }
  })
  mainWindow = win
  win.webContents.on('did-start-loading', () => numbers?.show([]))
  win.webContents.on('render-process-gone', () => numbers?.show([]))
  if (restored && saved?.maximized) win.maximize()
  // Another screen, or another scale of Windows, has another room for it.
  const fitLeast = (): void => {
    if (win.isDestroyed()) return
    const { width, height } = leastSize(screen.getDisplayMatching(win.getBounds()).workArea)
    win.setMinimumSize(width, height)
  }
  win.on('moved', fitLeast)
  screen.on('display-metrics-changed', fitLeast)
  win.once('closed', () => { screen.off('display-metrics-changed', fitLeast) })
  let boundsTimer: NodeJS.Timeout | undefined
  const scheduleBoundsSave = () => {
    clearTimeout(boundsTimer)
    boundsTimer = setTimeout(() => persistWindowBounds(win), 500)
  }
  setHere(false)
  const numbersInFront = (): boolean => !win.isDestroyed() && win.isVisible() && !win.isMinimized() && win.isFocused()
  const tellNumbers = (): void => { numbers?.pause(!numbersInFront()) }
  win.on('focus', () => { personComes(true); tellNumbers() })
  win.on('blur', () => { personComes(false); tellNumbers() })
  win.on('show', tellNumbers)
  win.on('hide', tellNumbers)
  win.on('minimize', tellNumbers)
  win.on('restore', tellNumbers)
  win.on('resize', scheduleBoundsSave)
  win.on('move', scheduleBoundsSave)
  win.on('maximize', scheduleBoundsSave)
  win.on('unmaximize', scheduleBoundsSave)
  win.on('close', (event) => {
    // A previous close attempt failed to save. Keep this window open and let
    // the user choose between Retry and an explicit discard.
    if (pendingFinalSave && !quitWithoutSaving && !win.isDestroyed()) {
      event.preventDefault()
      void showFinalSaveFailure(win)
      return
    }
    clearTimeout(boundsTimer)
    quitSettingsSaved = persistWindowBounds(win)
  })
  // The renderer's beforeunload handler prevented the unload because its
  // synchronous final save failed. Not calling preventDefault here keeps the
  // window open; the dialog offers Retry, Keep the app open or Quit without
  // saving.
  win.webContents.on('will-prevent-unload', (event) => {
    if (quitWithoutSaving || !pendingFinalSave) {
      // Nothing unsaved (or the user already chose to discard): let it close.
      event.preventDefault()
      return
    }
    void showFinalSaveFailure(win)
  })

  // Never leave anybody with an invisible window if the first paint never happens.
  const showWindow = () => { if (!win.isDestroyed() && !win.isVisible()) win.show() }
  const showTimer = setTimeout(showWindow, 10000)
  win.once('ready-to-show', () => { clearTimeout(showTimer); win.show() })

  let loadFailureShown = false
  const showLoadFailure = (error: unknown) => {
    if (win.isDestroyed() || loadFailureShown) return
    loadFailureShown = true
    clearTimeout(showTimer)
    showWindow()
    void dialog.showMessageBox(win, {
      type: 'error',
      title: 'Manga Shelf could not start',
      message: 'Manga Shelf could not load its window.',
      detail: `${describeError(error)}\n\nClose Manga Shelf and open it again.`,
      buttons: ['Reload', 'Quit'],
      defaultId: 0,
      cancelId: 1
    }).then(({ response }) => {
      if (response === 0 && !win.isDestroyed()) win.webContents.reload()
      else app.quit()
    }).catch(() => app.quit())
  }

  let rendererReloads = 0
  win.webContents.on('render-process-gone', (_event, details) => {
    if (win.isDestroyed() || details.reason === 'clean-exit') return
    console.error('Renderer process gone:', details.reason)
    if (rendererReloads < 2) {
      rendererReloads++
      // It comes back on Home, where nothing ends full screen.
      if (win.isFullScreen()) win.setFullScreen(false)
      win.webContents.reload()
      return
    }
    showWindow()
    dialog.showErrorBox('Manga Shelf', 'The reader stopped unexpectedly. Please close and open Manga Shelf again.')
  })
  win.webContents.on('did-fail-load', (_event, code, description, validatedURL, isMainFrame) => {
    if (!isMainFrame || code === -3) return // -3 = user/renderer aborted a navigation
    showLoadFailure(new Error(`${description} (${code}) ${validatedURL}`))
  })
  let unresponsiveDialog = false
  win.on('unresponsive', () => {
    if (unresponsiveDialog || win.isDestroyed()) return
    unresponsiveDialog = true
    void dialog.showMessageBox(win, {
      type: 'warning',
      title: 'Manga Shelf',
      message: 'Manga Shelf is not responding.',
      detail: 'You can wait for it to finish, or reload the window. Your library is saved separately.',
      buttons: ['Wait', 'Reload'],
      defaultId: 0,
      cancelId: 0
    }).then(({ response }) => {
      unresponsiveDialog = false
      if (response === 1 && !win.isDestroyed()) win.webContents.reload()
    }).catch(() => { unresponsiveDialog = false })
  })

  tellTextMenu(win)
  win.on('enter-full-screen', () => win.webContents.send('window:fullscreen-changed', true))
  win.on('leave-full-screen', () => win.webContents.send('window:fullscreen-changed', false))
  // One that was large before it was minimised comes back as "maximize", and never as "restore".
  let isSmall = false
  const lookWhetherSmall = (): void => {
    if (win.isDestroyed() || win.isMinimized() === isSmall) return
    isSmall = !isSmall
    win.webContents.send('window:minimized-changed', isSmall)
  }
  win.on('minimize', lookWhetherSmall)
  win.on('restore', lookWhetherSmall)
  win.on('maximize', lookWhetherSmall)
  win.on('show', lookWhetherSmall)
  win.on('focus', lookWhetherSmall)
  win.on('closed', () => {
    clearTimeout(boundsTimer)
    clearTimeout(showTimer)
    pendingFinalSave = null
    rejectPendingPdfPages('The window was closed.')
    rendererReady = false
    numbers?.show([])
    if (mainWindow === win) mainWindow = null
    // The hidden browser must never keep the app alive without a window.
    pageBrowser.close()
  })

  // No navigation away from the app, no new windows.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url).catch((error) => console.error('openExternal failed', error))
    return { action: 'deny' }
  })
  // A reload drops the renderer that answers PDF page requests; wait for the next ready signal.
  win.webContents.on('did-start-loading', () => {
    rejectPendingPdfPages('The window is reloading.')
    rendererReady = false
  })
  win.webContents.on('will-navigate', (event, url) => {
    const allowed = isDev ? url.startsWith(process.env.ELECTRON_RENDERER_URL!) : url.startsWith('manga://app/')
    if (!allowed) event.preventDefault()
  })

  const loading = isDev
    ? win.loadURL(process.env.ELECTRON_RENDERER_URL!)
    : win.loadURL('manga://app/index.html')
  void loading.catch(showLoadFailure)
}

interface PendingPdfPage {
  resolve: (result: UpscalePdfPageResult) => void
  reject: (error: Error) => void
  timer: NodeJS.Timeout
}

const pendingPdfPages = new Map<string, PendingPdfPage>()

function rejectPendingPdfPages(reason: string): void {
  for (const [id, pending] of pendingPdfPages) {
    clearTimeout(pending.timer)
    pending.reject(new Error(reason))
    pendingPdfPages.delete(id)
  }
}

/** Ask the renderer to draw one PDF page at native size and return it as PNG. */
function requestRendererPdfPage(request: UpscalePdfPageRequest): Promise<UpscalePdfPageResult> {
  const win = mainWindow
  if (!win || win.isDestroyed() || !rendererReady) {
    return Promise.reject(new Error('The app window is not ready to render PDF pages.'))
  }
  return new Promise((resolvePromise, rejectPromise) => {
    const timer = setTimeout(() => {
      pendingPdfPages.delete(request.requestId)
      rejectPromise(new Error('The page took too long to render.'))
    }, 180_000)
    timer.unref()
    pendingPdfPages.set(request.requestId, { resolve: resolvePromise, reject: rejectPromise, timer })
    win.webContents.send('upscale:pdf-page-request', request)
  })
}

function upscaleSettings(): Promise<UpscaleSettings> {
  return upscaler.detectUpscaler().then((status) => ({
    outputFolder: upscaleOutputRoot(),
    model: upscaleModelChoice(),
    screen: settings.get().upscaleFor ?? null,
    ownScreen: ownScreen(),
    status
  }))
}

/** Let the person choose single files: comics and books alike. */
async function pickFiles(): Promise<string[]> {
  if (process.env.MANGA_SHELF_PICK_FILES) return process.env.MANGA_SHELF_PICK_FILES.split('|')
  const comics = { name: 'Comics', extensions: ['cbz', 'cbr', 'cb7', 'cbt', 'pdf', 'zip', 'rar', '7z', 'tar'] }
  const novels = { name: 'Novels', extensions: ['epub', 'txt'] }
  const all = { name: 'Comics and novels', extensions: [...comics.extensions, ...novels.extensions, TRANSLATION_ENDING.slice(1)] }
  const options: Electron.OpenDialogOptions = {
    title: 'Choose comics or books', properties: ['openFile', 'multiSelections'], filters: [all, comics, novels]
  }
  const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options)
  return result.canceled ? [] : result.filePaths
}

/** Look at chosen or dropped files and folders. What was found may be read from now on. */
async function scanForAdding(paths: string[], editions: EditionFolder[] = []): Promise<ScanResult[]> {
  try {
    const scans = await withTimeout(scanChosen(paths, covers, editions), 60_000, 'These files are taking too long to respond. Check that the drive is connected and try again.')
    for (const scan of scans) if (scan.chapters.length) allowedRoots.add(rootKey(scan.rootPath))
    for (const edition of editions) allowedRoots.add(rootKey(edition.path))
    return scans
  } catch (error) {
    throw new Error(describeError(error))
  }
}

function registerIpc({ updates, openRelease }: UpdateRuntime): void {
  ipcMain.handle('settings:get', () => settings.get())
  ipcMain.handle('settings:set-gpu', (_event, on: unknown) => {
    if (typeof on !== 'boolean') throw new Error('Invalid GPU setting')
    return settings.setGpuAcceleration(on)
  })
  ipcMain.handle('settings:set-enhance', (_event, on: unknown) => {
    if (typeof on !== 'boolean') throw new Error('Invalid enhance setting')
    if (!on) enhance.cancel()
    return settings.setEnhanceWhileReading(on)
  })
  ipcMain.handle('settings:set-auto-lookup', (_event, on: unknown) => {
    if (typeof on !== 'boolean') throw new Error('Invalid online lookup setting')
    return settings.setAutoLookupOnline(on)
  })
  ipcMain.handle('settings:set-anime-stops', (_event, on: unknown) => {
    if (typeof on !== 'boolean') throw new Error('Invalid anime setting')
    return settings.setAnimeStops(on)
  })
  ipcMain.on('app:relaunch', requestRestart)

  ipcMain.handle('updates:get', () => updates.get())
  ipcMain.handle('updates:set-automatic', (_event, on: unknown) => {
    if (typeof on !== 'boolean') throw new Error('Invalid automatic update setting')
    settings.setAutoUpdate(on)
    updates.setAutomatic(on)
  })
  ipcMain.handle('updates:check', () => updates.check(true))
  ipcMain.handle('updates:dismiss', () => updates.dismiss())
  ipcMain.handle('updates:restart', () => {
    if (updates.get().status.kind === 'ready') requestRestart()
  })
  ipcMain.handle('updates:open-release', () => openRelease())

  const FOLDER_FOR = new Map<unknown, string>([['edition', 'Choose an edition folder'], ['backups', 'Choose a folder for your backups'], ['moved', 'Where is your manga now?']])
  ipcMain.handle('dialog:pick-folder', async (_event, purpose: unknown) => {
    const edition = purpose === 'edition'
    if (edition && process.env.MANGA_SHELF_PICK_EDITION) return process.env.MANGA_SHELF_PICK_EDITION
    if (process.env.MANGA_SHELF_PICK) return process.env.MANGA_SHELF_PICK
    try {
      const options: Electron.OpenDialogOptions = {
        title: FOLDER_FOR.get(purpose) ?? 'Choose a manga folder',
        properties: ['openDirectory']
      }
      const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options)
      return result.canceled || !result.filePaths[0] ? null : result.filePaths[0]
    } catch (error) {
      throw new Error(describeError(error))
    }
  })

  ipcMain.handle('library:scan', async (_event, path: unknown, rawEditions: unknown, novel: unknown) => {
    if (typeof path !== 'string' || !path) throw new Error('No folder given')
    const editions = normalizeEditionFolders(rawEditions)
    const began = Date.now()
    try {
      const result = await withTimeout(
        scanFolder(path, editions, novel === true).then((scan) => withCovers(scan, covers)),
        30000,
        'That folder is taking too long to respond. Check that the drive is connected and try again.'
      )
      lookTook.set(rootKey(result.rootPath), Date.now() - began)
      allowedRoots.add(rootKey(result.rootPath))
      for (const edition of editions) allowedRoots.add(rootKey(edition.path))
      return result
    } catch (error) {
      throw new Error(describeError(error))
    }
  })

  ipcMain.handle('dialog:pick-files', pickFiles)
  ipcMain.handle('library:scan-chosen', (_event, paths: unknown, editions: unknown) => {
    if (!Array.isArray(paths) || paths.length > 5000 || !paths.every((path) => typeof path === 'string' && path)) throw new Error('No files were given.')
    return scanForAdding(paths, normalizeEditionFolders(editions))
  })
  ipcMain.handle('library:file-states', (_event, paths: unknown, inHaste: unknown) => {
    if (!Array.isArray(paths) || paths.length > 1_000_000 || !paths.every((path) => typeof path === 'string' && path)) throw new Error('No files were given.')
    return fileStates(paths, inHaste === true ? { patienceMs: 10_000 } : {})
  })

  ipcMain.handle('library:edition-status', async (_event, rawEditions: unknown): Promise<EditionFolderStatus[]> => {
    const editions: EditionFolder[] = normalizeEditionFolders(rawEditions)
    return Promise.all(editions.map(async (edition) => {
      const scan = await withTimeout(
        scanEditionFolder(edition.path),
        15000,
        'That edition folder is taking too long to respond. Check that the drive is connected.'
      ).catch(() => null)
      if (scan?.exists) allowedRoots.add(rootKey(scan.path))
      return {
        path: edition.path,
        exists: scan?.exists === true,
        chapterCount: scan ? editionKeys(scan.entries).filter((key) => key !== null).length : 0
      }
    }))
  })

  ipcMain.handle('pages:list', async (_event, kind: unknown, path: unknown, quietly: unknown) => {
    if ((kind !== 'zip' && kind !== 'images') || typeof path !== 'string' || !path) throw new Error('Bad page request')
    const full = resolve(path)
    if (!isAllowedFile(full)) throw new Error('This chapter is not in your library.')
    return listPages(kind, full, quietly === true)
  })

  ipcMain.handle('settings:pick-auto-import', async () => {
    let folder: string | null = process.env.MANGA_SHELF_PICK_AUTO_IMPORT || null
    if (!folder) {
      const options: Electron.OpenDialogOptions = { title: 'Choose an auto-import folder', properties: ['openDirectory'] }
      const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options)
      folder = result.canceled || !result.filePaths[0] ? null : result.filePaths[0]
    }
    return folder ? setAutoImportFolder(folder) : null
  })
  ipcMain.handle('settings:set-auto-import', (_event, folder: unknown) => {
    if (folder !== null && (typeof folder !== 'string' || !folder)) throw new Error('Bad auto-import folder')
    return setAutoImportFolder(folder)
  })
  ipcMain.handle('auto-import:left-out', () => leftOutOfImport)
  // The renderer has its library loaded: start (or restart after a reload) the folder watches.
  ipcMain.on('auto-import:ready', () => {
    autoImporter.start(settings.get().autoImportFolder ?? null)
    void findDownloadsAgain().catch((error) => console.error('The folder for downloads could not be looked for', error))
      .finally(() => { restartDownloadWatcher(); void findMovedWorks() })
    goRoundFolders()
    clearCoversSoon()
  })
  // The page of a work was opened. Not every drive tells of what happens on it.
  ipcMain.on('library:look-into', (_event, rootPath: unknown) => {
    if (typeof rootPath === 'string' && rootPath) void folderRound.look(rootPath)
  })

  /* Download folders. */
  ipcMain.handle('download:folders', () => {
    if (!downloadWatch) downloadWatch = createDownloadWatcher()
    return downloadWatch.status()
  })
  ipcMain.handle('download:pick-folder', async () => {
    let folder: string | null = process.env.MANGA_SHELF_PICK_DOWNLOAD || null
    if (!folder) {
      const options: Electron.OpenDialogOptions = {
        title: 'Choose a download folder',
        properties: ['openDirectory']
      }
      const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options)
      folder = result.canceled || !result.filePaths[0] ? null : result.filePaths[0]
    }
    if (!folder) return null
    const full = await validatedDownloadFolder(folder)
    const saved = settings.get().downloadFolders ?? []
    if (saved.some((item) => item.path.toLowerCase() === full.toLowerCase())) {
      throw new Error('That folder is already a download folder.')
    }
    const layout = await detectDownloadLayout(full)
    allowedRoots.add(rootKey(full))
    const result = settings.addDownloadFolder({ path: full, layout })
    // The folder for downloads was moved, and this is it: what is downloaded goes there from now on, too.
    if (result.webDownloadFolder && await isMovedDownloads(result.webDownloadFolder, full, true)) return setWebDownloadFolder(full, true)
    restartDownloadWatcher()
    return result
  })
  ipcMain.handle('download:remove-folder', (_event, path: unknown) => {
    if (typeof path !== 'string' || !path) throw new Error('No download folder was chosen.')
    const result = settings.removeDownloadFolder(path)
    restartDownloadWatcher()
    return result
  })
  ipcMain.handle('download:set-mapping', (_event, name: unknown, seriesId: unknown) => {
    if (typeof name !== 'string' || !name.trim() || typeof seriesId !== 'string' || !seriesId) {
      throw new Error('Bad download mapping.')
    }
    return settings.setDownloadMapping(name, seriesId)
  })
  ipcMain.handle('download:clear-mappings', () => settings.clearDownloadMappings())
  ipcMain.handle('download:scan-series', async (_event, raw: unknown) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Bad download folder request.')
    const record = raw as Record<string, unknown>
    if (typeof record.folder !== 'string' || !record.folder || typeof record.name !== 'string' || !record.name) {
      throw new Error('Bad download folder request.')
    }
    const folder = resolve(record.folder)
    const configured = foldersToWatch(settings.get()).some((item) => resolve(item.path).toLowerCase() === folder.toLowerCase())
    if (!configured) throw new Error('That folder is not a download folder.')
    if (!downloadWatch) downloadWatch = createDownloadWatcher()
    return downloadWatch.scanSource({
      folder: record.folder,
      name: record.name.slice(0, 200),
      layout: record.layout === 'flat' ? 'flat' : 'series'
    })
  })

  ipcMain.handle('library:load', async () => {
    try {
      const found = store.loadForWindow()
      // Also a copy from before a site moved: its works are at the address of today when the window sees them.
      const loaded = { ...found, library: withMovedSites(found.library, siteManager.places()) }
      // First what is missing, then what is watched: a share that is gone is not asked again for every work on it.
      const missingSeries = await missingSeriesFor(loaded.library)
      trackRoots(loaded.library)
      sourceService.noteWorks(loaded.library)
      feed?.setLibrary(loaded.library)
      keepAhead?.follow(loaded.library)
      stories.note(loaded.library)
      savedChapters.agree(loaded.library.series.flatMap(({ web, chapters }) => (web ? [{ sourceId: web.sourceId, url: web.url, chapters: chapters.map(({ file, absolutePath }) => ({ file, folder: absolutePath })) }] : [])))
      sourceDownloads.adopt(loaded.library.series.flatMap((series) => (series.web ? [{ url: series.web.url, chapters: series.chapters.map((chapter) => chapter.file) }] : [])))
      return {
        library: loaded.library,
        thumbnails: thumbnails.list(),
        missingCovers: covers.missingOf(loaded.library),
        missingSeries,
        notice: [loaded.notice, settings.takeNotice(), siteManager.takeNotice(), sourceDownloads.takeNotice(), upscaleJobs.takeNotice(), backups?.takeNotice()].filter(Boolean).join(' ') || undefined,
        recovery: loaded.recovery
      }
    } catch (error) {
      throw new Error(describeError(error))
    }
  })

  ipcMain.handle('library:save', async (_event, raw: unknown, allowEmpty: unknown) => {
    try {
      // Validate before normalising: a structurally incomplete payload must
      // never be written over a good library.
      const library = prepareLibraryForSave(raw)
      trackRoots(library)
      sourceService.noteWorks(library)
      feed?.setLibrary(library)
      keepAhead?.follow(library)
      stories.note(library)
      await store.save(library, { allowEmpty: allowEmpty === true })
      // A successful normal save supersedes a payload kept for a failed
      // quit-time Retry, so the next close must not show a stale dialog.
      pendingFinalSave = null
      finalSaveError = null
    } catch (error) {
      throw new Error(describeError(error))
    }
  })

  ipcMain.on('library:save-sync', (event, raw: unknown, allowEmpty: unknown) => {
    if (quitWithoutSaving) {
      // The user already chose "Quit without saving"; do not block again.
      event.returnValue = true
      return
    }
    try {
      const library = prepareLibraryForSave(raw)
      trackRoots(library)
      store.saveSync(library, { allowEmpty: allowEmpty === true })
      pendingFinalSave = null
      finalSaveError = null
      event.returnValue = true
    } catch (error) {
      console.error('saveSync failed', error)
      // Keep this exact snapshot for the Retry button; the window stays open.
      pendingFinalSave = { raw, allowEmpty: allowEmpty === true }
      finalSaveError = error
      event.returnValue = false
    }
  })

  ipcMain.handle('library:start-empty', () => {
    try {
      const folder = store.startEmpty()
      trackRoots(store.load().library)
      return folder
    } catch (error) {
      throw new Error(describeError(error))
    }
  })

  ipcMain.handle('library:use-recovery-backup', () => {
    try {
      store.useRecoveryBackup()
      trackRoots(store.load().library)
    } catch (error) {
      throw new Error(describeError(error))
    }
  })

  ipcMain.handle('library:keep-empty', () => {
    try {
      store.keepEmptyLibrary()
      trackRoots(store.load().library)
    } catch (error) {
      throw new Error(describeError(error))
    }
  })

  ipcMain.handle('library:copies', () => store.listCopies())
  ipcMain.handle('library:go-back', (_event, id: unknown) => {
    if (typeof id !== 'string') throw new Error('No copy was chosen.')
    try {
      trackRoots(store.goBackTo(id))
      // What could not be saved when the window was closed belongs to the library before this one.
      pendingFinalSave = null
      finalSaveError = null
    } catch (error) {
      throw new Error(describeError(error))
    }
  })

  ipcMain.handle('library:open-folder', async () => {
    const error = await shell.openPath(store.directory)
    if (error) throw new Error(error)
  })

  ipcMain.handle('cover:pick-image', async () => {
    if (process.env.MANGA_SHELF_PICK_IMAGE) return process.env.MANGA_SHELF_PICK_IMAGE
    try {
      const options: Electron.OpenDialogOptions = {
        title: 'Choose a cover image',
        properties: ['openFile'],
        filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'jfif', 'png', 'webp', 'gif', 'avif'] }]
      }
      const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options)
      return result.canceled || !result.filePaths[0] ? null : result.filePaths[0]
    } catch (error) {
      throw new Error(describeError(error))
    }
  })
  ipcMain.handle('cover:pick-folder', async () => {
    if (process.env.MANGA_SHELF_PICK_COVERS) return process.env.MANGA_SHELF_PICK_COVERS
    try {
      const options: Electron.OpenDialogOptions = { title: 'Choose a folder of cover images', properties: ['openDirectory'] }
      const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options)
      return result.canceled || !result.filePaths[0] ? null : result.filePaths[0]
    } catch (error) {
      throw new Error(describeError(error))
    }
  })
  ipcMain.handle('cover:import', async (_event, seriesId: unknown, volume: unknown, path: unknown) => {
    if (typeof seriesId !== 'string' || typeof volume !== 'number' || typeof path !== 'string') throw new Error('Bad cover request')
    try {
      return await covers.importImage(seriesId, volume, path)
    } catch (error) {
      throw new Error(describeError(error))
    }
  })
  ipcMain.handle('cover:scan-folder', async (_event, path: unknown) => {
    if (typeof path !== 'string' || !path) throw new Error('No folder given')
    try {
      return await withTimeout(
        covers.scanFolder(path),
        30000,
        'That folder is taking too long to respond. Check that the drive is connected and try again.'
      )
    } catch (error) {
      throw new Error(describeError(error))
    }
  })
  ipcMain.handle('cover:remove', async (_event, name: unknown) => {
    if (typeof name !== 'string') return
    await covers.letGo(name)
    clearCoversSoon()
  })

  registerLookupIpc()
  registerAniListIpc()
  registerSourceIpc()

  ipcMain.handle('thumb:save', (_event, name: unknown, bytes: unknown) => {
    if (typeof name !== 'string' || !(bytes instanceof Uint8Array)) throw new Error('Bad thumbnail')
    return thumbnails.save(name, bytes)
  })

  ipcMain.handle('window:set-fullscreen', (event, on: unknown) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return false
    win.setFullScreen(on === true)
    return win.isFullScreen()
  })

  ipcMain.handle('upscaler:status', () => upscaler.detectUpscaler())
  ipcMain.handle('upscale:cancel', (_event, id: unknown) => (typeof id === 'string' ? upscaleJobs.cancel(id) : false))

  /* Chapter upscaling: queue, settings, PDF page bridge. */
  ipcMain.handle('upscale:jobs:list', () => upscaleJobs.list())
  ipcMain.handle('upscale:jobs:start', (_event, seriesId: unknown, chapterKey: unknown) => {
    if (typeof seriesId !== 'string' || !seriesId || typeof chapterKey !== 'string' || !chapterKey) {
      throw new Error('No chapter was chosen.')
    }
    return upscaleJobs.start(seriesId, chapterKey)
  })
  ipcMain.handle('upscale:jobs:retry', (_event, id: unknown) => {
    if (typeof id !== 'string' || !id) throw new Error('No upscale job was chosen.')
    return upscaleJobs.retry(id)
  })
  ipcMain.handle('upscaler:settings', () => upscaleSettings())
  ipcMain.handle('upscaler:set-model', (_event, model: unknown) => {
    if (model !== 'animevideov3' && model !== 'x4plus-anime') throw new Error('Unknown upscaler model.')
    settings.setUpscaleModel(model)
    return upscaleSettings()
  })
  ipcMain.handle('upscaler:try', async (_event, jpeg: unknown) => {
    if (!(jpeg instanceof Uint8Array) || !jpeg.length || jpeg.length > 4 * 1024 * 1024) throw new Error('Not a page.')
    const folder = await fsp.mkdtemp(join(tmpdir(), 'manga-shelf-try-'))
    try {
      const input = join(folder, 'page.jpg')
      await fsp.writeFile(input, jpeg)
      const { model, scale } = upscaleModelConfig()
      const result = await upscaler.start({ id: `try-${randomUUID()}`, inputs: [input], outputDir: join(folder, 'out'), model, scale, format: 'jpg', interactive: true })
      const made = result.files[0]
      if (!made?.ok || !made.output) throw new Error(made?.error ?? result.error ?? 'The upscaler made no picture.')
      return new Uint8Array(await fsp.readFile(made.output))
    } finally {
      await fsp.rm(folder, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
    }
  })
  ipcMain.handle('upscaler:set-screen', (_event, height: unknown) => {
    if (height !== null && !isScreen(height)) throw new Error('Invalid screen')
    settings.setUpscaleFor(height)
    return upscaleSettings()
  })
  ipcMain.handle('upscaler:pick-output', async () => {
    let folder: string | null = process.env.MANGA_SHELF_PICK_UPSCALE || null
    if (!folder) {
      const options: Electron.OpenDialogOptions = { title: 'Choose an output folder for upscaled pages', properties: ['openDirectory'] }
      const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options)
      folder = result.canceled || !result.filePaths[0] ? null : result.filePaths[0]
    }
    if (!folder) return null
    const full = resolve(folder)
    const library = store.load().library
    for (const series of library.series) {
      if (series.web) continue
      const root = resolve(series.rootPath)
      if (full === root || isPathInside(root, full)) {
        throw new Error('Choose a folder outside your manga folders. Nothing is ever written inside them.')
      }
    }
    const stat = await fsp.stat(full).catch(() => null)
    if (!stat?.isDirectory()) throw new Error('That folder could not be found.')
    settings.setUpscaleOutputFolder(full)
    trackRoots(library)
    return upscaleSettings()
  })
  ipcMain.on('upscale:ready', () => {
    rendererReady = true
    upscaleJobs.setRendererReady(true)
  })
  ipcMain.handle('upscale:pdf-page', (_event, requestId: unknown, pageCount: unknown, png: unknown) => {
    if (typeof requestId !== 'string' || typeof pageCount !== 'number' || !Number.isInteger(pageCount) || pageCount < 1 || pageCount > 5000) {
      return false
    }
    if (!(png instanceof Uint8Array) || png.byteLength === 0 || png.byteLength > 200 * 1024 * 1024) return false
    const pending = pendingPdfPages.get(requestId)
    if (!pending) return false
    pendingPdfPages.delete(requestId)
    clearTimeout(pending.timer)
    pending.resolve({ pageCount, png })
    return true
  })
  ipcMain.on('upscale:pdf-page-error', (_event, requestId: unknown, message: unknown) => {
    if (typeof requestId !== 'string') return
    const pending = pendingPdfPages.get(requestId)
    if (!pending) return
    pendingPdfPages.delete(requestId)
    clearTimeout(pending.timer)
    pending.reject(new Error(typeof message === 'string' && message ? message.slice(0, 300) : 'The page could not be rendered.'))
  })
  ipcMain.on('upscale:reading', (_event, active: unknown) => {
    upscaleJobs.setReading(active === true)
  })

  /* Enhance while reading: per-page upscaling with a size-capped cache. */
  ipcMain.handle('enhance:request', (_event, request: unknown) => {
    if (settings.get().enhanceWhileReading !== true) throw new Error('Enhance is turned off.')
    return enhance.request(request)
  })
  ipcMain.on('enhance:cancel', () => enhance.cancel())
  ipcMain.handle('enhance:cache-stats', async () => {
    await enhanceCache.init().catch((error) => console.error('The enhance cache could not be read', error))
    return enhance.stats()
  })
  ipcMain.handle('enhance:clear-cache', () => enhance.clearCache())
}

/** The saved ComicVine key, decrypted, or null. */
function savedComicVineKey(): string | null {
  const blob = settings.comicVineKeyBlob()
  if (!blob || !safeStorage.isEncryptionAvailable()) return null
  try {
    return safeStorage.decryptString(Buffer.from(blob, 'base64'))
  } catch (error) {
    console.error('The saved ComicVine key could not be decrypted', error)
    return null
  }
}

const comicVineStatus = (): ComicVineStatus => ({
  keySet: settings.hasComicVineKey(),
  secureStorage: safeStorage.isEncryptionAvailable()
})

/** The saved AniList token, decrypted, or null. */
function savedAniListToken(): string | null {
  const blob = settings.anilistTokenBlob()
  if (!blob || !safeStorage.isEncryptionAvailable()) return null
  try {
    return safeStorage.decryptString(Buffer.from(blob, 'base64'))
  } catch (error) {
    console.error('The saved AniList login could not be decrypted', error)
    return null
  }
}

function aniListStatus(): AniListStatus {
  const saved = settings.get()
  const sync = anilist?.getSyncState()
  return {
    clientId: saved.anilistClientId ?? null,
    connected: !!savedAniListToken() && !!saved.anilistUserId,
    userName: saved.anilistUserName ?? null,
    secureStorage: safeStorage.isEncryptionAvailable(),
    pendingSync: sync?.pending ?? 0,
    lastSyncError: sync?.lastError ?? null,
    lastSyncedAt: sync?.lastSyncedAt ?? null
  }
}

/** Validate an AniList query from the renderer. */
function normalizeAniListQuery(raw: unknown): AniListQuery | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const value = raw as Record<string, unknown>
  const title = typeof value.title === 'string' ? value.title.trim().slice(0, 200) : ''
  if (!title) return null
  const query: AniListQuery = { title }
  if (typeof value.folderName === 'string' && value.folderName.trim()) query.folderName = value.folderName.trim().slice(0, 200)
  if (typeof value.seriesId === 'string' && /^[A-Za-z0-9-]{1,80}$/.test(value.seriesId)) query.seriesId = value.seriesId
  if (Array.isArray(value.chapterNumbers) && value.chapterNumbers.length <= 20_000) {
    query.chapterNumbers = value.chapterNumbers.filter((n): n is number => typeof n === 'number' && Number.isFinite(n)).slice(0, 20_000)
  }
  if (typeof value.volumeCount === 'number' && Number.isSafeInteger(value.volumeCount) && value.volumeCount >= 0) {
    query.volumeCount = value.volumeCount
  }
  if (typeof value.hasCustomCovers === 'boolean') query.hasCustomCovers = value.hasCustomCovers
  const now = value.now as { id?: unknown; cover?: unknown } | undefined
  if (now && Number.isSafeInteger(now.id) && Number(now.id) > 0 && typeof now.cover === 'string' && COVER_NAME.test(now.cover)) query.now = { id: Number(now.id), cover: now.cover }
  if (value.force === true) query.force = true
  if (value.keep === false) query.keep = false
  return query
}

/** Validate a progress report from the renderer. */
function normalizeProgressInput(raw: unknown): AniListProgressInput | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const value = raw as Record<string, unknown>
  if (typeof value.seriesId !== 'string' || !/^[A-Za-z0-9-]{1,80}$/.test(value.seriesId)) return null
  if (typeof value.mediaId !== 'number' || !Number.isSafeInteger(value.mediaId) || value.mediaId <= 0) return null
  if (!Array.isArray(value.chapterNumbers) || value.chapterNumbers.length > 20_000) return null
  if (!Array.isArray(value.readKeys) || value.readKeys.length > 20_000) return null
  const chapterNumbers = value.chapterNumbers.filter((n): n is number => typeof n === 'number' && Number.isFinite(n))
  const readKeys = value.readKeys.filter((key): key is string => typeof key === 'string' && key.length <= 40)
  return {
    seriesId: value.seriesId,
    mediaId: value.mediaId,
    chapterNumbers,
    readKeys,
    totalChapters: typeof value.totalChapters === 'number' && Number.isSafeInteger(value.totalChapters) && value.totalChapters > 0
      ? value.totalChapters
      : null,
    ongoing: value.ongoing === true
  }
}

/** AniList: metadata needs no account; the optional token only adds progress sync. */
function registerAniListIpc(): void {
  const guard = <T>(work: () => Promise<LookupResult<T>>) => work().catch((error): LookupResult<T> => {
    console.error('AniList lookup failed', error)
    return lookupFailure(classifyError(error))
  })

  ipcMain.handle('anilist:lookup', (_event, raw) => guard(async () => {
    const query = normalizeAniListQuery(raw)
    if (!query) return { ok: false, error: 'not-found', message: 'No title was given to look up.' }
    return anilist.lookup(query)
  }))

  ipcMain.handle('anilist:choose', (_event, raw, mediaId) => guard(async () => {
    const query = normalizeAniListQuery(raw)
    if (!query || typeof mediaId !== 'number' || !Number.isSafeInteger(mediaId) || mediaId <= 0) {
      return { ok: false, error: 'not-found', message: 'That AniList entry could not be chosen.' }
    }
    return anilist.choose(query, mediaId)
  }))

  ipcMain.handle('anilist:more', (_event, raw) => guard(async () => {
    const ids = Array.isArray(raw) ? raw.filter((id): id is number => Number.isSafeInteger(id) && id > 0).slice(0, 500) : []
    return anilist.more(ids)
  }))

  ipcMain.handle('anilist:status', () => aniListStatus())

  ipcMain.handle('anilist:client-id', (_event, raw) => {
    const clientId = typeof raw === 'string' ? raw.trim() : ''
    if (!/^\d{1,20}$/.test(clientId)) {
      return {
        ok: false,
        error: 'invalid-key-format',
        message: 'The AniList client ID is a number. Copy it from your AniList app page.'
      } satisfies LookupResult<AniListStatus>
    }
    settings.setAniListClientId(clientId)
    return { ok: true, value: aniListStatus() } satisfies LookupResult<AniListStatus>
  })

  ipcMain.handle('anilist:authorize', () => {
    const clientId = settings.get().anilistClientId
    if (!clientId) return { ok: false, error: 'no-client-id', message: 'Add your AniList app client ID first — it only takes a minute.' } satisfies LookupResult<true>
    openAniListPage(anilistAuthorizeUrl(clientId))
    return { ok: true, value: true } satisfies LookupResult<true>
  })

  ipcMain.handle('anilist:connect', (_event, raw) => guard(async () => {
    const token = typeof raw === 'string' ? raw.trim().replace(/^Bearer\s+/i, '') : ''
    if (!/^[A-Za-z0-9._-]{20,8192}$/.test(token)) {
      return { ok: false, error: 'invalid-key-format', message: 'Paste the whole token AniList showed after you approved the app.' }
    }
    if (!safeStorage.isEncryptionAvailable()) return lookupFailure('no-secure-storage')
    const account = await anilistClient.testToken(token)
    settings.setAniListTokenBlob(safeStorage.encryptString(token).toString('base64'))
    settings.setAniListAccount(account.name, account.id)
    anilist.setAccount(account.id)
    return { ok: true, value: aniListStatus() }
  }))

  ipcMain.handle('anilist:disconnect', () => {
    settings.setAniListTokenBlob(null)
    settings.setAniListAccount(null, null)
    anilist.setAccount(null)
    return aniListStatus()
  })

  ipcMain.on('anilist:open-page', (_event, url: unknown) => {
    if (typeof url === 'string') openAniListPage(url)
  })

  ipcMain.handle('anilist:queue-progress', (_event, raw) => {
    const input = normalizeProgressInput(raw)
    if (input) anilist.queueProgress(input)
  })

  ipcMain.handle('anilist:cancel-progress', (_event, raw) => {
    if (typeof raw === 'string' && /^[A-Za-z0-9-]{1,80}$/.test(raw)) anilist.cancelProgress(raw)
  })
}

/** Online lookup: every handler answers with a result, never an exception. */
function registerLookupIpc(): void {
  const guard = <T>(work: () => Promise<LookupResult<T>>) => work().catch((error): LookupResult<T> => {
    console.error('Online lookup failed', error)
    return lookupFailure('server')
  })

  ipcMain.handle('lookup:key-status', () => comicVineStatus())
  ipcMain.handle('lookup:key-save', (_event, key: unknown) => guard(async () => {
    const trimmed = typeof key === 'string' ? key.trim() : ''
    if (!plausibleComicVineKey(trimmed)) return lookupFailure('invalid-key-format')
    if (!safeStorage.isEncryptionAvailable()) return lookupFailure('no-secure-storage')
    settings.setComicVineKeyBlob(safeStorage.encryptString(trimmed).toString('base64'))
    return { ok: true, value: comicVineStatus() }
  }))
  ipcMain.handle('lookup:key-remove', () => {
    settings.setComicVineKeyBlob(null)
    return comicVineStatus()
  })
  ipcMain.handle('lookup:key-test', (_event, key: unknown) => guard(async () => {
    const value = typeof key === 'string' && key.trim() ? key.trim() : savedComicVineKey()
    if (!value) return lookupFailure('no-key')
    if (!plausibleComicVineKey(value)) return lookupFailure('invalid-key-format')
    return lookup.testKey(value)
  }))
  ipcMain.on('lookup:open-signup', () => { void shell.openExternal('https://comicvine.gamespot.com/api/') })

  ipcMain.handle('lookup:search', async (_event, title: unknown): Promise<OnlineSearch> => {
    const text = typeof title === 'string' ? title.trim().slice(0, 120) : ''
    if (!text) return { hasKey: false, candidates: null, split: lookupFailure('not-found'), anilist: lookupFailure('not-found') }
    const key = savedComicVineKey()
    const name = known?.title ?? text
    const [candidates, split, anilistResult] = await Promise.all([
      key ? guard(() => lookup.searchComicVine(key, name)) : Promise.resolve(null),
      guard(() => lookup.findVolumeSplit(name)),
      guard(() => anilist.lookup({ title: text }))
    ])
    return { hasKey: !!key, candidates, split, anilist: anilistResult, ...(known ? { name } : {}) }
  })
  ipcMain.handle('lookup:volumes', (_event, volumeId: unknown) => guard(async (): Promise<LookupResult<number[]>> => {
    const key = savedComicVineKey()
    if (!key) return lookupFailure('no-key')
    const result = await lookup.issueCovers(key, Number(volumeId))
    return result.ok ? { ok: true, value: result.value.map((issue) => issue.volume) } : result
  }))
  ipcMain.handle('lookup:download', (event, jobId: unknown, volumeId: unknown, prefix: unknown, volumes: unknown) => guard(async () => {
    if (typeof jobId !== 'string' || !/^[A-Za-z0-9-]{1,64}$/.test(jobId) || typeof prefix !== 'string'
      || !Array.isArray(volumes) || volumes.length > 2000 || !volumes.every((v) => Number.isInteger(v))) {
      return lookupFailure('server')
    }
    const controller = new AbortController()
    downloads.get(jobId)?.abort()
    downloads.set(jobId, controller)
    try {
      const result = await lookup.downloadCovers(Number(volumeId), prefix, volumes as number[], (done, total) => {
        if (!event.sender.isDestroyed()) event.sender.send('lookup:progress', { jobId, done, total })
      }, controller.signal)
      if (!result.ok) clearCoversSoon()
      return result
    } finally {
      if (downloads.get(jobId) === controller) downloads.delete(jobId)
    }
  }))
  ipcMain.on('lookup:cancel', (_event, jobId: unknown) => {
    if (typeof jobId === 'string') downloads.get(jobId)?.abort()
  })
}

/** Validate a "fill missing covers" request from the renderer. */
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const value = raw as Record<string, unknown>
  const seriesId = typeof value.seriesId === 'string' ? value.seriesId : ''
  if (!/^[A-Za-z0-9-]{1,80}$/.test(seriesId)) return null
  const title = typeof value.title === 'string' ? value.title.trim().slice(0, 200) : ''
  if (!title) return null
  const volumes = Array.isArray(value.volumes)
    ? [...new Set(value.volumes.filter((volume): volume is number =>
        Number.isInteger(volume) && (volume as number) >= 1 && (volume as number) <= 9999))].slice(0, 500)
    : []
  if (!volumes.length) return null
  const aliases = Array.isArray(value.aliases)
    ? value.aliases.filter((alias): alias is string => typeof alias === 'string' && !!alias.trim())
      .slice(0, 10).map((alias) => alias.trim().slice(0, 200))
    : undefined
  const anilistId = Number(value.anilistId)
  return {
    seriesId,
    title,
    ...(typeof value.folderName === 'string' && value.folderName.trim()
      ? { folderName: value.folderName.trim().slice(0, 200) }
      : {}),
    ...(aliases?.length ? { aliases } : {}),
    ...(Number.isSafeInteger(anilistId) && anilistId > 0 ? { anilistId } : {}),
    volumes
  }
}

/** Validate a "find volume split" request from the renderer. */
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const value = raw as Record<string, unknown>
  const title = typeof value.title === 'string' ? value.title.trim().slice(0, 200) : ''
  if (!title) return null
  const chapterNumbers = Array.isArray(value.chapterNumbers)
    ? [...new Set(value.chapterNumbers.filter((number): number is number =>
        typeof number === 'number' && Number.isFinite(number) && number >= 0 && number <= 99999))].slice(0, 5000)
    : []
  if (!chapterNumbers.length) return null
  const aliases = Array.isArray(value.aliases)
    ? value.aliases.filter((alias): alias is string => typeof alias === 'string' && !!alias.trim())
      .slice(0, 10).map((alias) => alias.trim().slice(0, 200))
    : undefined
  const anilistId = Number(value.anilistId)
  return {
    title,
    ...(typeof value.folderName === 'string' && value.folderName.trim()
      ? { folderName: value.folderName.trim().slice(0, 200) }
      : {}),
    ...(aliases?.length ? { aliases } : {}),
    ...(Number.isSafeInteger(anilistId) && anilistId > 0 ? { anilistId } : {}),
    ...(value.numbered === true ? { numbered: true } : {}),
    chapterNumbers
  }
}

    if (!input) {
      return { ok: false, error: 'server', message: 'That cover request was not valid.' } satisfies LookupResult<never>
    }
    try {
    } catch (error) {
      return lookupFailure(classifyError(error))
    }
  })
    const files = (raw as { files?: unknown } | null)?.files
    if (!input || !files || typeof files !== 'object') return lookupFailure('server')
      ...input,
      files: Object.fromEntries(Object.entries(files).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
    }).catch((error) => lookupFailure(classifyError(error)))
  })
    if (!input) {
      return { ok: false, error: 'server', message: 'That volume split request was not valid.' } satisfies LookupResult<never>
    }
    try {
    } catch (error) {
      return lookupFailure(classifyError(error))
    }
  })
}

/**
 * Web sources: browse a site's catalog, search it, open one work (details plus
 * chapters), list a chapter's page images, and fetch one image as a data URL.
 * Every handler goes through the source service, which already returns a
 * LookupResult; the guard only catches unexpected throws.
 */
function registerSourceIpc(): void {
  const guard = <T>(work: () => Promise<LookupResult<T>>) => work().catch((error): LookupResult<T> => {
    console.error('Source request failed', error)
    return lookupFailure(classifyError(error))
  })

  ipcMain.handle('sources:list', () => sourceService.list())
  registerSiteIpc(ipcMain, () => siteManager, () => mainWindow?.webContents.send('sites:changed'), () => siteList.list)

  /** On a site with comics and novels: its novels alone. */
  const kindAsked = (only: unknown): 'novel' | undefined => (only === 'novel' ? only : undefined)
  ipcMain.handle('sources:browse', (_event, raw: unknown, page: unknown, only: unknown) =>
    guard(async () => sourceService.browse(typeof raw === 'string' ? raw : '', typeof page === 'number' ? page : 1, kindAsked(only)))
  )

  ipcMain.handle('sources:search', (_event, raw: unknown, query: unknown, only: unknown, page: unknown) =>
    guard(async () => {
      const text = typeof query === 'string' ? query.trim() : ''
      if (!text) return { ok: false, error: 'not-found', message: 'Type something to search for.' } satisfies LookupResult<never>
      return sourceService.search(typeof raw === 'string' ? raw : '', text, kindAsked(only), typeof page === 'number' ? page : 1)
    })
  )

  ipcMain.handle('sources:manga', (_event, raw: unknown, url: unknown) =>
    guard(async () => {
      const target = typeof url === 'string' ? url.trim() : ''
      if (!target) return { ok: false, error: 'not-found', message: 'No work was given to open.' } satisfies LookupResult<never>
      const work = await sourceService.details(typeof raw === 'string' ? raw : '', target)
      if (work.ok) sourceDownloads.adopt([{ url: work.value.url, chapters: work.value.chapters.map((chapter) => chapter.url) }])
      return work
    })
  )

  ipcMain.handle('sources:chapter-pages', (_event, raw: unknown, url: unknown) =>
    guard(async () => {
      const target = typeof url === 'string' ? url.trim() : ''
      if (!target) return { ok: false, error: 'not-found', message: 'No chapter was given to open.' } satisfies LookupResult<never>
      return sourceService.chapterPages(typeof raw === 'string' ? raw : '', target, { atOnce: true })
    })
  )

  ipcMain.handle('sources:image', (_event, url: unknown) =>
    guard(async () => {
      const target = typeof url === 'string' ? url.trim() : ''
      if (!target) return { ok: false, error: 'not-found', message: 'No image was given to load.' } satisfies LookupResult<never>
      return sourceService.imageData(target)
    })
  )

  registerDownloadIpc(ipcMain, { downloads: () => sourceDownloads, saved: () => savedChapters, newest: (id) => guard(() => sourceService.newest(id)) })

  ipcMain.handle('settings:pick-web-download-folder', async () => {
    let folder: string | null = process.env.MANGA_SHELF_PICK_WEB_DOWNLOAD || null
    if (!folder) {
      const now = settings.get().webDownloadFolder
      const options: Electron.OpenDialogOptions = {
        title: 'Choose where downloaded chapters are saved', properties: ['openDirectory'],
        ...(now && await isThere(now, 1000) ? { defaultPath: now } : {})
      }
      const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options)
      folder = result.canceled || !result.filePaths[0] ? null : result.filePaths[0]
    }
    return folder ? setWebDownloadFolder(folder) : settings.get()
  })
}

/** Files from the Explorer: they are read without being in the library. */
const opened = openedFiles(app, userDataPath, () => mainWindow)
const hasInstanceLock = app.requestSingleInstanceLock(opened.given)

if (!hasInstanceLock) {
  // A second shortcut click belongs to the window that is already open. The lock also fails when nothing can be written at all.
  const problem = dataFolderProblem(userDataPath)
  if (problem) dialog.showErrorBox('Manga Shelf cannot open', problem)
  app.quit()
} else {
  app.on('second-instance', (_event, _argv, _folder, given) => {
    focusMainWindow()
    opened.give(given)
  })

  void app.whenReady().then(async () => {
    try {
      Menu.setApplicationMenu(null)
      app.setAppUserModelId('app.mangashelf.reader')
      const userData = app.getPath('userData')
      // Bounded retention: keep the newest five quarantine copies and delete
      // temp files older than a day. Only after the single-instance lock, and
      // only inside userData itself.
      try {
        const cleaned = cleanupStorage(userData, {
          // Validate survivors with the same schema checks the stores use, so
          // an unreadable quarantine file is not preferred over a good one.
          isValidSurvivor: (baseName, text) => {
            try {
              if (baseName === 'library.json') {
                parseStoredLibrary(text)
                return true
              }
              if (baseName === 'settings.json') return isValidSettingsText(text)
              JSON.parse(text)
              return true
            } catch {
              return false
            }
          }
        })
        if (cleaned.removedQuarantine.length || cleaned.removedTemps.length) {
          console.log(`Removed ${cleaned.removedQuarantine.length} old quarantine and ${cleaned.removedTemps.length} stale temp file(s)`)
        }
      } catch (error) {
        console.error('Could not clean up old storage files', error)
      }
      registerLightMode(app, ipcMain, { get: () => settings.get().lightMode ?? 'auto', smooth: () => settings.get().gpuAcceleration, set: (choice) => { settings.setLightMode(choice === 'auto' ? undefined : choice) } })
      look.register(ipcMain)
      store = new LibraryStore(userData, { appVersion: app.getVersion() })
      thumbnails = new ThumbnailStore(join(userData, 'thumbnails'))
      covers = new CoverStore(join(userData, 'covers'))
      // Test hook: answer online lookups from recorded files instead of the network.
      const fixtures = process.env.MANGA_SHELF_LOOKUP_FIXTURES
      lookup = new OnlineLookup(fixtures
        ? {
            fetch: fixtureFetcher(fixtures, { fail: process.env.MANGA_SHELF_LOOKUP_FAIL, delayMs: Number(process.env.MANGA_SHELF_LOOKUP_DELAY_MS) || 0 }),
            apiDelayMs: 0,
            imageDelayMs: 0
          }
        : { fetch: (url, init) => askWithoutCookies(url, init) }, covers)
      // AniList: public metadata plus an optional progress sync. MANGA_SHELF_ANILIST_API
      // points the client at a local fake GraphQL server in the end-to-end test;
      // MANGA_SHELF_ANILIST_OFF keeps the existing offline suites off the network.
      const aniListOffline = process.env.MANGA_SHELF_ANILIST_OFF === '1'
      anilistClient = new AniListClient({
        fetch: aniListOffline
          ? async () => { throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } }) }
          : (url, init) => askWithoutCookies(url, init),
        endpoint: process.env.MANGA_SHELF_ANILIST_API || ANILIST_GRAPHQL,
        minIntervalMs: envNumber('MANGA_SHELF_ANILIST_MIN_INTERVAL_MS', ANILIST_MIN_INTERVAL_MS),
        backoffMs: envNumber('MANGA_SHELF_ANILIST_BACKOFF_MS', 3000),
        timeoutMs: envNumber('MANGA_SHELF_ANILIST_TIMEOUT_MS', 15_000)
      })
      anilist = new AniListService({
        directory: userData,
        client: anilistClient,
        covers,
        getToken: savedAniListToken,
        getAccountId: () => settings.get().anilistUserId ?? null,
        debounceMs: envNumber('MANGA_SHELF_ANILIST_DEBOUNCE_MS', 1500),
        retryBaseMs: envNumber('MANGA_SHELF_ANILIST_RETRY_MS', 30_000),
        onSync: (state) => {
          for (const win of BrowserWindow.getAllWindows()) {
            if (!win.isDestroyed()) win.webContents.send('anilist:sync', state)
          }
        },
        onError: (error) => console.error('AniList request failed', error)
      })
      anilist.setAccount(settings.get().anilistUserId ?? null)
      // A queue left from the last run (offline or quit) is retried in the background.
      void anilist.flush()
      // keeps every other suite (and an offline launch) off the network.
        directory: userData,
        covers,
        prepareCover,
            ? async () => { throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } }) }
            : (url, init) => askWithoutCookies(url, init),
        }),
      })
      // The calendar: reads nothing and asks for nothing until the window wants to know something.
      const tellWindow = (channel: string, news: unknown): void => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, news) }
      const asker = new PoliteAsker({ fetch: calendarFetch({ fake: app.isPackaged ? undefined : process.env.MANGA_SHELF_CALENDAR_API, env: process.env, real: siteNetwork.fetch, local: net.fetch }), gapMs: (host) => envNumber('MANGA_SHELF_CALENDAR_GAP_MS', host === UPDATES_HOST ? 1100 : 2000) })
      const mayLookUp = (): boolean => settings.get().autoLookupOnline !== false
      const calendarStore = new CalendarStore(userData)
      calendar = new CalendarService({
        store: calendarStore,
        aniList: anilistClient,
        asker,
        allowed: mayLookUp,
        tell: (snapshot) => tellWindow('calendar:changed', snapshot)
      })
      const reminders = new ReminderStore(userData)
      registerCalendar(ipcMain, {
        service: calendar, reminders, send: tellWindow, Notification, focus: focusMainWindow,
        openPage: (url) => { if (externalLinksEnabled) void shell.openExternal(url).catch((error) => console.error('The page could not be opened', error)) }
      })
      registerAnimeStops(ipcMain, new AnimeStops({
        store: new AnimeStore(userData), calendar: calendarStore, asker, aniList: anilistClient, lookup: (query) => anilist.lookup(query), table: knownWorks,
        isOn: () => settings.get().animeStops !== false, allowed: mayLookUp
      }))
      // MANGA_SHELF_SOURCES_OFF keeps offline suites and an offline launch off the network.
      const siteOptions = {
        fetch: siteNetwork.fetch,
        minIntervalMs: envNumber('MANGA_SHELF_SOURCES_MIN_INTERVAL_MS', 350),
        backoffMs: envNumber('MANGA_SHELF_SOURCES_BACKOFF_MS', 1500),
        timeoutMs: envNumber('MANGA_SHELF_SOURCES_TIMEOUT_MS', 20_000)
      }
      savedChapters = new SavedChapters(userData)
      const earlier = (url: string): string[] => siteManager.earlier(url)
      siteTexts = new SiteTexts(join(userData, 'novel-texts'), { earlier })
      const inFront = (): boolean => !!mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && !mainWindow.isMinimized() && mainWindow.isFocused()
      numbers = new ChapterNumbers({
        store: new NumberStore(userData), rules: new NumberRules(siteNetwork.fetch),
        eligible: (site, url) => sourceService.eligible(site, url),
        mayAsk: (site, url) => inFront() && net.isOnline() && !sourceDownloads.busyForNumbers(site) && !keepAhead?.restsFor(site) &&
          !feed?.restsFor(site) && sourceService.mayAsk(site, url),
        ask: (site, url, signal) => sourceService.chapterNumber(site, url, signal),
        tell: (url, number) => mainWindow?.webContents.send('feed:number', url, number)
      })
      ipcMain.on('feed:visible', (event, urls: unknown) => {
        if (event.sender === mainWindow?.webContents && Array.isArray(urls)) numbers?.show(urls.slice(0, 200).filter((url) => typeof url === 'string'))
      })
      sourceService = new SourceService({ numbers, connectors: createSourceConnectors({ ...siteOptions, lists: siteTexts }), saved: savedChapters, texts: siteTexts, mostRead: new MostReadFile(join(userData, 'most-read.json')), fetchArt: siteNetwork.fetch })
      const tell = (channel: string) => (news: unknown): void => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, news) }
      const sitePictures = registerWebPictures(ipcMain, {
        userData, service: sourceService, backoffMs: siteOptions.backoffMs,
        tellSize: tell('sources:picture-size'), tellPages: tell('sources:pages-changed'), cleared: () => keepAhead?.forget(), earlier
      })
      // The next chapters of what is being read. MANGA_SHELF_METERED stands in for Windows in development builds.
      keepAhead = registerKeepAhead(ipcMain, {
        ...sitePictures, service: sourceService, saved: savedChapters, texts: siteTexts,
        settings: () => settings.get(), choose: (count) => settings.setKeepAhead(count), online: () => net.isOnline(), tell: tell('keep-ahead:changed'),
        metered: () => (app.isPackaged || !process.env.MANGA_SHELF_METERED ? undefined : process.env.MANGA_SHELF_METERED === '1')
      }, {
        directory: userData, quietMs: envNumber('MANGA_SHELF_AHEAD_QUIET_MS', 5000), firstMs: envNumber('MANGA_SHELF_AHEAD_FIRST_MS', 20_000),
        gapMs: Math.min(250, siteOptions.minIntervalMs), restMs: Math.max(250, siteOptions.backoffMs * 10)
      })
      const isPublicHost = fakeSite ? async () => true : (host: string) => siteNetwork.guard.allows(`https://${host}`)
      // The list that says where the sites are. Suites give it an address of theirs.
      siteList = new SiteListKeeper({
        file: join(userData, 'site-list.json'), fetch: siteNetwork.fetch, isPublicHost,
        address: (app.isPackaged ? undefined : process.env.MANGA_SHELF_SITE_LIST) ?? SITE_LIST_ADDRESS
      })
      siteList.onChange = () => tell('sites:list')(null)
      sourceService.onAnswer = (trouble) => void siteList.look(trouble)
      /** What the main process keeps of a site goes along when it moves; the window does the same with the library. */
      const goAlong = ({ id, baseUrl, former }: Omit<SiteMove, 'former'> & { former?: string[] }): void => {
        savedChapters.move(id, baseUrl, former)
        sourceDownloads.move(id, baseUrl, former)
        const changed = reminders.move(siteManager.places())
        if (changed) tellWindow('calendar:reminders-changed', changed)
      }
      siteManager = new SiteManager({
        file: join(userData, 'sites.json'),
        service: sourceService,
        connector: { ...siteOptions, maxRetries: 1, ...(process.env.MANGA_SHELF_SOURCES_OFF === '1' ? {} : { render: pageBrowser.render }) },
        builtIn: (id, at) => createSourceConnector(id, { ...siteOptions, lists: siteTexts, ...at }),
        list: siteList.list,
        isPublicHost,
        moved: goAlong,
      })
      // The page of all sites: asks nothing until the window wants to show it.
      feed = new FeedService({
        sites: sourceService, store: new FeedStore(userData), table: knownWorks, aniList: anilistClient, asker, allowed: mayLookUp, tell: () => tellWindow('feed:changed', null),
        noteCovers: (works) => {
          numbers?.list(works, false)
          sourceService.noteWorks({ followed: works.map((work) => ({ ...work, followedAt: 0 })), series: [] })
        }
      })
      registerFeed(ipcMain, () => feed!)
      // Chapter downloads from web sources: whole chapters in the chosen download folder,
      // which belong to the work they came from.
      // A night of downloads, or of enlarging, needs a PC that does not fall asleep.
      const awake = new StayAwake(powerSaveBlocker, () => powerMonitor.onBatteryPower)
      const isBringing = bringsSomething()
      powerMonitor.on('on-ac', () => awake.powerChanged())
      powerMonitor.on('on-battery', () => awake.powerChanged())
      sourceDownloads = new SourceDownloadManager({
        directory: userData,
        getRoot: () => settings.get().webDownloadFolder ?? null,
        saved: savedChapters,
        discard: (folder) => shell.trashItem(folder),
        // Suites that shorten the pauses between requests shorten this one too.
        restMs: Math.max(250, siteOptions.backoffMs * 10),
        // A novel's chapter is text: the app keeps it itself.
        saveText: (sourceId, chapterUrl, novel) => (novel || sourceService.isNovelSite(sourceId)
          ? sourceService.novelChapter(sourceId, chapterUrl, { pin: true })
          : null),
        chapterPages: async (sourceId, chapterUrl) => {
          const result = await sourceService.chapterPages(sourceId, chapterUrl, { fresh: true })
          return result.ok ? { ok: true, images: result.value.images, text: result.value.text } : result
        },
        fetchImage: (url, options) => sourceService.fetchImageBytes(url, RANK.download, options),
        onJobs: (jobs) => {
          awake.want('downloads', isBringing(jobs))
          for (const win of BrowserWindow.getAllWindows()) {
            if (!win.isDestroyed()) win.webContents.send('source:download-event', jobs)
          }
        }
      })
      savedChapters.today = siteManager.today
      // A site can have moved while the app was closed, or with a new version of it.
      for (const place of siteManager.places()) if (place.former.length) goAlong(place)
      const upscalerLocation = resolveUpscalerLocation({
        isPackaged: app.isPackaged,
        appPath: app.getAppPath(),
        resourcesPath: process.resourcesPath
      })
      defaultUpscaleRoot = defaultOutputRoot({ pictures: app.getPath('pictures'), home: app.getPath('home'), env: process.env })
      // Upscaled editions are opened through manga://, so allow their folder even
      // before the renderer loads the library and registers its own roots.
      allowedRoots.add(rootKey(upscaleOutputRoot()))
      // Test hook (development builds only): a script stands in for the GPU tool.
      const fakeUpscaler = app.isPackaged ? undefined : process.env.MANGA_SHELF_FAKE_UPSCALER || undefined
      upscaler = new UpscalerEngine({
        executable: fakeUpscaler ? process.execPath : upscalerLocation.executable,
        modelsDir: (fakeUpscaler && process.env.MANGA_SHELF_FAKE_UPSCALER_MODELS) || upscalerLocation.modelsDir,
        ...(fakeUpscaler ? { executableArgs: [fakeUpscaler], env: { ELECTRON_RUN_AS_NODE: '1' } } : {}),
        tempDir: join(app.getPath('temp'), 'manga-shelf-upscale'),
        onProgress: (progress) => {
          // Reader enhance runs report through enhance:event, not the chapter jobs panel.
          if (progress.id.startsWith('enhance-')) return
          upscaleJobs?.handleProgress(progress)
          for (const win of BrowserWindow.getAllWindows()) {
            if (!win.isDestroyed()) win.webContents.send('upscale:progress', progress)
          }
        }
      })
      upscaleJobs = new UpscaleJobManager({
        directory: userData,
        readLibrary: () => store.load().library,
        defaultOutputRoot: defaultUpscaleRoot,
        getOutputRoot: upscaleOutputRoot,
        getModel: upscaleModelConfig,
        engine: upscaler,
        requestPdfPage: requestRendererPdfPage,
        trash: (path) => shell.trashItem(path),
        onJobs: (jobs) => {
          awake.want('upscaling', jobs.some((job) => job.status === 'running' || job.status === 'queued'))
          for (const win of BrowserWindow.getAllWindows()) {
            if (!win.isDestroyed()) win.webContents.send('upscale:jobs', jobs)
          }
          noteUpscaled(jobs)
        },
        delayMs: Number(process.env.MANGA_SHELF_UPSCALE_DELAY_MS) || 0
      })
      setUnpackFolder(join(userData, 'unpacked'))
      // Resume unfinished chapters; PDF jobs wait for the renderer's upscale:ready.
      upscaleJobs.startProcessing()
      // Resume queued web-source chapter downloads.
      sourceDownloads.startProcessing()
      enhanceCache = new EnhanceCache({ directory: join(userData, 'enhance-cache') })
      void enhanceCache.init().catch((error) => console.error('The enhance cache could not be prepared', error))
      enhance = new EnhanceManager({
        cache: enhanceCache,
        engine: upscaler,
        isAllowedFile,
        requestPdfPage: requestRendererPdfPage,
        // Web sources: the reader enhances the pages of a web chapter by its URL.
        webChapterPages: (chapterUrl) => sourceService.findChapterPages(chapterUrl),
        webImageBytes: (imageUrl) => sourceService.fetchImageBytes(imageUrl),
        onEvent: (event) => {
          for (const win of BrowserWindow.getAllWindows()) {
            if (!win.isDestroyed()) win.webContents.send('enhance:event', event)
          }
        }
      })
      const openBook = new OpenBookStore(join(userData, 'open-book'))
      ipcMain.handle('open-book:load', (_event, seriesId: unknown) => openBook.load(seriesId))
      ipcMain.handle('open-book:save', (_event, seriesId: unknown, pages: unknown) => openBook.save(seriesId, pages))
      registerTextMenu(ipcMain)
      registerPagePictures(ipcMain, { covers: () => covers, window: () => mainWindow })
      const fakeAi = { claude: process.env.MANGA_SHELF_FAKE_CLAUDE, chatgpt: process.env.MANGA_SHELF_FAKE_CODEX }
      // Novels: each part is filled in by its own module (novel/files.ts, SourceService, novel/translate.ts).
      registerNovelIpc(ipcMain, () => ({
        readFile: async (path, id) => {
          const book = resolve(path)
          if (!isAllowedFile(book)) return { ok: false, error: 'not-found', message: 'This book is not in your library.' }
          try {
            const text = await readBookChapter(book, id)
            return text ? { ok: true, value: text } : { ok: false, error: 'not-found', message: 'This chapter is no longer in the book. Rescan the series to find its chapters again.' }
          } catch (error) {
            return { ok: false, error: 'not-found', message: friendlyError(error).message }
          }
        },
        readSite: (sourceId, url) => sourceService.novelChapter(sourceId, url),
        translate: (request, onArrival) => translation.novels.translate(request, onArrival),
        cancel: () => translation.novels.cancel(),
        loadTranslation: (key) => translation.novels.load(key),
        saveTranslation: (key, value) => translation.novels.save(key, value),
        forgetTranslation: (key, work) => translation.novels.forget(key, work),
        carryTranslations: (moved) => translation.novels.carry(moved),
        names: (work) => translation.novels.namesOf(work),
        setName: (work, name, arabic) => translation.novels.setName(work, name, arabic),
        carryNames: (from, to) => translation.novels.carryNames(from, to),
        openSpeechSettings: () => { if (externalLinksEnabled) void shell.openExternal('ms-settings:speech').catch((error) => console.error('The speech settings could not be opened', error)) }
      }))
      const translation = registerTranslation({
        userData,
        isAllowedFile,
        titlesOf: (work) => stories.titlesOf(work),
        prefs: {
          get: () => settings.get().translate ?? DEFAULT_TRANSLATE_PREFS,
          set: (prefs) => { settings.setTranslatePrefs(prefs) }
        },
        choice: { get: () => settings.get().translator ?? null, set: (id) => { settings.setTranslator(id) } },
        earlier: siteManager.earlier,
        pagesHere: async (sourceId, chapterUrl) => await savedChapters.pages(chapterUrl) ?? sourceService.pagesHere(sourceId, chapterUrl),
        fakes: !app.isPackaged && (fakeAi.claude || fakeAi.chatgpt) ? fakeAi : undefined,
        early: !app.isPackaged && process.env.MANGA_SHELF_EARLY_PAGES === '1'
      })
      stopTranslation = translation.stop
      registerMovedSaved(ipcMain, () => ({ saved: savedChapters, texts: siteTexts, pages: translation.pages, novels: translation.novels }))
      backups = registerBackup(ipcMain, {
        stores: { userData, version: app.getVersion(), library: store, settings, covers, sites: siteManager, reminders, names: translation.names, translated: translation.places, saved: savedChapters, home: app.getPath('home'), disk: realDisk },
        window: () => mainWindow, documents: app.getPath('documents'), everyMs: envNumber('MANGA_SHELF_BACKUP_EVERY_MS', 7 * 24 * 60 * 60_000),
        // What a folder brings while the library is replaced would be lost with the one before it. The window starts both again.
        pause: () => {
          autoImporter.stop()
          downloadWatch?.stop()
          return () => { autoImporter.start(settings.get().autoImportFolder ?? null); restartDownloadWatcher() }
        },
        settled: () => { updateRuntime?.updates.setAutomatic(settings.get().autoUpdate); look.changed() }
      })
      // The renderer loads the library (and registers its roots) through library:load,
      // so a temporarily locked library.json shows the retry screen instead of blocking startup.

      installProtocol({
        rendererDir: join(__dirname, '../renderer'),
        thumbnailDir: thumbnails.directory,
        coverDir: covers.directory,
        enhanceDir: enhanceCache.directory,
        contentSecurityPolicy: CSP,
        isAllowedFile,
        // manga://web/ proxies one image from a web source through its connector.
        fetchWebImage: (url, wanted) => sourceService.webImageResponse(url, wanted),
        webImageHosts: () => sourceService.webImageHosts()
      })

      // CSP for pages served over http (the Vite dev server).
      session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
        if (!details.url.startsWith('http')) return callback({})
        callback({ responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [CSP] } })
      })
      session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => callback(permission === 'fullscreen'))

      updateRuntime = createUpdateRuntime({
        userData,
        automatic: settings.get().autoUpdate,
        portable: isPortable(process.env),
        onChange: (snapshot) => {
          if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('updates:status', snapshot)
        }
      })
      registerIpc(updateRuntime)
      opened.register(ipcMain)
      createWindow()
      updateRuntime.updates.start()
    } catch (error) {
      console.error('Manga Shelf failed to start', error)
      dialog.showErrorBox(
        'Manga Shelf could not start',
        `${describeError(error)}\n\nClose Manga Shelf and open it again.`
      )
      app.quit()
    }
  }).catch((error) => {
    console.error('Manga Shelf failed to start', error)
    dialog.showErrorBox('Manga Shelf could not start', describeError(error))
    app.quit()
  })

  app.on('before-quit', () => {
    folderLookout.stop()
    folderRound.stop()
    enhance?.cancel()
    stopTranslation?.()
    anilist?.quit()
    calendar?.quit()
    numbers?.close()
    feed?.quit()
    backups?.quit()
    upscaleJobs?.quit()
    sourceDownloads?.quit()
    keepAhead?.quit()
    upscaler?.cancelAll()
    rejectPendingPdfPages('The app is closing.')
  })
  app.on('window-all-closed', () => app.quit())
  app.on('quit', (_event, exitCode) => {
    updateRuntime?.updates.stop()
    if (exitCode !== 0) return
    if (quitSettingsSaved && !pendingFinalSave && !quitWithoutSaving && updateRuntime?.updates.installOnQuit(restartOnQuit)) return
    if (restartOnQuit) app.relaunch({ args: opened.words })
  })
}

process.on('uncaughtException', (error) => console.error('Uncaught exception in the main process', error))
process.on('unhandledRejection', (error) => console.error('Unhandled rejection in the main process', error))
