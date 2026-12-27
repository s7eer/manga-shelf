import { createHash } from 'node:crypto'
import { promises as fsp } from 'node:fs'
import { basename, join } from 'node:path'
import { isLanguageId, readLanguage, type LanguageId } from '../shared/languages/index'
import {
  CONTEXT_LINES, TILE_MAX, TILE_MAX_BYTES, TILES_PER_REQUEST, TRANSLATORS, TRANSLATOR_NAMES, WRITES_ALONG, cleanLine, defaultTranslator, isTranslator, readTranslation,
  type ChapterTranslation, type KnownName, type PageArrival, type TranslatedLine, type TranslationSample, type TranslateReply, type TranslateRequest, type TranslateTile, type TranslationKey, type TranslatorId, type TranslatorState, type TranslatorStatus
} from '../shared/translate'
import { LINES_BESIDE, TRIES_KEPT, readMends, withMends, type Mend, type MendRequest, type MendsOfChapter } from '../shared/mends'
import { readTranslatePrefs, type TranslatePrefs } from '../shared/translate-prefs'
import { copyFlushed, readIfPresent, writeFlushed } from './flushed'
import type { Engine, WrittenPage } from './translate-engine'
import type { KnownPlaces } from './translation-places'
import { WorkNames } from './work-names'
import { fileOrEarlier } from './earlier-file'
import { MendStore } from './mend-store'

const RUN_TIMEOUT_MS = 6 * 60_000
/** One bubble is a small question. */
const MEND_TIMEOUT_MS = 2 * 60_000
const MAX_AT_ONCE = 4
const MOST_ON_A_PAGE = 400
const MAX_SAVED_BYTES = 8 * 1024 * 1024

export interface TranslatorOptions {
  /** Folder of saved translations (in userData). Manga folders are never written to. */
  directory: string
  /** The names book of every work, when it is shared (with novels). */
  names?: WorkNames
  engines: Record<TranslatorId, Engine>
  /** The reader's choice, kept in the settings. Null until there is one. */
  choice: { get(): TranslatorId | null; set(id: TranslatorId): void }
  /** The choices of one language, or of the language the reader has chosen now. */
  prefs: { get(language?: LanguageId): TranslatePrefs; set(prefs: TranslatePrefs): void }
  /** Size and date of a local chapter's file, so a replaced file is not shown with old lines. */
  fileStamp?: (sourceUrl: string) => Promise<string>
  /** The addresses a chapter had before its site moved. */
  earlier?: (sourceUrl: string) => string[]
  /** Knows chapters again whose file lies elsewhere now. */
  places?: KnownPlaces<TranslationKey>
  /** Ask with these rules, which are being tried (see translate-prompt.ts). */
  rules?: string
  /** Pass pages on while the rest is still being written (PAGES_ARRIVE_EARLY). */
  early?: boolean
}

/** What the translation of a chapter is called on the disk. `stamp`: see fileStamp; empty for a site. */
export const comicFileName = ({ language, sourceUrl, pageCount }: TranslationKey, stamp: string): string =>
  `${createHash('sha256').update(JSON.stringify([language, sourceUrl, pageCount, stamp])).digest('hex').slice(0, 40)}.json`

/** Translates chapters through the person's own AI program and keeps the results. */
export class Translator {
  private running = new Set<AbortController>()
  private mending: AbortController | null = null
  private readonly names: WorkNames
  private readonly mended: MendStore

  constructor(private readonly options: TranslatorOptions) {
    this.mended = new MendStore(join(options.directory, 'mends'))
    this.names = options.names ?? new WorkNames(join(options.directory, 'names'))
  }

  async status(): Promise<TranslatorStatus> {
    const entries = await Promise.all(TRANSLATORS.map(async (id): Promise<[TranslatorId, TranslatorState]> =>
      [id, await this.options.engines[id].state().catch((): TranslatorState => 'not-installed')]))
    const states = Object.fromEntries(entries) as Record<TranslatorId, TranslatorState>
    return { chosen: this.options.choice.get() ?? defaultTranslator(states), states }
  }

