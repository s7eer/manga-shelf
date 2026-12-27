import { mendLine, shownWith, type Mend, type MendedBy, type Mended, type MendsOfChapter } from '../../../shared/mends'
import type { Turn } from '../../../shared/turned-pages'
import {
  PAGE_MAX, TILES_PER_REQUEST,
  type ChapterTranslation, type TranslatedLine, type TranslateFailure, type TranslateTile, type TranslationKey, type TranslatorId
} from '../../../shared/translate'
import { DEFAULT_TRANSLATE_PREFS, type Lettering } from '../../../shared/translate-prefs'
import { SiteAsksToWait, friendlyMessage } from '../pdf/sources'
import { hasBackend } from '../state/library'
import { pageTurns } from '../state/page-turns'
import { makeOverlay, type Patch } from './overlay'
import { openPage, pageTiles, type PageReader } from './page-image'
import { TALL, contextFor, mostUnread, onPage, pageOrder, unreadWords, type Slice } from './pages'
import { linesAsKept, linesAsSeen } from './turned-lines'

/**
 * Translations in the reader: what is saved for each chapter, the one being
 * made, and the pictures laid over the pages. It lives outside the reader, so a
 * chapter goes on being translated while the reader is somewhere else.
 */

/** What is being read, for the names in it. */
export interface ChapterTitle {
  work: string
  chapter: string
}

export interface ChapterState {
  /** As it is shown: with the lines that were mended, and their places on the page as it is seen (turned-lines.ts). */
  doc: ChapterTranslation | null
  /** Being translated now: pages finished so far. */
  working: boolean
  failure: { reason: TranslateFailure; message: string } | null
  /** Pages that could not be read when the others were translated: nothing waits for them until somebody tries again. */
  unread: number[]
}

interface Piece {
  page: number
  slice: Slice
  /** Height of the whole prepared page, and how it was turned. */
  height: number
  turn: Turn
  /** Its picture, until it is sent: a long chapter would fill the memory. */
  tile?: TranslateTile
  /** Once it is translated: its lines, with their places on the whole page. */
  lines?: TranslatedLine[]
}

/** A chapter that nobody asked for: it is made while the one before it is read (next-chapter.ts). It is quiet, and sends one request at a time. */
interface AheadJob {
  /** It ends as soon as somebody asks for something. Not while its chapter is open. */
  givesWay: boolean
  /** The page its chapter was opened at. From then on it goes like any other; 0 before that. */
  page: number
  isOpened: Promise<void>
  tellOpened(): void
}
function aheadJob(): AheadJob {
  let tellOpened = (): void => {}
  const isOpened = new Promise<void>((resolve) => { tellOpened = resolve })
  return { givesWay: true, page: 0, isOpened, tellOpened }
}

/** A page as it is sent, in one piece or in several; null when it cannot be read. */
async function piecesOf(reader: PageReader, number: number, longest: number): Promise<Piece[] | null> {
  try {
    const page = await openPage(reader, number, longest)
    const tiles = await pageTiles(page).finally(() => page.close())
    return tiles.map(({ slice, tile }) => ({ page: number, slice, height: page.height, turn: page.turn, tile }))
  } catch (error) {
    if (error instanceof SiteAsksToWait) throw error
    return null
  }
}

/** Keep one ordinary page with a handful of lines, to show the lettering choices on in the settings. */
async function keepSample(reader: PageReader, doc: ChapterTranslation): Promise<void> {
  const score = (count: number): number => (count > 9 ? 9.5 - count / 10 : count)
  const pages = Object.entries(doc.pages).filter(([, lines]) => lines.length).sort(([, a], [, b]) => score(b.length) - score(a.length))
  for (const [number, lines] of pages.slice(0, 3)) {
    try {
      const page = await openPage(reader, Number(number))
      try {
        if (page.height > page.width * TALL || page.width > page.height) continue
        const canvas = page.part(0, page.height)
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88))
        canvas.width = 0
        if (!blob) continue
        await window.mangaShelf.saveTranslationSample({ jpeg: new Uint8Array(await blob.arrayBuffer()), lines: linesAsSeen(lines, page.turn) })
        return
      } finally {
        page.close()
      }
    } catch { /* The page is gone: the drawn example is shown instead. */ }
  }
}

