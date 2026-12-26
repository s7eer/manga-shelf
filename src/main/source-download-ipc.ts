/** IPC for the chapter download queue, the chapters on disk, and a site's newest chapters. */
import type { IpcMain } from 'electron'
import { isSourceId, type SourceDownloadRequest, type SourceListing } from '../shared/sources'
import type { LookupResult } from '../shared/online'
import type { SavedChapters } from './saved-chapters'
import { workFromNotes } from './saved-works'
import type { SourceDownloadManager } from './source-downloads'

/** More chapters than any work has. */
const MAX_AT_ONCE = 10_000

/** What the window asks for, checked; null when it is not a chapter of a known site. */
export function readDownloadRequest(raw: unknown): SourceDownloadRequest | null {
  const input = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {}
  const text = (key: string): string => (typeof input[key] === 'string' ? (input[key] as string).trim() : '')
  const number = (key: string): number | null => (typeof input[key] === 'number' && Number.isFinite(input[key]) ? input[key] as number : null)
  const sourceId = text('sourceId')
  if (!isSourceId(sourceId) || !/^https?:\/\//i.test(text('chapterUrl')) || !text('seriesTitle')) return null
  const after = number('after')
  const workUrl = /^https?:\/\//i.test(text('workUrl')) ? text('workUrl') : null
  return {
    sourceId, seriesTitle: text('seriesTitle'), chapterTitle: text('chapterTitle'), chapterUrl: text('chapterUrl'),
    number: number('number'), maxRealNumber: number('maxRealNumber') ?? 0,
    ...(workUrl ? { workUrl, ...(input.joins === true ? { joins: true as const } : {}) } : {}),
    ...(input.novel === true ? { novel: true as const } : {}),
    ...(after !== null ? { after } : {})
  }
}

export function registerDownloadIpc(ipcMain: IpcMain, parts: {
  downloads(): SourceDownloadManager
  saved(): SavedChapters
  newest(sourceId: string): Promise<LookupResult<SourceListing>>
}): void {
  const { downloads, saved } = parts
  ipcMain.handle('source:download-chapters', (_event, raw: unknown) =>
    downloads().enqueueAll((Array.isArray(raw) ? raw : []).slice(0, MAX_AT_ONCE).flatMap((item) => readDownloadRequest(item) ?? [])))
  ipcMain.handle('source:download-list', () => downloads().list())
  const idsOf = (raw: unknown): string[] => (Array.isArray(raw) ? raw : []).filter((id): id is string => typeof id === 'string')
  ipcMain.handle('source:download-cancel', (_event, ids: unknown) => downloads().cancel(idsOf(ids)))
  ipcMain.handle('source:download-retry', (_event, ids: unknown) => downloads().retry(idsOf(ids)))
  ipcMain.handle('source:saved-chapters', (_event, workUrl: unknown) => (typeof workUrl === 'string' ? saved().list(workUrl) : saved().known()))
  ipcMain.handle('source:saved-work', (_event, workUrl: unknown) => (typeof workUrl === 'string' ? workFromNotes(saved(), workUrl) : null))
  ipcMain.handle('sources:newest', (_event, id: unknown) => parts.newest(typeof id === 'string' ? id : ''))
}