  choose(raw: unknown): void {
    if (!isTranslator(raw)) throw new Error('Not a translator.')
    this.options.choice.set(raw)
  }

  prefs(language?: LanguageId): TranslatePrefs {
    return this.options.prefs.get(language)
  }

  setPrefs(change: unknown): TranslatePrefs {
    const current = this.prefs()
    const raw = change && typeof change === 'object' ? change as Record<string, unknown> : {}
    const language = raw.language === undefined ? current.language : (isLanguageId(raw.language) ? raw.language : 'ar')
    const base = language === current.language ? current : this.options.prefs.get(language)
    const next = readTranslatePrefs({ ...base, ...raw, language })
    this.options.prefs.set(next)
    return next
  }

  /** What is kept of a chapter. With its work, names that were corrected since are written the way the names book has them now. */
  async load(raw: unknown, work?: unknown): Promise<ChapterTranslation | null> {
    const key = validateKey(raw)
    const kept = await this.find(key)
    const title = kept && cleanLine(work)
    if (!title) return kept
    const spell = await this.names.speller(title, undefined, key.language)
    return { ...kept!, pages: Object.fromEntries(Object.entries(kept!.pages).map(([page, lines]) => [page, respellLines(lines, spell)])) }
  }

  /** The same with the lines that were mended, as the reader shows it. */
  async loadMended(raw: unknown, work?: unknown): Promise<ChapterTranslation | null> {
    const chapter = await this.load(raw, work)
    return chapter && withMends(chapter, (await this.mends(raw, work)).shown)
  }

  /** The mended lines of a chapter. They stay as they were written; a name that was corrected since is only shown as it is now. */
  async mends(raw: unknown, work?: unknown): Promise<MendsOfChapter> {
    const key = validateKey(raw)
    return this.withNames(this.mended.read(await this.filesOf(key), key.pageCount, key.language), work, key.language)
  }

  async saveMends(raw: unknown, value: unknown, work?: unknown): Promise<MendsOfChapter> {
    const key = validateKey(raw), mends = readMends(value, key.pageCount, key.language)
    await this.mended.write(await this.filesOf(key), key.pageCount, mends)
    return this.withNames(mends, work, key.language)
  }

  async forgetMends(raw: unknown): Promise<void> {
    await this.mended.forget(await this.filesOf(validateKey(raw)))
  }

  private async withNames(kept: Mend[], work: unknown, language: LanguageId): Promise<MendsOfChapter> {
    const title = kept.length ? cleanLine(work) : null
    if (!title) return { kept, shown: kept }
    const spell = await this.names.speller(title, undefined, language)
    return { kept, shown: kept.map((mend) => ({ ...mend, lines: mend.lines.map((line) => ({ ...line, text: spell(line.text) })) })) }
  }

  /** As it was saved: under this key, or under the place its file had before. */
  private async find(key: TranslationKey): Promise<ChapterTranslation | null> {
    const read = (file: string): Promise<ChapterTranslation | null> => readIfPresent(file).then((text) => {
      if (text === null) return null
      try { return readTranslation(JSON.parse(text), key.pageCount, key.language) } catch { return null }
    })
    const own = await read(await this.fileFor(key))
    if (own) return own
    const elsewhere = await this.options.places?.find(key)
    const found = elsewhere ? await read(join(this.options.directory, elsewhere)) : null
    if (found && elsewhere) await this.settle(key, found, elsewhere).catch((error) => console.error('A translation could not be kept under its new place', error))
    return found
  }

  /** Kept under its new place from now on: the next time it is found at once. Its mended lines go first, nobody looks for them under the old name afterwards. */
  private async settle(key: TranslationKey, found: ChapterTranslation, elsewhere: string): Promise<void> {
    const name = basename(await this.fileFor(key))
    if (name !== elsewhere) await this.mended.move(elsewhere, name)
    const written = await this.keep(key, found, true)
    if (written !== elsewhere) await fsp.rm(join(this.options.directory, elsewhere), { force: true })
  }