const UNSAVED = 'This could not be saved. The drive may be full.'
const OVERLAYS_KEPT = 12
const REQUESTS_AT_ONCE = 3
/** A page turn waits this long for the lettering of the next pages. */
const READY_PATIENCE_MS = 400
const EMPTY: ChapterState = { doc: null, working: false, failure: null, unread: [] }
const keyOf = (sourceUrl: string, page: number): string => `${sourceUrl}#${page}`

class TranslationStore {
  private chapters = new Map<string, ChapterState>()
  /** The translations as they came, with their places on the page as its file has it. These are what is saved, and what goes on being translated. */
  private bases = new Map<string, ChapterTranslation>()
  private mends = new Map<string, MendsOfChapter>()
  /** Reading and changing mended lines, one after the other: two changes at once would each forget what the other one kept. */
  private turn: Promise<unknown> = Promise.resolve()
  /** The mended lines of a page stay the same list as long as nothing changed in them: a new list is lettered again. */
  private mendedPages = new WeakMap<TranslatedLine[], { mends: Mend[]; lines: TranslatedLine[] }>()
  /** `isDone`: these are the pictures of these lines. Until then those of the lines before stay on the page. */
  private overlays = new Map<string, { lines: TranslatedLine[]; patches: Patch[] | null; isDone: boolean }>()
  private listeners = new Set<() => void>()
  private job: string | null = null
  private stopping = false
  /** Ends the wait for a page that is still on its way. */
  private halt: () => void = () => {}
  private ahead: AheadJob | null = null
  /** What people asked for and is not done yet: nothing is begun ahead meanwhile. */
  private wishes = 0
  private requests = 0
  /** The title each chapter's names were read for, and whether one was corrected while a chapter is being translated. */
  private readFor = new Map<string, string>()
  private outdated = false
  private shown = true
  /** The settings have a page to show the lettering on, or it was looked for. */
  private sampleKept = false
  /** The font and size, read from the settings when the first translation is shown. */
  private lettering: Promise<Lettering> | null = null

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  chapter = (sourceUrl: string | undefined): ChapterState => (sourceUrl && this.chapters.get(sourceUrl)) || EMPTY

  /** Show translations, or the original pages. One choice for the whole session. */
  showing = (): boolean => this.shown
  show(on: boolean): void {
    this.shown = on
    this.notify()
  }

  /** Another chapter is being translated right now. */
  busyElsewhere = (sourceUrl: string | undefined): boolean => this.job !== null && this.job !== sourceUrl
  /** It has to be waited for: one that is made ahead ends for whatever a person wants. */
  mustWait = (sourceUrl: string): boolean => this.busyElsewhere(sourceUrl) && !this.ahead?.givesWay
  /** This chapter is being made ahead, and ends for whatever a person wants. */
  givesWay = (sourceUrl: string): boolean => this.job === sourceUrl && !!this.ahead?.givesWay
  /** Nothing can be begun ahead now. */
  isBusy = (): boolean => this.job !== null || this.wishes > 0

  /** Runs what a person asked for. What is made ahead ends for it, and its finished pages stay. */
  async first<T>(run: () => Promise<T>): Promise<T> {
    this.wishes++
    try {
      if (this.ahead?.givesWay) {
        const ended = this.aheadEnds()
        this.end()
        await ended
      }
      return await run()
    } finally {
      this.wishes--
      this.notify()
    }
  }
  private aheadEnds(): Promise<void> {
    return new Promise((resolve) => {
      const stop = this.subscribe(() => { if (!this.ahead) { stop(); resolve() } })
    })
  }

