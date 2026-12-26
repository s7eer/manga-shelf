/**
 * AniList types, response parsing, title matching and reading-progress mapping.
 *
 * Pure functions only: the main process does the network, the renderer shows the
 * results, and every rule here can be unit-tested without Electron or a network.
 */
import { bareTitle, normalizeTitle, yearIn } from './online'

export const ANILIST_GRAPHQL = 'https://graphql.anilist.co'
export const ANILIST_DEVELOPER_URL = 'https://anilist.co/settings/developer'
export const ANILIST_PIN_REDIRECT = 'https://anilist.co/api/v2/oauth/pin'
/** Cached metadata younger than this is reused without a request (refresh is manual or weekly). */
export const ANILIST_REFRESH_MS = 7 * 24 * 60 * 60 * 1000
/** Only a certain title match may be applied without asking. */
export const ANILIST_AUTO_MATCH = 80
/** AniList allows about 30 requests a minute; keep a safe gap between starts. */
export const ANILIST_MIN_INTERVAL_MS = 2000

export const anilistAuthorizeUrl = (clientId: string): string =>
  `https://anilist.co/api/v2/oauth/authorize?client_id=${encodeURIComponent(clientId)}&response_type=token`

/** An AniList account as shown in Settings (the token itself never leaves the main process). */
export interface AniListAccount {
  id: number
  name: string
}

export interface AniListStaff {
  name: string
  /** "Story", "Art", "Story & Art", or the raw AniList role when it is something else. */
  role: string
}

/** A work that readers of another one recommend beside it. */
export interface AniListAlike {
  id: number
  title: string
  country: string | null
  coverUrl: string | null
  /** Its mark, 0 to 100, and how many readers have it on their lists. Information fetched before 1.9.7 has neither. */
  score?: number
  readers?: number
}

/** A work that is worth naming beside another one: many know it, and they like it. */
const GOOD_SCORE = 75
const MANY_READERS = 15_000
export const isGoodAlike = ({ score = 0, readers = 0 }: AniListAlike): boolean => score >= GOOD_SCORE && readers >= MANY_READERS

/** What is asked for since the library sorts by kind. Information fetched before that has none of it. */
export interface AniListMore {
  /** Where the work comes from: "JP", "KR", "CN", "TW"... */
  country: string | null
  /** Its wide key art. */
  bannerUrl: string | null
  /** The main colour of its cover, "#e4a15d". */
  color: string | null
  /** AniList's readers call it a long strip: it is read downwards. */
  strip: boolean
  /** What its readers also liked, the most recommended first. */
  alike: AniListAlike[]
}

/** One manga entry as returned by AniList (before it is stored on a series). */
export interface AniListMedia {
  id: number
  title: string
  romaji: string | null
  english: string | null
  native: string | null
  synonyms: string[]
  /** Description with the HTML removed. */
  description: string | null
  genres: string[]
  /** The highest-ranked tags, a few at most. */
  tags: string[]
  staff: AniListStaff[]
  startYear: number | null
  status: string | null
  chapters: number | null
  volumes: number | null
  averageScore: number | null
  siteUrl: string
  coverUrl: string | null
  format: string
  /** How many of its readers have it in their list: of several works of one name, nearly always the one somebody has. */
  popularity?: number | null
  more?: AniListMore
}

/** Metadata stored on a series and cached in userData. */
export interface AniListMetadata {
  id: number
  title: string
  romaji: string | null
  english: string | null
  native: string | null
  synonyms: string[]
  description: string | null
  genres: string[]
  tags: string[]
  staff: AniListStaff[]
  startYear: number | null
  status: string | null
  chapters: number | null
  volumes: number | null
  averageScore: number | null
  siteUrl: string
  coverUrl: string | null
  /** When this information was fetched (ms since the epoch). */
  updatedAt: number
  /** Match confidence 0–100; 100 = the reader chose the entry themselves. */
  confidence: number
  /** Picked by the reader: automatic lookups must not replace it. */
  manual?: boolean
  /** Per-series switch: never send this series' progress to AniList. */
  noSync?: boolean
  more?: AniListMore
}

