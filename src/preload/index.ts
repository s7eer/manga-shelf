import { contextBridge, ipcRenderer, webFrame, webUtils } from 'electron'
import { openedApi } from './opened'
import type {
  AppSettings,
  UpdateSnapshot,
  CoverCandidate,
  EditionFolder,
  EditionFolderStatus,
  EnhanceCacheStats,
  EnhanceEvent,
  EnhanceReply,
  EnhanceRequest,
  Library,
  LibraryCopy,
  LoadResult,
  MangaShelfApi,
  PageList,
  ScanResult,
  UpscaleJobState,
  UpscalePdfPageRequest,
  UpscaleProgress,
  UpscaleSettings,
  UpscalerModelChoice,
  UpscalerStatus
} from '../shared/types'
import type { BackupPlaces, BackupProgress, BackupSummary, SavedBackup, WeeklyBackup, WindowChoices } from '../shared/backup'
import type { DownloadChapter, DownloadFolderStatus, DownloadSeriesEvent, DownloadSource } from '../shared/download-folders'
import type { ComicVineStatus, CoverDownloadProgress, CoverDownloadResult, LookupResult, OnlineSearch } from '../shared/online'
import type { AniListMore, AniListProgressInput, AniListQuery, AniListSearchResult, AniListStatus, AniListSyncState } from '../shared/anilist'
import type { FileState } from '../shared/found-again'
import type { LightMode } from '../shared/light-mode'
import type { LookState } from '../shared/look/choice'
import type { OwnDesign } from '../shared/look/own-design'
import type { TextMenu } from '../shared/text-menu'
import type { OpenBookPages } from '../shared/open-book'
import type { NovelArrival, NovelText, NovelTranslateReply, NovelTranslation } from '../shared/novel'
import type { TranslatePrefs } from '../shared/translate-prefs'
import type { MendsOfChapter } from '../shared/mends'
import type { ChapterTranslation, KnownName, PageArrival, TranslateReply, TranslationSample, TranslatorStatus } from '../shared/translate'
import { siteLists } from './site-lists'
import { translationFiles } from './translation-files'
import type { SiteCheck, SiteInfo, SiteStep, SiteStepState } from '../shared/sites'
import type { AnimeStop } from '../shared/anime-stop'
import type { CalendarSnapshot } from '../shared/calendar/api'
import type { Reminder } from '../shared/calendar/reminders'
import type { CalendarWork } from '../shared/calendar/work'
import type { Feed } from '../shared/feed'
import type { AheadState } from '../shared/keep-ahead'
import type { KnownSize, PictureSize, SavedChapter, SavedMove, SavedWork, SourceInfo, SourceListing, SourceMangaDetails, SourceChapterPages, SourceDownloadJobState } from '../shared/sources'

