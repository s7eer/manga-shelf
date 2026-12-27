/**
 * Sites that answer with data (JSON) instead of pages. Their lists are found by what stands in them, as those of a page
 * are, and a recipe only says what is called otherwise there (data-names.ts).
 */
import type { SourceMangaStatus } from '../../shared/sources'
import { hostOf } from './addresses'
import { isRealImageUrl } from './base'
import type { Names } from './data-names'
import { take, wordsAt, wordsOf } from './data-path'
import { linkPattern, resolveUrl } from './structure'

export type Json = Record<string, unknown>
export const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)

/** What is needed to read the answers of a site. */
export interface DataReader {
  /** Its address. */
  home: string
  /** The family of its works: "title/*". */
  works: string
  names: Names
  now: number
  coverAt?: string
}

/** The data of an answer; undefined for a page. */
export function dataOf(text: string): unknown {
  if (!/^\s*[[{]/.test(text)) return undefined
  try { return JSON.parse(text) } catch { return undefined }
}

const DEEPEST = 8
const MOST = 100_000

/** Every value in the data, the nearest first. */
export function* within(data: unknown): Generator<unknown> {
  let left = MOST
  for (let level = [data], depth = 0; level.length && depth <= DEEPEST; depth++) {
    const next: unknown[] = []
    for (const value of level) {
      if (--left < 0) return
      yield value
      if (typeof value === 'object' && value !== null) for (const child of Array.isArray(value) ? value : Object.values(value)) next.push(child)
    }
    level = next
  }
}

/** The largest list in the data whose entries are what is looked for. */
export function bestList<T>(data: unknown, read: (entry: unknown) => T | null): T[] {
  let best: T[] = []
  for (const value of within(data)) {
    if (!Array.isArray(value) || value.length <= best.length) continue
    const found = value.flatMap((entry) => read(entry) ?? [])
    if (found.length > best.length) best = found
  }
  return best
}

/** The first object that is what is looked for. */
export function firstObject<T>(data: unknown, read: (entry: Json) => T | null): T | null {
  for (const value of within(data)) {
    const found = isObject(value) ? read(value) : null
    if (found !== null) return found
  }
  return null
}

const TAG = /<(?:a|li|ul|div|img|p|tr|table|section|article|span)\b[^<>]*>/i
/** A piece of a page that was put into data: `{"success":true,"data":{"html":"<li>…"}}`. Null when there is none. */
export function htmlInData(data: unknown): string | null {
  const pieces: string[] = []
  for (const value of within(data)) if (typeof value === 'string' && TAG.test(value)) pieces.push(value)
  return pieces.length ? pieces.join('\n') : null
}

/** What data says about the pages of a list: beside the list, or in a box of its own. */
function pagesSaid(data: unknown): { more?: boolean; last?: number; total?: number } {
  const boxes = [data, ...take(data, 'meta,pagination,data,links,page')].filter(isObject)
  const first = <T>(read: (box: Json) => T | undefined): T | undefined => { for (const box of boxes) { const value = read(box); if (value !== undefined) return value } return undefined }
  const number = (path: string): number | undefined => first((box) => { const [value] = wordsAt(box, path); return Number(value) > 0 ? Number(value) : undefined })
  const next = first((box) => { const name = ['next', 'next_page_url', 'nextPage', 'next_url'].find((field) => Object.hasOwn(box, field)); return name === undefined ? undefined : !!box[name] })
  return {
    more: first((box) => { const [value] = take(box, 'hasMore|has_more|hasNextPage|has_next|has_next_page'); return typeof value === 'boolean' ? value : undefined }) ?? next,
    last: number('last_page|lastPage|totalPages|total_pages|pages'), total: number('total|totalCount|total_count|count')
  }
}

/** The last page of a list, when its data says so. `step`: so many entries stand on a full page. */
export function lastPageOf(data: unknown, page: number, step: number): number | undefined {
  const { more, last, total } = pagesSaid(data)
  if (more === false) return page
  const known = last ?? (total && step > 0 ? Math.ceil(total / step) : undefined)
  // "count" can be what stands on this page alone: the link to the next one knows better.
  return known !== undefined && known > page ? known : more ? undefined : known === undefined ? undefined : page
}

/** Does a list go on behind this page? `count`: so many entries stand on it, and `step` on a full one. */
export function goesOn(data: unknown, { page, count, step }: { page: number; count: number; step: number }): boolean {
  const last = lastPageOf(data, page, step)
  return pagesSaid(data).more ?? (last === undefined ? count > 0 && count >= step : page < last)
}

/* ---------- what stands in an entry ---------- */

/** The words that stand there, or the names of the objects that do. */
export const namesAt = (entry: unknown, path: string): string[] =>
  take(entry, path).flatMap((value) => (Array.isArray(value) ? value : [value])).map((value) => wordsOf(value) || (isObject(value) ? wordsAt(value, 'name|title|label')[0] ?? '' : '')).filter(Boolean)

/** An address as the app may ask for it: secure like the site itself, also where old data still says http, at the same port and without a password. */
const own = (url: URL | null, home: string): URL | null => {
  if (!url || url.username || url.password) return null
  const { protocol, port } = new URL(home)
  if (url.protocol === 'http:' && !url.port) url.protocol = protocol
  return url.protocol === protocol && url.port === port ? url : null
}

/** An address in the data: one of this site. */
export function ownAddress(entry: unknown, { home, names }: DataReader): URL | null {
  const url = own(resolveUrl(wordsAt(entry, names.url)[0], `${home}/`), home)
  return url && `.${url.hostname}`.endsWith(`.${hostOf(home)}`) ? url : null
}

/** The page of a work, by the address that its data names or by the family of the site's works. */
export function workAddress(entry: unknown, reader: DataReader): string | null {
  const own = ownAddress(entry, reader)
  if (own && linkPattern(own) === reader.works) return own.href
  const [slug, id] = [reader.names.slug, reader.names.id].map((path) => wordsAt(entry, path)[0])
  if (!slug) return null
  const path = reader.works.split('/').map((part) => (part === '*' ? encodeURIComponent(slug) : part === '#' ? encodeURIComponent(id ?? '') : part)).join('/')
  return path.includes('//') || path.endsWith('/') ? null : ownPage(`/${path}`, reader.home)
}

/** A page of this site, or null where a path leads to another one: "//elsewhere.example/a", "/\\elsewhere.example". */
export function ownPage(path: string, home: string): string | null {
  const url = own(resolveUrl(path, `${home}/`), home)
  return url && url.host === new URL(home).host ? url.href : null
}

/** The address of a picture, however the data writes it. */
export function picture(words: string | undefined, home: string): string | null {
  const url = words && /[/.]/.test(words) ? resolveUrl(words, `${home}/`)?.href : undefined
  return url && isRealImageUrl(url) ? url : null
}

export const stateOf = (words: string): SourceMangaStatus =>
  /مستمر|on-?going|releasing|publishing|جاري/i.test(words) ? 'ongoing' : /مكتمل|منتهي|complet|finished|ended/i.test(words) ? 'completed' : 'unknown'
