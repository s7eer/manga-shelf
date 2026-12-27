/** What is offered for translations as files: in the menus of a work and of its chapters, in the lists, and in the readers. */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { languageOf } from '../../../shared/languages/index'
import { inSentence } from '../../../shared/next-up'
import { novelRefKey, novelRefOf } from '../../../shared/novel'
import type { SourceMangaDetails } from '../../../shared/sources'
import type { KeptKey } from '../../../shared/translation-file'
import type { Chapter, Series } from '../../../shared/types'
import type { MenuItem } from '../components/menu-item'
import { showNotice, type NoticeAction } from '../components/Notices'
import { numbered } from '../novel/translated-text'
import type { Laid } from '../novel/laid'
import { friendlyMessage } from '../pdf/sources'
import { hasBackend } from '../state/library'
import { useSourceList } from '../state/sources'
import type { PageReader } from '../translate/page-image'
import { translationStore } from '../translate/store'
import type { TranslationControls } from '../translate/useTranslation'
import { translatedMarks, markId, useTranslatedMarks, type Marked } from './translated-marks'
import type { Work } from './compare'
import { isBusy, removeTranslation, type Outcome } from './keep'
import { saveTranslations } from './save'
import { wishFor, type Translated } from './wishes'
import { useOpenHere, workOnSite, type OpenChapter } from './work'

/** Saves right away, and says where it went. */
export async function save(work: Work, translated: readonly Translated[], onStep?: (done: number) => boolean): Promise<boolean> {
  try {
    const name = await saveTranslations(work, translated, onStep)
    if (name) showNotice(`Saved: ${name}`, [{ label: 'Show in folder', run: () => window.mangaShelf.showTranslationFile() }])
    return !!name
  } catch (error) {
    showNotice(friendlyMessage(error))
    return false
  }
}

/** The way back, as a notice offers it. */
export const undoAction = (undo: Outcome['undo']): NoticeAction => ({
  label: 'Undo', run: () => { undo().then((stay) => { if (stay) showNotice('Chapters translated since then stay.') }, (error) => showNotice(friendlyMessage(error))) }
})

async function remove(work: Work, chapter: Chapter): Promise<void> {
  try {
    const undo = await removeTranslation(work, chapter)
    if (undo) showNotice(`The translation of ${inSentence(chapter.label)} was removed.`, [undoAction(undo)])
  } catch (error) {
    showNotice(friendlyMessage(error))
  }
}

/** How much of a chapter is translated, when it is not all of it: "3 of 20 pages", and of a novel "40%". */
const partOf = ({ key, done, pages }: Marked): string => (done >= pages ? '' : key.kind === 'text' ? `${done}%` : `${done} of ${pages} pages`)

/** What a list says of it: "Arabic", or "Arabic 3/20", in the language of its file. */
const wordsOf = (marked: Marked): string => [languageOf(marked.key.language).name, partOf(marked).replace(' of ', '/').replace(' pages', '')].filter(Boolean).join(' ')

/** The chapter with its translation, when it has one. */
function translatedOf(work: Work, chapter: Chapter): Translated[] {
  const marked = translatedMarks.of(markId(work, chapter))
  return marked ? [{ chapter, key: marked.key, part: partOf(marked) }] : []
}

/** What the menu of a chapter offers, on a page that keeps its marks (useWorkEntries). */
export function chapterEntries(work: Work, chapter: Chapter): MenuItem[] {
  const translated = translatedOf(work, chapter)
  return translated.length ? [
    { testId: 'translation-save', label: 'Save translation…', run: () => void save(work, translated) },
    // One that is being made now would be written again by that.
    ...(isBusy(translated[0].key) ? [] : [{ testId: 'translation-remove', label: 'Remove translation', danger: true, run: () => void remove(work, chapter) }])
  ] : []
}

/** What the page of a work offers. `isAlready`: it can be read in the reader's language as it is, so nobody looks for a translation. */
export function useWorkEntries(work: Work | null, isAlready: boolean): MenuItem[] {
  useTranslatedMarks(work)
  if (!work || !hasBackend()) return []
  const translated = work.chapters.flatMap((chapter) => translatedOf(work, chapter))
  return [
    ...(isAlready ? [] : [{ testId: 'translation-open', label: 'Open translation…', run: () => wishFor({ at: work }) }]),
    ...(translated.length ? [{ testId: 'translations-save', label: translated.length > 1 ? 'Save translations…' : 'Save translation…', run: () => (translated.length > 1 ? wishFor({ from: work, translated }) : void save(work, translated)) }] : [])
  ]
}

