import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { LanguageId } from '../../../shared/languages/index'
import type { TranslatorId, TranslatorState, TranslatorStatus } from '../../../shared/translate'
import { hasBackend } from '../state/library'
import { isWantedAnyway, wantAnyway } from './already-there'
import { nextChapters } from './next-chapter'
import type { PageReader } from './page-image'
import { translationStore } from './store'

export interface TranslationControls {
  /** The language translations are in now. */
  language: LanguageId
  /** It is in that language as it is, as far as anybody can tell. */
  already: boolean
  /** Every page has its translation. */
  complete: boolean
  /** Some pages have one, and translations are being shown. */
  visible: boolean
  working: boolean
  donePages: number
  pageCount: number
  /** How far it is, in words of its own (novels have no pages). */
  progress?: string
  /** What the note above the dock says; null when it is closed. */
  note: 'setup' | 'already' | 'working' | 'busy' | 'failed' | null
  message: string
  /** The failure is a usage limit: the other AI can go on. */
  limited: boolean
  /** The translators on this computer, once asked. */
  status: TranslatorStatus | null
  /** The Translate button: start or go on, or switch between the translation and the original. */
  press(): void
  stop(): void
  again(): void
  /** Translate although the chapter seems to be in the reader's language (`already`). */
  anyway(): void
  recheck(): void
  /** Translate with the other AI from now on. */
  choose(id: TranslatorId): void
  dismiss(): void
}

export interface PageTranslationControls extends TranslationControls {
  /** One page of it anew. */
  againPage(page: number): void
}

/** The note waits for an answer or tells what went wrong: Esc closes it before it leaves the reader. How far a translation is only stands there. */
export const asksSomething = ({ note }: Pick<TranslationControls, 'note'>): boolean => note !== null && note !== 'working'

/** The reader's Translate button and its note, for one open chapter. `already`: it seems to be in the reader's language as it is. */
export function useTranslation(reader: PageReader | null, work: string, chapterName: string, currentPage: number, already: boolean | ((language: LanguageId) => boolean)): PageTranslationControls {
  const sourceUrl = reader?.sourceUrl
  const chapter = useSyncExternalStore(translationStore.subscribe, () => translationStore.chapter(sourceUrl))
  const shown = useSyncExternalStore(translationStore.subscribe, translationStore.showing)
  const language = useSyncExternalStore(translationStore.subscribe, translationStore.language)
  const alreadyNow = typeof already === 'function' ? already(language) : already
  const [status, setStatus] = useState<TranslatorStatus | null>(null)
  const [open, setOpen] = useState<'setup' | 'already' | 'working' | 'busy' | null>(null)

  useEffect(() => { setOpen(null) }, [reader])
  useEffect(() => { if (reader) void translationStore.open(reader, work) }, [reader, work, language])
  useEffect(() => () => translationStore.freeOverlays(), [])

  const pageCount = reader?.pageCount ?? 0
  const donePages = chapter.doc ? Object.keys(chapter.doc.pages).length : 0
  // A page whose file cannot be read has none, and T still shows the original of the others.
  const complete = pageCount > 0 && donePages + chapter.unread.length >= pageCount

  /** Somebody wanted the chapter made again, and has to sign in first. */
  const wantsAgain = useRef(false)
  /** Or only this page of it: whoever tries again then does not want all of them. */
  const wantsPage = useRef<number>(undefined)
  /** Counts starts and stops: one that was stopped before the program had answered never begins. */
  const turn = useRef(0)
  const begin = useCallback(async (afresh = false, only?: number) => {
    if (!reader || !hasBackend()) return
    const mine = ++turn.current
    if (translationStore.mustWait(reader.sourceUrl)) { setOpen('busy'); return }
    translationStore.clearFailure(reader.sourceUrl)
    setOpen('working')
    nextChapters.asked(reader.sourceUrl)
    const now = await window.mangaShelf.getTranslatorStatus()
      .catch((): TranslatorStatus => ({ chosen: 'claude', states: { claude: 'not-installed', chatgpt: 'not-installed' } }))
    setStatus(now)
    if (mine !== turn.current) return
    const ready = now.states[now.chosen] === 'ready'
    wantsAgain.current = afresh && !ready
    wantsPage.current = only
    if (!ready) { setOpen('setup'); return }
    // What is there stays until a new one can be made: it may be a friend's.
    translationStore.show(true)
    await translationStore[afresh ? 'again' : 'translate'](reader, { work, chapter: chapterName }, currentPage, now.chosen, only)
    if (translationStore.chapter(reader.sourceUrl).failure?.reason === 'limit') nextChapters.limitReached(now.chosen)
    setOpen((note) => (note === 'working' ? null : note))
  }, [reader, work, chapterName, currentPage])
  const start = useCallback((afresh = false, only?: number) => translationStore.first(() => begin(afresh, only).finally(() => nextChapters.stirred())), [begin])

  const press = useCallback(() => {
    if (chapter.working) setOpen((now) => (now ? null : 'working'))
    else if (complete) translationStore.show(!shown)
    // Every page would be sent, and the reader's language laid over itself. T is also pressed by mistake, or to see what it does.
    else if (alreadyNow && !donePages && !isWantedAnyway(work, language)) setOpen((now) => (now === 'already' ? null : 'already'))
    // Nothing yet, or a translation that was stopped: go on with the pages that are missing.
    else void start()
  }, [chapter.working, complete, alreadyNow, donePages, work, shown, start, language])

  const failure = chapter.working ? null : chapter.failure
  const needsSetup = failure?.reason === 'signed-out' || failure?.reason === 'not-installed'
  return {
    language, already: alreadyNow, complete, visible: shown && donePages > 0, working: chapter.working, donePages, pageCount,
    note: open === 'setup' || open === 'already' || open === 'busy' ? open : needsSetup ? 'setup' : failure ? 'failed' : open === 'working' ? 'working' : null,
    ...(chapter.working && wantsPage.current ? { progress: `Page ${wantsPage.current} is being translated. Until then the old one stays.` } : {}),
    message: failure?.message ?? '',
    limited: failure?.reason === 'limit',
    // Signed out in the middle of a chapter: what the failure says is newer than the check before it.
    status: status && needsSetup ? { ...status, states: { ...status.states, [status.chosen]: failure!.reason as TranslatorState } } : status,
    press,
    stop: useCallback(() => {
      turn.current++
      if (sourceUrl) nextChapters.stoppedByHand(sourceUrl)
      translationStore.stop()
      setOpen(null)
    }, [sourceUrl]),
    again: useCallback(() => { void start(true) }, [start]),
    againPage: useCallback((page: number) => { void start(false, page) }, [start]),
    anyway: useCallback(() => { wantAnyway(work, language); void start() }, [work, language, start]),
    // Every page is there, and still something went wrong: no new one could be made, and the old one is back. A new one is meant here, too.
    recheck: useCallback(() => {
      if (wantsPage.current) void start(false, wantsPage.current)
      else void start(wantsAgain.current || (pageCount > 0 && donePages >= pageCount))
    }, [start, donePages, pageCount]),
    // Only the choice changes; nothing is sent until the reader asks for it.
    choose: useCallback((id: TranslatorId) => {
      void window.mangaShelf.chooseTranslator(id).then(() => {
        setStatus((now) => now && { ...now, chosen: id })
        if (sourceUrl) translationStore.clearFailure(sourceUrl)
        setOpen('setup')
      }).catch(() => {})
    }, [sourceUrl]),
    dismiss: useCallback(() => { setOpen(null); if (sourceUrl) translationStore.clearFailure(sourceUrl) }, [sourceUrl])
  }
}
