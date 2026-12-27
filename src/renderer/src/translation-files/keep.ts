/** Keeps what fits out of a translation file, takes translations out again, and leaves a way back from both. */
import type { LanguageId } from '../../../shared/languages/index'
import { isWide } from '../../../shared/spreads'
import type { NovelTranslation } from '../../../shared/novel'
import { withMends, type MendsOfChapter } from '../../../shared/mends'
import type { ChapterTranslation, KnownName } from '../../../shared/translate'
import type { FileChapter, KeptKey, TranslationFile } from '../../../shared/translation-file'
import { isSameTranslation, joinTranslation, standingOf } from '../../../shared/translation-fit'
import type { Chapter } from '../../../shared/types'
import { novelTranslations } from '../novel/translated'
import type { LibraryActions } from '../state/library'
import { nextChapters } from '../translate/next-chapter'
import { translationStore } from '../translate/store'
import { translatedMarks, keysOf, markId } from './translated-marks'
import type { Addition, Fit, Target, Weighed, Work } from './compare'

type Kept = ChapterTranslation | NovelTranslation

const ownOf = (key: KeptKey): Promise<Kept | null> =>
  (key.kind === 'text' ? window.mangaShelf.loadNovelTranslation(key.chapter, key.language) : window.mangaShelf.loadTranslation({ language: key.language, sourceUrl: key.sourceUrl, pageCount: key.pageCount! }))

/** The mended lines of a chapter lie beside its translation. */
const mendsOf = async (key: KeptKey, work = ''): Promise<MendsOfChapter> =>
  (key.kind === 'text' ? { kept: [], shown: [] } : window.mangaShelf.loadMends({ language: key.language, sourceUrl: key.sourceUrl, pageCount: key.pageCount! }, work))

/** It is being translated at this moment, and would be written over by that. One that is made ahead ends for what a person does here. */
export const isBusy = (key: KeptKey): boolean => (key.kind === 'text' ? novelTranslations.chapter(key.chapter, key.language).working : translationStore.busyAt(key.language, key.sourceUrl) && !translationStore.givesWay(key.sourceUrl, key.language))

/** What a person does with these chapters, once none of them is being made ahead any more. */
const undisturbed = <T>(keys: readonly KeptKey[], run: () => Promise<T>): Promise<T> =>
  (keys.some((key) => key.kind === 'pages' && translationStore.givesWay(key.sourceUrl, key.language)) ? translationStore.first(run) : run())

/** Chapters read together. */
const AT_ONCE = 8

/** Holds what was found against the translations that are here. */
export async function weigh(fits: readonly Fit[]): Promise<Addition[]> {
  const look = async (chapter: FileChapter, target: Target): Promise<Weighed> => {
    // Asked before it is read: a translation that ends in between is newer than what was read.
    const busy = isBusy(target.key)
    const own = await ownOf(target.key), { shown } = await mendsOf(target.key, target.work?.title)
    // A file that says what the reader shows here has nothing new, also where that was mended.
    return { ...target, own, standing: busy ? 'busy' : standingOf(chapter, own && 'pages' in own ? withMends(own, shown) : own) }
  }
  const additions: Addition[] = []
  for (let at = 0; at < fits.length; at += AT_ONCE) {
    additions.push(...await Promise.all(fits.slice(at, at + AT_ONCE).map(async ({ chapter, targets }) => ({ chapter, targets: await Promise.all(targets.map((target) => look(chapter, target))) }))))
  }
  return additions
}
/** Has somebody to be asked, because a translation is here that says something else? */
export const isClash = ({ targets }: Addition): boolean => targets.some(({ standing }) => standing === 'clash')

/** Chapters of which the reader is told at once. The others are read from the disk when they are opened. */
const TOLD = 60

/** Everything that shows these chapters gets what is kept of them now, with the names of the work as they are written here. */
async function tell(changes: readonly { key: KeptKey; translation: Kept | null }[], work: string): Promise<void> {
  const renew = new Map<string, string[]>()
  for (const { key } of changes) if (key.kind === 'text') renew.set(key.language, [...(renew.get(key.language) ?? []), key.chapter])
  for (const [language, ids] of renew) novelTranslations.renew(ids, language as KeptKey['language'])
  for (const [at, { key, translation }] of changes.entries()) {
    if (key.kind === 'text' || (at >= TOLD && !translationStore.chapter(key.sourceUrl).doc)) continue
    translationStore.put(key.sourceUrl, translation && (await window.mangaShelf.loadTranslation({ language: key.language, sourceUrl: key.sourceUrl, pageCount: key.pageCount! }, work).catch(() => null) ?? translation as ChapterTranslation), work, key.language)
  }
  translatedMarks.changed()
}

interface Change { key: KeptKey; before: Kept | null; after: Kept | null }

/** `others`: the chapters of the work that stay when some are taken out. */
async function write(changes: readonly { key: KeptKey; translation: Kept | null }[], work: string, language: LanguageId, names: KnownName[], others: KeptKey[] = []): Promise<void> {
  const kept = changes.flatMap(({ key, translation }) => (translation ? [{ key, translation }] : []))
  const gone = changes.flatMap(({ key, translation }) => (translation ? [] : [key]))
  if (kept.length) await window.mangaShelf.keepTranslations({ language, work, names, chapters: kept })
  if (gone.length) await window.mangaShelf.removeTranslations(gone, work, others)
  await tell(changes, work)
}

