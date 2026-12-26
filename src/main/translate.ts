import { createHash } from 'node:crypto'
import { promises as fsp } from 'node:fs'
import { basename, join } from 'node:path'
import {
  CONTEXT_LINES, TILE_MAX, TILE_MAX_BYTES, TILES_PER_REQUEST, TRANSLATORS, TRANSLATOR_NAMES, WRITES_ALONG, cleanLine, defaultTranslator, isTranslator, readTranslation,
  type ChapterTranslation, type KnownName, type PageArrival, type TranslatedLine, type TranslationSample, type TranslateReply, type TranslateRequest, type TranslationKey, type TranslatorId, type TranslatorState, type TranslatorStatus
} from '../shared/translate'
import { readTranslatePrefs, type TranslatePrefs } from '../shared/translate-prefs'
import { copyFlushed, writeFlushed } from './flushed'
import type { Engine, WrittenPage } from './translate-engine'
import type { KnownPlaces } from './translation-places'
import { WorkNames } from './work-names'
import { fileOrEarlier } from './earlier-file'

const RUN_TIMEOUT_MS = 6 * 60_000
const MAX_AT_ONCE = 4
const MAX_SAVED_BYTES = 8 * 1024 * 1024

export interface TranslatorOptions {
  /** Folder of saved translations (in userData). Manga folders are never written to. */
  directory: string
  /** The names book of every work, when it is shared (with novels). */
  names?: WorkNames
  engines: Record<TranslatorId, Engine>
  /** The reader's choice, kept in the settings. Null until there is one. */
  choice: { get(): TranslatorId | null; set(id: TranslatorId): void }
  prefs: { get(): TranslatePrefs; set(prefs: TranslatePrefs): void }
  /** Size and date of a local chapter's file, so a replaced file is not shown with old lines. */
  fileStamp?: (sourceUrl: string) => Promise<string>
  /** The addresses a chapter had before its site moved. */
  earlier?: (sourceUrl: string) => string[]
  /** Knows chapters again whose file lies elsewhere now. */
  places?: KnownPlaces<TranslationKey>
  /** Pass pages on while the rest is still being written (PAGES_ARRIVE_EARLY). */
  early?: boolean
}

/** What the translation of a chapter is called on the disk. `stamp`: see fileStamp; empty for a site. */
export const comicFileName = ({ sourceUrl, pageCount }: TranslationKey, stamp: string): string =>
  `${createHash('sha256').update(JSON.stringify(['ar', sourceUrl, pageCount, stamp])).digest('hex').slice(0, 40)}.json`

/** Translates chapters through the person's own AI program and keeps the results. */
export class Translator {
  private running = new Set<AbortController>()
  private readonly names: WorkNames

