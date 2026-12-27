/**
 * Finds the translation of a chapter whose file lies elsewhere now. A translation is kept under the whole path of its
 * chapter and the date of the file, and on another PC, or after the folder was moved, neither is the same. So it is noted
 * what the file is called, in which folder it lies, and how large it is: that stays. The notes are in places.json beside
 * the translations and go into a backup with them. Chapters of sites need none: their address is the same everywhere. Only how
 * many pages one has is noted when its translation came out of a file (translation-files.ts), for nobody may have opened it here.
 */
import { promises as fsp } from 'node:fs'
import { join } from 'node:path'
import { LANGUAGE_IDS, isLanguageId, type LanguageId } from '../shared/languages/index'
import { isPageName } from '../shared/scan-rules'
import { chapterSourceUrl } from '../shared/source-url'
import type { Library, Series } from '../shared/types'
import { novelRefKey, splitNovelFile } from '../shared/novel'
import { variantSourcePath } from '../shared/variants'
import { readIfPresent, renamePatiently, writeFlushed } from './flushed'
import { novelFileName } from './novel/translate'
import { comicFileName } from './translate'

interface Place {
  /** The folder and the file, "berserk/chapter 1.cbz"; for a book with the chapter in it, "overlord/v01.epub#c4". */
  at: string
  /** Of a comic: how many pages it has, and how large they are together. */
  pages?: number
  bytes?: number
  /** Absent for Arabic. */
  language?: LanguageId
  /** Its translation. */
  file: string
}
interface Places {
  comics: Place[]
  novels: Place[]
  /** The pages of chapters on sites, by their address. */
  sites: Record<string, number>
}
type Kind = 'comics' | 'novels'

const FILE = /^[a-f0-9]{40}\.json$/
const MOST = 50_000
/** Files that are looked at to find out whose translation one is. They lie on a drive that may be slow. */
const MOST_LOOKS = 3000

const nameOf = (path: string): string => path.split(/[\\/]+/).filter(Boolean).slice(-2).join('/').toLowerCase()
const siteKey = (sourceUrl: string, language: LanguageId): string => (language === 'ar' ? sourceUrl : `${language}|${sourceUrl}`)
function readSiteKey(key: string): { sourceUrl: string; language: LanguageId } | null {
  const bar = key.indexOf('|')
  if (bar > 0) {
    const language = key.slice(0, bar), sourceUrl = key.slice(bar + 1)
    return isLanguageId(language) && /^https?:/i.test(sourceUrl) ? { sourceUrl, language } : null
  }
  return /^https?:/i.test(key) ? { sourceUrl: key, language: 'ar' } : null
}

/** Size and date of a chapter's file: a replaced one is not shown with old lines. */
export const stampOf = async (path: string): Promise<string> => { const stat = await fsp.stat(path); return `${stat.size}:${Math.round(stat.mtimeMs)}` }

/** How large a chapter is: its file, or all pages of its folder. */
async function bytesOf(path: string): Promise<number> {
  const stat = await fsp.stat(path)
  if (stat.isFile()) return stat.size
  const sizes = await Promise.all((await fsp.readdir(path)).filter(isPageName).map((name) => fsp.stat(join(path, name)).then(({ size }) => size)))
  return sizes.reduce((sum, size) => sum + size, 0)
}

function readPlaces(raw: unknown): Places {
  const list = (value: unknown): Place[] => (Array.isArray(value) ? value : []).slice(0, MOST).flatMap((entry: Partial<Place> | null): Place[] => {
    if (typeof entry?.at !== 'string' || !entry.at || entry.at.length > 1000 || typeof entry.file !== 'string' || !FILE.test(entry.file)) return []
    const language = entry.language === undefined || entry.language === 'ar' ? undefined : isLanguageId(entry.language) ? entry.language : null
    if (language === null) return []
    return [{ at: entry.at, file: entry.file, ...(Number.isInteger(entry.pages) ? { pages: entry.pages } : {}), ...(Number.isInteger(entry.bytes) ? { bytes: entry.bytes } : {}), ...(language ? { language } : {}) }]
  })
  const { comics, novels, sites } = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<Record<keyof Places, unknown>>
  const counts = Object.entries(typeof sites === 'object' && sites !== null ? sites : {}).filter((entry): entry is [string, number] => readSiteKey(entry[0]) !== null && Number.isInteger(entry[1]))
  return { comics: list(comics), novels: list(novels), sites: Object.fromEntries(counts.slice(-MOST)) }
}
const languageOfPlace = (place: Omit<Place, 'file'>): LanguageId => place.language ?? 'ar'
const isSame = (one: Omit<Place, 'file'>, two: Omit<Place, 'file'>): boolean =>
  one.at === two.at && one.pages === two.pages && one.bytes === two.bytes && languageOfPlace(one) === languageOfPlace(two)