  async save(rawKey: unknown, value: unknown): Promise<void> {
    const key = validateKey(rawKey)
    const checked = readTranslation(value, key.pageCount, key.language)
    if (!checked) throw new Error('This translation cannot be saved.')
    await this.keep(key, checked)
  }

  private async keep(key: TranslationKey, checked: ChapterTranslation, mustNote = false): Promise<string> {
    const text = JSON.stringify(checked)
    if (text.length > MAX_SAVED_BYTES) throw new Error('This translation is too large to save.')
    const file = await this.fileFor(key)
    await fsp.mkdir(this.options.directory, { recursive: true })
    await writeFlushed(file, text)
    if (mustNote) await this.options.places?.note(key, basename(file))
    else await this.options.places?.note(key, basename(file)).catch((error) => console.error('Where a translated chapter lies could not be noted', error))
    return basename(file)
  }

  /** The page the settings show the lettering on: a picture and its lines. */
  async loadSample(language: LanguageId): Promise<TranslationSample | null> {
    try {
      const { jpeg, lines } = JSON.parse(await fsp.readFile(this.sampleFile(readLanguage(language)), 'utf8')) as { jpeg: string; lines: unknown }
      const checked = readTranslation({ version: 1, pageCount: 1, pages: { 1: lines } }, 1, language)?.pages[1]
      return checked?.length ? { jpeg: new Uint8Array(Buffer.from(jpeg, 'base64')), lines: checked } : null
    } catch {
      return null
    }
  }

  async saveSample(value: unknown, language: LanguageId): Promise<void> {
    const row = readLanguage(language)
    const sample = value as Partial<TranslationSample> | null
    const lines = readTranslation({ version: 1, pageCount: 1, pages: { 1: sample?.lines } }, 1, row)?.pages[1]
    if (!(sample?.jpeg instanceof Uint8Array) || sample.jpeg.length > TILE_MAX_BYTES || !lines?.length) throw new Error('Not a page.')
    await fsp.mkdir(this.options.directory, { recursive: true })
    await writeFlushed(this.sampleFile(row), JSON.stringify({ jpeg: Buffer.from(sample.jpeg).toString('base64'), lines }))
  }

  private sampleFile(language: LanguageId): string {
    return join(this.options.directory, language === 'ar' ? 'sample.json' : `sample.${language}.json`)
  }

  /** Forget one chapter's translation, so it can be made again. What was mended by the person stays, for the next one. */
  async forget(raw: unknown, work?: unknown): Promise<void> {
    const key = validateKey(raw)
    await fsp.rm(await this.fileFor(key), { force: true })
    await this.options.places?.note(key, null).catch(() => {})
    if (typeof work === 'string') await this.names.drop(cleanLine(work) ?? '', chapterId(key.sourceUrl), key.language).catch(() => {})
  }

  /** The very same pages have another address now. A translation that is there already stays. */
  async copy(from: TranslationKey, to: TranslationKey): Promise<void> {
    await copyFlushed(await this.fileFor(from), await this.fileFor(to))
    await this.mended.copy(await this.filesOf(from), (await this.filesOf(to))[0])
  }

  cancel(): void {
    for (const control of this.running) control.abort()
  }

  /** `onArrival` hears of every page as soon as it is translated, where the program allows it. */
  async translate(raw: unknown, onArrival?: (arrival: PageArrival) => void): Promise<TranslateReply> {
    const request = validateRequest(raw)
    if (this.running.size >= MAX_AT_ONCE) return { ok: false, reason: 'failed', message: 'Too many translations are running at once. Try again in a moment.' }
    const control = new AbortController()
    this.running.add(control)
    try {
      // Once one has been used it stays the one: signing out never moves a reader to the other account.
      if (!this.options.choice.get()) this.options.choice.set(request.translator)
      // A name may have been corrected since the lines before were translated.
      const context = request.context.map(await this.names.speller(request.work, undefined, request.language))
      const names = await this.names.forPages(request.work, context, undefined, request.language)
      const { style, notes } = this.prefs(request.language)
      const arrivals = this.options.early && WRITES_ALONG[request.translator] && onArrival ? this.arrivals(request, onArrival) : null
      const reply = await this.options.engines[request.translator].ask({ ...request, context, names, style, notes, rules: this.options.rules }, RUN_TIMEOUT_MS, control.signal, arrivals?.take)
      await arrivals?.done()
      if (!reply.ok) return reply
      const text = reply.tiles.flat().map((line) => line.text).join('\n')
      return { ...reply, tiles: await this.inOneSpelling(request, reply.tiles, reply.names, text) }
    } catch (error) {
      return { ok: false, reason: 'failed', message: `${TRANSLATOR_NAMES[request.translator]} could not be started. ${error instanceof Error ? error.message : ''}`.trim() }
    } finally {
      this.running.delete(control)
    }
  }

