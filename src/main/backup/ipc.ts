/** The backup for the window: saving one, bringing one back, and the one that is made every week. */
import { join, resolve } from 'node:path'
import { dialog, type BrowserWindow, type IpcMain } from 'electron'
import { backupName, BACKUP_ENDING, isBackupName, type BackupPlaces, type BackupProgress, type BackupSummary, type SavedBackup, type WeeklyBackup, type WindowChoices } from '../../shared/backup'
import { describeError } from '../../shared/errors'
import { isPathInside } from '../upscaler'
import { BringBack, signInsOf, type Stores } from './bring-back'
import { dropUnfinished, saveBackup, type SaveOptions } from './save'
import { BackupError } from './source'
import { WeeklyBackups } from './weekly'

export interface BackupIpcParts {
  stores: Stores
  window(): BrowserWindow | null
  /** Where a person looks first: the Documents of Windows. */
  documents: string
  /** Stops what adds works by itself while the library is replaced. The answer starts it again; the window does so too when it loads. */
  pause(): () => void
  /** Settings of the backup are in place now. */
  settled(): void
  /** Between two weekly backups (ms). */
  everyMs?: number
}

const MOST_CHOICE = 1024 * 1024
/** Only names and texts, and not too much of them: they come from the window. */
function readChoices(raw: unknown): WindowChoices {
  if (typeof raw !== 'object' || raw === null) return {}
  return Object.fromEntries(Object.entries(raw).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[0].length < 3000 && entry[1].length < MOST_CHOICE).slice(0, 5000))
}

export function registerBackup(ipcMain: IpcMain, { stores, window, documents, pause, settled, everyMs }: BackupIpcParts): { takeNotice(): string | undefined; quit(): void } {
  const { settings, library, userData, version } = stores
  let open: BringBack | null = null
  let notice: string | undefined
  const stop = new AbortController()
  /** One after the other: the weekly one can be under way when somebody asks for theirs. */
  let turn: Promise<unknown> = Promise.resolve()

  const tell = (progress: BackupProgress): void => { const win = window(); if (win && !win.isDestroyed()) win.webContents.send('backup:progress', progress) }
  const inWords = async <T>(work: () => Promise<T>): Promise<T> => {
    try {
      return await work()
    } catch (error) {
      console.error('Backup:', error)
      throw new Error(error instanceof BackupError ? error.message : describeError(error))
    }
  }
  const save = (target: string, choices: WindowChoices, options: SaveOptions = {}): Promise<SavedBackup> => {
    const run = turn.catch(() => {}).then(async () => saveBackup(target, {
      userData, version, choices, library: library.textForBackup(), settings: settings.get(), signIns: signInsOf(settings),
      translated: await stores.translated.forBackup(library.load().library).catch((error) => { console.error('Whose the translations are could not be noted', error); return null })
    }, { signal: stop.signal, ...options }))
    turn = run
    return run
  }
  /** What the window keeps, as it was told last. */
  let latest: WindowChoices = {}
  const weekly = new WeeklyBackups({
    directory: userData, everyMs,
    folder: () => settings.get().weeklyBackupFolder ?? null,
    setFolder: (folder) => { settings.setWeeklyBackupFolder(folder) },
    save: (target, options) => save(target, latest, options),
    isWorthIt: () => { const { series, followed } = library.load().library; return series.length + followed.length > 0 }
  })

  ipcMain.handle('backup:save', (_event, choices: unknown): Promise<SavedBackup | null> => inWords(async () => {
    const options: Electron.SaveDialogOptions = {
      title: 'Save a backup', defaultPath: join(settings.get().weeklyBackupFolder ?? documents, backupName(new Date())),
      filters: [{ name: 'Backup of Manga Shelf', extensions: [BACKUP_ENDING.slice(1)] }]
    }
    const win = window()
    const { canceled, filePath } = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
    if (canceled || !filePath) return null
    return save(isBackupName(filePath) ? filePath : `${filePath}${BACKUP_ENDING}`, readChoices(choices), { onProgress: tell })
  }))

  ipcMain.handle('backup:pick', (): Promise<string | null> => inWords(async () => {
    const options: Electron.OpenDialogOptions = {
      title: 'Choose a backup', properties: ['openFile'], defaultPath: settings.get().weeklyBackupFolder ?? documents,
      filters: [{ name: 'Backup of Manga Shelf', extensions: [BACKUP_ENDING.slice(1)] }, { name: 'library.json from the data folder of an old PC', extensions: ['json'] }, { name: 'All files', extensions: ['*'] }]
    }
    const win = window()
    const { canceled, filePaths } = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    return canceled ? null : filePaths[0] ?? null
  }))
  ipcMain.handle('backup:open', (_event, path: unknown): Promise<BackupSummary> => inWords(async () => {
    open = null
    if (typeof path !== 'string' || !path) throw new BackupError('No backup was chosen.')
    open = await BringBack.open(resolve(path), stores)
    return open.summary()
  }))
  ipcMain.handle('backup:folders', (_event, search: unknown): Promise<BackupPlaces> => inWords(async () => {
    if (!open) throw new BackupError('No backup is open.')
    return open.look(typeof search === 'string' && search ? resolve(search) : undefined)
  }))
  ipcMain.handle('backup:bring', (): Promise<WindowChoices> => inWords(async () => {
    if (!open) throw new BackupError('No backup is open.')
    const goOn = pause()
    try {
      const { choices, notice: words } = await open.bring(tell)
      open = null
      notice = words
      settled()
      return choices
    } catch (error) {
      goOn()
      throw error
    }
  }))
  ipcMain.on('backup:close', () => { open = null })

  ipcMain.handle('backup:weekly', (): WeeklyBackup => weekly.state())
  ipcMain.handle('backup:weekly-start', (_event, folder: unknown, choices: unknown): Promise<WeeklyBackup> => inWords(async () => {
    if (typeof folder !== 'string' || !folder) throw new BackupError('No folder was chosen.')
    const target = resolve(folder)
    const inWork = library.load().library.series.some(({ web, rootPath }) => !web && (resolve(rootPath) === target || isPathInside(resolve(rootPath), target)))
    if (inWork) throw new BackupError('Choose a folder outside your series folders. Nothing is ever written inside them.')
    latest = readChoices(choices)
    return weekly.choose(target, { onProgress: tell })
  }))
  ipcMain.handle('backup:weekly-stop', (): WeeklyBackup => weekly.stop())
  ipcMain.handle('backup:weekly-due', (_event, choices: unknown): Promise<string | null> => {
    latest = readChoices(choices)
    return weekly.due()
  })

  return {
    takeNotice: () => { const words = notice; notice = undefined; return words },
    quit: () => { stop.abort(); dropUnfinished() }
  }
}