/** What the automatic lookup returns for a title (a match only when it is certain). */
export interface AniListSearchResult {
  /** The chosen entry, or null when the candidates are not certain enough. */
  match: (AniListMetadata & { cover: AniListCover | null }) | null
  /** Candidates for the manual "Choose the right AniList entry" picker, the likeliest first; also beside a match, which can be the wrong one. */
  candidates: AniListMedia[]
  /** Chapters were counted in the reader's list on AniList for another entry than this one. */
  written?: { mediaId: number; progress: number }
}

export interface AniListCover {
  volume: number
  name: string
  /** The cover of the entry the series had before, which this one takes the place of. */
  instead?: string
}

export interface AniListQuery {
  title: string
  folderName?: string
  /** The series id, used only to store a downloaded cover in userData/covers. */
  seriesId?: string
  chapterNumbers?: number[]
  volumeCount?: number
  /** False only when the series has no custom cover: then the AniList cover may be used. */
  hasCustomCovers?: boolean
  /** The entry the series has now, and its cover: when that is the cover of this entry, it goes with it. */
  now?: { id: number; cover: string }
  /** Ignore the weekly cache (the "Refresh info" button). */
  force?: boolean
  /** False for a work somebody only looks at: the window keeps the little it needs, and the cache of the library does not grow by it. */
  keep?: false
}

export interface AniListStatus {
  /** AniList application client id (not a secret). */
  clientId: string | null
  connected: boolean
  userName: string | null
  /** Whether this computer can store the token with safeStorage. */
  secureStorage: boolean
  /** Progress updates waiting to be sent. */
  pendingSync: number
  lastSyncError: string | null
  lastSyncedAt: number | null
}

export interface AniListProgressInput {
  seriesId: string
  mediaId: number
  chapterNumbers: number[]
  readKeys: string[]
  /** The entry's chapter total from AniList, when known. */
  totalChapters: number | null
  /** Its story goes on: who has read every chapter there is, is up to date and not done. */
  ongoing?: boolean
}

export interface AniListSyncState {
  pending: number
  lastError: string | null
  lastSyncedAt: number | null
}

/* ---------- list providers ---------- */

export type ListProviderId = 'anilist' | 'myanimelist'

/**
 * A reading-list service behind one interface. AniList is implemented; the
 * MyAnimeList entry is only a placeholder so progress sync can gain a second
 * provider later without changing the queue or the settings.
 */
export interface MangaListProvider {
  id: ListProviderId
  name: string
  /** False for the MyAnimeList placeholder: nothing is sent to it yet. */
  available: boolean
}

export const ANILIST_PROVIDER: MangaListProvider = { id: 'anilist', name: 'AniList', available: true }
export const MYANIMELIST_PROVIDER: MangaListProvider = { id: 'myanimelist', name: 'MyAnimeList', available: false }

/* ---------- friendly text ---------- */

const STATUS_LABELS: Record<string, string> = {
  FINISHED: 'Finished',
  RELEASING: 'Ongoing',
  NOT_YET_RELEASED: 'Not yet released',
  CANCELLED: 'Cancelled',
  HIATUS: 'On hiatus'
}

/** Will there be more chapters? */
export const isOngoing = (status: string | null): boolean => status === 'RELEASING' || status === 'HIATUS' || status === 'NOT_YET_RELEASED'

export const anilistStatusLabel = (status: string | null): string | null =>
  status ? STATUS_LABELS[status.toUpperCase()] ?? status.toLowerCase().replace(/_/g, ' ') : null

/** "Ongoing · 2014 · 82%" style facts for the detail panel. */
export const anilistFacts = (meta: AniListMetadata): string[] => {
  const facts: string[] = []
  const status = anilistStatusLabel(meta.status)
  if (status) facts.push(status)
  if (meta.startYear) facts.push(String(meta.startYear))
  if (meta.averageScore !== null) facts.push(`${meta.averageScore}% score`)
  if (meta.volumes) facts.push(`${meta.volumes} volume${meta.volumes === 1 ? '' : 's'}`)
  if (meta.chapters) facts.push(`${meta.chapters} chapter${meta.chapters === 1 ? '' : 's'}`)
  return facts
}