  /** One bubble anew. The translator is the one that is chosen. It goes on beside a chapter that is being translated, and Stop there does not end it. */
  async mend(raw: unknown): Promise<TranslateReply> {
    const { piece, before, box, lines, bad, after, tried, ...request } = validateMend(raw)
    if (this.mending) return { ok: false, reason: 'failed', message: 'Another bubble is still being fixed. Wait until it is done.' }
    const translator = this.options.choice.get() ?? (await this.status()).chosen
    const control = this.mending = new AbortController()
    try {
      const spell = await this.names.speller(request.work, undefined, request.language), [context, now, next] = [before, lines, after].map((list) => list.map(spell))
      const names = await this.names.forPages(request.work, [...context, ...now, ...next], undefined, request.language)
      const { style, notes } = this.prefs(request.language)
      const reply = await this.options.engines[translator].ask({ title: request.title, language: request.language, tiles: [piece], context, names, style, notes, mend: { box, lines: now, bad, after: next, tried } }, MEND_TIMEOUT_MS, control.signal)
      return reply.ok ? { ...reply, tiles: await this.inOneSpelling(request, reply.tiles, reply.names) } : reply
    } catch (error) {
      return { ok: false, reason: 'failed', message: `${TRANSLATOR_NAMES[translator]} could not be started. ${error instanceof Error ? error.message : ''}`.trim() }
    } finally {
      this.mending = null
    }
  }

  /** Passes pages on one after the other, each with its names put right. A name that came with an earlier page counts for the later ones. */
  private arrivals(request: TranslateRequest, onArrival: (arrival: PageArrival) => void): { take(page: WrittenPage): void; done(): Promise<void> } {
    const met: KnownName[] = []
    let last: Promise<void> = Promise.resolve()
    return {
      take: ({ tile, lines, names }) => {
        met.push(...names)
        const known = [...met]
        last = last.then(async () => {
          const [right] = await this.inOneSpelling(request, [lines], known)
          onArrival({ request: request.id ?? 0, tile, lines: right })
        }).catch((error) => console.error('A translated page could not be shown early', error))
      },
      done: () => last
    }
  }

  /**
   * An answer with its names as the names book has them. It writes one its own way when nobody told it that name: a long work
   * has more of them than go along, and several requests of a chapter can meet somebody new at the same time. `text`: all of
   * it, once it is whole, to know who is in it.
   */
  private async inOneSpelling({ work, sourceUrl, language }: Pick<TranslateRequest, 'work' | 'sourceUrl' | 'language'>, tiles: TranslatedLine[][], names: KnownName[], text?: string): Promise<TranslatedLine[][]> {
    const wrong = await this.names.add(work, chapterId(sourceUrl), names, { text, language }).catch(() => [])
    const spell = await this.names.speller(work, wrong, language)
    return tiles.map((lines) => respellLines(lines, spell))
  }

  private async fileFor(key: TranslationKey): Promise<string> {
    return fileOrEarlier((await this.filesOf(key)).map((name) => join(this.options.directory, name)))
  }

  /** What the file of a chapter may be called: as it is now, and as it was before its site moved. */
  private async filesOf(key: TranslationKey): Promise<string[]> {
    const stamp = await this.options.fileStamp?.(key.sourceUrl).catch(() => '') ?? ''
    return [key.sourceUrl, ...this.options.earlier?.(key.sourceUrl) ?? []].map((sourceUrl) => comicFileName({ ...key, sourceUrl }, stamp))
  }
}

