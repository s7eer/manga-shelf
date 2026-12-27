import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { novelRefKey, novelRefOf } from '../../../shared/novel'
import type { TranslatorId, TranslatorState, TranslatorStatus } from '../../../shared/translate'
import { hasBackend } from '../state/library'
import { isNovelAlready } from '../translate/already-there'
import type { TranslationControls } from '../translate/useTranslation'
import { novelTranslations, type TranslatedChapter } from './translated'
import { needsTranslating } from './parts'
import { readChapter } from './texts'
import type { Flow, Item } from './useFlow'

/** The next chapter is prepared from here on: whoever has read this much of a chapter will read the next one too. */
const AHEAD_FROM = 50

export interface NovelTranslationControls extends TranslationControls {
  /** The chapter is in the reader's language as it is: there is nothing to translate. */
  already: boolean
  /** A chapter's translation, when the reader's language is being shown. */
  of(item: Item): TranslatedChapter | null
  shown: boolean
  show(on: boolean): void
}

const NOBODY: TranslatorStatus = { chosen: 'claude', states: { claude: 'not-installed', chatgpt: 'not-installed' } }

interface Options {
  flow: Flow
  item: Item | undefined
  series: Parameters<typeof novelRefOf>[0]
  work: string
  /** The paragraph on screen, and how far through the chapter that is. */
  n: number
  percent: number
}