/** "Story & Art: Sui Ishida" or "Story: A · Art: B"; null when AniList lists no staff. */
export function anilistAuthorLine(meta: Pick<AniListMetadata, 'staff'>): string | null {
  if (!meta.staff.length) return null
  const both = meta.staff.find((member) => /story\s*&\s*art|story and art/i.test(member.role))
  if (both) return `Story & Art: ${both.name}`
  const story = meta.staff.find((member) => /story/i.test(member.role))
  const art = meta.staff.find((member) => /^art/i.test(member.role))
  if (story && art && story.name !== art.name) return `Story: ${story.name} · Art: ${art.name}`
  const first = story ?? art ?? meta.staff[0]
  return `${first.role}: ${first.name}`
}

/* ---------- HTML ---------- */

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”'
}

const decodeEntities = (text: string): string =>
  text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] === '#') {
      const code = name[1] === 'x' || name[1] === 'X' ? Number.parseInt(name.slice(2), 16) : Number.parseInt(name.slice(1), 10)
      if (!Number.isFinite(code) || code < 9 || code > 0x10ffff) return whole
      try { return String.fromCodePoint(code) } catch { return whole }
    }
    return ENTITIES[name.toLowerCase()] ?? whole
  })

/** AniList descriptions are HTML: keep paragraphs and emphasis text, drop the markup. */
export function stripHtml(html: string): string {
  return decodeEntities(
    html
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:p|div|li|blockquote|h[1-6])>/gi, '\n\n')
      .replace(/<[^>]*>/g, '')
  )
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/* ---------- parsing ---------- */

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null

const asText = (value: unknown, max = 4000): string | null =>
  typeof value === 'string' && value.trim() ? value.replace(/\s+/g, ' ').trim().slice(0, max) : null

const asInteger = (value: unknown, min: number, max: number): number | null => {
  const n = Number(value)
  return Number.isSafeInteger(n) && n >= min && n <= max ? n : null
}

