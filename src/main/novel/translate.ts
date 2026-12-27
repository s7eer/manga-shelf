import { createHash, randomUUID } from 'node:crypto'
import { promises as fsp } from 'node:fs'
import { join } from 'node:path'
import { LANGUAGE_IDS, languageOf, readLanguage, type LanguageId } from '../../shared/languages/index'
import {
  NOVEL_LIMITS, NOVEL_PART, cleanParagraph, readNovelTranslation,
  type NovelArrival, type NovelTranslateReply, type NovelTranslateRequest, type NovelTranslation
} from '../../shared/novel'
import { TRANSLATOR_NAMES, cleanLine, isTranslator, readNames, type KnownName, type TranslatorId } from '../../shared/translate'
import { copyFlushed, readIfPresent, writeFlushed } from '../flushed'
import type { TextEngine } from '../translate-engine'
import type { KnownPlaces } from '../translation-places'
import { namesIn } from '../names-to-send'
import { readTeller, type Teller, type WorkNames } from '../work-names'
import { fileOrEarlier } from '../earlier-file'
import { cleanNovel } from './clean'
import { inOneSpelling } from './one-spelling'
import { novelText, type NovelQuestion } from './prompt'
import { NovelStream } from './stream'

const RUN_TIMEOUT_MS = 6 * 60_000
/** One chapter is translated at a time, part after part; a second window of the reader may ask as well. */
const MAX_AT_ONCE = 2
const MAX_SAVED_BYTES = 8 * 1024 * 1024
const TITLE_MAX = 200

export interface NovelTranslatorOptions {
  /** Folder of kept translations (in userData). Book files are never written to. */
  directory: string
  engines: Record<TranslatorId, TextEngine>
  /** The names book, the same one as for manga: a novel and its manga share their names. */
  names: WorkNames
  /** What a chapter was called before its site moved. */
  earlier?: (chapter: string) => string[]
  /** The person's choice, kept in the settings. Null until there is one. */
  choice: { get(): TranslatorId | null; set(id: TranslatorId): void }
  /** The person's own instructions for translations, in one language. */
  notes(language: LanguageId): string
  /** Knows the chapters of a book again that lies elsewhere now. */
  places?: KnownPlaces<{ chapter: string; language: LanguageId }>
}

/** An answer that is one, or what is wrong with it (said to the model when it is asked again). */
export type NovelAnswer = { paragraphs: string[]; names: KnownName[]; teller: Teller | null } | { wrong: string }
type Refused = Extract<NovelTranslateReply, { ok: false }>

/** Translates the parts of a novel's chapter through the person's own AI program, and keeps the results. */
export class NovelTranslator {
  private running = new Set<AbortController>()

  constructor(private readonly options: NovelTranslatorOptions) {}

  /** Translates one part. `onArrival` hears of its paragraphs while the rest is still being written, where the program allows it. */
  async translate(raw: unknown, onArrival?: (arrival: NovelArrival) => void): Promise<NovelTranslateReply> {
    const request = readNovelRequest(raw)
    const { names, choice, engines } = this.options
    if (this.running.size >= MAX_AT_ONCE) return { ok: false, reason: 'busy', message: 'Another chapter is still being translated. Try again when it is done.' }
    const program = TRANSLATOR_NAMES[request.translator]
    const control = new AbortController()
    this.running.add(control)
    try {
      // Once one has been used it stays the one: signing out never moves a reader to the other account.
      if (!choice.get()) choice.set(request.translator)
      const { title, paragraphs, before, after = '', language } = request
      const known = namesIn([title, ...paragraphs].join('\n'), await names.of(request.work, language))
      // A name may have been corrected since the paragraphs before were translated.
      const question: NovelQuestion = {
        title, language, paragraphs, before: before.map(await names.speller(request.work, undefined, language)), after, names: known,
        teller: await names.teller(request.work, language), notes: this.options.notes(language)
      }
      let stream = new NovelStream(paragraphs, language)
      const listen = onArrival && ((piece: string | null): void => {
        if (piece === null) { stream = new NovelStream(paragraphs, language); return }
        const found = stream.read(piece)
        if (found.length) onArrival({ chapter: request.chapter, language, paragraphs: found })
      })
      const ask = async (again?: string): Promise<NovelAnswer | Refused> => {
        const answer = await engines[request.translator]
          .askText(novelText({ ...question, again }), (value) => readNovelAnswer(value, paragraphs, language), RUN_TIMEOUT_MS, control.signal, listen)
        if ('wrong' in answer) onArrival?.({ chapter: request.chapter, language, paragraphs: null })
        return answer
      }
      let answer = await ask()
      if ('wrong' in answer) answer = await ask(answer.wrong)
      if ('wrong' in answer) return { ok: false, reason: 'failed', message: `${program} left out part of the text, twice. What is already translated is kept. Try again.` }
      if ('ok' in answer) return answer
      const wrong = await names.add(request.work, mark(request.chapter, language), answer.names, { teller: answer.teller, text: answer.paragraphs.join('\n'), language }).catch(() => [])
      return { ok: true, ...inOneSpelling({ paragraphs: answer.paragraphs, originals: paragraphs, told: known, said: answer.names, wrong }, await names.withWays(request.work, language), language) }
    } catch (error) {
      return { ok: false, reason: 'failed', message: `${program} could not be started. ${error instanceof Error ? error.message : ''}`.trim() }
    } finally {
      this.running.delete(control)
    }
  }

