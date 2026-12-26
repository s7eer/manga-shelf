/**
 * Translations that leave for somebody else as a file, and those that come from somebody else: docs/translation-files.md.
 * Whatever is taken out of a file is kept exactly like a translation that was made here.
 */
import { promises as fsp } from 'node:fs'
import type { NovelTranslation } from '../shared/novel'
import { cleanLine, readNames, type ChapterTranslation, type KnownName, type TranslatedLine } from '../shared/translate'
import {
  FILE_LIMITS, MOST_OF_TEXT, readTranslationFile, writeTranslationFile,
  type FileChapter, type FileRead, type KeepTranslations, type KeptKey, type KeptTranslation, type SaveTranslations
} from '../shared/translation-file'
import { writeFlushed } from './flushed'
import { mark, type NovelTranslator } from './novel/translate'
import { chapterId, validateKey, type Translator } from './translate'
import type { TranslationPlaces } from './translation-places'
import type { WorkNames } from './work-names'

export interface TranslationFileParts {
  pages: Pick<Translator, 'load' | 'loadMended' | 'save' | 'forget' | 'forgetMends'>
  novels: Pick<NovelTranslator, 'load' | 'save' | 'forget'>
  names: Pick<WorkNames, 'of' | 'add'>
  /** How many pages the chapters of sites have that nobody may have opened here: a translation is kept under that number. */
  places: Pick<TranslationPlaces, 'pagesOf' | 'notePages'>
  /** Is the drive there on which the file of this chapter lies? One that is not would hold up everything else. */
  isThere(sourceUrl: string): Promise<boolean>
}

/** Chapters looked at together. */
const AT_ONCE = 8
const MOST_KEYS = 20_000

async function each<T, R>(items: readonly T[], run: (item: T) => Promise<R>): Promise<R[]> {
  const found: R[] = []
  for (let at = 0; at < items.length; at += AT_ONCE) found.push(...await Promise.all(items.slice(at, at + AT_ONCE).map(run)))
  return found
}

const isOnSite = (sourceUrl: string): boolean => /^https?:/i.test(sourceUrl)

/** A key as the window sends it, checked. Throws when it is none. */
export function readKeptKey(raw: unknown): KeptKey {
  const key = raw as Partial<Record<'kind' | 'sourceUrl' | 'pageCount' | 'chapter', unknown>> | null
  if (key?.kind === 'text' && typeof key.chapter === 'string' && key.chapter && key.chapter.length <= 4500) return { kind: 'text', chapter: key.chapter }
  if (key?.kind !== 'pages') throw new Error('Not a chapter.')
  const { sourceUrl, pageCount } = validateKey({ sourceUrl: key.sourceUrl, pageCount: key.pageCount ?? 1 })
  return { kind: 'pages', sourceUrl, ...(key.pageCount === undefined ? {} : { pageCount }) }
}
const chaptersOf = <T>(raw: unknown, most: number): T[] => {
  if (!Array.isArray(raw) || !raw.length || raw.length > most) throw new Error('No chapters were given.')
  return raw as T[]
}

/** The chapter as the names book notes it. */
const noteOf = (key: KeptKey): string => (key.kind === 'text' ? mark(key.chapter) : chapterId(key.sourceUrl))

const textOf = (translation: ChapterTranslation | NovelTranslation): string =>
  ('paragraphs' in translation ? Object.values(translation.paragraphs) : Object.values(translation.pages).flat().map((line: TranslatedLine) => line.text)).join('\n')

/** Is this name in the chapter? For a novel that is noted, on pages it is looked for in the lines. */
function saysName(translation: ChapterTranslation | NovelTranslation): (name: KnownName) => boolean {
  if ('paragraphs' in translation) return ({ name }) => Object.hasOwn(translation.names ?? {}, name)
  const said = textOf(translation)
  return ({ arabic }) => said.includes(arabic)
}

export class TranslationFiles {
  constructor(private readonly parts: TranslationFileParts) {}

  /** What is translated of these chapters. */
  kept(raw: unknown): Promise<(KeptTranslation | null)[]> {
    const keys = Array.isArray(raw) ? raw.slice(0, MOST_KEYS).map(readKeptKey) : []
    return each(keys, async (key) => {
      const found = await this.load(key)
      if (!found) return null
      if ('pages' in found) return { pages: found.pageCount, done: Object.keys(found.pages).length }
      const share = Object.keys(found.paragraphs).length / found.count
      return share > 0 ? { pages: 100, done: share < MOST_OF_TEXT ? Math.max(1, Math.floor(share * 100)) : 100 } : null
    })
  }