// HTTPS only. Loopback HTTP is accepted solely so the end-to-end test can serve a cover.
const httpsUrl = (value: unknown): string | null => {
  if (typeof value !== 'string') return null
  if (/^https:\/\/[^\s"'<>]+$/i.test(value) || /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d{1,5})?\/[^\s"'<>]*$/i.test(value)) {
    return value.slice(0, 500)
  }
  return null
}

const uniqueText = (values: unknown[], max: number, maxLength = 60): string[] => {
  const seen = new Set<string>()
  const out: string[] = []
  for (const value of values) {
    const text = asText(value, maxLength)
    if (!text) continue
    const key = text.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(text)
    if (out.length >= max) break
  }
  return out
}

const cleanStaff = (value: unknown): AniListStaff[] => {
  const edges = (record(value)?.edges)
  if (!Array.isArray(edges)) return []
  const staff: AniListStaff[] = []
  const seen = new Set<string>()
  for (const edge of edges) {
    const item = record(edge)
    const node = record(item?.node)
    const name = asText(record(node?.name)?.full, 80)
    const rawRole = asText(item?.role, 40)
    if (!name || !rawRole) continue
    let role = rawRole
    if (/story\s*&\s*art|story and art/i.test(rawRole)) role = 'Story & Art'
    else if (/\bstory\b/i.test(rawRole)) role = 'Story'
    else if (/^art\b/i.test(rawRole)) role = 'Art'
    const key = `${name}|${role}`.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    staff.push({ name, role })
    if (staff.length >= 4) break
  }
  return staff
}

/** A two-letter country, or null. */
const asCountry = (value: unknown): string | null => (typeof value === 'string' && /^[A-Z]{2}$/.test(value) ? value : null)
const asColor = (value: unknown): string | null => (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : null)
const MOST_ALIKE = 12

const cleanAlike = (raw: readonly unknown[]): AniListAlike[] => {
  const seen = new Set<number>()
  return raw.flatMap((value): AniListAlike[] => {
    const item = record(value)
    const id = asInteger(item?.id, 1, 2_000_000_000)
    const title = asText(item?.title, 200)
    if (!id || !title || seen.has(id)) return []
    seen.add(id)
    const score = asInteger(item?.score ?? Number.NaN, 0, 100), readers = asInteger(item?.readers ?? Number.NaN, 0, 100_000_000)
    return [{ id, title, country: asCountry(item?.country), coverUrl: httpsUrl(item?.coverUrl), ...(score === null ? {} : { score }), ...(readers === null ? {} : { readers }) }]
  }).slice(0, MOST_ALIKE)
}

/** For adults only, or known for little else than what it shows. */
const KNOWN_ALL_THE_SAME = 40_000
const isExplicit = (media: Record<string, unknown>): boolean => {
  const genres = Array.isArray(media.genres) ? media.genres : []
  return media.isAdult === true || genres.includes('Hentai') || (genres.includes('Ecchi') && !(Number(media.popularity) >= KNOWN_ALL_THE_SAME))
}

/** From a GraphQL media node; undefined when the question did not ask for it. */
export function parseAniListMore(raw: unknown): AniListMore | undefined {
  const node = record(raw)
  if (!node || !('countryOfOrigin' in node)) return undefined
  const tags = Array.isArray(node.tags) ? node.tags.map(record) : []
  const nodes = record(node.recommendations)?.nodes
  return {
    country: asCountry(node.countryOfOrigin),
    bannerUrl: httpsUrl(node.bannerImage),
    color: asColor(record(node.coverImage)?.color),
    strip: tags.some((tag) => tag?.name === 'Long Strip' && Number(tag.rank) >= 50),
    alike: cleanAlike((Array.isArray(nodes) ? nodes : []).map((entry) => {
      const media = record(record(entry)?.mediaRecommendation)
      const title = record(media?.title)
      return media?.type === 'MANGA' && media.format !== 'NOVEL' && !isExplicit(media)
        ? { id: media.id, title: asText(title?.english) ?? title?.romaji, country: media.countryOfOrigin, coverUrl: record(media.coverImage)?.large, score: media.averageScore, readers: media.popularity }
        : null
    }))
  }
}

/** The same, read back from disk: anything malformed is dropped. */
function normalizeMore(raw: unknown): AniListMore | undefined {
  const value = record(raw)
  return value ? {
    country: asCountry(value.country),
    bannerUrl: httpsUrl(value.bannerUrl),
    color: asColor(value.color),
    strip: value.strip === true,
    alike: cleanAlike(Array.isArray(value.alike) ? value.alike : [])
  } : undefined
}
const moreField = (more: AniListMore | undefined): { more?: AniListMore } => (more ? { more } : {})

/** Several entries by id (see ANILIST_MORE_QUERY): id → what is known about it now. */
export function parseAniListMoreBody(body: unknown): Map<number, AniListMore> {
  const media = record(record(record(body)?.data)?.Page)?.media
  const found = new Map<number, AniListMore>()
  for (const node of Array.isArray(media) ? media : []) {
    const id = asInteger(record(node)?.id, 1, 2_000_000_000)
    const more = parseAniListMore(node)
    if (id && more) found.set(id, more)
  }
  return found
}

/** One media node from a GraphQL response, or null when it is not a usable manga entry. */
export function parseAniListMediaNode(raw: unknown): AniListMedia | null {
  const node = record(raw)
  if (!node) return null
  const id = asInteger(node.id, 1, 2_000_000_000)
  if (!id) return null
  const titles = record(node.title) ?? {}
  const romaji = asText(titles.romaji, 200)
  const english = asText(titles.english, 200)
  const native = asText(titles.native, 200)
  const title = english ?? romaji ?? native
  if (!title) return null
  const cover = record(node.coverImage) ?? {}
  const start = record(node.startDate) ?? {}
  const tags = Array.isArray(node.tags)
    ? node.tags
        .map((tag) => record(tag))
        .filter((tag): tag is Record<string, unknown> => !!tag && tag.isMediaSpoiler !== true && !!asText(tag.name, 40))
        .sort((a, b) => (Number(b.rank) || 0) - (Number(a.rank) || 0))
        .map((tag) => asText(tag.name, 40) as string)
    : []
  const format = (asText(node.format, 20) ?? '').toUpperCase()
  return {
    id,
    title,
    romaji,
    english,
    native,
    synonyms: Array.isArray(node.synonyms) ? uniqueText(node.synonyms, 8, 200) : [],
    description: typeof node.description === 'string' ? stripHtml(node.description).slice(0, 4000) || null : null,
    genres: Array.isArray(node.genres) ? uniqueText(node.genres, 8, 40) : [],
    tags: uniqueText(tags, 5, 40),
    staff: cleanStaff(node.staff),
    startYear: asInteger(start.year, 1800, 2200),
    status: asText(node.status, 30)?.toUpperCase() ?? null,
    chapters: asInteger(node.chapters, 1, 100_000),
    volumes: asInteger(node.volumes, 1, 10_000),
    averageScore: asInteger(node.averageScore, 0, 100),
    siteUrl: httpsUrl(node.siteUrl) ?? `https://anilist.co/manga/${id}`,
    coverUrl: httpsUrl(cover.extraLarge) ?? httpsUrl(cover.large) ?? httpsUrl(cover.medium),
    format: format || 'MANGA',
    ...(node.popularity !== undefined ? { popularity: asInteger(node.popularity, 0, 2_000_000_000) } : {}),
    ...moreField(parseAniListMore(node))
  }
}

/** Media results from a Page search; only manga (and one-shots) are kept. */
export function parseAniListSearchBody(body: unknown): AniListMedia[] {
  const media = record(record(record(body)?.data)?.Page)?.media
  if (!Array.isArray(media)) return []
  return media
    .map(parseAniListMediaNode)
    .filter((item): item is AniListMedia => !!item && (item.format === 'MANGA' || item.format === 'ONE_SHOT'))
}

/** A single Media response (by id). */
export function parseAniListMediaBody(body: unknown): AniListMedia | null {
  return parseAniListMediaNode(record(record(body)?.data)?.Media)
}

export function parseAniListViewer(body: unknown): AniListAccount | null {
  const viewer = record(record(record(body)?.data)?.Viewer)
  if (!viewer) return null
  const id = asInteger(viewer.id, 1, 2_000_000_000)
  const name = asText(viewer.name, 40)
  if (!id || !name) return null
  return { id, name }
}

/** The reader's current AniList list entry (needs a token). */
export function parseAniListEntry(body: unknown): { progress: number; status: string | null } | null {
  const entry = record(record(record(record(body)?.data)?.Media)?.mediaListEntry)
  if (!entry) return null
  const progress = asInteger(entry.progress, 0, 100_000) ?? 0
  return { progress, status: asText(entry.status, 30)?.toUpperCase() ?? null }
}

/** Turn a media result into the metadata stored on a series. */
export function toAniListMetadata(media: AniListMedia, confidence: number, now = Date.now()): AniListMetadata {
  return {
    id: media.id,
    title: media.title,
    romaji: media.romaji,
    english: media.english,
    native: media.native,
    synonyms: [...media.synonyms],
    description: media.description,
    genres: [...media.genres],
    tags: [...media.tags],
    staff: media.staff.map((member) => ({ ...member })),
    startYear: media.startYear,
    status: media.status,
    chapters: media.chapters,
    volumes: media.volumes,
    averageScore: media.averageScore,
    siteUrl: media.siteUrl,
    coverUrl: media.coverUrl,
    updatedAt: now,
    confidence: Math.max(0, Math.min(100, Math.round(confidence))),
    ...moreField(media.more)
  }
}

/** Rebuild metadata loaded from disk; malformed values are dropped, never trusted. */
export function normalizeAniListMetadata(raw: unknown): AniListMetadata | null {
  const value = record(raw)
  if (!value) return null
  const id = asInteger(value.id, 1, 2_000_000_000)
  const title = asText(value.title, 200)
  if (!id || !title) return null
  const staff = Array.isArray(value.staff)
    ? value.staff.map((member) => {
        const item = record(member)
        const name = asText(item?.name, 80)
        const role = asText(item?.role, 40)
        return name && role ? { name, role } : null
      }).filter((member): member is AniListStaff => !!member).slice(0, 4)
    : []
  return {
    id,
    title,
    romaji: asText(value.romaji, 200),
    english: asText(value.english, 200),
    native: asText(value.native, 200),
    synonyms: Array.isArray(value.synonyms) ? uniqueText(value.synonyms, 8, 200) : [],
    description: typeof value.description === 'string' ? value.description.slice(0, 4000) : null,
    genres: Array.isArray(value.genres) ? uniqueText(value.genres, 8, 40) : [],
    tags: Array.isArray(value.tags) ? uniqueText(value.tags, 5, 40) : [],
    staff,
    startYear: asInteger(value.startYear, 1800, 2200),
    status: asText(value.status, 30)?.toUpperCase() ?? null,
    chapters: asInteger(value.chapters, 1, 100_000),
    volumes: asInteger(value.volumes, 1, 10_000),
    averageScore: asInteger(value.averageScore, 0, 100),
    siteUrl: httpsUrl(value.siteUrl) ?? `https://anilist.co/manga/${id}`,
    coverUrl: httpsUrl(value.coverUrl),
    updatedAt: asInteger(value.updatedAt, 0, Number.MAX_SAFE_INTEGER) ?? 0,
    confidence: asInteger(value.confidence, 0, 100) ?? 0,
    ...(value.manual === true ? { manual: true } : {}),
    ...(value.noSync === true ? { noSync: true } : {}),
    ...moreField(normalizeMore(value.more))
  }
}

/** The media view of stored metadata, for pickers and cache reloads. */
export const mediaFromMetadata = (metadata: AniListMetadata): AniListMedia => ({
  id: metadata.id,
  title: metadata.title,
  romaji: metadata.romaji,
  english: metadata.english,
  native: metadata.native,
  synonyms: [...metadata.synonyms],
  description: metadata.description,
  genres: [...metadata.genres],
  tags: [...metadata.tags],
  staff: metadata.staff.map((member) => ({ ...member })),
  startYear: metadata.startYear,
  status: metadata.status,
  chapters: metadata.chapters,
  volumes: metadata.volumes,
  averageScore: metadata.averageScore,
  siteUrl: metadata.siteUrl,
  coverUrl: metadata.coverUrl,
  format: 'MANGA',
  ...moreField(metadata.more)
})

/* ---------- title matching ---------- */

const wordsOf = (text: string): string[] =>
  text.normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9]+/).filter((word) => word.length > 1)

