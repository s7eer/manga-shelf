/**
 * What one's own sites know of the works of the library, those that a recipe calls able to say it (docs/recipes.md): the name
 * of a work in Latin letters, which chapters are in which volume, and covers of volumes where nobody else has one. They are
 * asked by the name of the work, in the order in which one has them, and nobody is asked who is not among one's sites.
 *
 * What they said is kept in userData/volume-lookup.json, and can be thrown away at any time. No Electron here.
 */
import { join } from 'node:path'
import { isOnlyInOtherLetters, searchWords } from '../shared/names-online'
import { humanizeTitle, lookupFailure, normalizeTitle, type LookupErrorCode, type LookupResult } from '../shared/online'
import {
  allNames, coverPerVolume, fullestSplit, MOST_NAMES, pickWork,
  type CoversOnSites, type CoverWish, type NamedWork, type SharpCovers, type SharpWish, type SplitOnSite, type SplitWish, type VolumeChapters, type VolumeCover, type WantedVolumes
} from '../shared/volume-lists'
import { imageExtension, type CoverStore } from './covers'
import { isMissingError, readTextWithRetry, writeTextDurablySync } from './fs-safe'
import { classifyError } from './lookup'
import type { VolumeSite } from './sources/base'

const DAY = 24 * 60 * 60_000
/** What a search found counts for a week, what a site says of volumes for a day. */
const WORKS_MS = 7 * DAY
const VOLUMES_MS = DAY
const MOST_KEPT = 80
/** So wide are the small copies that sites make for quick loading. */
const SMALL_COVER = 512
/** Whoever does not answer now does not answer about the next volume either. */
const NO_ANSWER: ReadonlySet<LookupErrorCode> = new Set(['offline', 'rate-limited'])

interface Kept<T> { at: number; found: T }
interface Answers {
  version: 1
  works: Record<string, Kept<NamedWork[]>>
  volumes: Record<string, Kept<VolumeChapters[][]>>
  covers: Record<string, Kept<VolumeCover[]>>
}
const nothing = (): Answers => ({ version: 1, works: {}, volumes: {}, covers: {} })

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 2000
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0
const isWork = (value: unknown): value is NamedWork => isObject(value) && isText(value.url) && isText(value.title) && Array.isArray(value.names) && value.names.every(isText) && value.names.length <= MOST_NAMES
const isVolume = (value: unknown): value is VolumeChapters => isObject(value) && isNumber(value.volume) && Array.isArray(value.chapters) && value.chapters.every(isNumber)
const isCover = (value: unknown): value is VolumeCover => isObject(value) && isNumber(value.volume) && isText(value.language) && isText(value.url) && (value.small === undefined || isText(value.small))
/** Written by this app alone, and read with care all the same: an answer that is not whole is asked for again. */
const wholeOnes = <T>(raw: unknown, isWhole: (found: unknown) => found is T): Record<string, Kept<T>> =>
  Object.fromEntries(Object.entries(isObject(raw) ? raw : {}).filter((entry): entry is [string, Kept<T>] => isObject(entry[1]) && isNumber(entry[1].at) && isWhole(entry[1].found)))
const listOf = <T>(isOne: (value: unknown) => value is T) => (found: unknown): found is T[] => Array.isArray(found) && found.every(isOne)

/** What a work goes by in Latin letters, and its number at AniList. */
export interface LatinName {
  title: string
  anilistId: number | null
}

export interface VolumeLookupOptions {
  directory: string
  /** The sites that can be asked, in the order one has them. */
  sites: () => readonly VolumeSite[]
  covers?: CoverStore
  /** Cuts a cover as it was uploaded to what the app keeps (Electron does the work). */
  prepareCover?: (bytes: Uint8Array, spineRight: boolean) => { bytes: Uint8Array; width: number } | null
  now?: () => number
}

export class VolumeLookup {
  readonly file: string
  private readonly now: () => number
  private kept: Answers
  /** What was asked for in this run (see latinName). */
  private readonly latinNames = new Map<string, Promise<LatinName | null>>()

  constructor(private readonly options: VolumeLookupOptions) {
    this.file = join(options.directory, 'volume-lookup.json')
    this.now = options.now ?? Date.now
    this.kept = this.read()
  }