/** The same for the page of a work in the library. */
export function useSeriesEntries(series: Series): MenuItem[] {
  const { sources } = useSourceList()
  const language = useSyncExternalStore(translationStore.subscribe, translationStore.language)
  useEffect(() => { void translationStore.loadPrefs() }, [])
  const sourceLanguage = series.web ? sources.find(({ id }) => id === series.web!.sourceId)?.language : undefined
  return useWorkEntries(series, !!series.web && sourceLanguage === languageOf(language).already.siteCode)
}

/** And for the page of a work on a site, which may not be in the library. `sourceLanguage`: the language its chapters are in. */
export function useSiteEntries(series: Work | null, details: SourceMangaDetails | null, sourceLanguage: string): MenuItem[] {
  const language = useSyncExternalStore(translationStore.subscribe, translationStore.language)
  useEffect(() => { void translationStore.loadPrefs() }, [])
  return useWorkEntries(useMemo(() => series ?? (details ? workOnSite(details) : null), [series, details]), sourceLanguage === languageOf(language).already.siteCode)
}

/** In a list of chapters: this one has a translation. `id`: see markId; on a site it is the address of the chapter. */
export function TranslatedMark({ id }: { id: string }) {
  const marked = useSyncExternalStore(translatedMarks.subscribe, () => translatedMarks.of(id))
  if (!marked) return null
  return <b className="chapter-translated" data-testid="chapter-translated" title={partOf(marked) || undefined}>{wordsOf(marked)}</b>
}
/** The same where a work of one file has no list, on a page that keeps its marks (useWorkEntries). */
export function markWords(work: Work, chapter: Chapter): string | null {
  const marked = translatedMarks.of(markId(work, chapter))
  return marked ? wordsOf(marked) : null
}

interface PlatesProps {
  work: Work | null | undefined
  chapter: Chapter | null | undefined
  variant?: string | null
  /** Its pages, or the text of a novel, once they are here. */
  reader?: PageReader | null
  laid?: Laid | null
  translation: Pick<TranslationControls, 'language' | 'already' | 'donePages' | 'working' | 'complete'>
}

/** In the options of a reader: the translation of the open chapter leaves as a file, or comes from one. A file that is dropped on the reader is for this work, too. */
export function TranslationPlates({ work, chapter, variant = null, reader, laid, translation }: PlatesProps) {
  const [saving, setSaving] = useState(false)
  useOpenHere(useMemo((): OpenChapter | null => (work && chapter
    ? { work, chapter, variant, ...(reader?.webImages ? { images: reader.webImages } : {}), ...(laid ? { texts: numbered(laid) } : {}) } : null), [work, chapter, variant, reader, laid]))
  if (!work || !chapter || !(reader || laid) || translation.working || !hasBackend()) return null
  const key: KeptKey = reader ? { kind: 'pages', language: translation.language, sourceUrl: reader.sourceUrl, pageCount: reader.pageCount } : { kind: 'text', language: translation.language, chapter: novelRefKey(novelRefOf(work, chapter)) }
  return (
    <>
      {translation.donePages > 0 && (
        <button type="button" className="reader-control small" id="save-translation" disabled={saving}
          onClick={() => { setSaving(true); void save(work, [{ chapter, key }]).finally(() => setSaving(false)) }}>{saving ? 'Saving…' : 'Save translation…'}</button>
      )}
      {!translation.complete && !translation.already && <button type="button" className="reader-control small" id="open-translation" onClick={() => wishFor({})}>Open translation…</button>}
    </>
  )
}

/** The same in the reader for sites: the work may not be in the library yet, and its chapter goes by the address that is open. */
export function SitePlates({ series, details, chapterUrl, reader, translation }: Pick<PlatesProps, 'reader' | 'translation'> & { series: Work | undefined; details: SourceMangaDetails | null; chapterUrl: string }) {
  const work = useMemo(() => series ?? (details ? workOnSite(details) : null), [series, details])
  const chapter = useMemo((): Chapter | null => {
    const listed = work?.chapters.find(({ file }) => file === chapterUrl) ?? (details && workOnSite(details).chapters.find(({ file }) => file === chapterUrl))
    return listed ? { ...listed, file: chapterUrl } : null
  }, [work, details, chapterUrl])
  return <TranslationPlates work={work} chapter={chapter} reader={reader} translation={translation} />
}
