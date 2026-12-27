import { novelRefKey, type NovelRef, type NovelTranslateReply, type NovelTranslation } from '../../../shared/novel'
import type { LanguageId } from '../../../shared/languages/index'
import { respelled } from '../../../shared/respell'
import { textHash } from '../../../shared/text-hash'
import { WRITES_ALONG, type TranslatorId } from '../../../shared/translate'
import { DEFAULT_TRANSLATE_PREFS, type TranslatePrefs } from '../../../shared/translate-prefs'
import { friendlyMessage } from '../pdf/sources'
import { shielded, unshielded } from '../../../shared/name-places'
import { translationsCarried } from '../state/carry-there'
import { firstReading, type FirstReading } from '../state/first-reading'
import { hasBackend } from '../state/library'
import { after, before, match, numbered, sent } from './translated-text'
import type { Laid } from './laid'
import { enoughFor, needsTranslating, nextPart } from './parts'

/**
 * Chapters of novels in the reader's language: what is kept, and the one being translated. It
 * lives outside the reader, so a chapter goes on while the reader is elsewhere.
 */

export interface TranslatedChapter {
  /** Translated by paragraph number; 0 is the chapter's name. A new object with every part that arrives. */
  lines: Readonly<Record<number, string>>
  /** Goes up when lines that were there read differently: a corrected name, or a translation made again. */
  edition: number
  /** Paragraphs that have their translation, of those that need one. */
  done: number
  need: number
  /** Being translated, or waiting for its turn. */
  working: boolean
  /** Far enough ahead of the reader: it goes on when they come nearer. */
  resting: boolean
  failure: Extract<NovelTranslateReply, { ok: false }> | null
}

export interface TranslateJob {
  ref: NovelRef
  laid: Laid
  /** The work's title: its names are kept under it. */
  work: string
  chapter: string
  translator: TranslatorId
  language?: LanguageId
  afresh?: boolean
}

const NOTHING: TranslatedChapter = { lines: {}, edition: 0, done: 0, need: 0, working: false, resting: false, failure: null }
/** How often a resting chapter looks where the reader is. */
const LOOK_MS = 1500
/** Short lines arrive many a second: they are put on the page together, this often. */
const DRAW_MS = 250
const keyOf = (language: LanguageId, id: string): string => `${language}|${id}`

class NovelTranslations {
  private chapters = new Map<string, TranslatedChapter>()
  private kept = new Map<string, NovelTranslation>()
  private listeners = new Set<() => void>()
  /** The chapter being translated. `wake` ends its rest, `over` is when it has come to its end. */
  private job: { id: string; language: LanguageId; key: string; stopped: boolean; wake(): void } | null = null
  private over: Promise<void> = Promise.resolve()
  private waiting: TranslateJob | null = null
  private shown = true
  private changes = 0
  private renewals = 0
  /** The paragraph on screen, by chapter, and whether somebody is reading at all. */
  private places = new Map<string, number>()
  private reader = false
  private languageNow: LanguageId = 'ar'
  private prefs: TranslatePrefs | null = null
  private prefsWaiting: Promise<TranslatePrefs> | null = null
  private prefsReading: FirstReading<TranslatePrefs> | null = null
  private listening = false

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  language = (): LanguageId => this.languageNow
  /** Asks which language is chosen, so an Arabic chapter is not taken as already done before its translation is wanted. */
  loadPrefs = (): Promise<TranslatePrefs> => this.ensurePrefs()

  private ensurePrefs(): Promise<TranslatePrefs> {
    if (!this.listening) {
      this.listening = true
      if (typeof window.mangaShelf?.onTranslatePrefsChanged === 'function') {
        this.prefsReading = firstReading<TranslatePrefs>((prefs) => this.applyPrefs(prefs))
        window.mangaShelf.onTranslatePrefsChanged((prefs) => this.prefsReading?.heard(prefs))
      }
    }
    if (this.prefs) return Promise.resolve(this.prefs)
    if (!this.prefsWaiting) {
      const reading = this.prefsReading
      this.prefsWaiting = (typeof window.mangaShelf?.getTranslatePrefs === 'function'
        ? window.mangaShelf.getTranslatePrefs()
        : Promise.resolve(DEFAULT_TRANSLATE_PREFS)).then((prefs) => {
        if (reading) reading.answered(prefs); else this.applyPrefs(prefs)
        return this.prefs ?? prefs
      }).catch(() => {
        if (!this.prefs) this.applyPrefs(DEFAULT_TRANSLATE_PREFS)
        return this.prefs ?? DEFAULT_TRANSLATE_PREFS
      })
    }
    return this.prefsWaiting
  }

  private applyPrefs(prefs: TranslatePrefs): void {
    this.prefs = prefs
    if (this.languageNow === prefs.language) return
    this.languageNow = prefs.language
    // What is out still comes and is kept in its own language; nothing more is asked for in it.
    if (this.job) { this.job.stopped = true; this.job.wake() }
    if (this.waiting && this.waiting.language !== prefs.language) {
      const waiting = this.waiting
      this.waiting = null
      this.update(waiting.language ?? prefs.language, novelRefKey(waiting.ref), { working: false })
    }
    this.notify()
  }

