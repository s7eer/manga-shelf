/**
 * Types and friendly messages for the optional online lookup ("smart add").
 * All network requests happen in the main process; the renderer only sees these shapes.
 */
import type { AniListSearchResult } from './anilist'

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
  | 'refused'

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

/** Where a series' chapter-to-volume split came from. */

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
  offline: "You seem to be offline. Check your internet connection and try again — you can still add the manga without online info.",
  timeout: 'The website took too long to answer. Try again in a moment.',
  'bad-key': 'ComicVine did not accept the key. Check that you copied all of it in Settings.',
  'no-key': 'Covers need a free ComicVine key. You can add one in Settings.',
  'rate-limited': 'The website asked us to slow down. Wait a few minutes and try again.',
  'not-found': 'Nothing was found online for this title. Try a shorter or English title.',
  'no-site': 'This site is not among your sites. Add it in Sites, and its works open again.',
  server: 'The website had a problem answering. Try again later.',
  cancelled: 'Cancelled — nothing was changed.',
  'no-secure-storage': "This computer can't store the key securely, so it was not saved.",
  'invalid-key-format': "That doesn't look like a ComicVine key. It is a long string of letters and numbers.",
  unauthorized: 'AniList did not accept the saved login. Connect AniList again in Settings.',
  'no-client-id': 'Add your AniList app client ID in Settings first — it only takes a minute.',
  'human-check': 'This site asks visitors to prove they are human, so Manga Shelf can’t read it. Open it in your browser instead.',
  explicit: 'This work is sexually explicit, so Manga Shelf doesn’t open it.',
  locked: 'This chapter is locked on its site. It may need an account there, or open later.',
  moved: 'This site has another address now. Give it the new one in Sites: what you follow there stays.',
  down: 'The site is down or being repaired at the moment. Try again later.',
  refused: 'The site does not let Manga Shelf read this. It may still open in your browser.'
}

export const lookupMessage = (code: LookupErrorCode): string => MESSAGES[code]

export const lookupFailure = <T>(error: LookupErrorCode): LookupResult<T> => ({ ok: false, error, message: MESSAGES[error] })

/** The sentences above speak of looking a title up. Somebody who wants to read on a site has asked for something else. */
const AT_A_SITE: Partial<Record<LookupErrorCode, string>> = {
  offline: 'The site could not be reached. Without a connection, what you have read or saved before still opens.',
  'not-found': 'The site does not have this page any more.'
}
export const siteFailure = <T>(error: LookupErrorCode, movedTo?: string): LookupResult<T> => (movedTo
  ? { ok: false, error, message: `Its address leads to ${new URL(movedTo).host} now. Give it the new one in Sites: what you follow there stays.`, movedTo }
  : { ok: false, error, message: AT_A_SITE[error] ?? MESSAGES[error] })

/** "tokyoghoulre", for comparing titles. */
export const normalizeTitle = (text: string): string =>
  text.normalize('NFKD').toLowerCase().replace(/[̀-ͯ]/g, '').replace(/^the\s+/, '').replace(/[^a-z0-9]/g, '')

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