/** Takes changes back, and answers with how many stay: a chapter that was translated since is not touched. */
const takeBack = (changes: readonly Change[], work: string, language: LanguageId, names: KnownName[]): Promise<number> => undisturbed(changes.map(({ key }) => key), async () => {
  const still: { key: KeptKey; translation: Kept | null }[] = []
  for (const { key, before, after } of changes) if (!isBusy(key) && isSameTranslation(await ownOf(key), after)) still.push({ key, translation: before })
  if (still.length) await write(still, work, language, names)
  return changes.length - still.length
})

/** What a chapter becomes; null when the file has nothing for it. */
function changeOf(chapter: FileChapter, { key, own, standing }: Weighed, replace: boolean): Change | null {
  if (standing === 'same' || standing === 'busy') return null
  const after = joinTranslation(chapter, own, replace)
  return standing === 'clash' && !replace && isSameTranslation(after, own) ? null : { key, before: own, after }
}

export interface Outcome {
  /** The chapters that have more now than before. */
  added: Addition[]
  /** Those that are being translated at this moment. */
  busy: FileChapter[]
  /** The way back. Answers with how many chapters stay as they are, because they changed since. */
  undo(): Promise<number>
}

/**
 * Keeps the additions. `replace`: also where a translation is here that says something else, as far as somebody was asked
 * about it. That question may have stood for long, so what is here is looked at again.
 */
export const keep = (file: TranslationFile, additions: readonly Addition[], replace: boolean, library: Pick<LibraryActions, 'setChapterMeta'>): Promise<Outcome> =>
  undisturbed(additions.flatMap(({ targets }) => targets.map(({ key }) => key)), () => keepNow(file, additions, replace, library))

async function keepNow(file: TranslationFile, additions: readonly Addition[], replace: boolean, { setChapterMeta }: Pick<LibraryActions, 'setChapterMeta'>): Promise<Outcome> {
  const added: Addition[] = []
  const busy: FileChapter[] = []
  const byWork = new Map<string, Change[]>()
  /** A file can hold a chapter twice. The first one counts. */
  const seen = new Set<string>()
  for (const [at, { chapter, targets }] of (await weigh(additions)).entries()) {
    const changed = targets.filter((target, which) => {
      const change = changeOf(chapter, target, replace && additions[at].targets[which].standing === 'clash')
      const id = JSON.stringify(target.key)
      if (!change || seen.has(id)) return false
      seen.add(id)
      const title = target.work?.title ?? file.title
      byWork.set(title, [...(byWork.get(title) ?? []), change])
      return true
    })
    if (changed.length) added.push({ chapter, targets: changed })
    else if (targets.every(({ standing }) => standing === 'busy')) busy.push(chapter)
  }
  for (const [title, changes] of byWork) await write(changes.map(({ key, after }) => ({ key, translation: after })), title, file.language, file.names)
  // The library learns how many pages these chapters have: their marks are looked for under that number.
  for (const { targets } of added) for (const { work, chapter, variant, shapes, key } of targets) {
    if (!work?.id || !chapter || key.kind === 'text') continue
    const widePages = shapes?.every(Boolean) ? shapes.flatMap((shape, at) => (isWide(shape, 1) ? [at + 1] : [])) : undefined
    setChapterMeta(work.id, chapter.key, variant, { pageCount: key.pageCount, ...(widePages ? { widePages } : {}) })
  }
  // Whoever had the original pages before them wants to see it now.
  if (added.length) { translationStore.show(true); novelTranslations.show(true) }
  return { added, busy, undo: async () => { let stay = 0; for (const [title, changes] of byWork) stay += await takeBack(changes, title, file.language, []); return stay } }
}

/** Takes the translation of a chapter out of all its editions, with the names it brought and what was mended in it. Answers with the way back; null when there was none. */
export function removeTranslation(work: Work, chapter: Chapter): Promise<Outcome['undo'] | null> {
  const keys = keysOf(work, chapter).map(({ key }) => key)
  return undisturbed(keys, () => removeNow(work, chapter, keys))
}

async function removeNow(work: Work, chapter: Chapter, keys: KeptKey[]): Promise<Outcome['undo'] | null> {
  const kept = await window.mangaShelf.keptTranslations(keys)
  const found = keys.flatMap((key, at) => { const one = kept[at]; return one && !isBusy(key) ? [key.kind === 'pages' ? { ...key, pageCount: one.pages } : key] : [] })
  const before = await Promise.all(found.map(ownOf)), mended = await Promise.all(found.map((key) => mendsOf(key)))
  if (!found.length) return null
  for (const key of found) if (key.kind === 'pages') nextChapters.stoppedByHand(key.sourceUrl, key.language)
  const language = found[0].language
  const names = await window.mangaShelf.getWorkNames(work.title, language).catch(() => [])
  const others = work.chapters.flatMap((other) => (other.key === chapter.key ? [] : translatedMarks.of(markId(work, other))?.key ?? []))
  await write(found.map((key) => ({ key, translation: null })), work.title, language, [], others)
  return async () => {
    // Before the translation: whoever is told of that reads them too.
    for (const [at, key] of found.entries()) if (key.kind === 'pages' && mended[at].kept.length && !isBusy(key) && !await ownOf(key)) await window.mangaShelf.saveMends({ language: key.language, sourceUrl: key.sourceUrl, pageCount: key.pageCount! }, mended[at].kept)
    return takeBack(found.map((key, at) => ({ key, before: before[at], after: null })), work.title, language, names)
  }
}