  chapter = (id: string | undefined, language: LanguageId = this.languageNow): TranslatedChapter =>
    (id && this.chapters.get(keyOf(language, id))) || NOTHING
  /** Changes with everything here. */
  version = (): number => this.changes

  /** Show translations where there is some, or the text as it was written. One choice for the whole session. */
  showing = (): boolean => this.shown
  show(on: boolean): void {
    if (this.shown === on) return
    this.shown = on
    this.notify()
  }

  /** Something is being translated, and not only resting. */
  busy = (): boolean => this.job !== null && !this.chapter(this.job.id, this.job.language).resting

  /** The reader is at a paragraph of a chapter: the translation follows them. */
  reading(id: string, n: number): void {
    this.reader = true
    this.places.set(id, n)
  }

  /** The reader was closed: what is under way goes a little further and ends. */
  leave(): void {
    this.reader = false
  }

  /** Look for the kept translation of a chapter that was just opened, with names corrected since. */
  async open(ref: NovelRef, laid: Laid, work: string): Promise<void> {
    await this.ensurePrefs()
    const language = this.languageNow
    const id = novelRefKey(ref), key = keyOf(language, id)
    if (!hasBackend() || this.job?.key === key) return
    const texts = numbered(laid)
    // The text may be another one than when it was open last: what no longer belongs to it goes at once.
    const known = this.kept.get(key)
    if (known) this.count(language, id, texts, match(known, texts))
    await translationsCarried()
    const kept = known ?? await window.mangaShelf.loadNovelTranslation(id, language).catch(() => null)
    const names = kept?.names && Object.keys(kept.names).length ? await window.mangaShelf.getWorkNames(work, language).catch(() => []) : []
    // It may have been started in the meantime.
    if (this.job?.key === key) return
    if (!kept) { this.count(language, id, texts, {}); return }
    // "هو" is a name and "he": only the first is corrected.
    const spelled = unshielded(respelled(shielded(kept, names, texts, language), names, language))
    this.kept.set(key, spelled)
    this.count(language, id, texts, match(spelled, texts))
  }

  /** Translate what is missing of a chapter. While another one is under way, this one is next. */
  async translate(job: TranslateJob): Promise<void> {
    if (!this.prefs) {
      if (typeof window.mangaShelf?.getTranslatePrefs === 'function') await this.ensurePrefs()
      else this.applyPrefs(DEFAULT_TRANSLATE_PREFS)
    }
    const language = job.language ?? this.languageNow
    const withLanguage = job.language === language ? job : { ...job, language }
    const key = keyOf(language, novelRefKey(withLanguage.ref))
    if (this.job) {
      if (this.job.key === key) return
      this.waiting = withLanguage
      this.update(language, novelRefKey(withLanguage.ref), { working: true, failure: null })
      this.job.wake()
      return
    }
    await (this.over = this.run(withLanguage))
    const next = this.waiting
    this.waiting = null
    if (next) await this.translate(next)
  }

  /** Stop everything: what is finished stays. */
  stop(): void {
    if (this.waiting) this.update(this.waiting.language ?? this.languageNow, novelRefKey(this.waiting.ref), { working: false })
    this.waiting = null
    if (!this.job) return
    this.job.stopped = true
    this.job.wake()
    window.mangaShelf.cancelNovelTranslation()
  }

  /** Throw a chapter's translation away and make it again, also one that only rests ahead of the reader. */
  async again(job: TranslateJob): Promise<void> {
    await this.ensurePrefs()
    const language = job.language ?? this.languageNow
    const key = keyOf(language, novelRefKey(job.ref))
    if (this.job?.key === key) { this.stop(); await this.over }
    await this.translate({ ...job, language, afresh: true })
  }

  /** The translations of these chapters came out of a file, or were taken out: they are read from the disk again. */
  renew(ids: readonly string[], language: LanguageId = this.languageNow): void {
    for (const id of ids) if (this.job?.key !== keyOf(language, id)) this.kept.delete(keyOf(language, id))
    this.renewals++
    this.notify()
  }
  renewed = (): number => this.renewals

  clearFailure(id: string, language: LanguageId = this.languageNow): void {
    if (this.chapter(id, language).failure) this.update(language, id, { failure: null })
  }

