import { useSyncExternalStore } from 'react'
import { USUAL_PACE } from './pace'

/**
 * How the person likes to read novels: paper, letters, column, the voice, and how fast they read. One
 * look for every novel, as eyes do not change with the book. Kept in this window's storage and not in
 * the library file: an older version of the app would drop it there.
 */

export const PAPERS = ['black', 'dark', 'sepia', 'light'] as const
export type Paper = (typeof PAPERS)[number]
export const COLUMNS = ['narrow', 'medium', 'wide'] as const
export type Column = (typeof COLUMNS)[number]
/** Width of the column, in letter sizes: larger letters get a wider column, and a line keeps its number of words. */
export const COLUMN_WIDTH: Record<Column, number> = { narrow: 27, medium: 34, wide: 46 }

export const SIZES = { least: 14, most: 44, step: 2 } as const
export const LINES = { least: 1.3, most: 2.5, step: 0.1 } as const
/** Speeds as they sound. */
export const SPEEDS = [0.75, 1, 1.25, 1.5, 2] as const
export type Speed = (typeof SPEEDS)[number]

export interface NovelPrefs {
  paper: Paper
  /** Letter size in pixels, as a Latin book face looks at it. Arabic faces are drawn larger to match (see faces.ts). */
  size: number
  /** Line height, in letter sizes. */
  line: number
  column: Column
  speed: Speed
  /** The voice chosen for a language ("ar"), by its address. */
  voices: Record<string, string>
  /** Words a minute, learned while reading (see pace.ts). */
  pace: { rtl: number; ltr: number }
}

export const DEFAULT_PREFS: NovelPrefs = { paper: 'black', size: 22, line: 1.8, column: 'medium', speed: 1, voices: {}, pace: { ...USUAL_PACE } }

const KEY = 'manga-shelf.novel'

const oneOf = <T,>(list: readonly T[], value: unknown, fallback: T): T => (list.includes(value as T) ? (value as T) : fallback)
const within = (value: unknown, least: number, most: number, fallback: number): number =>
  (typeof value === 'number' && Number.isFinite(value) ? Math.min(most, Math.max(least, value)) : fallback)

/** Any value as sound preferences; what is not usable falls back to the usual choice. */
export function readNovelPrefs(value: unknown): NovelPrefs {
  const raw = (value && typeof value === 'object' ? value : {}) as Partial<Record<keyof NovelPrefs, unknown>>
  const pace = (raw.pace && typeof raw.pace === 'object' ? raw.pace : {}) as { rtl?: unknown; ltr?: unknown }
  return {
    paper: oneOf(PAPERS, raw.paper, DEFAULT_PREFS.paper),
    size: Math.round(within(raw.size, SIZES.least, SIZES.most, DEFAULT_PREFS.size)),
    line: Math.round(within(raw.line, LINES.least, LINES.most, DEFAULT_PREFS.line) * 10) / 10,
    column: oneOf(COLUMNS, raw.column, DEFAULT_PREFS.column),
    speed: oneOf(SPEEDS, raw.speed, DEFAULT_PREFS.speed),
    voices: Object.fromEntries(Object.entries(raw.voices && typeof raw.voices === 'object' ? raw.voices : {})
      .filter((entry): entry is [string, string] => /^[a-z]{2,3}$/.test(entry[0]) && typeof entry[1] === 'string' && entry[1].length < 300)),
    pace: { rtl: Math.round(within(pace.rtl, 40, 900, USUAL_PACE.rtl)), ltr: Math.round(within(pace.ltr, 40, 900, USUAL_PACE.ltr)) }
  }
}

let current: NovelPrefs | null = null
const listeners = new Set<() => void>()

export function novelPrefs(): NovelPrefs {
  if (!current) {
    let saved: unknown = null
    try { saved = JSON.parse(window.localStorage.getItem(KEY) ?? 'null') } catch { /* the usual look */ }
    current = readNovelPrefs(saved)
  }
  return current
}

export function setNovelPrefs(change: Partial<NovelPrefs>): void {
  current = readNovelPrefs({ ...novelPrefs(), ...change })
  try {
    window.localStorage.setItem(KEY, JSON.stringify(current))
  } catch { /* It still holds for this visit. */ }
  for (const listener of listeners) listener()
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useNovelPrefs = (): NovelPrefs => useSyncExternalStore(subscribe, novelPrefs)