  /**
   * With its work, names that were corrected since are written as they are now, and mended lines stand in it. A novel is read with the names book
   * anyway.
   */
  private async load(key: KeptKey, work?: string): Promise<ChapterTranslation | NovelTranslation | null> {
    if (key.kind === 'text') return this.parts.novels.load(key.chapter)
    const pageCount = key.pageCount ?? await this.parts.places.pagesOf(key.sourceUrl)
    if (!pageCount || (!isOnSite(key.sourceUrl) && !await this.parts.isThere(key.sourceUrl))) return null
    return this.parts.pages[work === undefined ? 'load' : 'loadMended']({ sourceUrl: key.sourceUrl, pageCount }, work)
  }

  /** Writes the translations of these chapters into one file. Those that have none any more are left out. */
  async write(target: string, wish: SaveTranslations): Promise<void> {
    const chapters = (await each(chaptersOf<SaveTranslations['chapters'][number]>(wish.chapters, FILE_LIMITS.chapters), async ({ key, number, name, url, shapes }): Promise<FileChapter[]> => {
      const checked = readKeptKey(key)
      const translation = await this.load(checked, wish.work ?? '')
      return translation ? [{ kind: checked.kind, number, name, url, shapes, translation } as FileChapter] : []
    })).flat()
    if (!chapters.length) throw new Error('This has no translation any more.')
    const said = chapters.map(({ translation }) => saysName(translation))
    const names = (await this.parts.names.of(cleanLine(wish.work) ?? '')).filter((name) => said.some((says) => says(name)))
    const text = writeTranslationFile({ ...wish, names, chapters })
    if (Buffer.byteLength(text) > FILE_LIMITS.bytes) throw new Error('This is too much for one file. Choose fewer chapters.')
    // Until it is whole, a file of this name that is there already stays.
    await writeFlushed(target, text)
  }

  async read(path: string): Promise<FileRead> {
    const stat = await fsp.stat(path)
    if (!stat.isFile() || stat.size > FILE_LIMITS.bytes) return { ok: false, problem: 'other' }
    return readTranslationFile(await fsp.readFile(path, 'utf8'))
  }

  /** Keeps translations for chapters that are here, or on a site. A name that is known already stays as it is. */
  async keep(wish: KeepTranslations): Promise<void> {
    const work = cleanLine(wish.work) ?? ''
    let names = readNames(wish.names, Infinity)
    const counted: Record<string, number> = {}
    for (const { key: raw, translation } of chaptersOf<KeepTranslations['chapters'][number]>(wish.chapters, FILE_LIMITS.chapters)) {
      const key = readKeptKey(raw)
      if (key.kind === 'text') await this.parts.novels.save(key.chapter, translation)
      else {
        const pageCount = key.pageCount ?? (translation as ChapterTranslation).pageCount
        await this.parts.pages.save({ sourceUrl: key.sourceUrl, pageCount }, translation)
        if (isOnSite(key.sourceUrl)) counted[key.sourceUrl] = pageCount
      }
      const brought = names.filter(saysName(translation))
      if (!brought.length) continue
      names = names.filter((name) => !brought.includes(name))
      await this.parts.names.add(work, noteOf(key), brought, { text: textOf(translation) })
    }
    await this.parts.places.notePages(counted)
  }

  /** `others`: chapters of the work that stay. A name one of them has stays as well, so the next chapter is written like them. */
  async remove(raw: unknown, rawWork: unknown, others: unknown = []): Promise<void> {
    const work = cleanLine(rawWork) ?? ''
    const keys = chaptersOf<unknown>(raw, FILE_LIMITS.chapters).map(readKeptKey)
    const staying = Array.isArray(others) ? others.slice(0, MOST_KEYS).map(readKeptKey) : []
    const before = staying.length ? await this.parts.names.of(work) : []
    await this.forget(keys, work)
    if (!before.length) return
    const left = new Set((await this.parts.names.of(work)).map(({ name }) => name))
    let gone = before.filter(({ name }) => !left.has(name))
    for (const key of staying) {
      if (!gone.length) return
      const translation = await this.load(key)
      const said = translation ? gone.filter(saysName(translation)) : []
      if (!said.length) continue
      gone = gone.filter((name) => !said.includes(name))
      await this.parts.names.add(work, noteOf(key), said, { text: textOf(translation!) })
    }
  }

  private async forget(keys: readonly KeptKey[], work: string): Promise<void> {
    const gone: Record<string, null> = {}
    for (const key of keys) {
      if (key.kind === 'text') { await this.parts.novels.forget(key.chapter, work); continue }
      const pageCount = key.pageCount ?? await this.parts.places.pagesOf(key.sourceUrl)
      if (pageCount) {
        await this.parts.pages.forget({ sourceUrl: key.sourceUrl, pageCount }, work)
        await this.parts.pages.forgetMends({ sourceUrl: key.sourceUrl, pageCount })
      }
      if (isOnSite(key.sourceUrl)) gone[key.sourceUrl] = null
    }
    await this.parts.places.notePages(gone)
  }
}
