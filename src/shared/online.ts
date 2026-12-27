/**
 * Types and friendly messages for the optional online lookup ("smart add").
 * All network requests happen in the main process; the renderer only sees these shapes.
 */
import type { AniListSearchResult } from './anilist'
import { isEditionName } from './editions'

export type LookupErrorCode =
  | 'offline'
  | 'timeout'
  | 'bad-key'
  | 'no-key'
  | 'rate-limited'
  | 'not-found'
  | 'no-site'
  | 'server'
  | 'cancelled'
  | 'no-secure-storage'
  | 'invalid-key-format'
  | 'unauthorized'
  | 'no-client-id'
  | 'human-check'
  | 'explicit'
  | 'locked'
  | 'moved'
  | 'down'
  | 'certificate'
  | 'refused'
  | 'closed'
  | 'other-page'

/** Nobody answers at the moment, and nobody will for the next work either. */
export const isNoAnswer = (code: string | null): boolean => code === 'offline' || code === 'timeout' || code === 'rate-limited'
/** To be asked again another time: there was no answer, or only that the site is out of order. AniList is, for hours, now and then. */
export const isForLater = (code: string | null): boolean => isNoAnswer(code) || code === 'server' || code === 'down'

/** `movedTo`: the address a site leads to now, when `error` is 'moved'. */
export type LookupResult<T> = { ok: true; value: T } | { ok: false; error: LookupErrorCode; message: string; movedTo?: string }

/** One ComicVine volume (a series run) offered in the candidate picker. */
export interface OnlineCandidate {
  id: number
  name: string
  startYear: number | null
  publisher: string | null
  issueCount: number
  /** Small cover image as a data: URL (null when it could not be loaded). */
  thumbnail: string | null
}

/** One issue cover of the chosen ComicVine volume, mapped to a volume number. */
export interface IssueCover {
  volume: number
  /** Full-size cover URL; stays in the main process (the renderer never asks to fetch URLs). */
  imageUrl: string
}

/** Where a series' chapter-to-volume split came from: the table of the app, Wikipedia, one of one's own sites, or somebody typed it. */
export const VOLUME_MAP_SOURCES = ['known', 'wikipedia', 'site', 'manual'] as const
export type VolumeMapSource = (typeof VOLUME_MAP_SOURCES)[number]
export const isVolumeMapSource = (value: unknown): value is VolumeMapSource => VOLUME_MAP_SOURCES.includes(value as VolumeMapSource)
/** Read from a library: a word this version does not know is the name of a site, from a version that had some of its own. */
export const readVolumeMapSource = (raw: unknown): VolumeMapSource | undefined => (isVolumeMapSource(raw) ? raw : typeof raw === 'string' && raw ? 'site' : undefined)

export interface VolumeSplitFound {
  /** Whole chapters per volume. */
  volumeMap: number[]
  /** Wikipedia page title the split came from. */
  source: string
  /** What the list is called there. A spin-off is found on the page of its parent, whose list is not its own. */
  names: string[]
}

export interface OnlineSearch {
  hasKey: boolean
  candidates: LookupResult<OnlineCandidate[]> | null
  split: LookupResult<VolumeSplitFound | null>
  /** AniList metadata (no account needed); null when that lookup could not run. */
  anilist?: LookupResult<AniListSearchResult> | null
  /** What was looked for in place of a title in Arabic or other letters: the work's name in Latin ones. */
  name?: string
}

export interface ComicVineStatus {
  keySet: boolean
  secureStorage: boolean
}

export interface CoverDownloadProgress {
  jobId: string
  done: number
  total: number
}

export interface CoverDownloadResult {
  /** volume number (as a string) → stored cover file name. */
  covers: Record<string, string>
  failed: number
}

const MESSAGES: Record<LookupErrorCode, string> = {
  offline: "You seem to be offline. Check your internet connection and try again. You can still add the series without online info.",
  timeout: 'The site took too long to answer. Try again in a moment.',
  'bad-key': 'ComicVine did not accept the key. Check that you copied all of it in Settings.',
  'no-key': 'Covers need a free ComicVine key. You can add one in Settings.',
  'rate-limited': 'The site asked us to slow down. Wait a few minutes and try again.',
  'not-found': 'Nothing was found online for this title. Try a shorter or English title.',
  'no-site': 'You have not added this site. Add it, and its series open again.',
  server: 'The site could not answer. Try again later.',
  cancelled: 'Cancelled — nothing was changed.',
  'no-secure-storage': "This computer can't store the key securely, so it was not saved.",
  'invalid-key-format': "That doesn't look like a ComicVine key. It is a long string of letters and numbers.",
  unauthorized: 'AniList did not accept the saved sign-in. Sign in to AniList again in Settings.',
  'no-client-id': 'Add your AniList app client ID in Settings first.',
  'human-check': 'This site asks visitors to prove they are human, so Manga Shelf can’t read it. Open it in your browser instead.',
  explicit: 'This series is sexually explicit, so Manga Shelf doesn’t open it.',
  locked: 'This chapter is locked on its site. It may need an account there, or open later.',
  moved: 'This site has a new address now. Add it in Sites; the series you follow there stay.',
  down: 'The site is down or being repaired at the moment. Try again later.',
  certificate: 'This site cannot prove that it is the real one (its certificate is not valid), so the app does not open it.',
  refused: 'The site does not let Manga Shelf read this. It may still open in your browser.',
  closed: 'This site has closed.',
  'other-page': 'Another page is at this address now. The site may have moved or closed, or your internet provider may block it.'
}