const overlap = (a: readonly string[], b: readonly string[]): number => {
  if (!a.length || !b.length) return 0
  const left = new Set(a)
  const right = new Set(b)
  let common = 0
  for (const word of left) if (right.has(word)) common++
  return common / Math.max(left.size, right.size)
}

export interface AniListMatchInfo {
  title: string
  folderName?: string
  chapterNumbers?: readonly number[]
  volumeCount?: number
}

/** All names one AniList entry carries, for matching. */
export const anilistNames = (media: Pick<AniListMedia, 'title' | 'romaji' | 'english' | 'native' | 'synonyms'>): string[] =>
  [media.title, media.romaji, media.english, media.native, ...media.synonyms].filter((name): name is string => !!name)

/** What the work is called here, and the same without what programs write around a name: "Monster (1994)" is Monster. */
const namesAsked = ({ title, folderName = '' }: AniListMatchInfo): string[] => [title, folderName].flatMap((name) => [name, bareTitle(name)]).filter(Boolean)

/**
 * How certainly an AniList entry is this series, 0–100.
 *
 * Only a normalized exact name match scores 80+, so a look-alike ("Tokyo Ghoul"
 * for a folder called "Tokyo Ghoul:re") is offered for review but never applied
 * automatically. Lists that treat a translation as a different entry therefore
 * stay in the picker instead of silently changing the reader's manga.
 */
