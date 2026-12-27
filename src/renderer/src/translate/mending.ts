import { lineAt, linesForBubble, mendAt, triedFor, takeBack, LINES_BESIDE, type Mended } from '../../../shared/mends'
import type { LanguageId } from '../../../shared/languages/index'
import type { Box, TranslatedLine, TranslateFailure } from '../../../shared/translate'
import { turnBox, turnBoxBack } from '../../../shared/turned-pages'
import { showNotice } from '../components/Notices'
import type { NoticeAction } from '../components/notice-action'
import { friendlyMessage } from '../pdf/sources'
import { cutPiece } from './mend-piece'
import { nextChapters } from './next-chapter'
import type { PageReader } from './page-image'
import { inPiece, outOfPiece } from './pages'
import { translationStore, type ChapterTitle } from './store'
import { keptLine } from './turned-lines'

/**
 * Bubbles that are translated anew, one after the other, while the reader goes on. Like the translations themselves this lives outside the reader:
 * a bubble that waits is mended also when its page is no longer on the screen.
 */

/** A bubble, as somebody pointed at it. Its line is the one that is kept (turned-lines.ts), however the page is turned. */
export interface Bubble {
  reader: PageReader
  page: number
  line: TranslatedLine
  title: ChapterTitle
  language: LanguageId
}

export type MarkState = 'meant' | 'waits' | 'works'
export interface Mark { line: TranslatedLine; state: MarkState }

const UNREADABLE = 'The words of this bubble could not be read. It stays as it was.'
/** Nothing else will work either until somebody has done something about it. */
const ENDS_ALL: ReadonlySet<TranslateFailure> = new Set(['limit', 'signed-out', 'not-installed'])
/** The new words are on the page before the mark goes, unless that takes this long. */
const LETTERING_PATIENCE_MS = 4000

const isSame = (one: Bubble, two: Bubble): boolean => one.language === two.language && one.reader.sourceUrl === two.reader.sourceUrl && one.page === two.page && one.line.box.join() === two.line.box.join()
/** In the language of the bubble: another one may be chosen while it waits. */
const linesOn = ({ language, reader }: Bubble, page: number): TranslatedLine[] => (translationStore.chapterIn(language, reader.sourceUrl).doc?.pages[page] ?? []).map(keptLine)
const wordsOn = (bubble: Bubble, page: number): string[] => linesOn(bubble, page).map(({ text }) => text)

class Mending {
  /** The first one is being mended. */
  private row: Bubble[] = []
  private meant: Bubble | null = null
  private isGoing = false
  private listeners = new Set<() => void>()
  private version = 0
  private toSettings: (() => void) | null = null