export const lookupMessage = (code: LookupErrorCode): string => MESSAGES[code]

export const lookupFailure = <T>(error: LookupErrorCode): LookupResult<T> => ({ ok: false, error, message: MESSAGES[error] })

/** The sentences above speak of looking a title up. Somebody who wants to read on a site has asked for something else. */
const AT_A_SITE: Partial<Record<LookupErrorCode, string>> = {
  offline: 'The site could not be reached. Without a connection, you can still open what you read or saved before.',
  'not-found': 'The site does not have this page any more.'
}
export const siteFailure = <T>(error: LookupErrorCode, movedTo?: string): LookupResult<T> => (movedTo
  ? { ok: false, error, message: `This site has a new address now: ${new URL(movedTo).host}. Add it in Sites; the series you follow there stay.`, movedTo }
  : { ok: false, error, message: AT_A_SITE[error] ?? MESSAGES[error] })

/**
 * "tokyoghoulre", for comparing titles. A title in another alphabet keeps its letters: without them every Arabic title was
 * the same one, "", and "قاتل الشياطين 2" was "2". What stands in other letters beside a Latin title does not count. Letters
 * that people write in two ways are one: "العمالقه" is "العمالقة".
 */
export function normalizeTitle(text: string): string {
  const plain = text.normalize('NFKD').toLowerCase().replace(/[\p{M}\u0640]+/gu, '').replace(/^the\s+/, '').replace(/[^\p{L}\p{N}]+/gu, '').replace(/ة/g, 'ه').replace(/[ىی]/g, 'ي')
  const latin = plain.replace(/[^a-z0-9]+/g, '')
  return plain.replace(/[a-z\p{N}]+/gu, '').length > latin.replace(/\d+/g, '').length ? plain : latin
}

/** The way a folder is made, not what is in it: "Complete", "2003-2015". The words for versions and languages are in editions.ts. */
const HOW_MADE = /^(?:completed?|ongoing|finished|omnibus|batch|scanlations?|fan[- ]colou?red|(?:19|20)\d\d(?:\s?[-–~]\s?(?:(?:19|20)\d\d)?)?|(?:مكتمل|مستمر|كامل)[ةه]?)$/iu
const RANGE_BEHIND = /\s+(?:v(?:ol(?:ume)?s?)?|ch?(?:apters?|ap)?)\.?\s?\d+(?:\.\d+)?(?:\s?[-–~+]\s?(?:v|ch?)?\.?\d+(?:\.\d+)?)?$/i

/**
 * A title without what programs and people write around it: "[Lamp Scans] One Piece", "Monster (1994)", "Vagabond [EN]",
 * "Naruto v01-v72 (2003-2015) (Digital)". Nobody online knows a work by such a name. What stands in round brackets can
 * belong to the title, so there only words are taken off that say how a folder was made. "[Oshi no Ko]" is a name.
 */
export function bareTitle(name: string): string {
  let text = name.replace(/\s+/g, ' ').trim()
  for (;;) {
    const next = text.replace(/^[[【][^\]】]*[\]】]\s*(?=\S)/, '').replace(/(?<=\S)\s*[[【][^\]】]*[\]】]$/, '')
      .replace(/(?<=\S)\s*\(([^()]*)\)$/, (whole, inner: string) => (HOW_MADE.test(inner.trim()) || isEditionName(inner) ? '' : whole)).replace(RANGE_BEHIND, '').trim()
    if (next === text || !/[\p{L}\p{N}]/u.test(next)) return text
    text = next
  }
}

/** The year somebody wrote behind a title: 1994 of "Monster (1994)". */
export function yearIn(name: string): number | null {
  const year = /[[(]((?:19|20)\d\d)(?:\s?[-–~][^\])]*)?[\])]/.exec(name)
  return year ? Number(year[1]) : null
}

/** Folder names to search words: "TokyoGhoulRe" → "Tokyo Ghoul Re", "one_piece" → "one piece". */
export function humanizeTitle(text: string): string {
  return text
    .replace(/[_.]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim()
}

/** ComicVine keys are 40 hexadecimal characters; accept anything key-like and let the test decide. */
export const plausibleComicVineKey = (key: string): boolean => /^[A-Za-z0-9]{20,64}$/.test(key)