  private read(): Answers {
    try {
      const raw: unknown = JSON.parse(readTextWithRetry(this.file))
      if (!isObject(raw) || raw.version !== 1) return nothing()
      return { version: 1, works: wholeOnes(raw.works, listOf(isWork)), volumes: wholeOnes(raw.volumes, listOf(listOf(isVolume))), covers: wholeOnes(raw.covers, listOf(isCover)) }
    } catch (error) {
      if (!isMissingError(error)) console.error('What sites said of volumes could not be read; they are asked again', error)
      return nothing()
    }
  }

  /** The answer from before, or a new one, which is kept. One that says nothing is asked for again the next day. */
  private async ask<T>(list: Record<string, Kept<T[]>>, key: string, goodFor: number, ask: () => Promise<T[]>, isEnough: (found: T[]) => boolean = () => true): Promise<T[]> {
    const before = Object.hasOwn(list, key) ? list[key] : undefined, age = before ? this.now() - before.at : Infinity
    if (before && age >= 0 && age <= (before.found.length ? goodFor : DAY) && isEnough(before.found)) return before.found
    const found = await ask()
    list[key] = { at: this.now(), found }
    for (const [old] of Object.entries(list).sort(([, a], [, b]) => b.at - a.at).slice(MOST_KEPT)) delete list[old]
    try {
      writeTextDurablySync(this.file, JSON.stringify(this.kept), { backup: false })
    } catch (error) {
      console.error('What sites said of volumes could not be kept', error)
    }
    return found
  }

  private called(site: VolumeSite, title: string, words: string): Promise<NamedWork[]> {
    return this.ask(this.kept.works, `${site.info.id} ${normalizeTitle(title).slice(0, 120)}`, WORKS_MS, () => site.called(words.slice(0, 100)))
  }

  /** The work that is meant, on this site: by its title, and by the name of its folder where nothing goes by that. */
  private async find(site: VolumeSite, wanted: WantedVolumes): Promise<NamedWork | null> {
    const { title, folderName } = wanted
    let works = await this.called(site, title, humanizeTitle(title))
    if (!works.length && folderName && normalizeTitle(folderName) !== normalizeTitle(title)) works = await this.called(site, folderName, humanizeTitle(folderName))
    return pickWork(works, wanted)
  }

  /**
   * The Latin name of a work that is called `title` in other letters: "هجوم العمالقة" is among the names of some sites. Null
   * when none has exactly that name.
   */
  latinName(title: string): Promise<LatinName | null> {
    const key = normalizeTitle(searchWords(title)).slice(0, 120), known = this.latinNames.get(key)
    if (known || !key) return known ?? Promise.resolve(null)
    const asked = this.findLatinName(title, key)
    this.latinNames.set(key, asked)
    // Without an answer the next one who asks gets another try.
    asked.then((found) => { if (!found) this.latinNames.delete(key) }, () => this.latinNames.delete(key))
    return asked
  }

  private async findLatinName(title: string, key: string): Promise<LatinName | null> {
    let failed: unknown
    for (const site of this.options.sites().filter(({ info }) => info.everyName)) {
      try {
        const works = await this.called(site, title, searchWords(title))
        const called = works.filter((work) => allNames(work).some((name) => normalizeTitle(name) === key)), work = called.find(({ aniList }) => aniList) ?? called[0]
        const name = work && [work.english, work.title, ...work.names].find((entry) => entry && !isOnlyInOtherLetters(entry) && /[a-z]{2}/i.test(entry))
        if (name) return { title: name, anilistId: work.aniList }
      } catch (error) {
        failed = error
      }
    }
    if (failed) throw failed
    return null
  }

  /** Which chapters are in which volume, out of the lists of the first site that knows the work and whose list can be trusted. */
  async findVolumeSplit(wish: SplitWish): Promise<LookupResult<SplitOnSite | null>> {
    const chapterNumbers = [...new Set(wish.chapterNumbers.filter((number) => Number.isFinite(number) && number >= 0 && number <= 99_999))].slice(0, 5000)
    let failed: LookupErrorCode | null = null
    for (const site of chapterNumbers.length ? this.options.sites().filter(({ hasChapters }) => hasChapters) : []) {
      try {
        const work = await this.find(site, wish)
        if (!work) continue
        const lists = await this.ask(this.kept.volumes, `${site.info.id} ${work.url}`, VOLUMES_MS, () => site.chapters(work.url))
        const split = fullestSplit(lists, chapterNumbers, wish.numbered === true)
        if (split) return { ok: true, value: { ...split, title: work.title, site: site.info.name, ...(work.language ? { language: work.language } : {}) } }
      } catch (error) {
        failed = classifyError(error)
      }
    }
    return failed ? lookupFailure(failed) : { ok: true, value: null }
  }

