/**
 * The automatic online lookup, one series at a time.
 *
 * Network requests stay in the main process (window.mangaShelf); this module decides
 * with the shared confidence rules, downloads every cover first, and only then asks the
 * library to apply the covers and the split together. A failure leaves the series as it
 * was, with a friendly "Review online info" path instead of a half-applied result.
 */
import { decideOnlineInfo, mayReplaceVolumeSplit, wholeChapterCount } from '../../../shared/auto-lookup'
import { kindFromLanguage, type KnownKind } from '../../../shared/kinds'
import { knownVolumeMap } from '../../../shared/known-series'
import type { AniListMetadata, AniListSearchResult } from '../../../shared/anilist'
import type { MangaDexFillResult, MangaDexSplitFound } from '../../../shared/mangadex'
import type { CoverDownloadResult, LookupErrorCode, LookupResult, OnlineSearch, VolumeMapSource } from '../../../shared/online'
import type { Series } from '../../../shared/types'
import { seriesVolumes } from '../../../shared/volumes'
import { lookupNumbers, lookupTitle } from '../../../shared/web-series'

export interface OnlinePipelineContext {
  /** The current series (it may have been removed or changed since it was queued). */
  getSeries(seriesId: string): Series | undefined
  /** Apply covers, a split and/or AniList metadata in one library update; returns an undo function. */
  applyOnlineInfo(seriesId: string, info: { volumeMap?: number[]; volumeMapSource?: VolumeMapSource; covers?: Record<string, string>; anilist?: AniListMetadata }): () => void
  /** The answers also tell what kind of work it is. */
  learnKind(seriesId: string, fresh: KnownKind): void
}

export interface OnlinePipelineResult {
  /** True when at least one part (covers, volume split or AniList info) was applied. */
  applied: boolean
  covers: number
  /** The split that was applied, or null when none was. */
  volumeMap: number[] | null
  /** True when AniList metadata was applied. */
  anilist: boolean
  /** True when AniList found candidates but none was certain enough: offer the picker. */
  anilistLowConfidence: boolean
  /** Undo function for what was applied (null when nothing changed). */
  undo: (() => void) | null
  /** Set when the reader should have a look: nothing was applied, or covers failed. */
  reviewCode: LookupErrorCode | 'not-confident' | null
}

const failed = <T,>(error: LookupErrorCode = 'server'): LookupResult<T> => ({
  ok: false,
  error,
  message: ''
})

const attempt = async <T,>(work: () => Promise<T>, fallback: T): Promise<T> => {
  try {
    return await work()
  } catch (error) {
    console.error('Automatic online lookup step failed', error)
    return fallback
  }
}

export const folderNameOf = (rootPath: string): string =>
  rootPath.split(/[\\/]/).filter(Boolean).pop() ?? ''

/**
 * Look one series up and apply what is certain. Never throws.
 * `seriesId` is re-read through the context so a series removed while waiting is skipped.
 */
