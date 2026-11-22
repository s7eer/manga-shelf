/**
 * Pure mapping of ComicVine API responses (https://comicvine.gamespot.com/api/documentation).
 * The network side lives in src/main/lookup.ts.
 */
import type { IssueCover, LookupErrorCode } from './online'

export const COMICVINE_API = 'https://comicvine.gamespot.com/api'

interface ComicVineImage {
  thumb_url?: string
  small_url?: string
  medium_url?: string
  super_url?: string
  original_url?: string
}

/** A volume search result before its thumbnail is downloaded. */
export interface RawCandidate {
  id: number
  name: string
  startYear: number | null
  publisher: string | null
  issueCount: number
  thumbnailUrl: string | null
}

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null

const httpsUrl = (value: unknown): string | null =>
  typeof value === 'string' && /^https:\/\/[^\s"'<>]+$/i.test(value) && !/[/-]blank\.png$/i.test(value) ? value : null

/** ComicVine status_code → our error (1 = OK). */
export function comicVineStatus(body: unknown): LookupErrorCode | null {
  const status = Number(record(body)?.status_code)
  if (status === 1) return null
  if (status === 100) return 'bad-key'
  if (status === 101) return 'not-found'
  if (status === 107) return 'rate-limited'
  return 'server'
}

/** Top candidates from a /search/?resources=volume response, best first as ComicVine ranks them. */
export function mapVolumeSearch(body: unknown, limit = 5): RawCandidate[] {
  const results = record(body)?.results
  if (!Array.isArray(results)) return []
  const candidates: RawCandidate[] = []
  for (const raw of results) {
    const item = record(raw)
    if (!item || (item.resource_type !== undefined && item.resource_type !== 'volume')) continue
    const id = Number(item.id)
    const name = typeof item.name === 'string' ? item.name.trim() : ''
    if (!Number.isSafeInteger(id) || id <= 0 || !name) continue
    const year = Number.parseInt(String(item.start_year ?? ''), 10)
    const publisher = record(item.publisher)?.name
    const image = (record(item.image) ?? {}) as ComicVineImage
    candidates.push({
      id,
      name: name.slice(0, 120),
      startYear: Number.isInteger(year) && year > 1800 && year < 3000 ? year : null,
      publisher: typeof publisher === 'string' && publisher.trim() ? publisher.trim().slice(0, 80) : null,
      issueCount: Math.max(0, Math.floor(Number(item.count_of_issues) || 0)),
      thumbnailUrl: httpsUrl(image.thumb_url) ?? httpsUrl(image.small_url)
    })
    if (candidates.length >= limit) break
  }
  return candidates
}

/**
 * Issue covers from an /issues/?filter=volume:<id> response. For manga, issue N is volume N:
 * whole issue numbers only, sorted, first cover per number wins.
 */
export function mapIssueCovers(body: unknown): IssueCover[] {
  const results = record(body)?.results
  if (!Array.isArray(results)) return []
  const byVolume = new Map<number, IssueCover>()
  for (const raw of results) {
    const item = record(raw)
    if (!item) continue
    const number = Number(String(item.issue_number ?? '').trim())
    if (!Number.isInteger(number) || number < 1 || number > 9999 || byVolume.has(number)) continue
    const image = (record(item.image) ?? {}) as ComicVineImage
    const imageUrl = httpsUrl(image.medium_url) ?? httpsUrl(image.super_url) ?? httpsUrl(image.original_url) ?? httpsUrl(image.small_url)
    if (imageUrl) byVolume.set(number, { volume: number, imageUrl })
  }
  return [...byVolume.values()].sort((a, b) => a.volume - b.volume)
}

/** Total results reported by a list response (for paging). */
export const totalResults = (body: unknown): number => Math.max(0, Number(record(body)?.number_of_total_results) || 0)