  /** A chapter was opened at this page. If it is being made ahead, it goes on from there, like one that was asked for. */
  opened(sourceUrl: string, page: number): void {
    if (this.job !== sourceUrl || !this.ahead) return
    Object.assign(this.ahead, { givesWay: false, page })
    this.ahead.tellOpened()
  }
  /** It is not open any more, and nobody has pressed anything for it. */
  left(sourceUrl: string): void {
    if (this.job === sourceUrl && this.ahead) this.ahead.givesWay = true
  }
  stopAhead(): void {
    if (this.ahead?.givesWay) this.end()
  }

  /** Look for a saved translation of a chapter that was just opened, with the names of its work as they are written now. */
  async open({ sourceUrl, pageCount, webImages }: PageReader, work: string): Promise<void> {
    // A page that could not be read may be whole by now: the next press asks for it again.
    if (this.chapter(sourceUrl).unread.length) this.update(sourceUrl, { unread: [] })
    // A site can say the title later than the pages.
    const isKnown = (): boolean => !!this.chapters.get(sourceUrl)?.doc && this.readFor.get(sourceUrl) === work
    if (!hasBackend() || isKnown() || this.job === sourceUrl) return
    const doc = await window.mangaShelf.loadTranslation({ sourceUrl, pageCount }, work).catch(() => null)
    // Also when there is no translation: the next one is shown with what was mended in the last.
    await this.renewMends({ sourceUrl, pageCount }, work)
    if (doc && !isKnown() && this.job !== sourceUrl) {
      this.readFor.set(sourceUrl, work)
      this.update(sourceUrl, { doc })
    }
    if (doc && !this.sampleKept) {
      this.sampleKept = true
      if (!(await window.mangaShelf.loadTranslationSample().catch(() => null))) void keepSample({ sourceUrl, pageCount, webImages }, doc)
    }
  }

  /** Reads the mended lines of a chapter, with the names of its work as they are written now. */
  private renewMends({ sourceUrl, pageCount }: TranslationKey, work: string): Promise<void> {
    return this.inTurn(async () => {
      const mends = await window.mangaShelf.loadMends({ sourceUrl, pageCount }, work).catch(() => null)
      if (mends) this.putMends(sourceUrl, mends)
    })
  }
  private inTurn<T>(run: () => Promise<T>): Promise<T> {
    const mine = this.turn.then(run)
    this.turn = mine.catch(() => {})
    return mine
  }
  private putMends(sourceUrl: string, mends: MendsOfChapter): void {
    if (mends.kept.length) this.mends.set(sourceUrl, mends)
    else if (!this.mends.delete(sourceUrl)) return
    if (this.bases.has(sourceUrl)) this.update(sourceUrl, {})
  }

  /** The mended lines of a chapter as they were written. */
  mendsOf = (sourceUrl: string): Mend[] => this.mends.get(sourceUrl)?.kept ?? []

  /** Changes the mended lines of a chapter, and shows them. `change` makes the new list out of the one of now, or null to leave it; false then. */
  setMends({ sourceUrl, pageCount }: TranslationKey, change: (mends: Mend[]) => readonly Mend[] | null, work: string): Promise<boolean> {
    return this.inTurn(async () => {
      const mends = change(this.mendsOf(sourceUrl))
      if (!mends) return false
      this.putMends(sourceUrl, await window.mangaShelf.saveMends({ sourceUrl, pageCount }, mends, work).catch((error) => {
        console.error('Mended lines could not be saved', error)
        throw new Error(UNSAVED)
      }))
      return true
    })
  }

  /** Puts new lines in the place of one that is shown, all of them as they are kept. Answers with what the way back needs. */
  async mend(key: TranslationKey, page: number, old: TranslatedLine, fresh: readonly TranslatedLine[], by: MendedBy, work: string): Promise<Mended> {
    let mended: Mended | undefined
    await this.setMends(key, (mends) => (mended = mendLine(mends, this.bases.get(key.sourceUrl)?.pages[page] ?? [], page, old, fresh, by)).mends, work)
    return mended!
  }

