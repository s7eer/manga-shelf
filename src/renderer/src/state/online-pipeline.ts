/**
 * The automatic online lookup, one series at a time.
 *
 * Network requests stay in the main process (window.mangaShelf); this module decides
 * with the shared confidence rules, downloads every cover first, and only then asks the
 * library to apply the covers and the split together. A failure leaves the series as it
 * was, with a friendly "Review online info" path instead of a half-applied result.
 */
import { decideOnlineInfo, mayReplaceVolumeSplit, nameMatches, splitOutgrown, wholeChapterCount } from '../../../shared/auto-lookup'
import { kindFromLanguage, type KnownKind } from '../../../shared/kinds'
import { knownVolumeMap } from '../../../shared/known-series'
import type { AniListMetadata, AniListSearchResult } from '../../../shared/anilist'
import { isForLater, type CoverDownloadResult, type LookupErrorCode, type LookupResult, type OnlineSearch, type VolumeMapSource } from '../../../shared/online'
import type { Series } from '../../../shared/types'
import type { CoversOnSites, SplitOnSite } from '../../../shared/volume-lists'
import { numbersTell, seriesVolumes } from '../../../shared/volumes'
import { lookupNumbers, lookupTitle } from '../../../shared/web-series'
import { namesOf } from '../library/work-facts'