export async function runSeriesOnline(
  seriesId: string,
  context: OnlinePipelineContext
): Promise<OnlinePipelineResult> {
  const series = context.getSeries(seriesId)
  const empty: OnlinePipelineResult = {
    applied: false, covers: 0, volumeMap: null, anilist: false, anilistLowConfidence: false, undo: null, reviewCode: 'not-confident'
  }
  if (!series || !series.chapters.length) return empty

  const title = lookupTitle(series)
  const search = await attempt<OnlineSearch>(() => window.mangaShelf.searchOnline(title), {
    hasKey: false,
    candidates: null,
    split: failed('server')
  })
  const candidates = search.candidates?.ok ? search.candidates.value : []
  const wikiSplit = search.split.ok ? search.split.value?.volumeMap ?? null : null
  const errors: LookupErrorCode[] = []
  if (!search.split.ok) errors.push(search.split.error)
  if (search.candidates && !search.candidates.ok) errors.push(search.candidates.error)
  const lookupError = errors[0] ?? null

  // A flat download series shares its root with other series: use the downloader's name.
  const folderName = series.downloadSource?.name ?? folderNameOf(series.rootPath)
  const chapterNumbers = lookupNumbers(series)
  const knownMap = knownVolumeMap(title, folderName)
  const wholeChapters = wholeChapterCount(chapterNumbers)
  const wikiConfident = !!wikiSplit && wikiSplit.reduce((total, size) => total + size, 0) === wholeChapters

  // When neither the built-in map nor a confident Wikipedia split applies, ask
  // MangaDex's aggregate endpoint. A split the reader edited is never replaced.
  let mangaDexSplit: number[] | null = null
  let language: string | undefined
  if (!knownMap && !wikiConfident && !series.volumeMap?.length && series.volumeMapSource !== 'manual') {
    const found = await attempt<LookupResult<MangaDexSplitFound | null>>(
      () => window.mangaShelf.findVolumeSplit({
        title,
        folderName,
        ...(series.aliases?.length ? { aliases: series.aliases } : {}),
        ...(series.anilist?.id ? { anilistId: series.anilist.id } : {}),
        chapterNumbers,
        ...(series.web ? { numbered: true } : {})
      }),
      failed()
    )
    if (found.ok && found.value) {
      mangaDexSplit = found.value.volumeMap
      language = found.value.language
    }
  }

  const decision = decideOnlineInfo({
    title,
    folderName,
    chapterNumbers,
    candidates,
    knownMap,
    wikiSplit,
    mangaDexSplit,
    numbered: !!series.web
  })

  let covers: Record<string, string> = {}
  let coverError: LookupErrorCode | null = null
  const candidate = decision.candidate
  if (decision.candidateConfident && candidate && search.hasKey) {
    const listed = await attempt<LookupResult<number[]>>(() => window.mangaShelf.listOnlineVolumes(candidate.id), failed())
    if (!listed.ok) {
      coverError = listed.error
    } else {
      const volumes = decision.volumeMap ?? series.volumeMap
      const wanted = listed.value.filter((volume) => volume >= 1 && volume <= Math.max(volumeCount(series, volumes), 1))
      if (!wanted.length) {
        coverError = 'not-found'
      } else {
        const jobId = crypto.randomUUID()
        const result = await attempt<LookupResult<CoverDownloadResult>>(
          () => window.mangaShelf.downloadCovers(jobId, candidate.id, series.id, wanted),
          failed()
        )
        if (result.ok && result.value.failed === 0 && Object.keys(result.value.covers).length > 0) {
          covers = result.value.covers
        } else {
          coverError = result.ok ? 'server' : result.error
          // All or nothing: never keep a partial set of official covers.
          if (result.ok) {
            await Promise.all(Object.values(result.value.covers).map((name) => attempt(() => window.mangaShelf.removeCover(name), undefined)))
          }
        }
      }
    }
  }

  const candidateSplit = decision.splitConfident && decision.volumeMap && decision.splitSource
    ? { volumeMap: decision.volumeMap, source: decision.splitSource }
    : null
  const volumeMap = mayReplaceVolumeSplit(series, candidateSplit) && candidateSplit ? candidateSplit.volumeMap : null

  // AniList metadata (no account needed). A manual pick is never replaced automatically.
  const volumeTotal = seriesVolumes(series, volumeMap ?? series.volumeMap).length
  let aniList: LookupResult<AniListSearchResult> = failed()
  if (!series.anilist?.manual) {
    aniList = await attempt<LookupResult<AniListSearchResult>>(() => window.mangaShelf.lookupAniList({
      title,
      folderName,
      seriesId: series.id,
      chapterNumbers,
      volumeCount: volumeTotal,
      hasCustomCovers: !!series.customCovers && Object.keys(series.customCovers).length > 0
    }), failed())
  }
  let anilist: AniListMetadata | undefined
  let anilistLowConfidence = false
  if (aniList.ok && aniList.value.match) {
    if (!series.anilist?.manual) {
      const { cover, ...metadata } = aniList.value.match
      anilist = metadata
      if (cover && (!series.customCovers || Object.keys(series.customCovers).length === 0)) {
        covers = { ...covers, [String(cover.volume)]: cover.name }
      }
    }
  } else if (aniList.ok && aniList.value.candidates.length > 0) {
    anilistLowConfidence = true
  }

  // MangaDex fallback: ComicVine often lists only volume 1. Fill every volume that
  // still has no cover (custom covers and the covers chosen above are never replaced).
  // A missing match or an offline connection stays silent; the rest still applies.
  const volumeNumbers = seriesVolumes(series, volumeMap ?? series.volumeMap).map((volume) => volume.number)
  const covered = new Set(
    [...Object.keys(series.customCovers ?? {}), ...Object.keys(covers)].map(Number).filter(Number.isInteger)
  )
  const missing = volumeNumbers.filter((volume) => !covered.has(volume))
  if (missing.length) {
    const anilistId = anilist?.id ?? series.anilist?.id
    const filler = await attempt<LookupResult<MangaDexFillResult>>(() => window.mangaShelf.findMissingCovers({
      seriesId: series.id,
      title,
      folderName,
      ...(series.aliases?.length ? { aliases: series.aliases } : {}),
      ...(anilistId ? { anilistId } : {}),
      volumes: missing
    }), failed())
    if (filler.ok && Object.keys(filler.value.covers).length) covers = { ...covers, ...filler.value.covers }
    if (filler.ok) language ??= filler.value.language
  }
  const kind = kindFromLanguage(language)
  if (kind) context.learnKind(series.id, { kind, from: 'mangadex' })

  const hasCovers = Object.keys(covers).length > 0
  let applied = !!volumeMap || hasCovers || !!anilist
  let appliedVolumeMap = volumeMap
  let undo: (() => void) | null = null
  if (applied) {
    // The series may have been removed or edited while the network work was running.
    const latest = context.getSeries(series.id)
    if (!latest) {
      return { ...empty, reviewCode: 'not-confident' }
    }
    if (volumeMap && !mayReplaceVolumeSplit(latest, candidateSplit)) appliedVolumeMap = null
    applied = !!appliedVolumeMap || hasCovers || !!anilist
    if (applied) {
      undo = context.applyOnlineInfo(series.id, {
        ...(appliedVolumeMap ? { volumeMap: appliedVolumeMap } : {}),
        ...(appliedVolumeMap && decision.splitSource ? { volumeMapSource: decision.splitSource } : {}),
        covers,
        ...(anilist ? { anilist } : {})
      })
    }
  }

  let reviewCode: OnlinePipelineResult['reviewCode'] = null
  if (!applied) reviewCode = lookupError ?? 'not-confident'
  else if (lookupError) reviewCode = lookupError
  else if (coverError && decision.candidateConfident) reviewCode = coverError

  return {
    applied,
    covers: Object.keys(covers).length,
    volumeMap: appliedVolumeMap,
    anilist: !!anilist,
    anilistLowConfidence,
    undo,
    reviewCode
  }
}

/** Volumes that exist in the folder with the given split (before the map runs out). */
function volumeCount(series: Series, volumeMap: number[] | null): number {
  return Math.max(0, ...seriesVolumes(series, volumeMap).map((volume) => volume.number))
}
