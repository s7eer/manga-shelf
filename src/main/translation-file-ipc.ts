/** The window's way to translations as files (translation-files.ts): where to save one, which one to open. */
import { basename, dirname, join, resolve } from 'node:path'
import { app, BrowserWindow, dialog, shell, type IpcMain, type IpcMainInvokeEvent } from 'electron'
import { describeError } from '../shared/errors'
import { readLanguage } from '../shared/languages/index'
import { safeFolderName } from '../shared/folder-name'
import { isTranslationFile, TRANSLATION_ENDING } from '../shared/translation-ending'
import { FILE_LIMITS, translationFileName, type FileRead, type KeepTranslations, type SaveTranslations } from '../shared/translation-file'
import { TranslationFiles, type TranslationFileParts } from './translation-files'

const KIND = { name: 'Translation of Manga Shelf', extensions: [TRANSLATION_ENDING.slice(1)] }

/** Test hooks (development builds only): a folder in place of the window that asks where to, and the file in place of the one that asks which. */
const standIn = (name: 'MANGA_SHELF_TRANSLATIONS_TO' | 'MANGA_SHELF_PICK_TRANSLATION'): string | undefined => (app.isPackaged ? undefined : process.env[name] || undefined)

/** Windows cannot name this folder when its drive is gone. The file window then begins where it likes. */
function downloads(): string {
  try { return app.getPath('downloads') } catch { return '' }
}

async function inWords<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (error) {
    console.error('A translation file:', error)
    throw new Error(describeError(error))
  }
}

export function registerTranslationFiles(ipcMain: IpcMain, parts: TranslationFileParts & { pagesHere(sourceId: string, chapterUrl: string): Promise<string[] | null> }): void {
  const files = new TranslationFiles(parts)
  /** Where a file was saved or opened last: the next window begins there. */
  let folder: string | null = null
  let saved: string | null = null

  const askWhere = async ({ sender }: IpcMainInvokeEvent, name: string): Promise<string | null> => {
    const instead = standIn('MANGA_SHELF_TRANSLATIONS_TO')
    if (instead) return join(instead, name)
    const options: Electron.SaveDialogOptions = { title: 'Save translation', defaultPath: join(folder ?? downloads(), name), filters: [KIND] }
    const window = BrowserWindow.fromWebContents(sender)
    const { canceled, filePath } = window ? await dialog.showSaveDialog(window, options) : await dialog.showSaveDialog(options)
    return canceled || !filePath ? null : isTranslationFile(filePath) ? filePath : `${filePath}${TRANSLATION_ENDING}`
  }
  const askWhich = async ({ sender }: IpcMainInvokeEvent): Promise<string | null> => {
    const instead = standIn('MANGA_SHELF_PICK_TRANSLATION')
    if (instead) return instead
    // Some programs give a file they do not know another ending on the way.
    const options: Electron.OpenDialogOptions = { title: 'Open translation', defaultPath: folder ?? downloads(), properties: ['openFile'], filters: [KIND, { name: 'All files', extensions: ['*'] }] }
    const window = BrowserWindow.fromWebContents(sender)
    const { canceled, filePaths } = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options)
    return canceled ? null : filePaths[0] ?? null
  }

  ipcMain.handle('translation-file:kept', (_event, keys: unknown) => inWords(() => files.kept(keys)))
  ipcMain.handle('translation-file:pages', (_event, sourceId: unknown, url: unknown) => inWords(async () => (typeof sourceId === 'string' && typeof url === 'string' ? parts.pagesHere(sourceId, url) : null)))
  ipcMain.handle('translation-file:save', (event, raw: unknown): Promise<string | null> => inWords(async () => {
    const wish = raw as SaveTranslations | null
    if (!wish || typeof wish.title !== 'string' || !Array.isArray(wish.chapters) || !wish.chapters.length || wish.chapters.length > FILE_LIMITS.chapters) throw new Error('No chapters were given.')
    readLanguage(wish.language)
    const target = await askWhere(event, `${safeFolderName(translationFileName(wish), 'Translation')}${TRANSLATION_ENDING}`)
    if (!target) return null
    await files.write(target, wish)
    saved = target
    folder = dirname(target)
    return basename(target)
  }))
  ipcMain.on('translation-file:show', () => {
    if (saved && !standIn('MANGA_SHELF_TRANSLATIONS_TO')) shell.showItemInFolder(saved)
  })
  ipcMain.handle('translation-file:open', (event, path: unknown): Promise<FileRead | null> => inWords(async () => {
    if (path !== undefined && (typeof path !== 'string' || !isTranslationFile(path))) throw new Error('This is not a Manga Shelf translation.')
    const chosen = path === undefined ? await askWhich(event) : resolve(path)
    if (!chosen) return null
    folder = dirname(chosen)
    return files.read(chosen)
  }))
  ipcMain.handle('translation-file:keep', (_event, wish: unknown) => inWords(() => files.keep(wish as KeepTranslations)))
  ipcMain.handle('translation-file:remove', (_event, keys: unknown, work: unknown, others: unknown) => inWords(() => files.remove(keys, work, others)))
}