const respellLines = (lines: readonly TranslatedLine[], spell: (text: string) => string): TranslatedLine[] => lines.map((line) => ({ ...line, text: spell(line.text) }))

/** The chapter, as the names book notes it beside the names it brought. */
export const chapterId = (sourceUrl: string): string => createHash('sha256').update(sourceUrl).digest('hex').slice(0, 16)

export function validateKey(value: unknown): TranslationKey {
  const key = value as Partial<TranslationKey> | null
  if (!key || typeof key.sourceUrl !== 'string' || !/^(https?|manga):\/\//i.test(key.sourceUrl) || key.sourceUrl.length > 4000 ||
    !Number.isInteger(key.pageCount) || key.pageCount! < 1 || key.pageCount! > 5000) throw new Error('Not a chapter.')
  return { language: readLanguage(key.language), sourceUrl: key.sourceUrl, pageCount: key.pageCount! }
}

function validateTile(tile: TranslateTile): void {
  const sized = [tile?.width, tile?.height].every((side) => Number.isInteger(side) && side > 0 && side <= TILE_MAX)
  if (!sized || !(tile.jpeg instanceof Uint8Array) || !tile.jpeg.length || tile.jpeg.length > TILE_MAX_BYTES) throw new Error('A page cannot be sent for translation.')
}
/** What the work and the chapter of a request are called. */
const titled = ({ work, title }: { work?: unknown; title?: unknown }): { work: string; title: string } => ({ work: cleanLine(work)?.slice(0, 200) ?? '', title: cleanLine(title)?.slice(0, 200) ?? '' })
const linesIn = (raw: unknown): string[] => (Array.isArray(raw) ? raw : []).flatMap((line) => cleanLine(line) ?? [])

export function validateRequest(value: unknown): TranslateRequest {
  const request = value as Partial<TranslateRequest> | null
  const tiles = request?.tiles
  if (!Array.isArray(tiles) || !tiles.length || tiles.length > TILES_PER_REQUEST) throw new Error('Nothing to translate.')
  tiles.forEach(validateTile)
  if (!isTranslator(request!.translator)) throw new Error('Not a translator.')
  return {
    ...(Number.isSafeInteger(request!.id) ? { id: request!.id } : {}),
    translator: request!.translator,
    language: readLanguage(request!.language),
    sourceUrl: validateKey({ sourceUrl: request!.sourceUrl, pageCount: 1, language: request!.language }).sourceUrl,
    ...titled(request!),
    tiles: tiles.map(({ width, height, jpeg }) => ({ width, height, jpeg })),
    context: linesIn(request!.context).slice(-CONTEXT_LINES)
  }
}

export function validateMend(value: unknown): MendRequest {
  const request = (value ?? {}) as Partial<MendRequest>, { piece, box, bad } = request
  if (!piece) throw new Error('Nothing to translate.')
  validateTile(piece)
  if (!Array.isArray(box) || box.length !== 4 || !box.every((part) => typeof part === 'number' && part >= 0 && part <= 1)) throw new Error('This is not a part of the page.')
  // Not cleaned like the others: a line that went would move the bad one.
  const lines = (Array.isArray(request.lines) ? request.lines : []).slice(0, MOST_ON_A_PAGE).map((line) => cleanLine(line) ?? '')
  if (!Number.isInteger(bad) || !lines[bad!]) throw new Error('There is no such line.')
  const language = readLanguage(request.language)
  return {
    language, sourceUrl: validateKey({ sourceUrl: request.sourceUrl, pageCount: 1, language }).sourceUrl, ...titled(request),
    piece: { width: piece.width, height: piece.height, jpeg: piece.jpeg }, box: [...box], lines, bad: bad!,
    before: linesIn(request.before).slice(-LINES_BESIDE), after: linesIn(request.after).slice(0, LINES_BESIDE), tried: linesIn(request.tried).slice(-TRIES_KEPT)
  }
}