/** The Translate button of the novel reader and its note, for the chapter that is being read, and the chapter after it. */
export function useNovelTranslation({ flow, item, series, work, n, percent }: Options): NovelTranslationControls {
  useSyncExternalStore(novelTranslations.subscribe, novelTranslations.version)
  const shown = novelTranslations.showing()
  const language = novelTranslations.language()
  const chapter = novelTranslations.chapter(item?.id)
  const laid = item?.laid ?? null
  const alreadyOf = (entry: Item): boolean => {
    const text = entry.laid
    if (!text) return false
    return language === 'ar' ? text.lang === 'ar' : isNovelAlready(series, entry.chapter, text.text, language)
  }
  const already = item ? alreadyOf(item) : false
  /** A chapter's translation, when the reader's language is being shown. */
  const shownIn = (entry: Item): boolean => !alreadyOf(entry)
  const [status, setStatus] = useState<TranslatorStatus | null>(null)
  const [open, setOpen] = useState<'setup' | 'working' | null>(null)

  useEffect(() => { if (item) novelTranslations.reading(item.id, n) }, [item?.id, n]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => novelTranslations.leave(), [])
  useEffect(() => { void novelTranslations.loadPrefs() }, [])

  // Kept translations of every chapter that is on the page.
  const here = flow.items.filter((entry) => entry.laid).map((entry) => entry.id).join('|')
  useEffect(() => {
    for (const entry of flow.items) if (entry.laid && !alreadyOf(entry)) void novelTranslations.open(entry.ref, entry.laid, work)
  }, [here, work, novelTranslations.renewed(), language]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setOpen(null), [item?.id])

  const ask = useCallback(async (): Promise<TranslatorStatus> => {
    const now = await window.mangaShelf.getTranslatorStatus().catch(() => NOBODY)
    setStatus(now)
    return now
  }, [])

  const starts = useRef(0)
  /** Somebody wanted the chapter made again, and has to sign in first. */
  const wantsAgain = useRef(false)
  const start = useCallback(async (afresh = false) => {
    if (!item || !laid || already || !hasBackend()) return
    const turn = ++starts.current
    const language = novelTranslations.language()
    novelTranslations.clearFailure(item.id, language)
    setOpen('working')
    const now = await ask()
    const ready = now.states[now.chosen] === 'ready'
    wantsAgain.current = afresh && !ready
    if (!ready) { setOpen('setup'); return }
    novelTranslations.show(true)
    const job = { ref: item.ref, laid, work, chapter: item.chapter.label, translator: now.chosen, language }
    await (afresh ? novelTranslations.again(job) : novelTranslations.translate(job))
    // Made again, the chapter ends the start before this one, whose note this is not.
    if (turn === starts.current) setOpen((note) => (note === 'working' ? null : note))
  }, [item?.id, laid, already, work, ask]) // eslint-disable-line react-hooks/exhaustive-deps

  const complete = chapter.need > 0 && chapter.done >= chapter.need
  const visible = shown && chapter.done > 0

  /*
   * The chapter after this one, while the translation of this one is being read: only ever one, only when nothing
   * else is being translated, and not after something went wrong. It never asks for a program to be set up.
   */
  const next = item && flow.beside(item.chapter.key, 1)
  const toTheEnd = visible && percent >= AHEAD_FROM && !!laid && (complete || laid.paragraphs.every((text, index) => index + 1 < n || chapter.lines[index + 1] !== undefined || !needsTranslating(text)))
  const ahead = toTheEnd && next ? next.key : null
  const busy = novelTranslations.busy()
  useEffect(() => {
    if (!ahead || !next || busy || !hasBackend()) return
    let gone = false
    void (async () => {
      const ref = novelRefOf(series, next)
      const text = await readChapter(ref, next.label).catch(() => null)
      if (gone || !text || (language === 'ar' ? text.lang === 'ar' : isNovelAlready(series, next, text.text, language))) return
      await novelTranslations.open(ref, text, work)
      const known = novelTranslations.chapter(novelRefKey(ref), language)
      if (gone || novelTranslations.busy() || known.failure || (known.need > 0 && known.done >= known.need)) return
      const now = status ?? await ask()
      if (gone || now.states[now.chosen] !== 'ready' || novelTranslations.busy()) return
      await novelTranslations.translate({ ref, laid: text, work, chapter: next.label, translator: now.chosen, language })
    })()
    return () => { gone = true }
  }, [ahead, busy, language]) // eslint-disable-line react-hooks/exhaustive-deps

  const press = useCallback(() => {
    if (already) return
    // A long chapter that is far enough ahead is as good as finished: the button is between the two languages.
    if (chapter.working && !chapter.resting) setOpen((now) => (now ? null : 'working'))
    else if (complete || chapter.resting) novelTranslations.show(!shown)
    // Nothing yet, or a translation that was stopped: go on with what is missing.
    else void start()
  }, [already, chapter.working, chapter.resting, complete, shown, start])

  const failure = chapter.working ? null : chapter.failure
  const needsSetup = failure?.reason === 'signed-out' || failure?.reason === 'not-installed'
  const done = chapter.need ? Math.round((chapter.done / chapter.need) * 100) : 0
  return {
    language, already, shown, complete, visible,
    of: (entry) => (shown && shownIn(entry) ? novelTranslations.chapter(entry.id, language) : null),
    show: (on) => novelTranslations.show(on),
    working: chapter.working && !chapter.resting, donePages: chapter.done, pageCount: chapter.need,
    progress: chapter.done ? `${done}% of the chapter is ready.` : 'The first part appears in a moment.',
    note: open === 'setup' ? 'setup' : needsSetup ? 'setup' : failure ? 'failed' : open === 'working' ? 'working' : null,
    message: failure?.message ?? '',
    limited: failure?.reason === 'limit',
    // Signed out in the middle of a chapter: what the failure says is newer than the check before it.
    status: status && needsSetup ? { ...status, states: { ...status.states, [status.chosen]: failure!.reason as TranslatorState } } : status,
    press,
    stop: () => { novelTranslations.stop(); setOpen(null) },
    again: () => { void start(true) },
    // The text itself says what it is: a chapter in this language has no such button.
    anyway: () => undefined,
    // All of it is there, and still something went wrong: no new one could be made, and the old one is back. A new one is meant here, too.
    recheck: () => { void start(wantsAgain.current || complete) },
    // Only the choice changes; nothing is sent until the reader asks for it.
    choose: (id: TranslatorId) => {
      void window.mangaShelf.chooseTranslator(id).then(() => {
        setStatus((now) => now && { ...now, chosen: id })
        if (item) novelTranslations.clearFailure(item.id)
        setOpen('setup')
      }).catch(() => {})
    },
    dismiss: () => { setOpen(null); if (item) novelTranslations.clearFailure(item.id) }
  }
}