export function scoreAniListCandidate(media: AniListMedia, info: AniListMatchInfo): number {
  const queryKeys = [...new Set(namesAsked(info).map(normalizeTitle))].filter(Boolean)
  let best = 0
  for (const name of anilistNames(media)) {
    const key = normalizeTitle(name)
    if (!key) continue
    for (const query of queryKeys) {
      let score = 0
      if (key === query) score = 100
      else if ((key.startsWith(query) || query.startsWith(key)) && Math.min(key.length, query.length) >= 5) {
        score = Math.abs(key.length - query.length) <= 2 ? 75 : 55
      } else if (key.includes(query) || query.includes(key)) {
        score = Math.min(key.length, query.length) >= 5 ? 45 : 0
      } else {
        const shared = overlap(wordsOf(name), wordsOf(info.title))
        if (shared >= 0.8) score = 60
        else if (shared >= 0.6) score = 40
      }
      if (score > best) best = score
    }
  }
  if (best <= 0) return 0
  // A matching chapter or volume total is a useful tie-breaker, not a reason to trust a wrong title.
  const wholeChapters = info.chapterNumbers?.filter(Number.isInteger).length ?? 0
  if (media.volumes && info.volumeCount && media.volumes === info.volumeCount) best += 4
  if (media.chapters && wholeChapters && Math.abs(media.chapters - wholeChapters) <= 1) best += 4
  return Math.max(0, Math.min(100, best))
}

