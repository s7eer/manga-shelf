/**
 * The automatic online lookup, one series at a time.
 *
 * Network requests stay in the main process (window.mangaShelf); this module decides
 * with the shared confidence rules, downloads every cover first, and only then asks the
 * library to apply the covers and the split together. A failure leaves the series as it
 * was, with a friendly "Review online info" path instead of a half-applied result.
 */
import { decideOnlineInfo } from '../../../shared/auto-lookup'
import { knownVolumeMap } from '../../../shared/known-series'
import type { AniListMetadata, AniListSearchResult } from '../../../shared/anilist'
import type { MangaDexFillResult } from '../../../shared/mangadex'
import type { CoverDownloadResult, LookupErrorCode, LookupResult, OnlineSearch } from '../../../shared/online'
import type { Series } from '../../../shared/types'
import { buildVolumes } from '../../../shared/volumes'

export interface OnlinePipelineContext {
  /** The current series (it may have been removed or changed since it was queued). */
  getSeries(seriesId: string): Series | undefined
  /** Apply covers, a split and/or AniList metadata in one library update; returns an undo function. */
  applyOnlineInfo(seriesId: string, info: { volumeMap?: number[]; covers?: Record<string, string>; anilist?: AniListMetadata }): () => void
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

  const search = await attempt<OnlineSearch>(() => window.mangaShelf.searchOnline(series.title), {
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
  const decision = decideOnlineInfo({
    title: series.title,
    folderName,
    chapterNumbers: series.chapters.map((chapter) => chapter.number),
    candidates,
    knownMap: knownVolumeMap(series.title, folderName),
    wikiSplit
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

  const volumeMap = decision.splitConfident && decision.volumeMap ? decision.volumeMap : null

  // AniList metadata (no account needed). A manual pick is never replaced automatically.
  const volumeTotal = buildVolumes(series.chapters, volumeMap ?? series.volumeMap).length
  let aniList: LookupResult<AniListSearchResult> = failed()
  if (!series.anilist?.manual) {
    aniList = await attempt<LookupResult<AniListSearchResult>>(() => window.mangaShelf.lookupAniList({
      title: series.title,
      folderName,
      seriesId: series.id,
      chapterNumbers: series.chapters.map((chapter) => chapter.number),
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
  const volumeNumbers = buildVolumes(series.chapters, volumeMap ?? series.volumeMap).map((volume) => volume.number)
  const covered = new Set(
    [...Object.keys(series.customCovers ?? {}), ...Object.keys(covers)].map(Number).filter(Number.isInteger)
  )
  const missing = volumeNumbers.filter((volume) => !covered.has(volume))
  if (missing.length) {
    const anilistId = anilist?.id ?? series.anilist?.id
    const filler = await attempt<LookupResult<MangaDexFillResult>>(() => window.mangaShelf.findMissingCovers({
      seriesId: series.id,
      title: series.title,
      folderName,
      ...(series.aliases?.length ? { aliases: series.aliases } : {}),
      ...(anilistId ? { anilistId } : {}),
      volumes: missing
    }), failed())
    if (filler.ok && Object.keys(filler.value.covers).length) covers = { ...covers, ...filler.value.covers }
  }

  const hasCovers = Object.keys(covers).length > 0
  const applied = !!volumeMap || hasCovers || !!anilist
  let undo: (() => void) | null = null
  if (applied) {
    // The series may have been removed while the network work was running.
    if (!context.getSeries(series.id)) {
      return { ...empty, reviewCode: 'not-confident' }
    }
    undo = context.applyOnlineInfo(series.id, {
      ...(volumeMap ? { volumeMap } : {}),
      covers,
      ...(anilist ? { anilist } : {})
    })
  }

  let reviewCode: OnlinePipelineResult['reviewCode'] = null
  if (!applied) reviewCode = lookupError ?? 'not-confident'
  else if (lookupError) reviewCode = lookupError
  else if (coverError && decision.candidateConfident) reviewCode = coverError

  return {
    applied,
    covers: Object.keys(covers).length,
    volumeMap,
    anilist: !!anilist,
    anilistLowConfidence,
    undo,
    reviewCode
  }
}

/** Volumes that exist in the folder with the given split (before the map runs out). */
function volumeCount(series: Series, volumeMap: number[] | null): number {
  return buildVolumes(series.chapters, volumeMap).length
}