/** What the translators need of this (translate.ts, novel/translate.ts). `key` is what they keep a chapter under. */
export interface KnownPlaces<Key> {
  /** The file that holds this chapter's translation, under a name from another place. */
  find(key: Key): Promise<string | null>
  /** The translation of this chapter is kept in `file` from now on; null when it is not wanted any more. */
  note(key: Key, file: string | null): Promise<void>
}

export class TranslationPlaces {
  private known: Promise<Places> | null = null
  private queue: Promise<unknown> = Promise.resolve()

  /** `earlier`: what the address of a chapter was before its site moved. */
  constructor(private readonly directory: string, private readonly earlier?: (sourceUrl: string) => string[]) {}

  private load(): Promise<Places> {
    return (this.known ??= this.read().catch((error) => {
      this.known = null
      throw error
    }))
  }

  private async read(): Promise<Places> {
    const file = join(this.directory, 'places.json')
    const text = await readIfPresent(file)
    if (text === null) return readPlaces(null)
    let raw: Partial<Places> | null
    try { raw = JSON.parse(text) } catch { raw = null }
    const object = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw as Partial<Places> : null
    const ours = !!object && (Array.isArray(object.comics) || Array.isArray(object.novels) ||
      (!!object.sites && typeof object.sites === 'object' && !Array.isArray(object.sites)))
    if (ours) return readPlaces(object)
    // If this fails, the old notes must stay in the way.
    await renamePatiently(file, `${file}.corrupt-${Date.now()}`)
    return readPlaces(raw)
  }

  /** One change after the other; `edit` answers whether there is one. */
  private change(edit: (places: Places) => boolean): Promise<void> {
    const done = this.queue.then(async () => {
      const places = await this.load()
      if (!edit(places)) return
      await fsp.mkdir(this.directory, { recursive: true })
      await writeFlushed(join(this.directory, 'places.json'), JSON.stringify({ version: 1, ...places }))
    })
    this.queue = done.catch(() => {})
    return done
  }

  private set(kind: Kind, place: Omit<Place, 'file'>, file: string | null, language: LanguageId = 'ar'): Promise<void> {
    return this.change((places) => {
      const wanted: Omit<Place, 'file'> = language === 'ar' ? place : { ...place, language }
      const others = places[kind].filter((other) => !isSame(other, wanted))
      if (file && places[kind].some((other) => other.file === file && isSame(other, wanted))) return false
      if (!file && others.length === places[kind].length) return false
      places[kind] = [...(file ? [{ ...wanted, file }] : []), ...others].slice(0, MOST)
      return true
    })
  }

  /** `pathOf` tells the file of an address; null for a site. */
  forComics(pathOf: (sourceUrl: string) => string | null): KnownPlaces<{ sourceUrl: string; pageCount: number; language: LanguageId }> {
    return {
      find: async ({ sourceUrl, pageCount, language }) => {
        const path = pathOf(sourceUrl)
        const name = path && nameOf(path)
        const alike = name ? (await this.load()).comics.filter(({ at, pages, language: there }) => at === name && pages === pageCount && (there ?? 'ar') === language) : []
        if (!alike.length) return null
        const bytes = await bytesOf(path!).catch(() => -1)
        return alike.find((place) => place.bytes === bytes)?.file ?? null
      },
      note: async ({ sourceUrl, pageCount, language }, file) => {
        const path = pathOf(sourceUrl)
        const bytes = path ? await bytesOf(path).catch(() => null) : null
        if (path && bytes !== null) await this.set('comics', { at: nameOf(path), pages: pageCount, bytes }, file, language)
      }
    }
  }

  /** The text of a novel has marks of its own, so a book that was replaced by another does no harm. */
  forNovels(): KnownPlaces<{ chapter: string; language: LanguageId }> {
    const at = (key: string): string | null => (key.startsWith('file:') ? nameOf(key.slice(5)) : null)
    return {
      find: async ({ chapter, language }) => {
        const name = at(chapter)
        return name ? (await this.load()).novels.find((place) => place.at === name && (place.language ?? 'ar') === language)?.file ?? null : null
      },
      note: async ({ chapter, language }, file) => { const name = at(chapter); if (name) await this.set('novels', { at: name }, file, language) }
    }
  }