/** Whole chapters there are here. An entry of a finished work with far fewer is another work of that name; a few more can be extras, or chapters that were cut in two. */
const wholeChapters = (info: AniListMatchInfo): number => new Set(info.chapterNumbers?.filter((number) => Number.isInteger(number) && number > 0)).size
const isTooShort = ({ chapters }: AniListMedia, here: number, slack = 1.15): boolean => chapters !== null && here > chapters * slack + 3

/** So many times as popular as the next one of its name (as a power of two), or as good a sign. */
const CLEAR_LEAD = 3
/** When several share a name, one that hardly anybody reads needs another sign that it is meant. */
const WELL_KNOWN = 1000
const plain = (name: string): string => name.trim().toLowerCase()

/** How likely it is that somebody who has a work of this name means this entry. Doubles its readers = one more. */
function likelihood(media: AniListMedia, confidence: number, info: AniListMatchInfo): number {
  const asked = new Set(namesAsked(info).map(plain))
  const keys = new Set([...asked].map(normalizeTitle))
  const titles = [media.english, media.romaji, media.native].filter((name): name is string => !!name)
  // "Ares" is the title of one work, and one of the other names of another.
  const named = confidence < ANILIST_AUTO_MATCH ? -4
    : titles.some((name) => asked.has(plain(name))) ? 3 : media.synonyms.some((name) => asked.has(plain(name))) ? 2 : titles.some((name) => keys.has(normalizeTitle(name))) ? 1 : 0
  const here = wholeChapters(info)
  // That both have one chapter says nothing; that both have 94 says it all.
  const sameLength = media.chapters && Math.abs(media.chapters - here) <= 1 ? Math.min(5, Math.log2(media.chapters)) : 0
  const year = yearIn(info.title) ?? yearIn(info.folderName ?? '')
  return Math.log2((media.popularity ?? 0) + 1) + named + sameLength + (year !== null && media.startYear === year ? 5 : 0)
}

/** These entries with the likeliest first; those that carry no name of the work stand at the end, as AniList gave them. */
export function rankAniListMedia(media: readonly AniListMedia[], info: AniListMatchInfo): { media: AniListMedia; confidence: number; likelihood: number }[] {
  const here = wholeChapters(info)
  return media.map((item) => {
    const confidence = scoreAniListCandidate(item, info)
    return { media: item, confidence, likelihood: confidence <= 0 ? -100 : likelihood(item, confidence, info) - (isTooShort(item, here) ? 50 : 0) }
  }).sort((a, b) => b.likelihood - a.likelihood)
}

/**
 * The entry this work most likely is, with how surely it carries its name; null when nothing does. `certain` when it may be
 * taken without asking. Five works are called "Orange" and nine "Happiness": then the number of chapters and of readers
 * has to say clearly which one is meant, or the person is asked.
 */
