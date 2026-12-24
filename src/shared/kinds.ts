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

/** One work's kind in a word: on its card, and where the person chooses it. */
export const KIND_WORD: Record<WorkKind, string> = {
  manga: 'Manga', manhwa: 'Manhwa', manhua: 'Manhua', comic: 'Comic', novel: 'Novel'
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

/**
 * Does the work itself say that it is read as one long strip, downwards? A manhwa does (sites also cut it into
 * pieces of 800 x 1280, whose shape says nothing). A manhua often has ordinary pages: the readers of AniList know
 * which one is a strip. Where nothing is said, the shapes of the pictures decide (`stripFromShapes` in work-view.ts).
 */
export const readsAsStrip = (series: KindFields & Pick<Series, 'anilist'>): boolean =>
  kindOf(series) === 'manhwa' || series.anilist?.more?.strip === true

/* ---------- how a kind becomes known ---------- */

const WORDS: [RegExp, WorkKind][] = [
  [/\b(?:light|web)?[\s-]?novels?\b|رواي[ةه]|روايات/i, 'novel'],
  [/\bmanhwa\b|\bwebtoons?\b|\bkorean?\b|مانهوا|ويب\s?تون|كوري/i, 'manhwa'],
  [/\bmanhua\b|\bchinese\b|مانها(?!وا)|صيني/i, 'manhua'],
  [/\bmanga\b|\bjapanese\b|مانجا|مانغا|ياباني/i, 'manga']
]

/** The kind named in a site's own label ("النوع: مانهوا", "Type: Manhua"), or null. */
export const kindFromWords = (label: string): WorkKind | null => WORDS.find(([word]) => word.test(label))?.[1] ?? null

/**
 * What a site's word is worth. Many sites write "manga" on everything, so that
 * word proves nothing; one that says manhwa, manhua or novel knows.
 */
export const kindFromSite = (kind: WorkKind | null | undefined): KnownKind | null =>
  kind && kind !== 'manga' ? { kind, from: 'site' } : null

/** The same for a work's page on a site. MangaDex says the language a work was written in, so its "manga" does count. */
export const kindFromPage = (page: { sourceId: string; kind?: WorkKind }): KnownKind | null =>
  page.sourceId === 'mangadex' && page.kind ? { kind: page.kind, from: 'mangadex' } : kindFromSite(page.kind)

/** AniList: countryOfOrigin and format. */
export function kindFromCountry(country: string | null | undefined, format?: string | null): WorkKind | null {
  if (format === 'NOVEL') return 'novel'
  switch (country) {
    case 'JP': return 'manga'
    case 'KR': return 'manhwa'
    case 'CN': case 'TW': case 'HK': return 'manhua'
    default: return country ? 'comic' : null
  }
}

/** MangaDex: originalLanguage. */
export function kindFromLanguage(language: string | null | undefined): WorkKind | null {
  switch (language?.split('-')[0]) {
    case 'ja': return 'manga'
    case 'ko': return 'manhwa'
    case 'zh': return 'manhua'
    default: return language ? 'comic' : null
  }
}