  /** How many pages the chapter of a site has, when that was noted. */
  async pagesOf(sourceUrl: string, language: LanguageId = 'ar'): Promise<number | undefined> {
    const { sites } = await this.load()
    return [sourceUrl, ...this.earlier?.(sourceUrl) ?? []].map((url) => sites[siteKey(url, language)]).find((count) => count !== undefined)
  }
  /** Null: the translation is gone. */
  notePages(counts: Record<string, number | null>, language: LanguageId = 'ar'): Promise<void> {
    return this.change(({ sites }) => {
      const fresh = Object.entries(counts).map(([sourceUrl, count]) => [siteKey(sourceUrl, language), count] as const).filter(([key, count]) => sites[key] !== (count ?? undefined))
      for (const [key, count] of fresh) if (count === null) delete sites[key]; else sites[key] = count
      return fresh.length > 0
    })
  }

  /** The notes of a backup: where nothing is known here yet. */
  async bringIn(raw: unknown): Promise<void> {
    const theirs = readPlaces(raw)
    await this.change((places) => {
      let any = false
      for (const kind of ['comics', 'novels'] as const) {
        const more = theirs[kind].filter((place) => !places[kind].some((own) => isSame(own, place)))
        any ||= more.length > 0
        places[kind].push(...more)
      }
      for (const [sourceUrl, count] of Object.entries(theirs.sites)) if (places.sites[sourceUrl] === undefined) { any = true; places.sites[sourceUrl] = count }
      return any
    })
  }

  /** The notes for a backup, as text. Those that were translated before there were notes are looked for among the chapters of the library. Null when nothing is translated. */
  async forBackup(library: Pick<Library, 'series' | 'read' | 'progress'>): Promise<string | null> {
    const filesIn = async (folder: string): Promise<Set<string>> => new Set((await fsp.readdir(folder).catch(() => [])).filter((name) => FILE.test(name)))
    const files = { comics: await filesIn(this.directory), novels: await filesIn(join(this.directory, 'novels')) }
    const known = await this.load()
    const noted: Places = { comics: known.comics.filter(({ file }) => files.comics.has(file)), novels: known.novels.filter(({ file }) => files.novels.has(file)), sites: known.sites }
    for (const kind of ['comics', 'novels'] as const) for (const { file } of noted[kind]) files[kind].delete(file)
    for (const [key, pageCount] of Object.entries(noted.sites)) {
      const site = readSiteKey(key)
      if (site) files.comics.delete(comicFileName({ language: site.language, sourceUrl: site.sourceUrl, pageCount }, ''))
    }
    if (files.comics.size + files.novels.size > 0) await this.search(library, files, noted)
    return noted.comics.length + noted.novels.length + Object.keys(noted.sites).length ? JSON.stringify({ version: 1, ...noted }) : null
  }

  private async search({ series, read, progress }: Pick<Library, 'series' | 'read' | 'progress'>, files: Record<Kind, Set<string>>, noted: Places): Promise<void> {
    const pages = new Set<unknown>()
    for (const file of files.comics) pages.add(await fsp.readFile(join(this.directory, file), 'utf8').then((text) => (JSON.parse(text) as { pageCount?: unknown }).pageCount, () => null))
    // Only what somebody has read was ever translated.
    const touched = ({ id }: Series): number => (progress[id] ? 2 : 0) + (read[id]?.length ? 1 : 0)
    let looks = 0
    for (const { rootPath, chapters } of series.filter((work) => !work.web).sort((a, b) => touched(b) - touched(a))) {
      for (const chapter of chapters) for (const { file, kind = 'pdf', absolutePath, pageCount } of [chapter, ...chapter.variants]) {
        if (kind === 'text') {
          const book = splitNovelFile(file)
          const path = book && variantSourcePath(rootPath, book.name, absolutePath)
          if (!path) continue
          const chapterKey = novelRefKey({ from: 'file', path, id: book!.id })
          for (const language of LANGUAGE_IDS) {
            const name = novelFileName(chapterKey, language)
            if (files.novels.delete(name)) noted.novels.push({ at: nameOf(`${path}#${book!.id}`), file: name, ...(language !== 'ar' ? { language } : {}) })
          }
          continue
        }
        if (!files.comics.size || !pageCount || !pages.has(pageCount) || looks++ >= MOST_LOOKS) continue
        const path = variantSourcePath(rootPath, file, absolutePath)
        const stamp = await stampOf(path).catch(() => null)
        if (stamp === null) continue
        const sourceUrl = chapterSourceUrl(rootPath, file, kind, absolutePath)
        for (const language of LANGUAGE_IDS) {
          const name = comicFileName({ language, sourceUrl, pageCount }, stamp)
          if (files.comics.delete(name)) noted.comics.push({ at: nameOf(path), pages: pageCount, bytes: await bytesOf(path), ...(language !== 'ar' ? { language } : {}), file: name })
        }
      }
    }
  }
}