  /** A chapter as it is shown. Pages where nothing was mended keep their list. */
  private withMended(sourceUrl: string): ChapterTranslation | null {
    const base = this.bases.get(sourceUrl) ?? null, shown = this.mends.get(sourceUrl)?.shown
    if (!base || !shown) return base
    const pages = { ...base.pages }
    for (const page of new Set(shown.map((mend) => mend.page))) {
      const lines = pages[page]
      if (!lines) continue
      const mends = shown.filter((mend) => mend.page === page), known = this.mendedPages.get(lines)
      if (known && JSON.stringify(known.mends) === JSON.stringify(mends)) { pages[page] = known.lines; continue }
      pages[page] = shownWith(lines, mends)
      this.mendedPages.set(lines, { mends, lines: pages[page] })
    }
    return { ...base, pages }
  }

  private asSeen(sourceUrl: string, chapter: ChapterTranslation | null): ChapterTranslation | null {
    if (!chapter || !pageTurns.of(sourceUrl)) return chapter
    return { ...chapter, pages: Object.fromEntries(Object.entries(chapter.pages).map(([page, lines]) => [page, linesAsSeen(lines, pageTurns.at(sourceUrl, Number(page)))])) }
  }
  /** Pages were turned: their lines have other places, and are lettered anew for them. */
  turned(sourceUrl: string, pages: readonly number[]): void {
    for (const page of pages) this.overlays.delete(keyOf(sourceUrl, page))
    if (this.chapters.has(sourceUrl)) this.update(sourceUrl, {})
  }

  /** The pictures to lay over a page, once they are ready (see prepare). */
  overlay(sourceUrl: string, page: number): Patch[] | undefined {
    return this.overlays.get(keyOf(sourceUrl, page))?.patches ?? undefined
  }

  /** A name was corrected in the names book: what is kept is read again, and lettered with it. */
  namesChanged(): void {
    for (const sourceUrl of [...this.chapters.keys()]) if (sourceUrl !== this.job) this.drop(sourceUrl)
    this.readFor.clear()
    this.outdated = this.job !== null
    this.overlays.clear()
    this.notify()
  }

  /** Another font or size was chosen: every page is lettered again from its saved lines. */
  setLettering(lettering: Lettering): void {
    this.lettering = Promise.resolve(lettering)
    this.overlays.clear()
    this.notify()
  }

  private chosenLettering(): Promise<Lettering> {
    this.lettering ??= window.mangaShelf.getTranslatePrefs().catch(() => DEFAULT_TRANSLATE_PREFS)
    return this.lettering
  }

  prepare(reader: PageReader, page: number): void {
    const lines = this.chapters.get(reader.sourceUrl)?.doc?.pages[page]
    const key = keyOf(reader.sourceUrl, page)
    const before = this.overlays.get(key)
    if (!lines?.length) {
      // The page was translated again, and has nothing on it that is said.
      if (before && lines) { this.overlays.delete(key); this.notify() }
      return
    }
    if (before?.lines === lines) return
    const entry = { lines, patches: before?.patches ?? null, isDone: false }
    this.overlays.set(key, entry)
    const isWanted = (): boolean => this.overlays.get(key) === entry
    void this.chosenLettering().then((lettering) => (isWanted() ? makeOverlay(reader, page, lines, lettering, isWanted) : [])).then((patches) => {
      if (!isWanted()) return
      // Newest last; the oldest pictures no longer on screen are let go.
      this.overlays.delete(key)
      this.overlays.set(key, { lines, patches, isDone: true })
      this.trim()
      this.notify()
    }).catch(() => {
      if (!isWanted()) return
      this.overlays.delete(key)
      this.notify()
    })
  }

  /** Letter these pages now and wait for them, but no longer than `patience` ms: a page turn must not stall. */
  async ready(reader: PageReader, pages: number[], patience = READY_PATIENCE_MS): Promise<void> {
    if (!this.shown) return
    for (const page of pages) this.prepare(reader, page)
    const waiting = (): boolean => pages.some((page) => this.overlays.get(keyOf(reader.sourceUrl, page))?.isDone === false)
    if (!waiting()) return
    await new Promise<void>((resolve) => {
      const finish = (): void => { stop(); window.clearTimeout(timer); resolve() }
      const stop = this.subscribe(() => { if (!waiting()) finish() })
      const timer = window.setTimeout(finish, patience)
    })
  }

