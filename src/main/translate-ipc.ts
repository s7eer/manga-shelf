import { BrowserWindow, ipcMain } from 'electron'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { readLanguage, type LanguageId } from '../shared/languages/index'
import { PAGES_ARRIVE_EARLY, type TranslatorId } from '../shared/translate'
import type { TranslatePrefs } from '../shared/translate-prefs'
import type { AiCommand } from './ai-program'
import { ClaudeCode, findClaude } from './claude-code'
import { Codex, findCodex } from './codex'
import { drives } from './drives'
import { parseEnhanceSource } from './enhance'
import { NovelTranslator } from './novel/translate'
import { Translator } from './translate'
import { registerTranslationFiles } from './translation-file-ipc'
import { stampOf, TranslationPlaces } from './translation-places'
import { WorkNames } from './work-names'

export interface TranslateIpcOptions {
  userData: string
  isAllowedFile(path: string): boolean
  /** Every title of the story a work belongs to: they share their names. */
  titlesOf(work: string): readonly string[]
  choice: { get(): TranslatorId | null; set(id: TranslatorId): void }
  prefs: { get(language?: LanguageId): TranslatePrefs; set(prefs: TranslatePrefs): void }
  /** What a chapter's address, or a name with it inside, was before its site moved. */
  earlier?: (name: string) => string[]
  /** The pages of a site's chapter that are known on this PC, for a translation that leaves as a file. */
  pagesHere(sourceId: string, chapterUrl: string): Promise<string[] | null>
  /** Development only: scripts that answer in place of the AI programs. With any, no real one is used. */
  fakes?: Partial<Record<TranslatorId, string>>
  /** Development only: pages are shown while the rest is still being translated. */
  early?: boolean
  /** Development only: pages are asked for with these rules, which are being tried (scripts/try-words.mjs). */
  rules?: string
}

/**
 * Set up translation: the channels for chapters of pages, and the translator for novels, which uses the
 * same programs, choice and names (its channels are in novel-ipc.ts). `stop` ends it when the app closes.
 */
export function registerTranslation(options: TranslateIpcOptions): { stop(): void; pages: Translator; novels: NovelTranslator; names: WorkNames; places: TranslationPlaces } {
  const directory = join(options.userData, 'translations')
  mkdirSync(directory, { recursive: true })
  const { fakes } = options
  const locate = (id: TranslatorId, find: () => AiCommand | null) => (): AiCommand | null => {
    if (!fakes) return find()
    const script = fakes[id]
    return script ? { file: process.execPath, args: [script], env: { ELECTRON_RUN_AS_NODE: '1' } } : null
  }
  // The programs run in this folder of ours: there is no project in it to read.
  const engines = {
    claude: new ClaudeCode(locate('claude', () => findClaude()), directory),
    chatgpt: new Codex(locate('chatgpt', () => findCodex()), directory)
  }
  const names = new WorkNames(join(directory, 'names'), options.titlesOf)
  const places = new TranslationPlaces(directory, options.earlier)
  const pathOf = (sourceUrl: string): string | null => parseEnhanceSource(sourceUrl, options.isAllowedFile)?.path ?? null
  const translator = new Translator({
    directory,
    names,
    engines,
    choice: options.choice,
    prefs: options.prefs,
    earlier: options.earlier,
    fileStamp: async (sourceUrl) => { const path = pathOf(sourceUrl); return path ? stampOf(path) : '' },
    places: places.forComics(pathOf),
    early: PAGES_ARRIVE_EARLY || options.early,
    rules: options.rules
  })
  ipcMain.handle('translate:state', () => translator.status())
  ipcMain.handle('translate:choose', (_event, id: unknown) => translator.choose(id))
  ipcMain.handle('translate:prefs', (_event, language: unknown) => translator.prefs(language === undefined ? undefined : readLanguage(language)))
  ipcMain.handle('translate:set-prefs', (_event, change: unknown) => {
    const prefs = translator.setPrefs(change)
    for (const window of BrowserWindow.getAllWindows()) if (!window.isDestroyed()) window.webContents.send('translate:prefs-changed', prefs)
    return prefs
  })
  ipcMain.handle('translate:load', (_event, key: unknown, work: unknown) => translator.load(key, work))
  ipcMain.handle('translate:save', (_event, key: unknown, value: unknown) => translator.save(key, value))
  ipcMain.handle('translate:forget', (_event, key: unknown, work: unknown) => translator.forget(key, work))
  ipcMain.handle('translate:pages', ({ sender }, request: unknown) => translator.translate(request, (arrival) => {
    if (!sender.isDestroyed()) sender.send('translate:arrival', arrival)
  }))
  ipcMain.handle('translate:mend', (_event, request: unknown) => translator.mend(request))
  ipcMain.handle('translate:mends', (_event, key: unknown, work: unknown) => translator.mends(key, work))
  ipcMain.handle('translate:save-mends', (_event, key: unknown, mends: unknown, work: unknown) => translator.saveMends(key, mends, work))
  ipcMain.handle('translate:load-mended', (_event, key: unknown, work: unknown) => translator.loadMended(key, work))
  ipcMain.handle('translate:load-sample', (_event, language: unknown) => translator.loadSample(readLanguage(language)))
  ipcMain.handle('translate:save-sample', (_event, sample: unknown, language: unknown) => translator.saveSample(sample, readLanguage(language)))
  ipcMain.on('translate:cancel', () => translator.cancel())
  const novels = new NovelTranslator({ directory: join(directory, 'novels'), engines, names, choice: options.choice, notes: (language) => options.prefs.get(language).notes, earlier: options.earlier, places: places.forNovels() })
  registerTranslationFiles(ipcMain, {
    pages: translator, novels, names, places, pagesHere: options.pagesHere,
    isThere: async (sourceUrl) => { const source = parseEnhanceSource(sourceUrl, options.isAllowedFile); return !!source && drives.isThere(source.path) }
  })
  return {
    stop: () => { for (const engine of Object.values(engines)) engine.stopAll() },
    pages: translator,
    names,
    places,
    novels
  }
}
