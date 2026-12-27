import type { IpcMain } from 'electron'
import { readLanguage, type LanguageId } from '../shared/languages/index'
import { isSourceId } from '../shared/sources'
import { siteFailure, type LookupResult } from '../shared/online'
import type { NovelArrival, NovelRef, NovelText, NovelTranslateReply, NovelTranslation } from '../shared/novel'
import { cleanLine, type KnownName } from '../shared/translate'
import { classifyError } from './lookup'

/**
 * The channels for novels. What the page sends is checked here once; the work is
 * done by the parts given in `parts`: book files (novel/files.ts), sites
 * (SourceService) and translation (novel/translate.ts).
 */
export interface NovelParts {
  /** Path and id were checked to be text; whether the path may be read is checked by the part itself. */
  readFile(path: string, id: string): Promise<LookupResult<NovelText>>
  readSite(sourceId: string, url: string): Promise<LookupResult<NovelText>>
  translate(request: unknown, onArrival: (arrival: NovelArrival) => void): Promise<NovelTranslateReply>
  cancel(): void
  loadTranslation(key: string, language: LanguageId): Promise<NovelTranslation | null>
  saveTranslation(key: string, value: unknown, language: LanguageId): Promise<void>
  forgetTranslation(key: string, work: string, language: LanguageId): Promise<void>
  carryTranslations(moved: [from: string, to: string, copy: boolean][]): Promise<void>
  /** The names book of a work: read it, and correct a name (null takes it out). */
  names(work: unknown, language: LanguageId): Promise<KnownName[]>
  setName(work: unknown, name: unknown, written: unknown, language: LanguageId): Promise<KnownName[]>
  /** The work has another title from now on: its names go along. */
  carryNames(from: unknown, to: unknown): Promise<void>
  /** Opens the page of the Windows settings where voices are added, and nothing else. */
  openSpeechSettings(): void
}

const TEXT_MAX = 4000
const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= TEXT_MAX

/** A chapter address from the page, or null. */
export function readNovelRef(raw: unknown): NovelRef | null {
  if (typeof raw !== 'object' || raw === null) return null
  const ref = raw as Record<string, unknown>
  if (ref.from === 'file' && isText(ref.path) && isText(ref.id)) return { from: 'file', path: ref.path, id: ref.id }
  if (ref.from === 'site' && isSourceId(ref.sourceId) && isText(ref.url)) return { from: 'site', sourceId: ref.sourceId, url: ref.url }
  return null
}

export function registerNovelIpc(ipcMain: IpcMain, parts: () => NovelParts): void {
  ipcMain.handle('novel:chapter', async (_event, raw: unknown): Promise<LookupResult<NovelText>> => {
    const ref = readNovelRef(raw)
    if (!ref) return { ok: false, error: 'not-found', message: 'No chapter was given to open.' }
    try {
      return await (ref.from === 'file' ? parts().readFile(ref.path, ref.id) : parts().readSite(ref.sourceId, ref.url))
    } catch (error) {
      console.error('A novel chapter could not be read', error)
      return siteFailure(classifyError(error))
    }
  })
  ipcMain.handle('novel:translate', ({ sender }, request: unknown) => parts().translate(request, (arrival) => {
    if (!sender.isDestroyed()) sender.send('novel:arrival', arrival)
  }))
  ipcMain.on('novel:translate-cancel', () => parts().cancel())
  ipcMain.handle('novel:translation-load', (_event, key: unknown, language: unknown) => (isText(key) ? parts().loadTranslation(key, readLanguage(language)) : null))
  ipcMain.handle('novel:translation-save', async (_event, key: unknown, value: unknown, language: unknown) => {
    if (isText(key)) await parts().saveTranslation(key, value, readLanguage(language))
  })
  ipcMain.handle('novel:translation-forget', async (_event, key: unknown, work: unknown, language: unknown) => {
    if (!isText(key) || typeof work !== 'string') throw new Error('Not a chapter.')
    await parts().forgetTranslation(key, cleanLine(work)?.slice(0, 200) ?? '', readLanguage(language))
  })
  ipcMain.handle('novel:translations-carry', async (_event, raw: unknown) => {
    const moved = (Array.isArray(raw) ? raw : []).flatMap((entry: unknown): [string, string, boolean][] => (Array.isArray(entry) && isText(entry[0]) && isText(entry[1]) ? [[entry[0], entry[1], entry[2] === true]] : []))
    await parts().carryTranslations(moved)
  })
  ipcMain.handle('novel:names', (_event, work: unknown, language: unknown) => parts().names(work, readLanguage(language)))
  ipcMain.handle('novel:name-set', (_event, work: unknown, name: unknown, written: unknown, language: unknown) => parts().setName(work, name, written, readLanguage(language)))
  ipcMain.handle('novel:names-carry', (_event, from: unknown, to: unknown) => parts().carryNames(from, to))
  // No address comes from the page: this channel opens one place only.
  ipcMain.on('novel:speech-settings', () => parts().openSpeechSettings())
}
