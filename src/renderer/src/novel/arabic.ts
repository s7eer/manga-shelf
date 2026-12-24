import { novelRefKey, type NovelRef, type NovelTranslateReply, type NovelTranslation } from '../../../shared/novel'
import { textHash } from '../../../shared/text-hash'
import type { TranslatorId } from '../../../shared/translate'
import { friendlyMessage } from '../pdf/sources'
import { hasBackend } from '../state/library'
import { before, match, numbered } from './arabic-text'
import type { Laid } from './laid'
import { enoughFor, needsTranslating, nextPart } from './parts'
import { respelled } from './respell'

/**
 * Chapters of novels in Arabic: what is kept, and the one being translated. It
 * lives outside the reader, so a chapter goes on while the reader is elsewhere.
 */

export interface ChapterArabic {
  /** Arabic by paragraph number; 0 is the chapter's name. A new object with every part that arrives. */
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
}

const NOTHING: ChapterArabic = { lines: {}, edition: 0, done: 0, need: 0, working: false, resting: false, failure: null }
/** How often a resting chapter looks where the reader is. */
const LOOK_MS = 1500

export class NovelArabic {
  private chapters = new Map<string, ChapterArabic>()
  private kept = new Map<string, NovelTranslation>()
  private listeners = new Set<() => void>()
  /** The chapter being translated. `wake` ends its rest, `over` is when it has come to its end. */
  private job: { id: string; stopped: boolean; wake(): void } | null = null
  private over: Promise<void> = Promise.resolve()
  private waiting: TranslateJob | null = null
  private shown = true
  private changes = 0
  /** The paragraph on screen, by chapter, and whether somebody is reading at all. */
  private places = new Map<string, number>()
  private reader = false

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  chapter = (id: string | undefined): ChapterArabic => (id && this.chapters.get(id)) || NOTHING
  /** Changes with everything here. */
  version = (): number => this.changes

  /** Show Arabic where there is some, or the text as it was written. One choice for the whole session. */
  showing = (): boolean => this.shown
  show(on: boolean): void {
    if (this.shown === on) return
    this.shown = on
    this.notify()
  }

  /** Something is being translated, and not only resting. */
  busy = (): boolean => this.job !== null && !this.chapter(this.job.id).resting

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
    const id = novelRefKey(ref)
    if (!hasBackend() || this.job?.id === id) return
    const texts = numbered(laid)
    const kept = this.kept.get(id) ?? await window.mangaShelf.loadNovelTranslation(id).catch(() => null)
    const names = kept?.names && Object.keys(kept.names).length ? await window.mangaShelf.getWorkNames(work).catch(() => []) : []
    // It may have been started in the meantime.
    if (this.job?.id === id) return
    if (!kept) { this.count(id, texts, {}); return }
    const spelled = respelled(kept, names)
    this.kept.set(id, spelled)
    this.count(id, texts, match(spelled, texts))
  }

  /** Translate what is missing of a chapter. While another one is under way, this one is next. */
  async translate(job: TranslateJob): Promise<void> {
    if (this.job) {
      if (this.job.id === novelRefKey(job.ref)) return
      this.waiting = job
      this.update(novelRefKey(job.ref), { working: true, failure: null })
      this.job.wake()
      return
    }
    await (this.over = this.run(job))
    const next = this.waiting
    this.waiting = null
    if (next) await this.translate(next)
  }

  /** Stop everything: what is finished stays. */
  stop(): void {
    if (this.waiting) this.update(novelRefKey(this.waiting.ref), { working: false })
    this.waiting = null
    if (!this.job) return
    this.job.stopped = true
    this.job.wake()
    window.mangaShelf.cancelNovelTranslation()
  }

  /** Throw a chapter's translation away and make it again, also one that only rests ahead of the reader. */
  async again(job: TranslateJob): Promise<void> {
    const id = novelRefKey(job.ref)
    if (this.job?.id === id) { this.stop(); await this.over }
    this.kept.delete(id)
    this.count(id, numbered(job.laid), {})
    await this.translate(job)
  }

  clearFailure(id: string): void {
    if (this.chapter(id).failure) this.update(id, { failure: null })
  }

  private async run({ ref, laid, work, chapter, translator }: TranslateJob): Promise<void> {
    const id = novelRefKey(ref)
    const job = (this.job = { id, stopped: false, wake: () => {} })
    const texts = numbered(laid)
    const lines: Record<number, string> = { ...this.chapter(id).lines }
    const names: Record<string, string> = { ...this.kept.get(id)?.names }
    let failure: ChapterArabic['failure'] = null
    this.count(id, texts, lines, { working: true, resting: false, failure: null })
    try {
      for (let first = true; !job.stopped && !this.waiting; first = false) {
        const done = (n: number): boolean => lines[n] !== undefined
        const at = (): number => this.places.get(id) ?? 1
        while (enoughFor(texts, done, at()) && this.reader && !job.stopped && !this.waiting) {
          if (!this.chapter(id).resting) this.update(id, { resting: true })
          await new Promise<void>((resolve) => { job.wake = resolve; window.setTimeout(resolve, LOOK_MS) })
        }
        if (job.stopped || this.waiting || enoughFor(texts, done, at())) break
        if (this.chapter(id).resting) this.update(id, { resting: false })
        const part = nextPart(texts, done, at(), first)
        if (!part) break
        const originals = part.map((n) => texts[n])
        const reply = await window.mangaShelf.translateNovel({
          translator, work, chapter: id, title: `${work}, ${chapter}`, paragraphs: originals, before: before(lines, part[0])
        })
        if (!reply.ok) {
          if (reply.reason !== 'cancelled') failure = reply
          break
        }
        part.forEach((n, index) => { lines[n] = reply.paragraphs[index] })
        const together = originals.join('\n')
        for (const { name, arabic } of reply.names) if (together.includes(name)) names[name] ??= arabic
        const kept: NovelTranslation = {
          version: 1, count: laid.paragraphs.length, paragraphs: { ...lines }, names: { ...names },
          marks: Object.fromEntries(Object.keys(lines).map((n) => [n, textHash(texts[Number(n)])]))
        }
        this.kept.set(id, kept)
        this.count(id, texts, lines, { working: true })
        await window.mangaShelf.saveNovelTranslation(id, kept)
      }
    } catch (error) {
      failure = { ok: false, reason: 'failed', message: friendlyMessage(error) }
    } finally {
      this.job = null
      this.update(id, { working: false, resting: false, failure })
      // A limit or a missing sign-in stops the chapter that was to follow as well.
      if (failure && this.waiting) {
        this.update(novelRefKey(this.waiting.ref), { working: false, failure })
        this.waiting = null
      }
    }
  }

  private count(id: string, texts: readonly string[], lines: Record<number, string>, change: Partial<ChapterArabic> = {}): void {
    let need = 0
    let done = 0
    texts.forEach((text, n) => {
      if (!needsTranslating(text)) return
      need++
      if (lines[n] !== undefined) done++
    })
    const { lines: old, edition } = this.chapter(id)
    const rewritten = Object.entries(old).some(([n, line]) => lines[Number(n)] !== line)
    this.update(id, { lines: { ...lines }, edition: rewritten ? edition + 1 : edition, need, done, ...change })
  }

  private update(id: string, change: Partial<ChapterArabic>): void {
    this.chapters.set(id, { ...this.chapter(id), ...change })
    this.notify()
  }

  private notify(): void {
    this.changes++
    for (const listener of this.listeners) listener()
  }
}

export const novelArabic = new NovelArabic()
