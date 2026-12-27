import { useEffect, useReducer, useRef, useSyncExternalStore } from 'react'
import type { LanguageId } from '../../../shared/languages/index'
import type { TranslatorId } from '../../../shared/translate'
import { hasBackend } from '../state/library'
import { LIMIT_REST_MS, nextLine, nextStep, type ChapterFacts, type Unfinished } from './next-plan'
import type { PageReader } from './page-image'
import { translationStore, type ChapterState, type ChapterTitle } from './store'

/**
 * "Translate the next chapter too": the chapter after the one that is open is translated while this one is read. When to begin is decided in
 * next-plan.ts. The translation itself is one like any other (store.ts), only that it gives way to whatever a person asks for. What became of a
 * chapter is remembered for each language.
 */

/** A chapter as it can be begun. `label`: what the reader calls it. */
export interface NextChapter {
  sourceUrl: string
  label: string
  title: ChapterTitle
  /** It is in the reader's language as it is. */
  already: boolean
  /** Finds out what it is made of. Its site is asked here, and not before. */
  open(): Promise<PageReader>
}

const KEY = 'manga-shelf:translate-next'
/** A chapter in one language: the one of now, where nothing else is said. */
const keyOf = (url: string, language: LanguageId = translationStore.language()): string => `${language}|${url}`
const wasOn = (): boolean => { try { return localStorage.getItem(KEY) === 'on' } catch { return false } }
/** Milliseconds that only go forward: the clock of a PC can be set back. */
const clock = (): number => performance.now()

const isWhole = ({ doc, unread }: ChapterState): boolean => !!doc && Object.keys(doc.pages).length + unread.length >= doc.pageCount

class NextChapters {
  private on = wasOn()
  private open: { url: string; page: number } | null = null
  /** Chapters that were begun here, or could not be, and are not whole. */
  private unfinished = new Map<string, Unfinished>()
  private stopped = new Set<string>()
  private stirredAt = -Infinity
  private limit: { at: number; by: TranslatorId | null } | null = null
  /** The open chapter was tried since it was opened, in these languages: whatever became of it, that was the once. */
  private tried = new Set<string>()
  private isBeginning = false
  private chosen: TranslatorId | null = null
  private version = 0
  private listeners = new Set<() => void>()

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  /** Another number whenever something here is otherwise. */
  changes = (): number => this.version
  private notify(): void {
    this.version++
    for (const listener of this.listeners) listener()
  }

  isOn = (): boolean => this.on
  turn(on: boolean): void {
    this.on = on
    try { localStorage.setItem(KEY, on ? 'on' : 'off') } catch { /* It counts until the app is closed. */ }
    this.stirred()
    if (!on) translationStore.stopAhead()
    this.notify()
  }

  /** Which translator is chosen, for the words under the switch. */
  translator = (): TranslatorId | null => this.chosen
  async ask(): Promise<void> {
    if (!hasBackend()) return
    const status = await window.mangaShelf.getTranslatorStatus().catch(() => null)
    if (!status || status.chosen === this.chosen) return
    this.chosen = status.chosen
    this.notify()
  }

  /** A chapter is on the screen. */
  opened(url: string, page: number): void {
    this.open = { url, page }
    this.tried.clear()
    translationStore.opened(url, page)
  }
  left(url: string): void {
    if (this.open?.url === url) this.open = null
    translationStore.left(url)
  }

  /** Somebody pressed Translate for this chapter. */
  asked(url: string): void {
    this.unfinished.delete(keyOf(url))
    this.stopped.delete(keyOf(url))
    this.limit = null
    this.notify()
  }
  /** Somebody asked for something, and that is done. */
  stirred(): void { this.stirredAt = clock() }
  restMs = (): number => clock() - this.stirredAt
  /** Somebody pressed Stop in it, or took its translation out. */
  stoppedByHand(url: string, language?: LanguageId): void {
    this.stopped.add(keyOf(url, language))
    this.notify()
  }
  /** `by`: null for the translator that is chosen. */
  limitReached(by: TranslatorId | null): void {
    this.limit = { at: clock(), by }
    if (!by) void this.ask()
    this.notify()
  }
  limitMs = (): number | undefined => (this.limit ? clock() - this.limit.at : undefined)
  limited = (): TranslatorId | null => (this.limit && this.limitMs()! < LIMIT_REST_MS ? this.limit.by ?? this.chosen ?? 'claude' : null)

  isBusy = (): boolean => this.isBeginning || translationStore.isBusy()
  facts(url: string, state: ChapterState, already: boolean): ChapterFacts {
    const key = keyOf(url), unfinished = this.open?.url === url && this.tried.has(key) ? undefined : this.unfinished.get(key)
    return { already, isWhole: isWhole(state), isStopped: this.stopped.has(key), ...(unfinished ? { unfinished } : {}) }
  }

