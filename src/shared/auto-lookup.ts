/**
 * Confidence rules for the automatic online lookup ("drop a folder and walk away").
 *
 * Pure functions only: the renderer and the main process share the same judgement, and
 * the rules can be unit-tested without a network, Electron or a library.
 *
 * Two questions are answered here:
 *   1. Which ComicVine edition, if any, is certainly this series?
 *   2. Which chapter-to-volume split, if any, can be applied without asking?
 */
import type { OnlineCandidate, VolumeMapSource } from './online'
import { normalizeTitle } from './online'
import { ANILIST_AUTO_MATCH, pickAniListMedia, type AniListMatchInfo, type AniListMedia } from './anilist'

export type SplitSource = 'known' | 'wikipedia' | 'mangadex'

export interface OnlineSplit {
  volumeMap: number[]
  source: SplitSource
}

export interface OnlineDecision {
  /** Best matching ComicVine edition, or null when no candidate carries this name. */
  candidate: OnlineCandidate | null
  /** The candidate's name matches and its issue count is consistent with the volumes/chapters. */
  candidateConfident: boolean
  /** The split to apply, or null when no split can be trusted. */
  volumeMap: number[] | null
  splitSource: SplitSource | null
  splitConfident: boolean
}

/** Whole-number chapters in a folder (fractional extras such as 31.5 do not count). */
export const wholeChapterCount = (chapterNumbers: readonly number[]): number =>
  chapterNumbers.filter((number) => Number.isInteger(number)).length

/**
 * Same series name, ignoring case, punctuation, diacritics and macrons (NFKD), and
 * spacing around a suffix such as ":re" ("Tōkyō Ghoul :re" = "Tokyo Ghoul:re").
 * `normalizeTitle` already reduces all of those to letters and digits.
 */
export function nameMatches(candidateName: string, ...names: string[]): boolean {
  const key = normalizeTitle(candidateName)
  if (!key) return false
  return names.some((name) => normalizeTitle(name) === key)
}

/**
 * True when a ComicVine issue count fits the series:
 *   - the number of volumes in the split (manga volumes are listed as issues), or
 *   - the number of whole-number chapters in the folder (chapter-per-issue listings).
 * A missing or nonsensical count is never consistent.
 */
export function issueCountMatches(
  issueCount: number,
  volumeMap: number[] | null,
  chapterNumbers: readonly number[]
): boolean {
  if (!Number.isSafeInteger(issueCount) || issueCount <= 0) return false
  if (volumeMap?.length && issueCount === volumeMap.length) return true
  const chapters = wholeChapterCount(chapterNumbers)
  return chapters > 0 && issueCount === chapters
}

/**
 * The split to trust, in priority order: the built-in map from known-series.ts
 * always counts, a Wikipedia split counts when its chapter total equals the
 * folder's whole-number chapter count, and a MangaDex split counts when it was
 * built for this folder (the main process already rejected partial or unordered
 * answers). Where volumes go by chapter number, a list of Wikipedia may know more
 * or fewer chapters, but then it has to carry the work's own name: a spin-off is
 * found on the page of its parent. Returns null when none is trustworthy.
 */
export function chooseVolumeSplit(
  knownMap: number[] | null,
  wikiSplit: number[] | null,
  chapterNumbers: readonly number[],
  mangaDexSplit: number[] | null = null,
  /** Volumes that go by chapter number. */
  numbered = false,
  /** Wikipedia's list is called like the work (see `nameMatches`). */
  ownList = false
): OnlineSplit | null {
  if (knownMap?.length) return { volumeMap: [...knownMap], source: 'known' }
  if (wikiSplit?.length) {
    const chapters = wholeChapterCount(chapterNumbers)
    const total = wikiSplit.reduce((sum, size) => sum + size, 0)
    if (chapters > 0 && total === chapters) return { volumeMap: [...wikiSplit], source: 'wikipedia' }
  }
  if (mangaDexSplit?.length) return { volumeMap: [...mangaDexSplit], source: 'mangadex' }
  // The newest chapters are not in a volume yet; a list that misses more than those counts differently from the site.
  const uncollected = numbered && ownList && wikiSplit?.length ? wholeChapterCount(chapterNumbers) - wikiSplit.reduce((sum, size) => sum + size, 0) : Infinity
  if (wikiSplit?.length && uncollected <= Math.min(40, wholeChapterCount(chapterNumbers) * 0.15)) {
    return { volumeMap: [...wikiSplit], source: 'wikipedia' }
  }
  return null
}

interface ExistingSplit {
  volumeMap?: number[] | null
  volumeMapSource?: VolumeMapSource
  volumesByNumber?: boolean
  web?: unknown
  chapters?: readonly { number: number }[]
}

/** How many chapters a split speaks of. */
const reachOf = (volumeMap: readonly number[]): number => volumeMap.reduce((sum, size) => sum + size, 0)