  /** The covers a site has of a work, unless the ones that are kept lack a volume that is asked for: it may have come since. */
  private async coversOf(site: VolumeSite, work: NamedWork, volumes: readonly number[]): Promise<Map<number, VolumeCover>> {
    return coverPerVolume(await this.ask(this.kept.covers, `${site.info.id} ${work.url}`, VOLUMES_MS, () => site.covers(work.url), (covers) => volumes.every((volume) => covers.some((cover) => cover.volume === volume))))
  }

  /** Fills these volumes, which have no cover, from the sites that have some. Only what is a picture is stored; a failure leaves the series as it is. */
  async fillMissingCovers(wish: CoverWish): Promise<LookupResult<CoversOnSites>> {
    const { covers: store, sites } = this.options
    const wanted = new Set(wish.volumes.filter((volume) => Number.isInteger(volume) && volume >= 1 && volume <= 9999).sort((a, b) => a - b))
    if (!wanted.size) return { ok: true, value: { covers: {}, failed: 0 } }
    if (!store) return lookupFailure('server')
    const covers: Record<string, string> = {}
    let failed: LookupErrorCode | null = null, language: string | undefined
    for (const site of sites().filter(({ hasCovers }) => hasCovers)) {
      try {
        const work = await this.find(site, wish)
        if (!work) continue
        const here = await this.coversOf(site, work, [...wanted])
        language ??= work.language
        for (const volume of [...wanted]) {
          const cover = here.get(volume)
          const bytes = cover && await site.picture(cover).catch((error) => { failed = classifyError(error); if (NO_ANSWER.has(failed)) throw error; return null })
          if (!bytes || !imageExtension(bytes)) continue
          covers[String(volume)] = await store.importBytes(wish.seriesId, volume, bytes)
          wanted.delete(volume)
        }
      } catch (error) {
        failed = classifyError(error)
      }
      if (!wanted.size) break
    }
    return Object.keys(covers).length ? { ok: true, value: { covers, failed: wanted.size, ...(language ? { language } : {}) } } : lookupFailure(failed ?? 'not-found')
  }

  /** Replaces covers that are the small copies of a site by the whole pictures. Only a JPEG exactly that wide is touched, so other covers stay as they are. */
  async sharpenCovers(wish: SharpWish): Promise<LookupResult<SharpCovers>> {
    const { covers: store, prepareCover, sites } = this.options
    if (!store || !prepareCover) return lookupFailure('server')
    const small: number[] = []
    for (const volume of wish.volumes) if (await store.jpegWidth(wish.files[String(volume)] ?? '') === SMALL_COVER) small.push(volume)
    const covers: Record<string, string> = {}
    let failed: LookupErrorCode | null = null, isKnown = false
    for (const site of small.length ? sites().filter(({ hasCovers }) => hasCovers) : []) {
      try {
        const work = await this.find(site, wish)
        if (!work) continue
        isKnown = true
        const left = small.filter((volume) => !covers[String(volume)]), here = await this.coversOf(site, work, left)
        await Promise.all(left.map(async (volume) => {
          const cover = here.get(volume)
          const bytes = cover && await site.picture(cover, true).catch((error) => { if (NO_ANSWER.has(classifyError(error))) throw error; return null })
          const ready = bytes && imageExtension(bytes) && prepareCover(bytes, cover.language === 'ja')
          if (ready && ready.width > SMALL_COVER) covers[String(volume)] = await store.importBytes(wish.seriesId, volume, ready.bytes)
        }))
      } catch (error) {
        failed = classifyError(error)
      }
    }
    return failed && !Object.keys(covers).length ? lookupFailure(failed) : { ok: true, value: { covers, small: isKnown ? small.length : 0 } }
  }
}