  /** The translation as it came, without its mended lines. The first look may still be waiting for a held file. Only null means there is nothing to keep. */
  private async before({ sourceUrl, pageCount }: PageReader, work: string): Promise<ChapterTranslation | null | undefined> {
    try {
      return this.bases.get(sourceUrl) ?? await window.mangaShelf.loadTranslation({ sourceUrl, pageCount }, work)
    } catch (error) {
      this.update(sourceUrl, { failure: { reason: 'failed', message: friendlyMessage(error) } })
      return undefined
    }
  }

  /**
   * Translate the pages of a chapter that have no translation yet, or `only` this one again: until the new one is there the old one stays.
   * `isAhead`: nobody asked for it. Answers with what went wrong, or that it was stopped.
   */
  async translate(reader: PageReader, { work, chapter }: ChapterTitle, current: number, translator: TranslatorId, only?: number, isAhead = false): Promise<ChapterState['failure'] | 'stopped'> {
    if (this.job || (isAhead && this.wishes)) return 'stopped'
    const { sourceUrl, pageCount } = reader
    this.job = sourceUrl
    this.stopping = false
    const ahead = this.ahead = isAhead ? aheadJob() : null
    const halted = new Promise<null>((resolve) => { this.halt = () => resolve(null) })
    const kept = await this.before(reader, work)
    if (kept === undefined) {
      const { failure } = this.chapter(sourceUrl)
      this.job = this.ahead = null
      this.update(sourceUrl, ahead && !ahead.page ? { failure: null } : {})
      return failure
    }
    const doc: ChapterTranslation = { version: 1, pageCount, pages: { ...kept?.pages } }
    this.update(sourceUrl, { doc, working: true, failure: null, unread: [] })
    // Set while requests are out, so it is kept on an object the compiler does not narrow.
    const outcome: { failure: ChapterState['failure'] } = { failure: null }
    /** The pieces each page was sent in. */
    const open = new Map<number, Piece[]>()
    const finish = (page: number, lines: TranslatedLine[], turn: Turn = 0): void => {
      const sorted = linesAsKept(lines.sort((one, two) => one.box[1] - two.box[1]), turn)
      if (only && !sorted.length && doc.pages[page]?.length) {
        outcome.failure = { reason: 'failed', message: 'No words were found on this page this time. The old translation stays.' }
        return
      }
      // One that is shown already is mostly the same when the answer is whole, and is not lettered again.
      if (JSON.stringify(doc.pages[page]) !== JSON.stringify(sorted)) doc.pages = { ...doc.pages, [page]: sorted }
    }
    const take = (piece: Piece, lines: TranslatedLine[]): void => {
      piece.lines = lines.map((line) => onPage(line, piece.slice, piece.height))
      const pieces = open.get(piece.page)!
      if (pieces.every((one) => one.lines)) finish(piece.page, pieces.flatMap((one) => one.lines!), piece.turn)
    }
    const send = async (pieces: Piece[]): Promise<void> => {
      if (!pieces.length || this.stopping) return
      const id = ++this.requests, tiles = pieces.map((piece) => piece.tile!)
      for (const piece of pieces) delete piece.tile
      const deaf = window.mangaShelf.onPageArrival(({ request, tile, lines }) => {
        if (request !== id || !pieces[tile]) return
        take(pieces[tile], lines)
        this.update(sourceUrl, { doc: { ...doc } })
      })
      const reply = await window.mangaShelf.translatePages({
        id, translator, sourceUrl, work, title: chapter ? `${work}, ${chapter}` : work,
        tiles, context: contextFor(this.chapter(sourceUrl).doc ?? doc, pieces[0].page)
      }).finally(deaf)
      if (!reply.ok) {
        if (reply.reason !== 'cancelled') outcome.failure ??= reply
        this.stopping = true
        return
      }
      pieces.forEach((piece, index) => take(piece, reply.tiles[index]))
      this.update(sourceUrl, { doc: { ...doc } })
      await window.mangaShelf.saveTranslation({ sourceUrl, pageCount }, doc)
    }
    /** Requests that are out. The first goes alone: its lines set the names for the rest. */
    const out = new Set<Promise<void>>()
    let first = true
    /** Pages that cannot be read, and how many of them came one after the other. */
    const unread: number[] = []
    let inARow = 0
    /** Those the chapter is done without. */
    let leftOut: number[] = []
    /** Its only failure is pages that could not be read: nothing for a reader to be told when it was made ahead. */
    let unreadOnly = false
    let wasStopped = false
    const isQuiet = (): boolean => !!ahead && !ahead.page
    const room = async (): Promise<void> => {
      while (out.size >= (isQuiet() ? 1 : REQUESTS_AT_ONCE)) await Promise.race(isQuiet() ? [...out, ahead!.isOpened] : out)
    }
    const dispatch = async (pieces: Piece[]): Promise<void> => {
      if (first) { first = false; await send(pieces); return }
      await room()
      const request: Promise<void> = send(pieces).finally(() => out.delete(request))
      out.add(request)
    }
    try {
      let batch: Piece[] = []
      let left = only ? [only] : pageOrder(pageCount, current, (page) => !!doc.pages[page]), from = 0
      while (left.length) {
        // Pages of a chapter that is made ahead are read when they can be sent, and not before.
        if (isQuiet() && !batch.length) await room()
        if (this.stopping) break
        if (ahead && ahead.page !== from) {
          from = ahead.page
          left = [...left.filter((page) => page >= from), ...left.filter((page) => page < from)]
        }
        const number = left.shift()!
        const read = (): Promise<Piece[] | null> => Promise.race([piecesOf({ ...reader, isAhead: isQuiet() }, number, PAGE_MAX[translator]), halted])
        // Whoever leaves the reader closes its files, also under this one.
        const pieces = await read() ?? (ahead && !reader.webImages && !this.stopping ? await read() : null)
        if (this.stopping) break
        if (!pieces) {
          unread.push(number)
          if (++inARow >= mostUnread(!!reader.webImages)) break
          continue
        }
        inARow = 0
        if (!pieces.length) { finish(number, []); continue }
        open.set(number, pieces)
        for (const piece of pieces) {
          batch.push(piece)
          if (batch.length < TILES_PER_REQUEST) continue
          await dispatch(batch)
          batch = []
        }
      }
      await dispatch(batch)
      await Promise.all(out)
      if (unread.length && !this.stopping) {
        const gaveUp = inARow >= mostUnread(!!reader.webImages)
        if (!gaveUp && !outcome.failure) unreadOnly = true
        outcome.failure ??= { reason: 'failed', message: gaveUp ? 'Several pages in a row could not be read, so this stopped. What is translated already stays.' : unreadWords(unread) }
        // When it gave up, or could read none at all, the chapter is not done.
        if (!gaveUp && unread.length < pageCount) leftOut = unread.filter((page) => !doc.pages[page])
      }
    } catch (error) {
      outcome.failure ??= { reason: 'failed', message: friendlyMessage(error) }
      this.stopping = true
      await Promise.allSettled(out)
    } finally {
      if (Object.keys(doc.pages).length) await window.mangaShelf.saveTranslation({ sourceUrl, pageCount }, doc).catch(() => {})
      // Some of its pages were finished before a name was corrected.
      const corrected = this.outdated ? await window.mangaShelf.loadTranslation({ sourceUrl, pageCount }, work).catch(() => null) : null
      if (this.outdated) await this.renewMends(reader, work)
      this.outdated = false
      wasStopped = this.stopping
      this.job = this.ahead = null
      this.readFor.set(sourceUrl, work)
      // The settings show no page that nobody has seen yet.
      if (!isQuiet()) {
        this.sampleKept = true
        void keepSample(reader, doc)
      }
      this.update(sourceUrl, { doc: corrected ?? { ...doc }, working: false, failure: isQuiet() || (!!ahead && unreadOnly) ? null : outcome.failure, unread: leftOut })
    }
    return outcome.failure ?? (wasStopped ? 'stopped' : null)
  }