const api: MangaShelfApi = {
  ...openedApi(ipcRenderer),
  pickFolder: (purpose) => ipcRenderer.invoke('dialog:pick-folder', purpose) as Promise<string | null>,
  scanFolder: (path, editions: EditionFolder[] = [], novel = false) => ipcRenderer.invoke('library:scan', path, editions, novel) as Promise<ScanResult>,
  checkEditionFolders: (editions: EditionFolder[]) =>
    ipcRenderer.invoke('library:edition-status', editions) as Promise<EditionFolderStatus[]>,
  loadLibrary: () => ipcRenderer.invoke('library:load') as Promise<LoadResult>,
  saveLibrary: (library: Library, allowEmpty = false) =>
    ipcRenderer.invoke('library:save', library, allowEmpty) as Promise<void>,
  saveLibrarySync: (library: Library, allowEmpty = false) => {
    return ipcRenderer.sendSync('library:save-sync', library, allowEmpty) === true
  },
  startEmptyLibrary: () => ipcRenderer.invoke('library:start-empty') as Promise<string>,
  useRecoveryBackup: () => ipcRenderer.invoke('library:use-recovery-backup') as Promise<void>,
  keepEmptyLibrary: () => ipcRenderer.invoke('library:keep-empty') as Promise<void>,
  listLibraryCopies: () => ipcRenderer.invoke('library:copies') as Promise<LibraryCopy[]>,
  goBackToLibraryCopy: (id) => ipcRenderer.invoke('library:go-back', id) as Promise<void>,
  openLibraryFolder: () => ipcRenderer.invoke('library:open-folder') as Promise<void>,
  saveBackup: (choices) => ipcRenderer.invoke('backup:save', choices) as Promise<SavedBackup | null>,
  pickBackup: () => ipcRenderer.invoke('backup:pick') as Promise<string | null>,
  openBackup: (path) => ipcRenderer.invoke('backup:open', path) as Promise<BackupSummary>,
  findBackupFolders: (search) => ipcRenderer.invoke('backup:folders', search) as Promise<BackupPlaces>,
  bringBackup: () => ipcRenderer.invoke('backup:bring') as Promise<WindowChoices>,
  closeBackup: () => ipcRenderer.send('backup:close'),
  getWeeklyBackup: () => ipcRenderer.invoke('backup:weekly') as Promise<WeeklyBackup>,
  startWeeklyBackup: (folder, choices) => ipcRenderer.invoke('backup:weekly-start', folder, choices) as Promise<WeeklyBackup>,
  stopWeeklyBackup: () => ipcRenderer.invoke('backup:weekly-stop') as Promise<WeeklyBackup>,
  weeklyBackupDue: (choices) => ipcRenderer.invoke('backup:weekly-due', choices) as Promise<string | null>,
  onBackupProgress: (listener) => {
    const handler = (_event: unknown, progress: BackupProgress) => listener(progress)
    ipcRenderer.on('backup:progress', handler)
    return () => ipcRenderer.removeListener('backup:progress', handler)
  },
  onFinalSaveFailed: (listener) => {
    const handler = (_event: unknown, message: string) => listener(message)
    ipcRenderer.on('library:final-save-failed', handler)
    return () => ipcRenderer.removeListener('library:final-save-failed', handler)
  },
  saveThumbnail: (name, bytes) => ipcRenderer.invoke('thumb:save', name, bytes) as Promise<string>,
  copyText: (text) => ipcRenderer.invoke('text:copy', text) as Promise<void>,
  paste: () => ipcRenderer.send('text:paste'),
  deleteMarked: () => ipcRenderer.send('text:delete'),
  onTextMenu: (listener) => {
    const handler = (_event: unknown, menu: TextMenu) => listener(menu)
    ipcRenderer.on('text:menu', handler)
    return () => ipcRenderer.removeListener('text:menu', handler)
  },
  setFullscreen: (on) => ipcRenderer.invoke('window:set-fullscreen', on) as Promise<boolean>,
  onFullscreenChange: (listener) => {
    const handler = (_event: unknown, on: boolean) => listener(on)
    ipcRenderer.on('window:fullscreen-changed', handler)
    return () => ipcRenderer.removeListener('window:fullscreen-changed', handler)
  },
  onMinimizedChange: (listener) => {
    const handler = (_event: unknown, minimized: boolean) => listener(minimized)
    ipcRenderer.on('window:minimized-changed', handler)
    return () => ipcRenderer.removeListener('window:minimized-changed', handler)
  },
  getSettings: () => ipcRenderer.invoke('settings:get') as Promise<AppSettings>,
  setGpuAcceleration: (on) => ipcRenderer.invoke('settings:set-gpu', on) as Promise<AppSettings>,
  startsLight: () => ipcRenderer.sendSync('light-mode:now') === true,
  getLightMode: () => ipcRenderer.invoke('light-mode:get') as Promise<LightMode>,
  setLightMode: (choice) => ipcRenderer.invoke('light-mode:set', choice) as Promise<LightMode>,
  lookNow: () => ipcRenderer.sendSync('look:now') as LookState,
  pasteLook: () => ipcRenderer.invoke('look:paste') as Promise<OwnDesign | null>,
  setLook: (choice) => ipcRenderer.invoke('look:set', choice) as Promise<LookState>,
  onLookChange: (listener) => {
    const receive = (_event: Electron.IpcRendererEvent, state: LookState) => listener(state)
    ipcRenderer.on('look:changed', receive)
    return () => { ipcRenderer.removeListener('look:changed', receive) }
  },
  setAutoLookupOnline: (on) => ipcRenderer.invoke('settings:set-auto-lookup', on) as Promise<AppSettings>,
  setAnimeStops: (on) => ipcRenderer.invoke('settings:set-anime-stops', on) as Promise<AppSettings>,
  getUpdateStatus: () => ipcRenderer.invoke('updates:get') as Promise<UpdateSnapshot>,
  onUpdateStatus: (listener) => {
    const receive = (_event: Electron.IpcRendererEvent, snapshot: UpdateSnapshot) => listener(snapshot)
    ipcRenderer.on('updates:status', receive)
    return () => { ipcRenderer.removeListener('updates:status', receive) }
  },
  setAutoUpdate: (on) => ipcRenderer.invoke('updates:set-automatic', on),
  checkForUpdate: () => ipcRenderer.invoke('updates:check'),
  dismissUpdate: () => ipcRenderer.invoke('updates:dismiss'),
  restartForUpdate: () => ipcRenderer.invoke('updates:restart'),
  openUpdateRelease: () => ipcRenderer.invoke('updates:open-release'),
  relaunch: () => ipcRenderer.send('app:relaunch'),
  onFolderChanged: (listener) => {
    const handler = (_event: unknown, rootPath: string, changed: string[]) => listener(rootPath, changed)
    ipcRenderer.on('library:folder-changed', handler)
    return () => ipcRenderer.removeListener('library:folder-changed', handler)
  },
  onFoldersGone: (listener) => {
    const handler = (_event: unknown, rootPaths: string[]) => listener(rootPaths)
    ipcRenderer.on('library:folders-gone', handler)
    return () => ipcRenderer.removeListener('library:folders-gone', handler)
  },
  lookIntoFolder: (rootPath) => ipcRenderer.send('library:look-into', rootPath),
  pickCoverImage: () => ipcRenderer.invoke('cover:pick-image') as Promise<string | null>,
  pickCoverFolder: () => ipcRenderer.invoke('cover:pick-folder') as Promise<string | null>,
  importCover: (seriesId, volume, path) => ipcRenderer.invoke('cover:import', seriesId, volume, path) as Promise<string>,
  scanCoverFolder: (path) => ipcRenderer.invoke('cover:scan-folder', path) as Promise<CoverCandidate[]>,
  removeCover: (name) => ipcRenderer.invoke('cover:remove', name) as Promise<void>,
  pathForFile: (file) => webUtils.getPathForFile(file),
  pickFiles: () => ipcRenderer.invoke('dialog:pick-files') as Promise<string[]>,
  scanChosen: (paths, editions) => ipcRenderer.invoke('library:scan-chosen', paths, editions) as Promise<ScanResult[]>,
  fileStates: (paths, inHaste) => ipcRenderer.invoke('library:file-states', paths, inHaste) as Promise<FileState[]>,
  listPages: (kind, path, quietly) => ipcRenderer.invoke('pages:list', kind, path, quietly) as Promise<PageList>,
  pickAutoImportFolder: () => ipcRenderer.invoke('settings:pick-auto-import') as Promise<AppSettings | null>,
  setAutoImportFolder: (path) => ipcRenderer.invoke('settings:set-auto-import', path) as Promise<AppSettings>,
  onAutoImport: (listener) => {
    const handler = (_event: unknown, scan: ScanResult) => listener(scan)
    ipcRenderer.on('library:auto-import', handler)
    return () => ipcRenderer.removeListener('library:auto-import', handler)
  },
  getAutoImportLeftOut: () => ipcRenderer.invoke('auto-import:left-out') as Promise<string[]>,
  onAutoImportLeftOut: (listener) => {
    const handler = (_event: unknown, names: string[]) => listener(names)
    ipcRenderer.on('auto-import:left-out', handler)
    return () => ipcRenderer.removeListener('auto-import:left-out', handler)
  },
  autoImportReady: () => ipcRenderer.send('auto-import:ready'),
  getDownloadFolders: () => ipcRenderer.invoke('download:folders') as Promise<DownloadFolderStatus[]>,
  pickDownloadFolder: () => ipcRenderer.invoke('download:pick-folder') as Promise<AppSettings | null>,
  removeDownloadFolder: (path) => ipcRenderer.invoke('download:remove-folder', path) as Promise<AppSettings>,
  setDownloadMapping: (name, seriesId) =>
    ipcRenderer.invoke('download:set-mapping', name, seriesId) as Promise<AppSettings>,
  clearDownloadMappings: () => ipcRenderer.invoke('download:clear-mappings') as Promise<AppSettings>,
  rescanDownloadSeries: (source: DownloadSource) =>
    ipcRenderer.invoke('download:scan-series', source) as Promise<DownloadChapter[]>,
  onDownloadSeries: (listener) => {
    const handler = (_event: unknown, series: DownloadSeriesEvent) => listener(series)
    ipcRenderer.on('download:series', handler)
    return () => ipcRenderer.removeListener('download:series', handler)
  },
  onDownloadsMoved: (listener) => {
    const handler = (_event: unknown, from: string, to: string, left: string[]) => listener(from, to, left)
    ipcRenderer.on('download:moved', handler)
    return () => { ipcRenderer.removeListener('download:moved', handler) }
  },
  onDownloadFolders: (listener) => {
    const handler = (_event: unknown, statuses: DownloadFolderStatus[]) => listener(statuses)
    ipcRenderer.on('download:folders', handler)
    return () => ipcRenderer.removeListener('download:folders', handler)
  },
  getComicVineStatus: () => ipcRenderer.invoke('lookup:key-status') as Promise<ComicVineStatus>,
  saveComicVineKey: (key) => ipcRenderer.invoke('lookup:key-save', key) as Promise<LookupResult<ComicVineStatus>>,
  removeComicVineKey: () => ipcRenderer.invoke('lookup:key-remove') as Promise<ComicVineStatus>,
  testComicVineKey: (key) => ipcRenderer.invoke('lookup:key-test', key) as Promise<LookupResult<true>>,
  openComicVineSignup: () => ipcRenderer.send('lookup:open-signup'),
  searchOnline: (title) => ipcRenderer.invoke('lookup:search', title) as Promise<OnlineSearch>,
  listOnlineVolumes: (volumeId) => ipcRenderer.invoke('lookup:volumes', volumeId) as Promise<LookupResult<number[]>>,
  downloadCovers: (jobId, volumeId, seriesPrefix, volumes) =>
    ipcRenderer.invoke('lookup:download', jobId, volumeId, seriesPrefix, volumes) as Promise<LookupResult<CoverDownloadResult>>,
  cancelDownload: (jobId) => ipcRenderer.send('lookup:cancel', jobId),
  onDownloadProgress: (listener) => {
    const handler = (_event: unknown, progress: CoverDownloadProgress) => listener(progress)
    ipcRenderer.on('lookup:progress', handler)
    return () => ipcRenderer.removeListener('lookup:progress', handler)
  },
  sharpenCovers: (wish) => ipcRenderer.invoke('volumes:sharpen-covers', wish),
  findMissingCovers: (wish) => ipcRenderer.invoke('volumes:missing-covers', wish),
  findVolumeSplit: (wish) => ipcRenderer.invoke('volumes:split', wish),
  lookupAniList: (query: AniListQuery) => ipcRenderer.invoke('anilist:lookup', query) as Promise<LookupResult<AniListSearchResult>>,
  chooseAniListEntry: (query: AniListQuery, mediaId: number) =>
    ipcRenderer.invoke('anilist:choose', query, mediaId) as Promise<LookupResult<AniListSearchResult>>,
  getAniListMore: (ids) => ipcRenderer.invoke('anilist:more', ids) as Promise<LookupResult<Record<string, AniListMore>>>,
  getAniListStatus: () => ipcRenderer.invoke('anilist:status') as Promise<AniListStatus>,
  saveAniListClientId: (clientId) => ipcRenderer.invoke('anilist:client-id', clientId) as Promise<LookupResult<AniListStatus>>,
  connectAniList: (token) => ipcRenderer.invoke('anilist:connect', token) as Promise<LookupResult<AniListStatus>>,
  disconnectAniList: () => ipcRenderer.invoke('anilist:disconnect') as Promise<AniListStatus>,
  openAniListAuthorize: () => ipcRenderer.invoke('anilist:authorize') as Promise<LookupResult<true>>,
  openExternal: (url) => ipcRenderer.send('anilist:open-page', url),
  queueAniListProgress: (input: AniListProgressInput) => ipcRenderer.invoke('anilist:queue-progress', input) as Promise<void>,
  cancelAniListProgress: (seriesId: string) => ipcRenderer.invoke('anilist:cancel-progress', seriesId) as Promise<void>,
  onAniListSync: (listener) => {
    const handler = (_event: unknown, state: AniListSyncState) => listener(state)
    ipcRenderer.on('anilist:sync', handler)
    return () => ipcRenderer.removeListener('anilist:sync', handler)
  },
  getCalendar: (own) => ipcRenderer.invoke('calendar:get', own) as Promise<CalendarSnapshot>,
  lookAtCalendar: (wish) => ipcRenderer.invoke('calendar:look', wish) as Promise<void>,
  onCalendar: (listener) => {
    const handler = (_event: unknown, snapshot: CalendarSnapshot) => listener(snapshot)
    ipcRenderer.on('calendar:changed', handler)
    return () => ipcRenderer.removeListener('calendar:changed', handler)
  },
  getKnownWorks: () => ipcRenderer.invoke('calendar:known') as Promise<CalendarWork[]>,
  findCalendarWorks: (words) => ipcRenderer.invoke('calendar:find', words) as Promise<LookupResult<number[]>>,
  openCalendarPage: (url) => ipcRenderer.send('calendar:open-page', url),
  animeStop: (work) => ipcRenderer.invoke('anime:stop', work) as Promise<AnimeStop | null>,
  getReminders: () => ipcRenderer.invoke('calendar:reminders') as Promise<Reminder[]>,
  setReminder: (work, on) => ipcRenderer.invoke('calendar:remind', work, on) as Promise<Reminder[]>,
  keepReminders: (changed) => ipcRenderer.invoke('calendar:keep-reminders', changed) as Promise<void>,
  onReminders: (listener) => {
    const handler = (_event: unknown, reminders: Reminder[]) => listener(reminders)
    ipcRenderer.on('calendar:reminders-changed', handler)
    return () => ipcRenderer.removeListener('calendar:reminders-changed', handler)
  },
  tellReminder: (news) => ipcRenderer.send('calendar:tell', news),
  onReminderOpened: (listener) => {
    const handler = (_event: unknown, ids: number[]) => listener(ids)
    ipcRenderer.on('calendar:reminder-opened', handler)
    return () => ipcRenderer.removeListener('calendar:reminder-opened', handler)
  },
  getUpscalerStatus: () => ipcRenderer.invoke('upscaler:status') as Promise<UpscalerStatus>,
  cancelUpscale: (id: string) => ipcRenderer.invoke('upscale:cancel', id) as Promise<boolean>,
  onUpscaleProgress: (listener) => {
    const handler = (_event: unknown, progress: UpscaleProgress) => listener(progress)
    ipcRenderer.on('upscale:progress', handler)
    return () => ipcRenderer.removeListener('upscale:progress', handler)
  },
  getUpscaleJobs: () => ipcRenderer.invoke('upscale:jobs:list') as Promise<UpscaleJobState[]>,
  startChapterUpscale: (seriesId, chapterKey) =>
    ipcRenderer.invoke('upscale:jobs:start', seriesId, chapterKey) as Promise<UpscaleJobState>,
  retryUpscale: (id) => ipcRenderer.invoke('upscale:jobs:retry', id) as Promise<UpscaleJobState>,
  onUpscaleJobs: (listener) => {
    const handler = (_event: unknown, jobs: UpscaleJobState[]) => listener(jobs)
    ipcRenderer.on('upscale:jobs', handler)
    return () => ipcRenderer.removeListener('upscale:jobs', handler)
  },
  getUpscaleSettings: () => ipcRenderer.invoke('upscaler:settings') as Promise<UpscaleSettings>,
  pickUpscaleOutputFolder: () => ipcRenderer.invoke('upscaler:pick-output') as Promise<UpscaleSettings | null>,
  setUpscaleModel: (model: UpscalerModelChoice) =>
    ipcRenderer.invoke('upscaler:set-model', model) as Promise<UpscaleSettings>,
  tryUpscale: (jpeg) => ipcRenderer.invoke('upscaler:try', jpeg) as Promise<Uint8Array>,
  setUpscaleScreen: (screen) => ipcRenderer.invoke('upscaler:set-screen', screen) as Promise<UpscaleSettings>,
  upscaleReady: () => ipcRenderer.send('upscale:ready'),
  onUpscalePageRequest: (listener) => {
    const handler = (_event: unknown, request: UpscalePdfPageRequest) => listener(request)
    ipcRenderer.on('upscale:pdf-page-request', handler)
    return () => ipcRenderer.removeListener('upscale:pdf-page-request', handler)
  },
  provideUpscalePage: (requestId, pageCount, png) =>
    ipcRenderer.invoke('upscale:pdf-page', requestId, pageCount, png) as Promise<boolean>,
  failUpscalePage: (requestId, message) => ipcRenderer.send('upscale:pdf-page-error', requestId, message),
  setUpscaleReading: (active: boolean) => ipcRenderer.send('upscale:reading', active),
  setEnhanceWhileReading: (on: boolean) => ipcRenderer.invoke('settings:set-enhance', on) as Promise<AppSettings>,
  requestEnhance: (request: EnhanceRequest) => ipcRenderer.invoke('enhance:request', request) as Promise<EnhanceReply>,
  cancelEnhance: () => ipcRenderer.send('enhance:cancel'),
  onEnhanceEvent: (listener) => {
    const handler = (_event: unknown, event: EnhanceEvent) => listener(event)
    ipcRenderer.on('enhance:event', handler)
    return () => ipcRenderer.removeListener('enhance:event', handler)
  },
  getEnhanceCacheStats: () => ipcRenderer.invoke('enhance:cache-stats') as Promise<EnhanceCacheStats>,
  clearEnhanceCache: () => ipcRenderer.invoke('enhance:clear-cache') as Promise<EnhanceCacheStats>,
  getTranslatorStatus: () => ipcRenderer.invoke('translate:state') as Promise<TranslatorStatus>,
  chooseTranslator: (id) => ipcRenderer.invoke('translate:choose', id) as Promise<void>,
  getTranslatePrefs: (language) => ipcRenderer.invoke('translate:prefs', language) as Promise<TranslatePrefs>,
  setTranslatePrefs: (change) => ipcRenderer.invoke('translate:set-prefs', change) as Promise<TranslatePrefs>,
  onTranslatePrefsChanged: (listener) => {
    const handler = (_event: unknown, prefs: TranslatePrefs) => listener(prefs)
    ipcRenderer.on('translate:prefs-changed', handler)
    return () => ipcRenderer.removeListener('translate:prefs-changed', handler)
  },
  loadTranslation: (key, work) => ipcRenderer.invoke('translate:load', key, work) as Promise<ChapterTranslation | null>,
  saveTranslation: (key, translation) => ipcRenderer.invoke('translate:save', key, translation) as Promise<void>,
  forgetTranslation: (key, work) => ipcRenderer.invoke('translate:forget', key, work) as Promise<void>,
  translatePages: (request) => ipcRenderer.invoke('translate:pages', request) as Promise<TranslateReply>,
  onPageArrival: (listener) => {
    const handler = (_event: unknown, arrival: PageArrival) => listener(arrival)
    ipcRenderer.on('translate:arrival', handler)
    return () => ipcRenderer.removeListener('translate:arrival', handler)
  },
  cancelTranslation: () => ipcRenderer.send('translate:cancel'),
  mendBubble: (request) => ipcRenderer.invoke('translate:mend', request) as Promise<TranslateReply>,
  loadMends: (key, work) => ipcRenderer.invoke('translate:mends', key, work) as Promise<MendsOfChapter>,
  saveMends: (key, mends, work) => ipcRenderer.invoke('translate:save-mends', key, mends, work) as Promise<MendsOfChapter>,
  loadMendedTranslation: (key, work) => ipcRenderer.invoke('translate:load-mended', key, work) as Promise<ChapterTranslation | null>,
  loadOpenBook: (seriesId) => ipcRenderer.invoke('open-book:load', seriesId) as Promise<OpenBookPages | null>,
  saveOpenBook: (seriesId, pages) => ipcRenderer.invoke('open-book:save', seriesId, pages) as Promise<void>,
  copyPicture: (picture) => ipcRenderer.invoke('picture:copy', picture) as Promise<void>,
  savePicture: (name, picture) => ipcRenderer.invoke('picture:save', name, picture) as Promise<string | null>,
  coverFromPicture: (seriesId, volume, picture) => ipcRenderer.invoke('cover:from-picture', seriesId, volume, picture) as Promise<string>,
  readNovelChapter: (ref) => ipcRenderer.invoke('novel:chapter', ref) as Promise<LookupResult<NovelText>>,
  translateNovel: (request) => ipcRenderer.invoke('novel:translate', request) as Promise<NovelTranslateReply>,
  onNovelArrival: (listener) => {
    const handler = (_event: unknown, arrival: NovelArrival) => listener(arrival)
    ipcRenderer.on('novel:arrival', handler)
    return () => ipcRenderer.removeListener('novel:arrival', handler)
  },
  cancelNovelTranslation: () => ipcRenderer.send('novel:translate-cancel'),
  loadNovelTranslation: (key, language) => ipcRenderer.invoke('novel:translation-load', key, language) as Promise<NovelTranslation | null>,
  saveNovelTranslation: (key, translation, language) => ipcRenderer.invoke('novel:translation-save', key, translation, language) as Promise<void>,
  forgetNovelTranslation: (key, work, language) => ipcRenderer.invoke('novel:translation-forget', key, work, language) as Promise<void>,
  carryNovelTranslations: (moved) => ipcRenderer.invoke('novel:translations-carry', moved) as Promise<void>,
  getWorkNames: (work, language) => ipcRenderer.invoke('novel:names', work, language) as Promise<KnownName[]>,
  setWorkName: (work, name, written, language) => ipcRenderer.invoke('novel:name-set', work, name, written, language) as Promise<KnownName[]>,
  carryWorkNames: (from, to) => ipcRenderer.invoke('novel:names-carry', from, to) as Promise<void>,
  openSpeechSettings: () => ipcRenderer.send('novel:speech-settings'),
  loadTranslationSample: (language) => ipcRenderer.invoke('translate:load-sample', language) as Promise<TranslationSample | null>,
  saveTranslationSample: (sample, language) => ipcRenderer.invoke('translate:save-sample', sample, language) as Promise<void>,
  ...siteLists,
  ...translationFiles,
  listSources: () => ipcRenderer.invoke('sources:list') as Promise<SourceInfo[]>,
  browseSource: (sourceId, page, only) => ipcRenderer.invoke('sources:browse', sourceId, page, only) as Promise<LookupResult<SourceListing>>,
  searchSource: (sourceId, query, only, page) =>
    ipcRenderer.invoke('sources:search', sourceId, query, only, page) as Promise<LookupResult<SourceListing>>,
  sourceManga: (sourceId, url) => ipcRenderer.invoke('sources:manga', sourceId, url) as Promise<LookupResult<SourceMangaDetails>>,
  sourceChapterPages: (sourceId, chapterUrl) =>
    ipcRenderer.invoke('sources:chapter-pages', sourceId, chapterUrl) as Promise<LookupResult<SourceChapterPages>>,
  checkSite: (address, moving) => ipcRenderer.invoke('sites:check', address, moving) as Promise<SiteCheck>,
  onSiteCheckStep: (listener) => {
    const handler = (_event: unknown, step: SiteStep, state: SiteStepState) => listener(step, state)
    ipcRenderer.on('sites:check-step', handler)
    return () => ipcRenderer.removeListener('sites:check-step', handler)
  },
  addSite: (name) => ipcRenderer.invoke('sites:add', name) as Promise<SiteInfo>,
  moveSite: (id) => ipcRenderer.invoke('sites:move', id) as Promise<SiteInfo>,
  renameSite: (id, name) => ipcRenderer.invoke('sites:rename', id, name) as Promise<void>,
  removeSite: (id) => ipcRenderer.invoke('sites:remove', id) as Promise<void>,
  removedSites: () => ipcRenderer.invoke('sites:removed') as Promise<SiteInfo[]>,
  restoreSite: (id) => ipcRenderer.invoke('sites:restore', id) as Promise<void>,
  onSitesChanged: (listener) => {
    const handler = () => listener()
    ipcRenderer.on('sites:changed', handler)
    return () => ipcRenderer.removeListener('sites:changed', handler)
  },
  visibleWorks: (urls) => ipcRenderer.send('feed:visible', urls),
  onChapterNumber: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, url: string, number: string) => listener(url, number)
    ipcRenderer.on('feed:number', handler)
    return () => ipcRenderer.removeListener('feed:number', handler)
  },
  feed: (ask, count, until) => ipcRenderer.invoke('feed:get', ask, count, until) as Promise<Feed>,
  onFeedChanged: (listener) => {
    const handler = () => listener()
    ipcRenderer.on('feed:changed', handler)
    return () => ipcRenderer.removeListener('feed:changed', handler)
  },
  refreshFeed: (sites) => ipcRenderer.invoke('feed:refresh', sites) as Promise<void>,
  sourceImage: (url) => ipcRenderer.invoke('sources:image', url) as Promise<LookupResult<string>>,
  wantPictures: (now, next) => ipcRenderer.send('sources:want-pictures', now, next),
  keepSmallerPicture: (url, width, bytes) => ipcRenderer.invoke('sources:keep-smaller', url, width, bytes) as Promise<void>,
  pictureSizes: (urls) => ipcRenderer.invoke('sources:picture-sizes', urls) as Promise<KnownSize[]>,
  onPictureSize: (listener) => {
    const handler = (_event: unknown, size: PictureSize) => listener(size)
    ipcRenderer.on('sources:picture-size', handler)
    return () => ipcRenderer.removeListener('sources:picture-size', handler)
  },
  onChapterPages: (listener) => {
    const handler = (_event: unknown, pages: SourceChapterPages) => listener(pages)
    ipcRenderer.on('sources:pages-changed', handler)
    return () => ipcRenderer.removeListener('sources:pages-changed', handler)
  },
  getSitePictureStats: () => ipcRenderer.invoke('sources:picture-stats') as Promise<EnhanceCacheStats>,
  clearSitePictures: () => ipcRenderer.invoke('sources:clear-pictures') as Promise<EnhanceCacheStats>,
  getKeepAhead: () => ipcRenderer.invoke('keep-ahead:state') as Promise<AheadState>,
  setKeepAhead: (on) => ipcRenderer.invoke('keep-ahead:choose', on) as Promise<AppSettings>,
  onKeepAhead: (listener) => {
    const handler = (_event: unknown, state: AheadState) => listener(state)
    ipcRenderer.on('keep-ahead:changed', handler)
    return () => ipcRenderer.removeListener('keep-ahead:changed', handler)
  },
  downloadSourceChapters: (requests) => ipcRenderer.invoke('source:download-chapters', requests) as Promise<number>,
  retrySourceDownloads: (ids) => ipcRenderer.invoke('source:download-retry', ids) as Promise<number>,
  savedChapters: (workUrl) => ipcRenderer.invoke('source:saved-chapters', workUrl) as Promise<SavedChapter[]>,
  moveSavedChapters: (move) => ipcRenderer.invoke('source:move-saved', move) as Promise<SavedMove['chapters']>,
  savedWork: (workUrl) => ipcRenderer.invoke('source:saved-work', workUrl) as Promise<SavedWork | null>,
  newestOnSource: (sourceId) => ipcRenderer.invoke('sources:newest', sourceId) as Promise<LookupResult<SourceListing>>,
  listSourceDownloads: () => ipcRenderer.invoke('source:download-list') as Promise<SourceDownloadJobState[]>,
  cancelSourceDownloads: (ids) => ipcRenderer.invoke('source:download-cancel', ids) as Promise<number>,
  pickWebDownloadFolder: () => ipcRenderer.invoke('settings:pick-web-download-folder') as Promise<AppSettings>,
  onSourceDownloadEvent: (listener) => {
    const handler = (_event: unknown, jobs: SourceDownloadJobState[]) => listener(jobs)
    ipcRenderer.on('source:download-event', handler)
    return () => ipcRenderer.removeListener('source:download-event', handler)
  }
}

// Two colours that flow into each other are there from the first picture on: until the page has its design (state/look.ts), it is told here.
const flow: unknown = ipcRenderer.sendSync('look:flow')
if (typeof flow === 'string' && flow !== 'none') webFrame.insertCSS(`:root:not([data-look]) { background: ${flow} fixed !important; }`)

contextBridge.exposeInMainWorld('mangaShelf', api)