export function pickAniListMedia(
  media: readonly AniListMedia[],
  info: AniListMatchInfo
): { media: AniListMedia; confidence: number; certain: boolean } | null {
  const [best, next] = rankAniListMedia(media, info).filter(({ confidence }) => confidence > 0)
  if (!best) return null
  const { media: item, confidence } = best
  const here = wholeChapters(info)
  const isAlone = media.filter((other) => scoreAniListCandidate(other, info) >= ANILIST_AUTO_MATCH).length === 1
  const year = yearIn(info.title) ?? yearIn(info.folderName ?? '')
  const isProven = (item.popularity ?? 0) >= WELL_KNOWN || (item.chapters !== null && item.chapters > 9 && Math.abs(item.chapters - here) <= 1) || (year !== null && item.startYear === year)
  return {
    media: item, confidence,
    certain: confidence >= ANILIST_AUTO_MATCH && (!next || best.likelihood - next.likelihood >= CLEAR_LEAD) && (isAlone ? !isTooShort(item, here, 1.5) : isProven)
  }
}

/**
 * Search words for AniList: "TokyoGhoulRe" → "Tokyo Ghoul Re". Only a name in one piece is taken apart: AniList knows
 * nothing called "Jo Jo's Bizarre Adventure".
 */
export function anilistSearchTerm(title: string): string {
  const words = title.replace(/[_.]+/g, ' ').replace(/\s+/g, ' ').trim()
  return (words.includes(' ') ? words : words.replace(/([a-z])([A-Z])/g, '$1 $2')).slice(0, 100)
}

/** The entry a pasted address of AniList leads to: "https://anilist.co/manga/65573/orange/". */
export function anilistIdIn(text: string): number | null {
  const id = /^\s*(?:https?:\/\/)?(?:www\.)?anilist\.co\/manga\/(\d{1,9})(?:[/?#].*)?\s*$/i.exec(text)
  return id ? Number(id[1]) : null
}

/** What a series keeps of its former entry when it gets this one: that nothing is to be sent for it. */
export const withSyncChoice = (metadata: AniListMetadata, before: AniListMetadata | undefined): AniListMetadata =>
  (before?.noSync ? { ...metadata, noSync: true } : { ...metadata })

/* ---------- reading progress ---------- */

/**
 * Highest finished whole chapter number. Fractional extras (31.5) never count:
 * AniList progress is a whole chapter number.
 */
export function highestFinishedWholeChapter(chapterNumbers: readonly number[], readKeys: readonly string[]): number {
  const read = new Set(readKeys)
  let highest = 0
  for (const number of chapterNumbers) {
    if (!Number.isInteger(number) || number < 1) continue
    if (!read.has(String(number))) continue
    if (number > highest) highest = number
  }
  return highest
}

/** True when every chapter in the folder (fractional extras included) has been read. */
export const allChaptersRead = (chapterNumbers: readonly number[], readKeys: readonly string[]): boolean => {
  const read = new Set(readKeys)
  const whole = chapterNumbers.filter((number) => Number.isFinite(number))
  return whole.length > 0 && whole.every((number) => read.has(String(number)))
}

/**
 * The list status to send: COMPLETED once the AniList chapter total is reached
 * (or the whole local folder of a finished story is read and no total is known), otherwise CURRENT.
 */
export function anilistProgressStatus(
  progress: number,
  totalChapters: number | null,
  chapterNumbers: readonly number[] = [],
  readKeys: readonly string[] = [],
  ongoing = false
): 'CURRENT' | 'COMPLETED' {
  if (totalChapters && progress >= totalChapters) return 'COMPLETED'
  if (totalChapters === null && !ongoing && allChaptersRead(chapterNumbers, readKeys)) return 'COMPLETED'
  return 'CURRENT'
}

/** What to send for one series, or null when there is nothing to sync yet. */
export function anilistSyncTarget(input: AniListProgressInput): { progress: number; status: 'CURRENT' | 'COMPLETED' } | null {
  const progress = highestFinishedWholeChapter(input.chapterNumbers, input.readKeys)
  if (progress < 1) return null
  return {
    progress,
    status: anilistProgressStatus(progress, input.totalChapters, input.chapterNumbers, input.readKeys, input.ongoing)
  }
}

/** Cache freshness for the weekly metadata refresh. */
export const anilistCacheFresh = (fetchedAt: number, now = Date.now()): boolean =>
  Number.isFinite(fetchedAt) && fetchedAt > 0 && now - fetchedAt < ANILIST_REFRESH_MS && fetchedAt <= now + 5 * 60 * 1000
