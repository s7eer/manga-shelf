import type { Series } from './types'

/**
 * What a work is: manga, manhwa, manhua, another comic, or a novel. The library
 * and the Sites page sort by it, and the reader opens each the way it is read.
 */

export const WORK_KINDS = ['manga', 'manhwa', 'manhua', 'comic', 'novel'] as const
export type WorkKind = (typeof WORK_KINDS)[number]

export const isWorkKind = (value: unknown): value is WorkKind => WORK_KINDS.includes(value as WorkKind)

/** Section and filter names. */
export const KIND_NAMES: Record<WorkKind, string> = {
  manga: 'Manga', manhwa: 'Manhwa', manhua: 'Manhua', comic: 'Comics', novel: 'Novels'
}

/**
 * Who said so, the surest first: the person, the file itself (an e-book is a
 * novel), the site it is read from, AniList, MangaDex, or the look of its pages.
 */
export const KIND_SOURCES = ['you', 'file', 'site', 'anilist', 'mangadex', 'pages'] as const
export type KindSource = (typeof KIND_SOURCES)[number]

export interface KnownKind {
  kind: WorkKind
  from: KindSource
}

/** Read from a saved library: anything else than a known kind from a known source is dropped. */
export function readKnownKind(raw: unknown): KnownKind | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined
  const { kind, from } = raw as Record<string, unknown>
  return isWorkKind(kind) && KIND_SOURCES.includes(from as KindSource) ? { kind, from: from as KindSource } : undefined
}

/** The surer of two answers. What the person chose is only replaced by another choice of theirs. */
export function betterKind(old: KnownKind | undefined, fresh: KnownKind | null | undefined): KnownKind | undefined {
  if (!fresh) return old
  if (!old) return fresh
  return KIND_SOURCES.indexOf(fresh.from) <= KIND_SOURCES.indexOf(old.from) ? fresh : old
}

type KindFields = Pick<Series, 'workKind' | 'chapters'>

/** What this series is. Not known yet counts as manga; a work made of text is always a novel. */
export const kindOf = (series: KindFields): WorkKind =>
  series.chapters.some((chapter) => chapter.kind === 'text') ? 'novel' : series.workKind?.kind ?? 'manga'

/**
 * Novels never take part in what is made for manga: AniList (a novel often has
 * the title of its manga), covers and volume lookup, enlarging, page translation.
 */
export const isNovel = (series: KindFields): boolean => kindOf(series) === 'novel'

/** Manhwa and manhua are drawn as one long strip, read downwards. */
export const readsAsStrip = (kind: WorkKind): boolean => kind === 'manhwa' || kind === 'manhua'