  cancel(): void {
    for (const control of this.running) control.abort()
  }

  /** Throws a chapter's translation away, and the names it brought. */
  async forget(chapter: string, work: string, language: LanguageId = 'ar'): Promise<void> {
    await fsp.rm(join(this.options.directory, mark(chapter, language) + '.json'), { force: true })
    await this.options.places?.note({ chapter, language }, null).catch(() => {})
    await this.options.names.drop(work, mark(chapter, language), language)
  }

  async load(chapter: string, language: LanguageId = 'ar'): Promise<NovelTranslation | null> {
    const read = (file: string): Promise<NovelTranslation | null> => readIfPresent(file).then((text) => {
      if (text === null) return null
      try { return readNovelTranslation(JSON.parse(text), language) } catch { return null }
    })
    const own = await read(this.fileFor(chapter, language))
    if (own) return own
    const elsewhere = await this.options.places?.find({ chapter, language })
    const found = elsewhere ? await read(join(this.options.directory, elsewhere)) : null
    // Kept under its new place as well: the next time it is found at once. The old file stays, for another novel can have files
    // of the same names, and only the paragraphs say which of the two it belongs to.
    if (found) await this.save(chapter, found, language).catch((error) => console.error('A translation could not be kept under its new place', error))
    return found
  }

  async save(chapter: string, value: unknown, language: LanguageId = 'ar'): Promise<void> {
    const checked = readNovelTranslation(value, language)
    if (!checked) throw new Error('This translation cannot be saved.')
    const text = JSON.stringify(checked)
    if (text.length > MAX_SAVED_BYTES) throw new Error('This translation is too large to save.')
    await fsp.mkdir(this.options.directory, { recursive: true })
    await writeFlushed(this.fileFor(chapter, language), text)
    await this.options.places?.note({ chapter, language }, novelFileName(chapter, language)).catch((error) => console.error('Where a translated chapter lies could not be noted', error))
  }

  /** The chapter is read under another name (novelRefKey) now. Its words go by the text, so they only count where they are the same. */
  async copy(from: string, to: string): Promise<void> {
    for (const language of LANGUAGE_IDS) await copyFlushed(this.fileFor(from, language), this.fileFor(to, language))
  }

  /**
   * Chapters that lie in other files from now on take their translations along. What is kept for the new place already
   * stays, unless that goes somewhere else itself: two volumes can have changed their names with each other.
   */
  async carry(moved: readonly (readonly [from: string, to: string, copy: boolean])[]): Promise<void> {
    for (const language of LANGUAGE_IDS) await this.carryIn(moved, language)
  }

  private async carryIn(moved: readonly (readonly [from: string, to: string, copy: boolean])[], language: LanguageId): Promise<void> {
    const there = new Set(await fsp.readdir(this.options.directory).catch(() => []))
    const steps = moved.map(([from, to, copy]) => ({ old: `${mark(from, language)}.json`, now: `${mark(to, language)}.json`, copy })).filter(({ old, now }) => old !== now && there.has(old))
    const leaving = new Set(steps.flatMap(({ old, copy }) => (copy ? [] : [old])))
    const open = steps.filter(({ now }) => !there.has(now) || leaving.has(now))
    const at = (name: string): string => join(this.options.directory, name)
    // Those that lie in the way of another one are put aside first.
    const aside = new Map(open.flatMap(({ now }) => (there.has(now) ? [[now, `${now}.${randomUUID()}.tmp`] as const] : [])))
    for (const [name, other] of aside) await fsp.rename(at(name), at(other))
    for (const { old, now, copy } of open) {
      const from = at(aside.get(old) ?? old)
      await (copy ? fsp.copyFile(from, at(now)) : fsp.rename(from, at(now))).catch((error) => console.error('A translation could not be taken along', error))
    }
  }

  /** The names of a work and how they are written, for its page. */
  namesOf(work: unknown, language: LanguageId = 'ar'): Promise<KnownName[]> {
    return this.options.names.of(cleanLine(work) ?? '', language)
  }

  /** The person corrects a name, adds one, or takes one out (null). Answers with the whole list. */
  async setName(rawWork: unknown, rawName: unknown, rawWritten: unknown, language: LanguageId = 'ar'): Promise<KnownName[]> {
    const work = cleanLine(rawWork) ?? ''
    const name = cleanLine(rawName)
    if (name && rawWritten === null) await this.options.names.set(work, name, null, language)
    else {
      const [checked] = readNames([{ name, [languageOf(language).key]: rawWritten }], undefined, language)
      if (!checked) throw new Error(`Write the name and how it should be in ${languageOf(language).name}, with at most 60 letters each.`)
      await this.options.names.set(work, checked.name, checked.written, language)
    }
    return this.options.names.of(work, language)
  }