/**
 * A split from Wikipedia or MangaDex that ends before the chapters do. It was made when
 * fewer were there: a downloader brings them one by one, and a series goes on.
 */
export function splitOutgrown({ volumeMap, volumeMapSource, volumesByNumber, web, chapters = [] }: ExistingSplit): boolean {
  if (!volumeMap?.length || (volumeMapSource !== 'wikipedia' && volumeMapSource !== 'mangadex')) return false
  const whole = chapters.filter(({ number }) => Number.isInteger(number) && number > 0)
  return reachOf(volumeMap) < (web || volumesByNumber ? whole.reduce((last, { number }) => Math.max(last, number), 0) : whole.length)
}

/**
 * True when an automatic lookup may apply its split. A map the reader edited by
 * hand is never touched, nor is the built-in one. Another split found online only
 * gives way when the chapters have outgrown it and the new one reaches further; an
 * identical split may be re-applied so the notice and the recorded source stay accurate.
 */
export function mayReplaceVolumeSplit(existing: ExistingSplit, next: { volumeMap: number[]; source: SplitSource } | null): boolean {
  if (!next) return false
  if (existing.volumeMapSource === 'manual') return false
  if (!existing.volumeMap?.length) return true
  return JSON.stringify(existing.volumeMap) === JSON.stringify(next.volumeMap)
    || (splitOutgrown(existing) && reachOf(next.volumeMap) > reachOf(existing.volumeMap))
}

/**
 * The best candidate whose name matches the series title or folder name. When several
 * editions match equally (same name and issue count), the edition that started first
 * wins: a translation is published after the original, so this picks the original-
 * language edition without hard-coding any publisher or series name.
 */
export function chooseCandidate(
  candidates: readonly OnlineCandidate[],
  title: string,
  folderName: string,
  volumeMap: number[] | null,
  chapterNumbers: readonly number[]
): OnlineCandidate | null {
  const matching = candidates.filter((candidate) => nameMatches(candidate.name, title, folderName))
  if (!matching.length) return null
  const rank = (candidate: OnlineCandidate): [number, number, number] => [
    issueCountMatches(candidate.issueCount, volumeMap, chapterNumbers) ? 0 : 1,
    candidate.startYear ?? Number.POSITIVE_INFINITY,
    candidate.id
  ]
  return [...matching].sort((a, b) => {
    const [aCount, aYear, aId] = rank(a)
    const [bCount, bYear, bId] = rank(b)
    return aCount - bCount || aYear - bYear || aId - bId
  })[0]
}

/** Everything the automatic pipeline needs to know about one series' lookup. */export interface OnlineDecisionInput {
  title: string
  folderName: string
  /** Chapter numbers as scanned; only whole numbers count. */
  chapterNumbers: readonly number[]
  candidates: readonly OnlineCandidate[]
  /** Built-in split from known-series.ts, when the app knows this series. */
  knownMap?: number[] | null
  /** Split parsed from Wikipedia, when one was found. */
  wikiSplit?: number[] | null
  /** Split built from MangaDex's aggregate endpoint, when one was found. */
  mangaDexSplit?: number[] | null
  /** Volumes go by chapter number (see numbersTell in volumes.ts). */
  numbered?: boolean
  /** Wikipedia's list carries the work's own name. */
  ownList?: boolean
}

/** Decide which online results, if any, may be applied without asking the reader. */
export function decideOnlineInfo(input: OnlineDecisionInput): OnlineDecision {
  const split = chooseVolumeSplit(
    input.knownMap ?? null,
    input.wikiSplit ?? null,
    input.chapterNumbers,
    input.mangaDexSplit ?? null,
    input.numbered,
    input.ownList
  )
  const candidate = chooseCandidate(
    input.candidates,
    input.title,
    input.folderName,
    split?.volumeMap ?? null,
    input.chapterNumbers
  )
  return {
    candidate,
    candidateConfident: !!candidate && issueCountMatches(candidate.issueCount, split?.volumeMap ?? null, input.chapterNumbers),
    volumeMap: split?.volumeMap ?? null,
    splitSource: split?.source ?? null,
    splitConfident: !!split
  }
}

export interface AniListDecision {
  media: AniListMedia | null
  confidence: number
  /** True only for a certain title match: the pipeline may apply it without asking. */
  confident: boolean
}

/**
 * Which AniList entry, if any, may be applied automatically. Shares the same
 * threshold as the manual picker: look-alike titles stay there for the reader.
 */
export function decideAniListInfo(candidates: readonly AniListMedia[], info: AniListMatchInfo): AniListDecision {
  const picked = pickAniListMedia(candidates, info)
  if (!picked) return { media: null, confidence: 0, confident: false }
  return {
    media: picked.media,
    confidence: picked.confidence,
    confident: picked.confidence >= ANILIST_AUTO_MATCH
  }
}
