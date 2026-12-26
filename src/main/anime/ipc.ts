/** Where the anime of a work stopped, for the window. */
import type { IpcMain } from 'electron'
import type { AnimeWork } from '../../shared/anime-stop'
import { isWorkKind } from '../../shared/kinds'
import type { AnimeStops } from './service'

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (value: unknown, most = 300): string | null => (typeof value === 'string' && value.trim() ? value.trim().slice(0, most) : null)
const texts = (value: unknown): string[] => (Array.isArray(value) ? value.flatMap((one) => text(one) ?? []).slice(0, 60) : [])
const whole = (value: unknown, least: number, most: number): number | null => (typeof value === 'number' && Number.isSafeInteger(value) && value >= least && value <= most ? value : null)

function entryIn(raw: unknown): AnimeWork['entry'] {
  if (!isObject(raw)) return null
  const id = whole(raw.id, 1, 2_000_000_000), title = text(raw.title)
  return id && title ? { id, title, romaji: text(raw.romaji), native: text(raw.native), names: texts(raw.names), country: text(raw.country, 4), year: whole(raw.year, 1800, 2200) } : null
}

/** What the window says of a work. Null when it has no name. */
export function readAnimeWork(raw: unknown): AnimeWork | null {
  const title = isObject(raw) ? text(raw.title) : null
  if (!isObject(raw) || !title) return null
  return { title, names: texts(raw.names), kind: isWorkKind(raw.kind) ? raw.kind : null, last: whole(raw.last, 0, 100_000) ?? 0, entry: entryIn(raw.entry) }
}

export function registerAnimeStops(ipcMain: IpcMain, service: Pick<AnimeStops, 'of'>): void {
  ipcMain.handle('anime:stop', async (_event, raw: unknown) => { const work = readAnimeWork(raw); return work && service.of(work) })
}
