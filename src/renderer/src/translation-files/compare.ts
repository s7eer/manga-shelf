/**
 * Where the chapters of a translation file belong here. Looks and changes nothing: what it finds is kept by keep.ts.
 * What lies on the disk is looked at through `Look`, so all of this can be tested without files.
 */
import type { LanguageId } from '../../../shared/languages/index'
import { novelRefKey, novelRefOf, type NovelTranslation } from '../../../shared/novel'
import { chapterSourceUrl } from '../../../shared/source-url'
import type { ChapterTranslation } from '../../../shared/translate'
import { isWholeVolume, type FileChapter, type KeptKey, type PagesInFile, type TextInFile, type TranslationFile } from '../../../shared/translation-file'
import { addressIn, candidatesFor, isSameWork, pagesFit, textFits, textHere, textShare, type KnownWork, type PagesHere, type Standing, type TextHere } from '../../../shared/translation-fit'
import type { Chapter, Series } from '../../../shared/types'
import { isVolumeFile } from '../../../shared/volumes'
import { namesOf } from '../library/work-facts'

/** A work of the library, or one of a site in the same shape (work.ts). */
export type Work = Series

export interface Look {
  /** The pages of a chapter in one of its editions; null when nobody can compare them here. Throws when its file cannot be opened. */
  pages(work: Work, chapter: Chapter, variant: string | null): Promise<PagesHere | null>
  /** The paragraphs of a novel's chapter with its name at 0; null and errors as above. */
  texts(work: Work, chapter: Chapter): Promise<readonly string[] | null>
}

export interface Here {
  works: readonly Work[]
  /** The sites that can be read here. */
  sites: ReadonlySet<string>
  /** The work on whose page, or in whose reader, the file was opened. */
  at?: Work
}

/** Where the translation of a chapter goes. Without a work it is a chapter of a site that nobody has opened here yet. */
export interface Target {
  key: KeptKey
  work?: Work
  chapter?: Chapter
  variant: string | null
  /** The shapes of its pages, when they were looked at. */
  shapes?: readonly number[]
}
export interface Fit { chapter: FileChapter; targets: Target[] }

/** What is kept for a chapter there now, and how the file stands to it (keep.ts). `busy`: it is being translated at this moment. */
export interface Weighed extends Target {
  own: ChapterTranslation | NovelTranslation | null
  standing: Standing | 'busy'
}
export interface Addition { chapter: FileChapter; targets: Weighed[] }

/**
 * work, chapter: it is not here. count, shapes, text: it is another one here. unknown: nobody can tell. gone: its file cannot be
 * opened. elsewhere: it is read on another site here, and only the open chapter of one can be compared. site: its site is not here.
 */
export type Why = 'work' | 'chapter' | 'count' | 'shapes' | 'text' | 'unknown' | 'gone' | 'elsewhere' | 'site'
export interface Misfit {
  chapter: FileChapter
  why: Why
  /** The number of pages here, when it is another one. */
  here?: number
}
export interface Compared {
  /** The works the file is about. */
  works: Work[]
  fits: Fit[]
  misfits: Misfit[]
}

/** The less there is of a chapter here, the less there is to say about it: what comes later in this list is said first. */
const TELLING: Why[] = ['work', 'site', 'chapter', 'elsewhere', 'gone', 'text', 'unknown', 'shapes', 'count']

const knownWork = (work: Work): KnownWork => ({ names: namesOf(work), anilist: work.anilist?.id, web: work.web })
const isText = ({ chapters }: Work): boolean => chapters.some(({ kind }) => kind === 'text')

/** Under what the translation of this edition of a chapter is kept. */
export function keyOf(work: Work, chapter: Chapter, variant: string | null, pageCount?: number, language: LanguageId = 'ar'): KeptKey {
  if (chapter.kind === 'text') return { kind: 'text', language, chapter: novelRefKey(novelRefOf(work, chapter)) }
  if (work.web) return { kind: 'pages', language, sourceUrl: chapter.file, pageCount }
  const { file, kind, absolutePath } = chapter.variants.find(({ name }) => name === variant) ?? chapter
  return { kind: 'pages', language, sourceUrl: chapterSourceUrl(work.rootPath, file, kind, absolutePath), pageCount }
}

/** The books of a novel, each of its chapters read once however many are looked for. */
class Texts {
  private readonly known = new Map<string, Promise<TextHere | null>>()
  constructor(private readonly look: Look) {}

  of(work: Work, chapter: Chapter): Promise<TextHere | null> {
    const id = `${work.id}|${chapter.key}`
    let found = this.known.get(id)
    if (!found) this.known.set(id, found = this.look.texts(work, chapter).then((texts) => texts && textHere(texts), () => null))
    return found
  }
}

interface Found { targets: Target[]; why: Why; here?: number }