  /** The person gave a work another title. */
  carryNames(from: unknown, to: unknown): Promise<void> {
    return this.options.names.carry(cleanLine(from) ?? '', cleanLine(to) ?? '')
  }

  /** Where the translation of a chapter is kept: under its name, or the one it had before its site moved. */
  private fileFor(chapter: string, language: LanguageId): string {
    return fileOrEarlier([chapter, ...this.options.earlier?.(chapter) ?? []].map((name) => join(this.options.directory, novelFileName(name, language))))
  }
}

/** File names and marks never hold a book's name or address themselves. The names book notes this beside the names a chapter brought. */
export const mark = (chapter: string, language: LanguageId = 'ar'): string => createHash('sha256').update(JSON.stringify([language, chapter])).digest('hex').slice(0, 40)
/** What the translation of a chapter (novelRefKey) is called on the disk. */
export const novelFileName = (chapter: string, language: LanguageId = 'ar'): string => `${mark(chapter, language)}.json`

/** What the page asks for, checked. Throws when it is nothing to translate. */
export function readNovelRequest(value: unknown): NovelTranslateRequest {
  const raw = value as Partial<NovelTranslateRequest> | null
  if (!isTranslator(raw?.translator)) throw new Error('Not a translator.')
  const language = readLanguage(raw?.language)
  if (typeof raw.chapter !== 'string' || !raw.chapter || raw.chapter.length > 4500) throw new Error('Not a chapter.')
  const texts = (list: unknown): string[] => (Array.isArray(list) ? list.map(cleanParagraph) : [])
  const paragraphs = texts(raw.paragraphs)
  if (!paragraphs.length || paragraphs.length > NOVEL_PART.paragraphs + 1 || paragraphs.some((text) => !text || text.length > NOVEL_LIMITS.blockChars) ||
    paragraphs.reduce((sum, text) => sum + text.length, 0) > NOVEL_PART.chars) throw new Error('This part of the chapter cannot be sent for translation.')
  return {
    translator: raw.translator,
    language,
    work: cleanLine(raw.work)?.slice(0, TITLE_MAX) ?? '',
    chapter: raw.chapter,
    title: cleanLine(raw.title)?.slice(0, TITLE_MAX) ?? '',
    paragraphs,
    before: texts(raw.before).filter(Boolean).slice(-NOVEL_PART.before).map((text) => text.slice(0, 2000)),
    after: cleanParagraph(raw.after).slice(0, NOVEL_PART.after)
  }
}

/** Says a list of numbers the short way: "3, 5 to 8 and 12". */
function numbers(list: number[]): string {
  const runs: string[] = []
  for (let at = 0; at < list.length;) {
    let end = at
    while (list[end + 1] === list[end] + 1) end++
    runs.push(end > at + 1 ? `${list[at]} to ${list[end]}` : list.slice(at, end + 1).join(', '))
    at = end + 1
  }
  return runs.length > 1 ? `${runs.slice(0, -1).join(', ')} and ${runs.at(-1)}` : runs[0] ?? ''
}

/** A model's answer (an object, or its JSON text), held against the paragraphs it was asked for. Null when there is no answer. */
export function readNovelAnswer(answer: unknown, asked: readonly string[], language: LanguageId = 'ar'): NovelAnswer | null {
  if (answer === undefined || answer === null || answer === '') return null
  let value: unknown = answer
  if (typeof value === 'string') try { value = JSON.parse(value) } catch { value = null }
  const count = asked.length
  const list = (value as { paragraphs?: unknown } | null)?.paragraphs
  const all = `Answer again with every paragraph from 1 to ${count}, each with its own number.`
  if (!Array.isArray(list)) return { wrong: `Your last answer was not in the form that was asked for. ${all}` }
  const found = new Map<number, string>()
  const key = languageOf(language).key
  let twice = false
  for (const entry of list as (Record<string, unknown> | null)[]) {
    if (typeof entry?.n !== 'number') continue
    const text = cleanNovel(entry[key], asked[entry.n - 1], language)
    if (!text) continue
    if (found.has(entry.n)) twice = true
    else found.set(entry.n, text)
  }
  const missing = Array.from({ length: count }, (_, index) => index + 1).filter((number) => !found.has(number))
  if (missing.length) return { wrong: `Your last answer left out ${missing.length === 1 ? 'paragraph' : 'paragraphs'} ${numbers(missing)}. ${all}` }
  if (twice || found.size > count) return { wrong: `Your last answer had more than ${count} paragraphs. ${all}` }
  const { names, teller } = value as { names?: unknown; teller?: unknown }
  return { paragraphs: Array.from({ length: count }, (_, index) => found.get(index + 1)!), names: readNames(names, undefined, language), teller: readTeller(teller) }
}
