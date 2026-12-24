import { NOVEL_PART, novelRefKey, type NovelRef, type NovelTranslateReply, type NovelTranslation } from '../../../shared/novel'
import { textHash } from '../../../shared/text-hash'
import type { TranslatorId } from '../../../shared/translate'
import { friendlyMessage } from '../pdf/sources'
import { hasBackend } from '../state/library'
import type { Laid } from './laid'
import { needsTranslating, nextPart } from './parts'
import { respell } from './respell'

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
  working: boolean
  failure: Extract<NovelTranslateReply, { ok: false }> | null
}

export interface TranslateJob {
  ref: NovelRef
  laid: Laid
  /** The work's title: its names are kept under it. */
  work: string
  chapter: string
  translator: TranslatorId
  /** The paragraph on screen, asked before every part: the translation follows the reader. */
  from(): number
}

const NOTHING: ChapterArabic = { lines: {}, edition: 0, done: 0, need: 0, working: false, failure: null }

/** Paragraph n at [n], with the chapter's name at 0 when it is not a paragraph of its own. */
export const numbered = (laid: Laid): string[] => [laid.titled ? '' : laid.title, ...laid.paragraphs]

/** What is kept, held against the text as it is now: every paragraph finds its translation by its own words. */
export function match(kept: NovelTranslation, texts: readonly string[]): Record<number, string> {
  const lines: Record<number, string> = {}
  const { marks, paragraphs } = kept
  if (!marks || !Object.keys(marks).length) {
    // Without marks only an unchanged number of paragraphs says that the text is the same.
    if (kept.count === texts.length - 1) for (const [n, line] of Object.entries(paragraphs)) lines[Number(n)] = line
    return lines
  }
  const byMark = new Map(Object.entries(marks).flatMap(([n, mark]) => (paragraphs[n] ? [[mark, paragraphs[n]]] : [])))
  texts.forEach((text, n) => {
    if (!text) return
    const mark = textHash(text)
    const line = marks[n] === mark ? paragraphs[n] : byMark.get(mark)
    if (line) lines[n] = line
  })
  return lines
}

class NovelArabic {
  private chapters = new Map<string, ChapterArabic>()
  private kept = new Map<string, NovelTranslation>()
  private listeners = new Set<() => void>()
  private job: { id: string; stopped: boolean } | null = null
  private waiting: TranslateJob | null = null
  private shown = true
  private changes = 0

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

  busy = (): boolean => this.job !== null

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
    const lines = match(kept, texts)
    const spelled = { ...kept.names }
    for (const { name, arabic } of names) {
      const before = spelled[name]
      if (!before || before === arabic) continue
      for (const n of Object.keys(lines)) lines[Number(n)] = respell(lines[Number(n)], before, arabic)
      spelled[name] = arabic
    }
    this.kept.set(id, { ...kept, names: spelled })
    this.count(id, texts, lines)
  }

  /** Translate what is missing of a chapter. While another one is under way, this one is next. */
  async translate(job: TranslateJob): Promise<void> {
    if (this.job) {
      if (this.job.id === novelRefKey(job.ref)) return
      this.waiting = job
      this.update(novelRefKey(job.ref), { working: true, failure: null })
      return
    }
    await this.run(job)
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
    window.mangaShelf.cancelNovelTranslation()
  }

  /** Throw a chapter's translation away, to make it again. */
  forget(ref: NovelRef, laid: Laid): void {
    const id = novelRefKey(ref)
    if (this.job?.id === id) return
    this.kept.delete(id)
    this.count(id, numbered(laid), {})
  }

  clearFailure(id: string): void {
    if (this.chapter(id).failure) this.update(id, { failure: null })
  }

  private async run({ ref, laid, work, chapter, translator, from }: TranslateJob): Promise<void> {
    const id = novelRefKey(ref)
    const job = (this.job = { id, stopped: false })
    const texts = numbered(laid)
    const lines: Record<number, string> = { ...this.chapter(id).lines }
    const names: Record<string, string> = { ...this.kept.get(id)?.names }
    let failure: ChapterArabic['failure'] = null
    this.count(id, texts, lines, { working: true, failure: null })
    try {
      for (let first = true; !job.stopped && !this.waiting; first = false) {
        const part = nextPart(texts, (n) => lines[n] !== undefined, from(), first)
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
      this.update(id, { working: false, failure })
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

/** The Arabic paragraphs just before one, for the tone of what follows. */
export function before(lines: Readonly<Record<number, string>>, n: number): string[] {
  const found: string[] = []
  for (let at = n - 1; at > 0 && lines[at] !== undefined && found.length < NOVEL_PART.before; at--) found.unshift(lines[at])
  return found
}

export const novelArabic = new NovelArabic()