export interface OnlinePipelineContext {
  /** The current series (it may have been removed or changed since it was queued). */
  getSeries(seriesId: string): Series | undefined
  /** Apply covers, a split and/or AniList metadata in one library update; returns an undo function. */
  applyOnlineInfo(seriesId: string, info: { volumeMap?: number[]; volumeMapSource?: VolumeMapSource; volumesByNumber?: boolean; covers?: Record<string, string>; anilist?: AniListMetadata }): () => void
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
  /** Why AniList could not say anything: no connection, no answer, it wants a pause, or is out of order. The work has to be asked about again. */
  silent: LookupErrorCode | null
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
 * With `volumesOnly` nothing is touched but the split, and covers of volumes that have none.
 */
export async function runSeriesOnline(
  seriesId: string,
  context: OnlinePipelineContext,
  { volumesOnly = false } = {}
): Promise<OnlinePipelineResult> {
  const series = context.getSeries(seriesId)
  const empty: OnlinePipelineResult = {
    applied: false, covers: 0, volumeMap: null, anilist: false, anilistLowConfidence: false, undo: null, reviewCode: 'not-confident', silent: null
  }
  if (!series || !series.chapters.length) return empty

  const title = lookupTitle(series)
  const search = await attempt<OnlineSearch>(() => window.mangaShelf.searchOnline(title), {
    hasKey: false,
    candidates: null,
    split: failed('server')
  })
  /** What the answers are about: the title, or what a title in Arabic is called in Latin letters. */
  const searched = search.name ?? title
  const candidates = search.candidates?.ok ? search.candidates.value : []
  const wiki = search.split.ok ? search.split.value : null
  const wikiSplit = wiki?.volumeMap ?? null
  const errors: LookupErrorCode[] = []
  if (!search.split.ok) errors.push(search.split.error)
  if (search.candidates && !search.candidates.ok) errors.push(search.candidates.error)
  const lookupError = errors[0] ?? null

  // A flat download series shares its root with other series: use the downloader's name.
  const folderName = series.downloadSource?.name ?? folderNameOf(series.rootPath)
  // Counted in the folder, a split would only fit the chapters that have arrived by now.
  const numbered = numbersTell(series)
  const chapterNumbers = lookupNumbers(series, numbered)
  const knownMap = knownVolumeMap(searched, folderName)
  const wholeChapters = wholeChapterCount(chapterNumbers)
  const wikiConfident = !!wikiSplit && wikiSplit.reduce((total, size) => total + size, 0) === wholeChapters

  // When neither the built-in map nor a confident Wikipedia split applies, one's own
  // sites are asked, those that know it. A split the reader edited is never replaced,
  // and one that was found online only when the chapters have outgrown it.
  let siteSplit: number[] | null = null
  /** Somebody who was asked for the volumes did not answer. */
  let unanswered = search.split.ok ? null : search.split.error
  let language: string | undefined
  if (!knownMap && !wikiConfident && (series.volumeMap?.length ? splitOutgrown(series) : series.volumeMapSource !== 'manual')) {
    const found = await attempt<LookupResult<SplitOnSite | null>>(
      () => window.mangaShelf.findVolumeSplit({
        title,
        folderName,
        ...(series.aliases?.length ? { aliases: series.aliases } : {}),
        ...(series.anilist?.id ? { anilistId: series.anilist.id } : {}),
        chapterNumbers,
        ...(numbered ? { numbered: true } : {})
      }),
      failed()
    )
    if (found.ok && found.value) {
      siteSplit = found.value.volumeMap
      language = found.value.language
    }
    if (!found.ok) unanswered ??= found.error
  }

  const decision = decideOnlineInfo({
    title: searched,
    folderName,
    chapterNumbers,
    candidates,
    knownMap,
    wikiSplit,
    siteSplit,
    numbered,
    ownList: !!wiki?.names.some((name) => nameMatches(name, searched, folderName, ...namesOf(series)))
  })
  const candidateSplit = decision.splitConfident && decision.volumeMap && decision.splitSource
    ? { volumeMap: decision.volumeMap, source: decision.splitSource }
    : null
  const volumeMap = mayReplaceVolumeSplit(series, candidateSplit) && candidateSplit ? candidateSplit.volumeMap : null
  // The built-in split counts the files of a folder, extras aside.
  const volumesByNumber = numbered && decision.splitSource !== 'known'
  const same = JSON.stringify(volumeMap) === JSON.stringify(series.volumeMap) && volumesByNumber === !!(series.web || series.volumesByNumber)
  if (volumesOnly && (!volumeMap || same)) return { ...empty, reviewCode: unanswered ?? 'not-confident' }
  /** The series as it stands on the shelf with a split. */
  const withSplit = (map: number[] | null): Series => ({ ...series, volumeMap: map, volumesByNumber: map === series.volumeMap ? series.volumesByNumber : volumesByNumber })

  let covers: Record<string, string> = {}
  let coverError: LookupErrorCode | null = null
  const candidate = decision.candidate
  if (!volumesOnly && decision.candidateConfident && candidate && search.hasKey) {
    const listed = await attempt<LookupResult<number[]>>(() => window.mangaShelf.listOnlineVolumes(candidate.id), failed())
    if (!listed.ok) {
      coverError = listed.error
    } else {
      const lastVolume = Math.max(1, ...seriesVolumes(withSplit(decision.volumeMap ?? series.volumeMap)).map((volume) => volume.number))
      const wanted = listed.value.filter((volume) => volume >= 1 && volume <= lastVolume)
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

  // AniList metadata (no account needed). A manual pick is never replaced automatically.
  const volumes = seriesVolumes(withSplit(volumeMap ?? series.volumeMap))
  let aniList: LookupResult<AniListSearchResult> | null = null
  if (!volumesOnly && !series.anilist?.manual) {
    aniList = await attempt<LookupResult<AniListSearchResult>>(() => window.mangaShelf.lookupAniList({
      title,
      folderName,
      seriesId: series.id,
      chapterNumbers,
      volumeCount: volumes.length,
      hasCustomCovers: !!series.customCovers && Object.keys(series.customCovers).length > 0,
      ...(series.anilist && series.customCovers?.['1'] ? { now: { id: series.anilist.id, cover: series.customCovers['1'] } } : {})
    }), failed())
  }
  const silent = aniList && !aniList.ok && isForLater(aniList.error) ? aniList.error : null
  let anilist: AniListMetadata | undefined
  let anilistLowConfidence = false
  if (aniList?.ok && aniList.value.match) {
    if (!series.anilist?.manual) {
      const { cover, ...metadata } = aniList.value.match
      anilist = metadata
      if (cover && (cover.instead || !series.customCovers || Object.keys(series.customCovers).length === 0)) {
        covers = { ...covers, [String(cover.volume)]: cover.name }
      }
    }
  } else if (aniList?.ok && aniList.value.candidates.length > 0) {
    anilistLowConfidence = true
  }

  // ComicVine often lists only volume 1. One's own sites fill every volume that
  // still has no cover (custom covers and the covers chosen above are never replaced).
  // A missing match or an offline connection stays silent; the rest still applies.
  const covered = new Set(
    [...Object.keys(series.customCovers ?? {}), ...Object.keys(covers)].map(Number).filter(Number.isInteger)
  )
  const missing = volumes.map((volume) => volume.number).filter((volume) => !covered.has(volume))
  if (missing.length) {
    const anilistId = anilist?.id ?? series.anilist?.id
    const filler = await attempt<LookupResult<CoversOnSites>>(() => window.mangaShelf.findMissingCovers({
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
  if (kind) context.learnKind(series.id, { kind, from: 'elsewhere' })

  const hasCovers = Object.keys(covers).length > 0
  let applied = !!volumeMap || hasCovers || !!anilist
  let appliedVolumeMap = volumeMap
  let undo: (() => void) | null = null
  if (applied) {
    // The series may have been removed or edited while the network work was running.
    const latest = context.getSeries(series.id)
    if (!latest) {
      return { ...empty, reviewCode: 'not-confident', silent }
    }
    if (volumeMap && !mayReplaceVolumeSplit(latest, candidateSplit)) appliedVolumeMap = null
    applied = !!appliedVolumeMap || hasCovers || !!anilist
    if (applied) {
      undo = context.applyOnlineInfo(series.id, {
        ...(appliedVolumeMap ? { volumeMap: appliedVolumeMap } : {}),
        ...(appliedVolumeMap && decision.splitSource ? { volumeMapSource: decision.splitSource, volumesByNumber } : {}),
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
    reviewCode,
    silent
  }
}