  stop(): void {
    if (this.job) this.end()
  }
  private end(): void {
    this.stopping = true
    this.halt()
    window.mangaShelf.cancelTranslation()
  }

  /** Throw a chapter's translation away. */
  async forget({ sourceUrl, pageCount }: PageReader, work: string): Promise<void> {
    if (this.job === sourceUrl) return
    await window.mangaShelf.forgetTranslation({ sourceUrl, pageCount }, work)
    for (const key of [...this.overlays.keys()]) if (key.startsWith(`${sourceUrl}#`)) this.overlays.delete(key)
    this.drop(sourceUrl)
    this.notify()
  }

  /** The chapter is read from the disk the next time. Its mended lines are, too, and stay known until then. */
  private drop(sourceUrl: string): void {
    this.chapters.delete(sourceUrl)
    this.bases.delete(sourceUrl)
  }

  /** Make the translation of a chapter anew. The old one comes back when no new one could be made: at a limit nobody loses what they had. */
  async again(reader: PageReader, title: ChapterTitle, current: number, translator: TranslatorId): Promise<void> {
    if (this.job) return
    const { sourceUrl, pageCount } = reader
    const old = await this.before(reader, title.work)
    if (old === undefined || this.job) return
    await this.forget(reader, title.work)
    await this.translate(reader, title, current, translator)
    const { failure } = this.chapter(sourceUrl)
    if (!old || this.job === sourceUrl || Object.values(this.bases.get(sourceUrl)?.pages ?? {}).some((lines) => lines.length)) return
    await window.mangaShelf.saveTranslation({ sourceUrl, pageCount }, old)
    this.put(sourceUrl, old, title.work)
    this.update(sourceUrl, { failure })
  }