  constructor(private readonly options: TranslatorOptions) {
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

  prefs(): TranslatePrefs {
    return this.options.prefs.get()
  }

  setPrefs(change: unknown): TranslatePrefs {
    const next = readTranslatePrefs({ ...this.prefs(), ...(change && typeof change === 'object' ? change : {}) })
    this.options.prefs.set(next)
    return next
  }

  /** What is kept of a chapter. With its work, names that were corrected since are written the way the names book has them now. */
  async load(raw: unknown, work?: unknown): Promise<ChapterTranslation | null> {
    const key = validateKey(raw)
    const kept = await this.find(key)
    const title = kept && cleanLine(work)
    if (!title) return kept
    const spell = await this.names.speller(title)
    return { ...kept!, pages: Object.fromEntries(Object.entries(kept!.pages).map(([page, lines]) => [page, respellLines(lines, spell)])) }
  }

  /** As it was saved: under this key, or under the place its file had before. */
  private async find(key: TranslationKey): Promise<ChapterTranslation | null> {
    const read = (file: string): Promise<ChapterTranslation | null> => fsp.readFile(file, 'utf8').then((text) => readTranslation(JSON.parse(text), key.pageCount)).catch(() => null)
    const own = await read(await this.fileFor(key))
    if (own) return own
    const elsewhere = await this.options.places?.find(key).catch(() => null)
    const found = elsewhere ? await read(join(this.options.directory, elsewhere)) : null
    // Kept under its new place from now on: the next time it is found at once.
    if (found) await this.save(key, found).then(() => fsp.rm(join(this.options.directory, elsewhere!), { force: true })).catch((error) => console.error('A translation could not be kept under its new place', error))
    return found
  }

  async save(rawKey: unknown, value: unknown): Promise<void> {
    const key = validateKey(rawKey)
    const checked = readTranslation(value, key.pageCount)
    if (!checked) throw new Error('This translation cannot be saved.')
    const text = JSON.stringify(checked)
    if (text.length > MAX_SAVED_BYTES) throw new Error('This translation is too large to save.')
    const file = await this.fileFor(key)
    await fsp.mkdir(this.options.directory, { recursive: true })
    await writeFlushed(file, text)
    await this.options.places?.note(key, basename(file)).catch((error) => console.error('Where a translated chapter lies could not be noted', error))
  }

  /** The page the settings show the lettering on: a picture and its lines. */
  async loadSample(): Promise<TranslationSample | null> {
    try {
      const { jpeg, lines } = JSON.parse(await fsp.readFile(this.sampleFile(), 'utf8')) as { jpeg: string; lines: unknown }
      const checked = readTranslation({ version: 1, pageCount: 1, pages: { 1: lines } }, 1)?.pages[1]
      return checked?.length ? { jpeg: new Uint8Array(Buffer.from(jpeg, 'base64')), lines: checked } : null
    } catch {
      return null
    }
  }

  async saveSample(value: unknown): Promise<void> {
    const sample = value as Partial<TranslationSample> | null
    const lines = readTranslation({ version: 1, pageCount: 1, pages: { 1: sample?.lines } }, 1)?.pages[1]
    if (!(sample?.jpeg instanceof Uint8Array) || sample.jpeg.length > TILE_MAX_BYTES || !lines?.length) throw new Error('Not a page.')
    await fsp.mkdir(this.options.directory, { recursive: true })
    await writeFlushed(this.sampleFile(), JSON.stringify({ jpeg: Buffer.from(sample.jpeg).toString('base64'), lines }))
  }

  private sampleFile(): string {
    return join(this.options.directory, 'sample.json')
  }

  /** Forget one chapter's translation, so it can be made again. */
  async forget(raw: unknown, work?: unknown): Promise<void> {
    const key = validateKey(raw)
    await fsp.rm(await this.fileFor(key), { force: true })
    await this.options.places?.note(key, null).catch(() => {})
    if (typeof work === 'string') await this.names.drop(cleanLine(work) ?? '', chapterId(key.sourceUrl)).catch(() => {})
  }

  /** The very same pages have another address now. A translation that is there already stays. */
  async copy(from: TranslationKey, to: TranslationKey): Promise<void> {
    await copyFlushed(await this.fileFor(from), await this.fileFor(to))
  }

  cancel(): void {
    for (const control of this.running) control.abort()
  }

  /** `onArrival` hears of every page as soon as it is translated, where the program allows it. */
  async translate(raw: unknown, onArrival?: (arrival: PageArrival) => void): Promise<TranslateReply> {
    const request = validateRequest(raw)
    if (this.running.size >= MAX_AT_ONCE) return { ok: false, reason: 'failed', message: 'Too much is being translated at once. Try again.' }
    const control = new AbortController()
    this.running.add(control)
    try {
      // Once one has been used it stays the one: signing out never moves a reader to the other account.
      if (!this.options.choice.get()) this.options.choice.set(request.translator)
      // A name may have been corrected since the lines before were translated.
      const context = request.context.map(await this.names.speller(request.work))
      const names = await this.names.forPages(request.work, context)
      const { style, notes } = this.prefs()
      const arrivals = this.options.early && WRITES_ALONG[request.translator] && onArrival ? this.arrivals(request, onArrival) : null
      const reply = await this.options.engines[request.translator].ask({ ...request, context, names, style, notes }, RUN_TIMEOUT_MS, control.signal, arrivals?.take)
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
  private async inOneSpelling({ work, sourceUrl }: TranslateRequest, tiles: TranslatedLine[][], names: KnownName[], text?: string): Promise<TranslatedLine[][]> {
    const wrong = await this.names.add(work, chapterId(sourceUrl), names, { text }).catch(() => [])
    const spell = await this.names.speller(work, wrong)
    return tiles.map((lines) => respellLines(lines, spell))
  }

  private async fileFor(key: TranslationKey): Promise<string> {
    const stamp = await this.options.fileStamp?.(key.sourceUrl).catch(() => '') ?? ''
    return fileOrEarlier([key.sourceUrl, ...this.options.earlier?.(key.sourceUrl) ?? []].map((sourceUrl) => join(this.options.directory, comicFileName({ ...key, sourceUrl }, stamp))))
  }
}

const respellLines = (lines: readonly TranslatedLine[], spell: (text: string) => string): TranslatedLine[] => lines.map((line) => ({ ...line, text: spell(line.text) }))

/** The chapter, as the names book notes it beside the names it brought. */
export const chapterId = (sourceUrl: string): string => createHash('sha256').update(sourceUrl).digest('hex').slice(0, 16)

export function validateKey(value: unknown): TranslationKey {
  const key = value as Partial<TranslationKey> | null
  if (!key || typeof key.sourceUrl !== 'string' || !/^(https?|manga):\/\//i.test(key.sourceUrl) || key.sourceUrl.length > 4000 ||
    !Number.isInteger(key.pageCount) || key.pageCount! < 1 || key.pageCount! > 5000) throw new Error('Not a chapter.')
  return { sourceUrl: key.sourceUrl, pageCount: key.pageCount! }
}

export function validateRequest(value: unknown): TranslateRequest {
  const request = value as Partial<TranslateRequest> | null
  const tiles = request?.tiles
  if (!Array.isArray(tiles) || !tiles.length || tiles.length > TILES_PER_REQUEST) throw new Error('Nothing to translate.')
  for (const tile of tiles) {
    const sized = [tile?.width, tile?.height].every((side) => Number.isInteger(side) && side > 0 && side <= TILE_MAX)
    if (!sized || !(tile.jpeg instanceof Uint8Array) || !tile.jpeg.length || tile.jpeg.length > TILE_MAX_BYTES) throw new Error('A page cannot be sent for translation.')
  }
  if (!isTranslator(request!.translator)) throw new Error('Not a translator.')
  return {
    ...(Number.isSafeInteger(request!.id) ? { id: request!.id } : {}),
    translator: request!.translator,
    sourceUrl: validateKey({ sourceUrl: request!.sourceUrl, pageCount: 1 }).sourceUrl,
    work: cleanLine(request!.work)?.slice(0, 200) ?? '',
    title: cleanLine(request!.title)?.slice(0, 200) ?? '',
    tiles: tiles.map(({ width, height, jpeg }) => ({ width, height, jpeg })),
    context: (Array.isArray(request!.context) ? request!.context : []).flatMap((line) => cleanLine(line) ?? []).slice(-CONTEXT_LINES)
  }
}