/** Compares the pages of a chapter with every chapter of a work that can be meant, in each of its editions. */
async function findPages(chapter: PagesInFile, work: Work, look: Look, language: LanguageId): Promise<Found> {
  const found: Found = { targets: [], why: 'chapter' }
  const miss = (why: Why, here?: number): void => { if (TELLING.indexOf(why) > TELLING.indexOf(found.why)) Object.assign(found, { why, here }) }
  for (const candidate of candidatesFor(chapter, work.chapters)) {
    for (const variant of [null, ...(work.web ? [] : candidate.variants.map(({ name }) => name))]) {
      try {
        const here = await look.pages(work, candidate, variant)
        const fits = here ? pagesFit(chapter, here) : 'elsewhere'
        if (fits === 'fits') found.targets.push({ key: keyOf(work, candidate, variant, here!.count, language), work, chapter: candidate, variant, shapes: here!.shapes })
        // Volume 3 is not chapter 3 with too many pages.
        else if (isVolumeFile(candidate) === isWholeVolume(chapter)) miss(fits, fits === 'count' ? here!.count : undefined)
      } catch {
        miss('gone')
      }
    }
  }
  return found
}

/** So many chapters of a book are read when the one with the number is another one. */
const MOST_READ = 1500
/** With so much of it in a chapter, nobody needs to look at the others. */
const CERTAIN = 0.95
/** Books count their chapters in their own way, so all of them are looked through, for the one with the most of it. A site is not asked for its whole novel. */
async function findText(chapter: TextInFile, work: Work, texts: Texts, language: LanguageId): Promise<Found> {
  const likely = candidatesFor(chapter, work.chapters)
  // Without marks only the number of paragraphs is left to go by, and many chapters have as many.
  const isMarked = Object.keys(chapter.translation.marks ?? {}).length > 0
  const others = work.web || !isMarked ? [] : work.chapters.filter((other) => !likely.includes(other)).slice(0, MOST_READ)
  let read = false
  let best: { candidate: Chapter; share: number } | null = null
  for (const candidate of [...likely, ...others]) {
    const here = await texts.of(work, candidate)
    read ||= !!here
    if (!here || !textFits(chapter, here)) continue
    const share = textShare(chapter, here)
    if (!best || share > best.share) best = { candidate, share }
    if (share >= CERTAIN) break
  }
  if (best) return { targets: [{ key: keyOf(work, best.candidate, null, undefined, language), work, chapter: best.candidate, variant: null }], why: 'text' }
  return { targets: [], why: read ? 'text' : work.web && likely.length ? 'elsewhere' : 'chapter' }
}

/** After so many chapters the window may draw again: those that are not here take no time of their own. */
const AT_A_TIME = 200

/** `onStep` answers whether somebody still waits: chapters are opened one after the other for this. */
export async function compare(file: TranslationFile, { works, sites, at }: Here, look: Look, onStep?: (done: number, of: number) => boolean): Promise<Compared> {
  const meant = works.filter((work) => isSameWork(file, knownWork(work)))
  const same = meant.length ? meant : at ? [at] : []
  const texts = new Texts(look)
  const compared: Compared = { works: same, fits: [], misfits: [] }
  for (const [index, chapter] of file.chapters.entries()) {
    if (onStep?.(index, file.chapters.length) === false) return compared
    if (index % AT_A_TIME === AT_A_TIME - 1) await new Promise((done) => { setTimeout(done) })
    const targets: Target[] = []
    let miss: Omit<Misfit, 'chapter'> = { why: same.length ? 'chapter' : 'work' }
    /** The site has other pages by now, or this chapter at another address: another upload, or a new name. The old address is no way in any more. */
    let changed = false
    for (const work of same) {
      if (isText(work) !== (chapter.kind === 'text')) continue
      const address = chapter.url && addressIn(chapter.url, file.site?.id, work)
      if (address) {
        const count = chapter.kind === 'pages' ? chapter.translation.pageCount : undefined
        changed = !!count && !!address.pageCount && address.pageCount !== count
        if (changed) miss = { why: 'count', here: address.pageCount }
        else targets.push({ key: keyOf(work, address, null, count, file.language), work, chapter: address, variant: null })
        continue
      }
      if (work.web && work.web.sourceId === file.site?.id && candidatesFor(chapter, work.chapters).length) changed = true
      const found = chapter.kind === 'pages' ? await findPages(chapter, work, look, file.language) : await findText(chapter, work, texts, file.language)
      targets.push(...found.targets)
      if (TELLING.indexOf(found.why) >= TELLING.indexOf(miss.why)) miss = { why: found.why, ...(found.here === undefined ? {} : { here: found.here }) }
    }
    if (chapter.url && file.site && !changed && !targets.some(({ work }) => work?.web?.sourceId === file.site!.id)) {
      if (sites.has(file.site.id)) {
        targets.push({
          key: chapter.kind === 'pages' ? { kind: 'pages', language: file.language, sourceUrl: chapter.url, pageCount: chapter.translation.pageCount } : { kind: 'text', language: file.language, chapter: novelRefKey({ from: 'site', sourceId: file.site.id, url: chapter.url }) },
          variant: null
        })
      } else if (!same.length) miss = { why: 'site' }
    }
    if (targets.length) compared.fits.push({ chapter, targets })
    else compared.misfits.push({ chapter, ...miss })
  }
  onStep?.(file.chapters.length, file.chapters.length)
  return compared
}