  /** Where a sign-in is explained and the other translator can be chosen. */
  onSettings(open: () => void): void {
    this.toSettings = open
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  /** Another number whenever a mark is another one. */
  changes = (): number => this.version
  private notify(): void {
    this.version++
    for (const listener of this.listeners) listener()
  }

  /** What stands beside the bubbles of a page. */
  marks(sourceUrl: string, page: number): Mark[] {
    const here = (bubble: Bubble | null | undefined): bubble is Bubble => !!bubble && bubble.language === translationStore.language() && bubble.reader.sourceUrl === sourceUrl && bubble.page === page
    const row = this.row.flatMap((bubble, at): Mark[] => (here(bubble) ? [{ line: bubble.line, state: at ? 'waits' : 'works' }] : []))
    return here(this.meant) && !this.waits(this.meant) ? [...row, { line: this.meant.line, state: 'meant' }] : row
  }

  /** The menu speaks of this bubble. */
  mean(bubble: Bubble | null): void {
    if (this.meant === bubble) return
    this.meant = bubble
    this.notify()
  }

  waits = (bubble: Bubble): boolean => this.row.some((other) => isSame(other, bubble))
  isMended = ({ reader, page, line, language }: Bubble): boolean => !!mendAt(translationStore.mendsOf(reader.sourceUrl, language), page, line.box)

  /** Has them translated anew, one after the other. */
  fix(...bubbles: Bubble[]): void {
    this.row.push(...bubbles.filter((bubble) => !this.waits(bubble)))
    this.notify()
    if (!this.isGoing) void this.go()
  }

  private async go(): Promise<void> {
    this.isGoing = true
    while (this.row.length) {
      const [bubble] = this.row
      try {
        await this.mendOne(bubble)
      } catch (error) {
        this.failed([bubble], 'failed', friendlyMessage(error))
      }
      this.row = this.row.filter((other) => other !== bubble)
      this.notify()
    }
    this.isGoing = false
  }

  private async mendOne(bubble: Bubble): Promise<void> {
    const { reader, page, line, title, language } = bubble, { sourceUrl } = reader
    // The names may have been corrected, or the chapter was let go of, while this one waited.
    await translationStore.open(reader, title.work, language)
    const here = linesOn(bubble, page), bad = here.findIndex(({ box }) => box.join() === line.box.join())
    // The one before it took its place, or the page was translated again.
    if (bad < 0) return
    const { place, turn, tile } = await cutPiece(reader, page, line.box)
    const reply = await window.mangaShelf.mendBubble({
      language, sourceUrl, work: title.work, title: title.chapter ? `${title.work}, ${title.chapter}` : title.work, piece: tile, box: inPiece(turnBox(line.box, turn), place),
      lines: here.map(({ text }) => text), bad, before: wordsOn(bubble, page - 1).slice(-LINES_BESIDE), after: wordsOn(bubble, page + 1).slice(0, LINES_BESIDE),
      tried: triedFor(translationStore.mendsOf(sourceUrl, language), page, line)
    })
    if (!reply.ok) {
      this.failed(ENDS_ALL.has(reply.reason) ? this.row.splice(0) : [this.row[0]], reply.reason, reply.message)
      return
    }
    await this.take(bubble, (reply.tiles[0] ?? []).map(({ box, text }) => ({ text, box: turnBoxBack(outOfPiece(box, place), turn) })), turnBoxBack(place, turn))
  }

  /** Puts an answer on the page. One that cannot be saved is not asked for again. */
  private async take(bubble: Bubble, answer: TranslatedLine[], place: Box): Promise<void> {
    const { reader, page, line, title, language } = bubble
    // The page as it is by now: it may have been translated again meanwhile, or its translation was taken out.
    await translationStore.open(reader, title.work, language)
    if (!translationStore.chapterIn(language, reader.sourceUrl).doc) return
    const now = linesOn(bubble, page), old = lineAt(now, line.box) ?? line
    const fresh = linesForBubble(answer, old, now.filter((other) => other !== old), place)
    if (!fresh.length) { this.failed([bubble], 'failed', UNREADABLE); return }
    try {
      const mended = await translationStore.mend({ language, sourceUrl: reader.sourceUrl, pageCount: reader.pageCount }, page, old, fresh, 'ai', title.work)
      await translationStore.ready(reader, [page], LETTERING_PATIENCE_MS)
      this.done('Fixed.', bubble, mended)
    } catch (error) {
      showNotice(friendlyMessage(error), [{ label: 'Try again', run: () => void this.take(bubble, answer, place) }])
    }
  }

  private failed(bubbles: Bubble[], reason: TranslateFailure, message: string): void {
    if (reason === 'cancelled') return
    if (reason === 'limit') nextChapters.limitReached(null)
    showNotice(message, [{ label: 'Try again', run: () => this.fix(...bubbles) }, ...(ENDS_ALL.has(reason) && this.toSettings ? [{ label: 'Open settings', run: this.toSettings }] : [])])
  }

  /** Words that somebody wrote. */
  async write({ reader, page, line, title, language }: Bubble, text: string): Promise<void> {
    this.done('Fixed.', { reader, title, language }, await translationStore.mend({ language, sourceUrl: reader.sourceUrl, pageCount: reader.pageCount }, page, line, [{ box: line.box, text }], 'hand', title.work))
  }

  /** The bubble says again what the translation has for it. */
  async toTranslation({ reader, page, line, title, language }: Bubble): Promise<void> {
    const mends = translationStore.mendsOf(reader.sourceUrl, language), mend = mendAt(mends, page, line.box)
    if (!mend) return
    await translationStore.setMends({ language, sourceUrl: reader.sourceUrl, pageCount: reader.pageCount }, (now) => now.filter((other) => other !== mendAt(now, page, line.box)), title.work)
    this.done('Back to the translation.', { reader, title, language }, { made: null, before: [mend] })
  }

  private done(words: string, { reader, title, language }: Pick<Bubble, 'reader' | 'title' | 'language'>, { made, before }: Pick<Mended, 'before'> & { made: Mended['made'] | null }): void {
    const key = { language, sourceUrl: reader.sourceUrl, pageCount: reader.pageCount }
    const undo: NoticeAction = { label: 'Undo', run: () => {
      void translationStore.setMends(key, (mends) => takeBack(mends, made, before), title.work)
        .then((isBack) => { if (!isBack) showNotice('This bubble has changed since.') })
        .catch((error) => showNotice(friendlyMessage(error)))
    } }
    showNotice(words, [undo])
  }
}

export const mending = new Mending()
