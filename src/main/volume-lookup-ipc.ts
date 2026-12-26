/** What the window asks of the sites about a work of the library: covers of its volumes, and which chapters are in which volume. */
import type { IpcMain } from 'electron'
import { lookupFailure, type LookupResult } from '../shared/online'
import type { CoverWish, SplitWish, WantedVolumes } from '../shared/volume-lists'
import { classifyError } from './lookup'
import type { VolumeLookup } from './volume-lookup'

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const nameIn = (value: unknown): string => (typeof value === 'string' ? value.trim().slice(0, 200) : '')
const numbersIn = (value: unknown, fits: (number: number) => boolean, most: number): number[] =>
  [...new Set((Array.isArray(value) ? value : []).filter((number): number is number => typeof number === 'number' && Number.isFinite(number) && fits(number)))].slice(0, most)

function wantedIn(raw: Record<string, unknown>): WantedVolumes | null {
  const title = nameIn(raw.title), folderName = nameIn(raw.folderName), anilistId = Number(raw.anilistId)
  const aliases = (Array.isArray(raw.aliases) ? raw.aliases : []).map(nameIn).filter(Boolean).slice(0, 10)
  return title ? { title, ...(folderName ? { folderName } : {}), ...(aliases.length ? { aliases } : {}), ...(Number.isSafeInteger(anilistId) && anilistId > 0 ? { anilistId } : {}) } : null
}

export function readCoverWish(raw: unknown): CoverWish | null {
  if (!isObject(raw) || typeof raw.seriesId !== 'string' || !/^[A-Za-z0-9-]{1,80}$/.test(raw.seriesId)) return null
  const wanted = wantedIn(raw), volumes = numbersIn(raw.volumes, (volume) => Number.isInteger(volume) && volume >= 1 && volume <= 9999, 500)
  return wanted && volumes.length ? { ...wanted, seriesId: raw.seriesId, volumes } : null
}

export function readSplitWish(raw: unknown): SplitWish | null {
  const wanted = isObject(raw) ? wantedIn(raw) : null
  const chapterNumbers = isObject(raw) ? numbersIn(raw.chapterNumbers, (number) => number >= 0 && number <= 99_999, 5000) : []
  return wanted && chapterNumbers.length ? { ...wanted, chapterNumbers, ...((raw as Record<string, unknown>).numbered === true ? { numbered: true } : {}) } : null
}

/** Every answer is a result, never an exception. */
export function registerVolumeLookup(ipcMain: Pick<IpcMain, 'handle'>, lookup: () => VolumeLookup): void {
  const answer = <Wish, Found>(channel: string, read: (raw: unknown) => Wish | null, ask: (wish: Wish, raw: unknown) => Promise<LookupResult<Found>>): void => {
    ipcMain.handle(channel, async (_event, raw: unknown): Promise<LookupResult<Found>> => {
      const wish = read(raw)
      if (!wish) return { ok: false, error: 'server', message: 'That request was not valid.' }
      return ask(wish, raw).catch((error) => { console.error('Sites could not be asked about volumes', error); return lookupFailure(classifyError(error)) })
    })
  }
  answer('volumes:missing-covers', readCoverWish, (wish) => lookup().fillMissingCovers(wish))
  answer('volumes:split', readSplitWish, (wish) => lookup().findVolumeSplit(wish))
  answer('volumes:sharpen-covers', readCoverWish, (wish, raw) => {
    const { files } = raw as { files?: unknown }
    return lookup().sharpenCovers({ ...wish, files: Object.fromEntries(Object.entries(isObject(files) ? files : {}).filter((entry): entry is [string, string] => typeof entry[1] === 'string')) })
  })
}