  clearFailure(sourceUrl: string): void {
    if (this.chapter(sourceUrl).failure) this.update(sourceUrl, { failure: null })
  }

  /** The translation of a chapter came out of a file, or was taken out (null). The one being made now is not touched. */
  put(sourceUrl: string, doc: ChapterTranslation | null, work = ''): void {
    if (this.job === sourceUrl) return
    for (const key of [...this.overlays.keys()]) if (key.startsWith(`${sourceUrl}#`)) this.overlays.delete(key)
    this.readFor.delete(sourceUrl)
    // Taken out, it takes its mended lines along. What came out of a file is shown with those that are kept here.
    if (!doc) this.mends.delete(sourceUrl)
    this.update(sourceUrl, { doc, failure: null, unread: [] })
    if (doc) void this.renewMends({ sourceUrl, pageCount: doc.pageCount }, work)
  }

  /** Leaving the reader: free the pictures. The translations themselves are saved. */
  freeOverlays(): void {
    this.overlays.clear()
  }

  private trim(): void {
    for (const [key, entry] of this.overlays) {
      if (this.overlays.size <= OVERLAYS_KEPT) return
      if (entry.patches && !entry.patches.some((patch) => patch.canvas.isConnected)) this.overlays.delete(key)
    }
  }

  /** `doc` in a change is the translation as it came. */
  private update(sourceUrl: string, change: Partial<ChapterState>): void {
    if (change.doc) this.bases.set(sourceUrl, change.doc)
    else if (change.doc === null) this.bases.delete(sourceUrl)
    this.chapters.set(sourceUrl, { ...this.chapter(sourceUrl), ...change, doc: this.asSeen(sourceUrl, this.withMended(sourceUrl)) })
    this.notify()
  }

  private notify(): void {
    for (const listener of this.listeners) listener()
  }
}

export const translationStore = new TranslationStore()
pageTurns.hear((sourceUrl, pages) => translationStore.turned(sourceUrl, pages))
