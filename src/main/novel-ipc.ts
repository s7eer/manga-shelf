import type { IpcMain } from 'electron'
import { isSourceId } from '../shared/sources'
import { lookupFailure, type LookupResult } from '../shared/online'
import type { NovelRef, NovelText, NovelTranslateReply, NovelTranslation } from '../shared/novel'
import type { ScanResult } from '../shared/types'
import { classifyError } from './lookup'

/**
 * The channels for novels. What the page sends is checked here once; the work is
 * done by the parts given in `parts`: book files (novel/files.ts), sites
 * (SourceService) and translation (novel/translate.ts).
 */
export interface NovelParts {
  pickFiles(): Promise<ScanResult[]>
  /** Path and id were checked to be text; whether the path may be read is checked by the part itself. */
  readFile(path: string, id: string): Promise<LookupResult<NovelText>>
  readSite(sourceId: string, url: string): Promise<LookupResult<NovelText>>
  translate(request: unknown): Promise<NovelTranslateReply>
  cancel(): void
  loadTranslation(key: string): Promise<NovelTranslation | null>
  saveTranslation(key: string, value: unknown): Promise<void>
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
  ipcMain.handle('novel:pick', () => parts().pickFiles())
  ipcMain.handle('novel:chapter', async (_event, raw: unknown): Promise<LookupResult<NovelText>> => {
    const ref = readNovelRef(raw)
    if (!ref) return { ok: false, error: 'not-found', message: 'No chapter was given to open.' }
    try {
      return await (ref.from === 'file' ? parts().readFile(ref.path, ref.id) : parts().readSite(ref.sourceId, ref.url))
    } catch (error) {
      console.error('A novel chapter could not be read', error)
      return lookupFailure(classifyError(error))
    }
  })
  ipcMain.handle('novel:translate', (_event, request: unknown) => parts().translate(request))
  ipcMain.on('novel:translate-cancel', () => parts().cancel())
  ipcMain.handle('novel:translation-load', (_event, key: unknown) => (isText(key) ? parts().loadTranslation(key) : null))
  ipcMain.handle('novel:translation-save', async (_event, key: unknown, value: unknown) => {
    if (isText(key)) await parts().saveTranslation(key, value)
  })
}
