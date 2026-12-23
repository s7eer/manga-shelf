import { createHash, randomUUID } from 'node:crypto'
import { promises as fsp } from 'node:fs'
import { join } from 'node:path'
import {
  CONTEXT_LINES, TILE_MAX, TILE_MAX_BYTES, TILES_PER_REQUEST, cleanLine, readAnswer, readTranslation,
  type ChapterTranslation, type TranslateReply, type TranslateRequest, type TranslationKey, type TranslatorState
} from '../shared/translate'
import type { ClaudeCode, ClaudeRun } from './claude-code'
import { claudeArgs, userMessage } from './translate-prompt'

const RUN_TIMEOUT_MS = 6 * 60_000
const MAX_AT_ONCE = 4
const MAX_SAVED_BYTES = 8 * 1024 * 1024

export interface TranslatorOptions {
  /** Folder of saved translations (in userData). Manga folders are never written to. */
  directory: string
  claude: ClaudeCode
  /** Size and date of a local chapter's file, so a replaced file is not shown with old lines. */
  fileStamp?: (sourceUrl: string) => Promise<string>
}

/** Translates chapters through the person's own Claude Code and keeps the results. */
export class Translator {
  private running = new Set<AbortController>()

  constructor(private readonly options: TranslatorOptions) {}

  async state(): Promise<TranslatorState> {
    const signedIn = await this.options.claude.signedIn()
    return signedIn === null ? 'not-installed' : signedIn ? 'ready' : 'signed-out'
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

  /** Forget one chapter's translation, so it can be made again. */
  async forget(raw: unknown): Promise<void> {
    await fsp.rm(await this.fileFor(validateKey(raw)), { force: true })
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
      if (!this.options.claude.installed()) return { ok: false, reason: 'not-installed', message: 'Claude Code is not installed on this computer.' }
      return readRun(await this.options.claude.run(claudeArgs(), userMessage(request), RUN_TIMEOUT_MS, control.signal), request)
    } catch (error) {
      return { ok: false, reason: 'failed', message: `Claude Code could not be started. ${error instanceof Error ? error.message : ''}`.trim() }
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

/** What a finished run of the program says: the answer, or why there is none. */
export function readRun(run: ClaudeRun, request: Pick<TranslateRequest, 'tiles'>): TranslateReply {
  if (run.cancelled) return { ok: false, reason: 'cancelled', message: 'Translation stopped.' }
  const events = run.stdout.split('\n').flatMap((line) => {
    try { return [JSON.parse(line) as Record<string, unknown>] } catch { return [] }
  })
  const result = events.find((event) => event.type === 'result')
  if (result && result.is_error !== true) {
    let answer = result.structured_output
    if (!answer && typeof result.result === 'string') try { answer = JSON.parse(result.result) } catch { /* not an answer */ }
    const tiles = readAnswer(answer, request.tiles)
    if (tiles) return { ok: true, tiles }
  }
  const said = `${typeof result?.result === 'string' ? result.result : ''} ${run.stderr}`
  const limited = events.some((event) => event.type === 'rate_limit_event' && (event.rate_limit_info as { status?: unknown } | undefined)?.status === 'rejected')
  if (/log ?in|logged out|sign in|authenticat|401/i.test(said)) return { ok: false, reason: 'signed-out', message: 'Claude Code is not signed in.' }
  if (limited || /limit reached|usage limit|rate limit|429/i.test(said)) return { ok: false, reason: 'limit', message: 'Your Claude usage limit is reached for now. The pages already translated are kept.' }
  if (/timed out/.test(run.stderr)) return { ok: false, reason: 'failed', message: 'Claude took too long to answer. Try again.' }
  return { ok: false, reason: 'failed', message: 'Claude did not return a translation. Try again.' }
}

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
  return {
    title: cleanLine(request!.title)?.slice(0, 200) ?? '',
    tiles: tiles.map(({ width, height, jpeg }) => ({ width, height, jpeg })),
    context: (Array.isArray(request!.context) ? request!.context : []).flatMap((line) => cleanLine(line) ?? []).slice(-CONTEXT_LINES)
  }
}