  /** Begins a chapter, or goes on with the pages it lacks. `from`: the chapter that is open. */
  async begin(chapter: Pick<NextChapter, 'sourceUrl' | 'title' | 'open'>, from: string): Promise<void> {
    if (this.isBeginning) return
    this.isBeginning = true
    const language = translationStore.language(), key = keyOf(chapter.sourceUrl, language)
    if (chapter.sourceUrl === from) this.tried.add(key)
    try {
      const became = await this.make(chapter, from, language)
      if (became === 'whole') this.unfinished.delete(key)
      else if (became) this.unfinished.set(key, became)
    } catch (error) {
      console.error('The next chapter could not be opened to be translated', error)
      this.unfinished.set(key, 'failed')
    } finally {
      this.isBeginning = false
      this.notify()
    }
  }

  /** What became of it; null when it did not begin. */
  private async make({ sourceUrl, title, open }: Pick<NextChapter, 'sourceUrl' | 'title' | 'open'>, from: string, language: LanguageId): Promise<Unfinished | 'whole' | null> {
    // Somebody may have gone on into it meanwhile. Anywhere else, or in another language, it is not the next one any more.
    const isWanted = (): boolean => this.on && !translationStore.isBusy() && translationStore.language() === language && (this.open?.url === from || this.open?.url === sourceUrl)
    const key = keyOf(sourceUrl, language), whole = (): boolean => isWhole(translationStore.chapterIn(language, sourceUrl))
    const reader = await open()
    await translationStore.open(reader, title.work, language)
    if (whole()) return 'whole'
    if (!isWanted()) return null
    const { chosen, states } = await window.mangaShelf.getTranslatorStatus()
    this.chosen = chosen
    if (states[chosen] !== 'ready') return 'failed'
    if (!isWanted()) return null
    const made = translationStore.translate(reader, title, 1, chosen, undefined, true)
    // Where only pages are missing that could not be read, nobody is told of them each time the chapter is opened.
    if (this.open?.url === sourceUrl && this.unfinished.get(key) !== 'partly') translationStore.opened(sourceUrl, this.open.page)
    const failure = await made
    if (failure === 'stopped') return 'paused'
    if (!failure) return whole() ? 'whole' : 'failed'
    // It went wrong while somebody looked at it, and they were told: "Try again" stands there.
    if (this.open?.url === sourceUrl) this.tried.add(key)
    if (failure.reason === 'limit') {
      this.limitReached(chosen)
      return 'paused'
    }
    return whole() ? 'partly' : 'failed'
  }
}

export const nextChapters = new NextChapters()

interface Options {
  /** The open chapter; null while it is on its way. */
  reader: PageReader | null
  title: ChapterTitle
  page: number
  /** It is in the reader's language as it is. */
  already: boolean
  /** Every page of it that can be read has its translation. */
  isWhole: boolean
  /** Null: there is none, or it is locked. Undefined: not known yet. */
  next: NextChapter | null | undefined
}

/** Keeps the next chapter coming while this one is open. Answers with the line under the switch. */
export function useNextChapter({ reader, title, page, already, isWhole: isOpenWhole, next }: Options): { isOn: boolean; line: string } {
  useSyncExternalStore(nextChapters.subscribe, nextChapters.changes)
  const isShown = useSyncExternalStore(translationStore.subscribe, translationStore.showing)
  useSyncExternalStore(translationStore.subscribe, translationStore.isBusy)
  useSyncExternalStore(translationStore.subscribe, translationStore.language)
  const state = useSyncExternalStore(translationStore.subscribe, () => translationStore.chapter(next?.sourceUrl))
  const [, lookAgain] = useReducer((count: number) => count + 1, 0)
  const isOn = nextChapters.isOn()
  const url = reader?.sourceUrl
  const openedAt = useRef(0)
  const at = useRef(page)
  at.current = page

  useEffect(() => {
    if (!url) return
    openedAt.current = clock()
    nextChapters.opened(url, at.current)
    return () => nextChapters.left(url)
  }, [url])

  // Whatever changes draws this anew, and then it is decided again.
  useEffect(() => {
    if (!reader || !hasBackend()) return
    const step = nextStep({
      isOn, isShown, openMs: clock() - openedAt.current, restMs: nextChapters.restMs(), limitMs: nextChapters.limitMs(), isBusy: nextChapters.isBusy(),
      open: { ...nextChapters.facts(reader.sourceUrl, translationStore.chapter(reader.sourceUrl), already), isWhole: isOpenWhole },
      next: next && nextChapters.facts(next.sourceUrl, translationStore.chapter(next.sourceUrl), next.already)
    })
    if ('begin' in step) {
      void nextChapters.begin(step.begin === 'open' ? { sourceUrl: reader.sourceUrl, title, open: async () => reader } : next!, reader.sourceUrl)
      return
    }
    if (!step.again) return
    const timer = window.setTimeout(lookAgain, step.again)
    return () => window.clearTimeout(timer)
  })

  return {
    isOn,
    line: nextLine({
      isOn, translator: nextChapters.translator(), limited: nextChapters.limited(),
      next: next && { ...nextChapters.facts(next.sourceUrl, state, next.already), label: next.label, isWorking: state.working, donePages: Object.keys(state.doc?.pages ?? {}).length, pageCount: state.doc?.pageCount ?? 0 }
    })
  }
}