  private async run({ ref, laid, work, chapter, translator, afresh, language = this.languageNow }: TranslateJob): Promise<void> {
    const id = novelRefKey(ref), key = keyOf(language, id)
    const job = (this.job = { id, language, key, stopped: false, wake: () => {} })
    const texts = numbered(laid)
    const written = sent(laid)
    const lines: Record<number, string> = afresh ? {} : { ...this.chapter(id, language).lines }
    const names: Record<string, string> = afresh ? {} : { ...this.kept.get(key)?.names }
    let failure: TranslatedChapter['failure'] = null
    /** What was there before it is made again. It comes back when no new one could be made: at a limit nobody loses what they had. */
    let old: NovelTranslation | null = null
    /** The part that is being translated, empty between two of them, and whether some of it is there that was not kept yet. */
    let part: number[] = []
    let arrived = false
    let drawing = 0
    const draw = (): void => {
      window.clearTimeout(drawing)
      drawing = 0
      this.count(language, id, texts, lines, { working: true })
    }
    const keep = (): Promise<void> => {
      const kept: NovelTranslation = {
        version: 1, count: laid.paragraphs.length, paragraphs: { ...lines }, names: { ...names },
        marks: Object.fromEntries(Object.keys(lines).map((n) => [n, textHash(texts[Number(n)])]))
      }
      this.kept.set(key, kept)
      arrived = false
      return window.mangaShelf.saveNovelTranslation(id, kept, language)
    }
    // Its paragraphs are on the page as soon as they are written, not when the whole part is.
    const deaf = window.mangaShelf.onNovelArrival((arrival) => {
      if (arrival.chapter !== id || arrival.language !== language || !part.length) return
      if (arrival.paragraphs) for (const [index, text] of arrival.paragraphs) { if (part[index] !== undefined) lines[part[index]] = text }
      else for (const n of part) delete lines[n]
      arrived = arrival.paragraphs !== null
      drawing ||= window.setTimeout(draw, DRAW_MS)
    })
    try {
      // Forget after the old job's last save, while no other job can start.
      if (afresh) {
        this.update(language, id, { working: true, failure: null })
        old = this.kept.get(key) ?? await window.mangaShelf.loadNovelTranslation(id, language)
        await window.mangaShelf.forgetNovelTranslation(id, work, language)
        this.kept.delete(key)
      } else if (!this.kept.has(key)) {
        // The first look may still be waiting for a held file.
        const saved = await window.mangaShelf.loadNovelTranslation(id, language)
        if (saved) {
          this.kept.set(key, saved)
          Object.assign(lines, match(saved, texts))
          Object.assign(names, saved.names)
        }
      }
      this.count(language, id, texts, lines, { working: true, resting: false, failure: null })
      for (let first = true; !job.stopped && !this.waiting; first = false) {
        const done = (n: number): boolean => lines[n] !== undefined
        const at = (): number => this.places.get(id) ?? 1
        while (enoughFor(texts, done, at()) && this.reader && !job.stopped && !this.waiting) {
          if (!this.chapter(id, language).resting) this.update(language, id, { resting: true })
          await new Promise<void>((resolve) => { job.wake = resolve; window.setTimeout(resolve, LOOK_MS) })
        }
        if (job.stopped || this.waiting || enoughFor(texts, done, at())) break
        if (this.chapter(id, language).resting) this.update(language, id, { resting: false })
        const next = nextPart(texts, done, at(), first && !WRITES_ALONG[translator])
        if (!next) break
        part = next
        const reply = await window.mangaShelf.translateNovel({
          translator, language, work, chapter: id, title: `${work}, ${chapter}`, paragraphs: next.map((n) => written[n]), before: before(lines, next[0]), after: after(texts, next[next.length - 1])
        })
        // A paragraph may still be on its way behind the reply: it would be shown and not kept.
        part = []
        if (!reply.ok) {
          if (reply.reason !== 'cancelled') failure = reply
          // Stopped, or at a limit, in the middle of a part: the paragraphs that are there stay.
          if (arrived) { draw(); await keep() }
          break
        }
        next.forEach((n, index) => { lines[n] = reply.paragraphs[index] })
        const together = next.map((n) => texts[n]).join('\n')
        for (const { name, written: spelling } of reply.names) if (together.includes(name)) names[name] ??= spelling
        draw()
        await keep()
      }
    } catch (error) {
      failure = { ok: false, reason: 'failed', message: friendlyMessage(error) }
    } finally {
      deaf()
      window.clearTimeout(drawing)
      if (old && !Object.keys(lines).length) {
        this.kept.set(key, old)
        this.count(language, id, texts, match(old, texts))
        await window.mangaShelf.saveNovelTranslation(id, old, language).catch(() => {})
      }
      this.job = null
      this.update(language, id, { working: false, resting: false, failure })
      // A limit or a missing sign-in stops the chapter that was to follow as well.
      if (failure && this.waiting) {
        this.update(this.waiting.language ?? language, novelRefKey(this.waiting.ref), { working: false, failure })
        this.waiting = null
      }
    }
  }

  private count(language: LanguageId, id: string, texts: readonly string[], lines: Record<number, string>, change: Partial<TranslatedChapter> = {}): void {
    let need = 0
    let done = 0
    texts.forEach((text, n) => {
      if (!needsTranslating(text)) return
      need++
      if (lines[n] !== undefined) done++
    })
    const { lines: old, edition } = this.chapter(id, language)
    const rewritten = Object.entries(old).some(([n, line]) => lines[Number(n)] !== line)
    this.update(language, id, { lines: { ...lines }, edition: rewritten ? edition + 1 : edition, need, done, ...change })
  }

  private update(language: LanguageId, id: string, change: Partial<TranslatedChapter>): void {
    const key = keyOf(language, id)
    this.chapters.set(key, { ...this.chapter(id, language), ...change })
    this.notify()
  }

  private notify(): void {
    this.changes++
    for (const listener of this.listeners) listener()
  }
}

export const novelTranslations = new NovelTranslations()
