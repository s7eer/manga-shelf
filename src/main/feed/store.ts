/**
 * What was gathered for the page of all sites, in userData/feed.json: it stands there at once at the next start, also without
 * a connection. It can be thrown away at any time: everything in it can be asked for again.
 */
import { promises as fsp } from 'node:fs'
import { join } from 'node:path'
import { isWorkKind } from '../../shared/kinds'
import { isSourceId, type SourceId } from '../../shared/sources'
import { isMissingError, writeTextDurablySync } from '../fs-safe'
import type { AniListFacts, UpdatesFacts } from './arrange'
import type { LearnedWork } from './known-works'
import { listed, type Listed, type SiteList } from './site-lists'

export interface StoredFeed {
  version: 1
  /** The lists of a site by its id, and " novel" behind it where its novels were listed alone. */
  lists: Record<string, SiteList>
  /** Works by AniList's number. */
  aniList: Record<string, AniListFacts & { at: number }>
  /** Works AniList was asked for by a name, by the title they had on the page. Empty = it has none of that name. */
  names: Record<string, { at: number; found: LearnedWork[] }>
  /** Works by their title. `found` is null when MangaUpdates has none of that name. */
  updates: Record<string, { at: number; found: UpdatesFacts | null }>
  /** How many questions MangaUpdates was asked on this day. */
  asked: { day: string; count: number }
}

const DAY = 86_400_000
/** What was asked about a work, or a list that was read, longer ago than this is forgotten. */
const FORGET_MS = 45 * DAY
const SAVE_AFTER_MS = 5000

export const emptyFeed = (): StoredFeed => ({ version: 1, lists: {}, aniList: {}, names: {}, updates: {}, asked: { day: '', count: 0 } })
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const numberIn = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0)
const siteOf = (key: string): SourceId | null => { const id = key.replace(/ novel$/, ''); return isSourceId(id) ? id : null }

function learnedIn(raw: unknown): LearnedWork[] {
  if (!isObject(raw) || !numberIn(raw.number) || !isWorkKind(raw.kind) || raw.kind === 'novel' || !Array.isArray(raw.names)) return []
  return [{
    number: numberIn(raw.number), kind: raw.kind, names: raw.names.filter((name): name is string => typeof name === 'string'), mark: numberIn(raw.mark), readers: numberIn(raw.readers),
    adult: raw.adult === true, ecchi: raw.ecchi === true, love: raw.love === true, harem: raw.harem === true
  }]
}

/** Written by this app alone, and read with care all the same: what is not whole is left out. */
export function readFeed(raw: unknown): StoredFeed {
  if (!isObject(raw) || raw.version !== 1) return emptyFeed()
  const works = (value: unknown, site: SourceId): Listed[] => (Array.isArray(value) ? value : []).flatMap((item) => (isObject(item) ? listed(item as unknown as Listed, site) ?? [] : []))
  const lists: StoredFeed['lists'] = {}
  for (const [key, value] of Object.entries(isObject(raw.lists) ? raw.lists : {})) {
    const site = siteOf(key)
    if (!site || !isObject(value) || typeof value.base !== 'string') continue
    const items = works(value.items, site)
    lists[key] = {
      base: value.base, at: numberIn(value.at), pages: numberIn(value.pages), whole: Math.min(items.length, numberIn(value.whole)), hasMore: value.hasMore === true, items,
      mostRead: works(value.mostRead, site)
    }
  }
  const kindIn = (value: unknown): AniListFacts['kind'] => (isWorkKind(value) ? value : null)
  const aniList = Object.fromEntries(Object.entries(isObject(raw.aniList) ? raw.aniList : {}).flatMap(([number, value]) => (isObject(value) && numberIn(value.at)
    ? [[number, { at: numberIn(value.at), adult: value.adult === true, ecchi: value.ecchi === true, readers: numberIn(value.readers), kind: kindIn(value.kind), ...(typeof value.art === 'string' && value.art.startsWith('https://') ? { art: value.art } : {}) }]] : [])))
  const updates = Object.fromEntries(Object.entries(isObject(raw.updates) ? raw.updates : {}).flatMap(([title, value]) => (isObject(value) && numberIn(value.at)
    ? [[title, { at: numberIn(value.at), found: isObject(value.found) ? { adult: value.found.adult === true, kind: kindIn(value.found.kind) } : null }]] : [])))
  const names = Object.fromEntries(Object.entries(isObject(raw.names) ? raw.names : {}).flatMap(([title, value]) => (isObject(value) && numberIn(value.at)
    ? [[title, { at: numberIn(value.at), found: (Array.isArray(value.found) ? value.found : []).flatMap(learnedIn) }]] : [])))
  const asked = isObject(raw.asked) && typeof raw.asked.day === 'string' ? { day: raw.asked.day, count: numberIn(raw.asked.count) } : { day: '', count: 0 }
  return { version: 1, lists, aniList, names, updates, asked }
}

export class FeedStore {
  readonly file: string
  private state: Promise<StoredFeed> | null = null
  private here: StoredFeed | null = null
  private timer: NodeJS.Timeout | undefined
  private writing: Promise<void> = Promise.resolve()

  constructor(directory: string, private readonly now: () => number = Date.now) {
    this.file = join(directory, 'feed.json')
  }

  /** Read when the page is first shown: nothing of this is part of the start. */
  load(): Promise<StoredFeed> {
    return (this.state ??= fsp.readFile(this.file, 'utf8').then((text) => readFeed(JSON.parse(text))).catch((error) => {
      if (!isMissingError(error)) console.error('What was gathered from the sites could not be read; it is asked for again', error)
      return emptyFeed()
    }).then((state) => (this.here = state)))
  }

  /** Several changes are written together a little later. */
  changed(): void {
    this.timer ??= setTimeout(() => { this.timer = undefined; this.writing = this.writing.then(() => this.write()) }, SAVE_AFTER_MS)
    this.timer.unref?.()
  }

  private text(): string {
    const { lists, aniList, names, updates } = this.here!
    for (const kept of [lists, aniList, names, updates]) for (const [key, { at }] of Object.entries(kept)) if (this.now() - at > FORGET_MS) delete kept[key]
    return JSON.stringify(this.here)
  }

  private async write(): Promise<void> {
    const part = `${this.file}.${process.pid}.tmp`
    try {
      await fsp.writeFile(part, this.text(), 'utf8')
      await fsp.rename(part, this.file)
    } catch (error) {
      await fsp.rm(part, { force: true }).catch(() => undefined)
      console.error('What was gathered from the sites could not be kept', error)
    }
  }

  /** The app closes: what waits to be written is written now. */
  close(): void {
    if (!this.timer || !this.here) return
    clearTimeout(this.timer)
    this.timer = undefined
    try { writeTextDurablySync(this.file, this.text(), { backup: false }) } catch (error) { console.error('What was gathered from the sites could not be kept', error) }
  }
}
