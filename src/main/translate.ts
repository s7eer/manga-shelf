import { createHash, randomUUID } from 'node:crypto'
import { promises as fsp } from 'node:fs'
import { join } from 'node:path'
import {
  CONTEXT_LINES, NAMES_SENT, TILE_MAX, TILE_MAX_BYTES, TILES_PER_REQUEST, TRANSLATORS, TRANSLATOR_NAMES, cleanLine, defaultTranslator, isTranslator, readTranslation,
  type ChapterTranslation, type TranslationSample, type TranslateReply, type TranslateRequest, type TranslationKey, type TranslatorId, type TranslatorState, type TranslatorStatus
} from '../shared/translate'
import { readTranslatePrefs, type TranslatePrefs } from '../shared/translate-prefs'
import type { Engine } from './translate-engine'
import { WorkNames } from './work-names'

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
}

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

  async load(raw: unknown): Promise<ChapterTranslation | null> {
    const key = validateKey(raw)
    try {
      return readTranslation(JSON.parse(await fsp.readFile(await this.fileFor(key), 'utf8')), key.pageCount)
    } catch {
      return null
    }
  }

  async save(rawKey: unknown, value: unknown): Promise<void> {
    const key = validateKey(rawKey)
    const checked = readTranslation(value, key.pageCount)
    if (!checked) throw new Error('This translation cannot be saved.')
    const text = JSON.stringify(checked)
    if (text.length > MAX_SAVED_BYTES) throw new Error('This translation is too large to save.')
    const file = await this.fileFor(key)
    await fsp.mkdir(this.options.directory, { recursive: true })
    const temporary = `${file}.${randomUUID()}.tmp`
    await fsp.writeFile(temporary, text, 'utf8')
    await fsp.rename(temporary, file)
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
    await fsp.writeFile(this.sampleFile(), JSON.stringify({ jpeg: Buffer.from(sample.jpeg).toString('base64'), lines }), 'utf8')
  }

  private sampleFile(): string {
    return join(this.options.directory, 'sample.json')
  }

  /** Forget one chapter's translation, so it can be made again. */
  async forget(raw: unknown, work?: unknown): Promise<void> {
    const key = validateKey(raw)
    await fsp.rm(await this.fileFor(key), { force: true })
    if (typeof work === 'string') await this.names.drop(cleanLine(work) ?? '', chapterId(key.sourceUrl)).catch(() => {})
  }

  cancel(): void {
    for (const control of this.running) control.abort()
  }

  async translate(raw: unknown): Promise<TranslateReply> {
    const request = validateRequest(raw)
    if (this.running.size >= MAX_AT_ONCE) return { ok: false, reason: 'failed', message: 'Too much is being translated at once. Try again.' }
    const control = new AbortController()
    this.running.add(control)
    try {
      // Once one has been used it stays the one: signing out never moves a reader to the other account.
      if (!this.options.choice.get()) this.options.choice.set(request.translator)
      const names = await this.names.of(request.work, NAMES_SENT)
      const { style, notes } = this.prefs()
      const reply = await this.options.engines[request.translator].ask({ ...request, names, style, notes }, RUN_TIMEOUT_MS, control.signal)
      if (reply.ok) await this.names.add(request.work, chapterId(request.sourceUrl), reply.names).catch(() => {})
      return reply
    } catch (error) {
      return { ok: false, reason: 'failed', message: `${TRANSLATOR_NAMES[request.translator]} could not be started. ${error instanceof Error ? error.message : ''}`.trim() }
    } finally {
      this.running.delete(control)
    }
  }

  private async fileFor(key: TranslationKey): Promise<string> {
    const stamp = await this.options.fileStamp?.(key.sourceUrl).catch(() => '') ?? ''
    const hash = createHash('sha256').update(JSON.stringify(['ar', key.sourceUrl, key.pageCount, stamp])).digest('hex').slice(0, 40)
    return join(this.options.directory, `${hash}.json`)
  }
}

const chapterId = (sourceUrl: string): string => createHash('sha256').update(sourceUrl).digest('hex').slice(0, 16)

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
    translator: request!.translator,
    sourceUrl: validateKey({ sourceUrl: request!.sourceUrl, pageCount: 1 }).sourceUrl,
    work: cleanLine(request!.work)?.slice(0, 200) ?? '',
    title: cleanLine(request!.title)?.slice(0, 200) ?? '',
    tiles: tiles.map(({ width, height, jpeg }) => ({ width, height, jpeg })),
    context: (Array.isArray(request!.context) ? request!.context : []).flatMap((line) => cleanLine(line) ?? []).slice(-CONTEXT_LINES)
  }
}
