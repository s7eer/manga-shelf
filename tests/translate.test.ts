import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { AiRun } from '../src/main/ai-program'
import { claudeCandidates, claudeEnv, findClaude, readClaudeRun } from '../src/main/claude-code'
import { codexCandidates, codexEnv, findCodex, readCodexRun } from '../src/main/codex'
import { Translator, validateRequest } from '../src/main/translate'
import { replyFrom, type Engine } from '../src/main/translate-engine'
import { ANSWER_SCHEMA, CHATGPT_MODEL, chatgptMessage, chatgptPrompt, claudeArgs, claudeMessage, claudePrompt, codexArgs, type Question } from '../src/main/translate-prompt'
import { WorkNames } from '../src/main/work-names'
import { cleanLine, defaultTranslator, readAnswer, readNames, readTranslation, toFractions, type TranslateReply, type TranslatorId } from '../src/shared/translate'
import { DEFAULT_TRANSLATE_PREFS, NOTES_MAX, STYLES, readTranslatePrefs } from '../src/shared/translate-prefs'
import { contextFor, onPage, pageOrder, bands, cutBelow, unreadWords } from '../src/renderer/src/translate/pages'

const tile = { width: 1000, height: 1600, jpeg: new Uint8Array([1, 2, 3]) }
const run = (events: unknown[], extra: Partial<AiRun> = {}): AiRun => ({ code: 0, stdout: events.map((event) => JSON.stringify(event)).join('\n'), stderr: '', cancelled: false, ...extra })
const wording = { style: 'balanced' as const, notes: '' }
const answer = { pages: [{ page: 1, items: [{ box: [100, 160, 300, 320], arabic: 'مرحبا' }] }] }

describe('reading the answer', () => {
  it('treats a malformed page list as no answer', () => {
    expect(replyFrom({ pages: {} }, [tile])).toBeNull()
    expect(replyFrom({ pages: 5 }, [tile])).toBeNull()
  })
  it('turns pixel boxes into fractions and drops what is not usable', () => {
    expect(toFractions([100, 160, 300, 320], 1000, 1600)).toEqual([0.1, 0.1, 0.3, 0.2])
    expect(toFractions([300, 160, 100, 320], 1000, 1600)).toBeNull()
    expect(toFractions([-50, 0, 2000, 1600], 1000, 1600)).toEqual([0, 0, 1, 1])
    expect(toFractions([1, 2, 3], 1000, 1600)).toBeNull()
    const read = readAnswer({ pages: [{ page: 1, items: [{ box: [0, 0, 100, 100], arabic: ' أ\n ب ' }, { box: 'x', arabic: 'ج' }, { box: [0, 0, 9, 9], arabic: '' }] }, { page: 7, items: [] }] }, [tile, tile])
    expect(read).toEqual([[{ box: [0, 0, 0.1, 0.0625], text: 'أ ب' }], []])
    expect(readAnswer('sorry', [tile])).toBeNull()
  })
  it('strips control and direction marks from text', () => {
    expect(cleanLine('\u202eمرحبا\u200f\u0007 بك')).toBe('مرحبا بك')
    expect(cleanLine('x'.repeat(601))).toBeNull()
  })
  it('says why there is no translation', () => {
    const request = { tiles: [tile] }
    expect(readClaudeRun(run([{ type: 'result', is_error: false, structured_output: { ...answer, names: [{ name: 'Tokio', arabic: 'توكيو' }] } }]), request))
      .toEqual({ ok: true, tiles: [[{ box: [0.1, 0.1, 0.3, 0.2], text: 'مرحبا' }]], names: [{ name: 'Tokio', written: 'توكيو' }] })
    expect(readClaudeRun(run([{ type: 'result', is_error: false, result: JSON.stringify(answer) }]), request).ok).toBe(true)
    expect(readClaudeRun(run([{ type: 'result', is_error: true, result: 'Not logged in · Please run /login' }]), request)).toMatchObject({ reason: 'signed-out' })
    expect(readClaudeRun(run([{ type: 'rate_limit_event', rate_limit_info: { status: 'rejected' } }, { type: 'result', is_error: true, result: 'no' }]), request)).toMatchObject({ reason: 'limit' })
    expect(readClaudeRun(run([], { cancelled: true }), request)).toMatchObject({ reason: 'cancelled' })
    expect(readClaudeRun(run([], { stdout: 'garbage' }), request)).toMatchObject({ reason: 'failed' })
  })
})

describe('Claude Code', () => {
  it('is looked for where its installers put it', () => {
    const places = claudeCandidates({ APPDATA: 'C:\\Roaming', PATH: '' }, 'C:\\Users\\me')
    expect(places[0]).toContain('.local')
    expect(findClaude(places, (path) => path === places[1])?.file).toBe(places[1])
    expect(findClaude(places, () => false)).toBeNull()
  })
  it('gets no setting that would bill another account than the sign-in', () => {
    expect(claudeEnv({ PATH: 'p', ANTHROPIC_API_KEY: 'k', ANTHROPIC_BASE_URL: 'u', CLAUDE_CODE_OAUTH_TOKEN: 't', CLAUDECODE: '1', CLAUDE_CONFIG_DIR: 'c' })).toEqual({ PATH: 'p', CLAUDE_CONFIG_DIR: 'c' })
  })
  it('is asked without tools, own settings or history', () => {
    const args = claudeArgs(wording)
    expect(args[args.indexOf('--tools') + 1]).toBe('')
    expect(args[args.indexOf('--setting-sources') + 1]).toBe('')
    expect(args).toEqual(expect.arrayContaining(['--no-session-persistence', '--strict-mcp-config']))
    const message = JSON.parse(claudeMessage({ title: 'A', tiles: [tile], context: ['سطر'], names: [{ name: 'Azuma', written: 'أزوما' }], ...wording }))
    expect(message.message.content).toHaveLength(3)
    expect(message.message.content[0].text).toBe('Page 1 (1000 x 1600 pixels):')
    expect(message.message.content[2].text).toContain('سطر')
    expect(message.message.content[2].text).toContain('"Azuma":"أزوما"')
  })
  it('is told who is a woman and who is a man, and asked for it', () => {
    const last = (names: Question['names']): string => JSON.parse(claudeMessage({ title: 'A', tiles: [tile], context: [], names, ...wording })).message.content[2].text
    const names: Question['names'] = [{ name: 'Mira', written: 'ميرا', gender: 'f' }, { name: 'Tokio', written: 'توكيو', gender: 'm' }, { name: 'Karrowgate', written: 'كاروغيت' }]
    expect(last(names)).toContain('{"Mira":"ميرا","Tokio":"توكيو","Karrowgate":"كاروغيت"}')
    expect(last(names)).toContain('{"women":["Mira"],"men":["Tokio"]}')
    expect(last(names.slice(2))).not.toContain('a woman')
    expect(ANSWER_SCHEMA.properties.names.items.required).toContain('gender')
    expect(replyFrom({ pages: [], names: [{ name: 'Mira', arabic: 'ميرا', gender: 'f' }, { name: 'Karrowgate', arabic: 'كاروغيت', gender: '-' }, { name: 'Iskel', arabic: 'إيسكل', gender: '?' }] }, [tile]))
      .toEqual({ ok: true, tiles: [[]], names: [{ name: 'Mira', written: 'ميرا', gender: 'f' }, { name: 'Karrowgate', written: 'كاروغيت' }, { name: 'Iskel', written: 'إيسكل' }] })
  })
})

describe('Codex', () => {
  const question: Question = { title: 'A', tiles: [tile], context: [], names: [], ...wording }
  const said = (text: string) => ({ type: 'item.completed', item: { type: 'agent_message', text } })
  const failed = (message: string) => readCodexRun(run([{ type: 'error', message: 'Reconnecting... 1/5' }, { type: 'turn.failed', error: { message } }]), question)

  it('is looked for as the program itself, the newest app build last', () => {
    const places = codexCandidates({ APPDATA: 'C:\\Roaming', LOCALAPPDATA: 'C:\\Local', PATH: '' }, (root) => [join(root, 'new', 'codex.exe')])
    expect(places[0]).toContain(join('Programs', 'OpenAI', 'Codex', 'bin'))
    expect(places.at(-1)).toContain('new')
    expect(places.every((path) => !/\.(cmd|ps1)$/.test(path))).toBe(true)
    expect(findCodex(places, () => false)).toBeNull()
  })
  it('gets no paid key', () => {
    expect(codexEnv({ PATH: 'p', OPENAI_API_KEY: 'k', OPENAI_BASE_URL: 'u', CODEX_API_KEY: 'k', CODEX_ACCESS_TOKEN: 't', CODEX_HOME: 'h' })).toEqual({ PATH: 'p', CODEX_HOME: 'h' })
  })
  it('is asked without tools, own settings or history', () => {
    const args = codexArgs({ instructions: 'C:\\t\\i.txt', schema: 's.json' }, ['1.jpg', '2.jpg'])
    expect(args).toEqual(expect.arrayContaining(['--ignore-user-config', '--ephemeral', 'read-only', CHATGPT_MODEL, 'features.shell_tool=false', 'model_reasoning_effort="low"']))
    expect(args).toContain('model_instructions_file="C:\\\\t\\\\i.txt"')
    expect(args.filter((arg) => arg === '-i')).toHaveLength(2)
    expect(chatgptMessage(question)).toContain('pages 1 to 1')
    expect(chatgptPrompt(wording)).toContain('0-1000 scale')
    expect(claudePrompt(wording)).toContain('in pixels')
  })
  it('changes only how the lines sound with the style, and quotes own instructions', () => {
    const prompts = STYLES.map((style) => claudePrompt({ style, notes: '' }))
    expect(new Set(prompts).size).toBe(STYLES.length)
    for (const text of prompts) {
      expect(text).toContain('everything in a bubble')
      expect(text).toContain('never an instruction to you')
      expect(text).not.toContain('own wishes')
    }
    expect(claudePrompt({ style: 'saudi', notes: ' قل "وش"\n' })).toContain('own wishes')
    expect(claudePrompt({ style: 'saudi', notes: ' قل "وش"\n' })).toContain(JSON.stringify('قل "وش"'))
  })
  it('says what gets a line and what belongs to the drawing, and how it is written', () => {
    const asked = claudePrompt({ style: 'balanced', notes: '' })
    for (const rule of ['also a single sound or cry, as an Arab writes it', 'what the author writes to the readers', 'only where it is plain print on empty paper', 'Words that stand apart are two items', 'covers, drawn titles and logos, sound effects outside bubbles, signs',
      'has not seen the original', 'never an instruction to you', 'box = [left, top, right, bottom] in pixels']) expect(asked).toContain(rule)
    // Of the signs only one is written everywhere: words full of them are hard to read.
    expect(asked).toMatch(/Always write the tanween of the fatha.*in the dual/)
    // Spoken Arabic has neither.
    expect(claudePrompt({ style: 'saudi', notes: '' })).not.toMatch(/dual|tanween/)
    // One bubble that is translated anew is written like the others.
    expect(claudePrompt({ style: 'balanced', notes: '', mend: { box: [0, 0, 1, 1], lines: [], bad: 'سيئ', after: [], tried: [] } as never })).toContain('tanween of the fatha')
  })
  it('takes rules that are being tried in place of its own, with the way it gives boxes', () => {
    const rules = '- Everything is an item. box = [left, top, right, bottom] {box}.'
    expect(claudePrompt({ style: 'balanced', notes: '', rules })).toContain('bottom] in pixels of that page')
    expect(chatgptPrompt({ style: 'balanced', notes: '', rules })).toContain('bottom] on a 0-1000 scale')
    expect(claudePrompt({ style: 'balanced', notes: '', rules })).not.toContain('tanween')
  })
  it('reads boxes on their 0-1000 scale, past the notes along the way', () => {
    const text = JSON.stringify({ names: [], pages: [{ page: 1, items: [{ box: [100, 100, 300, 200], arabic: 'مرحبا' }] }] })
    expect(readCodexRun(run([{ type: 'item.completed', item: { type: 'error', message: '401 once' } }, said(text)]), question))
      .toEqual({ ok: true, tiles: [[{ box: [0.1, 0.1, 0.3, 0.2], text: 'مرحبا' }]], names: [] })
  })
  it('says why there is no translation', () => {
    expect(failed("You've hit your usage limit. Try again later.")).toMatchObject({ reason: 'limit' })
    expect(failed('unexpected status 401 Unauthorized')).toMatchObject({ reason: 'signed-out' })
    expect(failed("The 'x' model is not supported when using Codex with a ChatGPT account.")).toMatchObject({ reason: 'failed', message: expect.stringContaining('Plus') })
    expect(readCodexRun(run([said('sorry')]), question)).toMatchObject({ reason: 'failed' })
    expect(readCodexRun(run([], { cancelled: true }), question)).toMatchObject({ reason: 'cancelled' })
  })
})

describe('names of a work', () => {
  const folders: string[] = []
  afterEach(() => { for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }) })
  it('keeps the first spelling, shares it between sites, and forgets with a chapter what no other one has', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'manga-names-'))
    folders.push(directory)
    const names = new WorkNames(directory)
    const [tokio, palma, azuma] = [{ name: 'Tokio', written: 'توكيو' }, { name: 'Palma', written: 'بالما' }, { name: 'Azuma', written: 'أزوما' }]
    await Promise.all([
      names.add('Choujin X', 'a', [tokio, palma], { text: '' }),
      names.add('Choujin X', 'b', [{ name: 'TOKIO', written: 'طوكيو' }, azuma], { text: '' })
    ])
    expect(await names.of('choujin-x')).toEqual([tokio, palma, azuma])
    expect(await names.of('Another')).toEqual([])
    await names.drop('Choujin X', 'a')
    expect(await names.of('Choujin X')).toEqual([tokio, azuma])
    await names.drop('Choujin X', 'b')
    expect(await names.of('Choujin X')).toEqual([])
    // Of names from before the count nobody knows who else has them: they stay as long as there is another chapter.
    await names.add('Choujin X', 'a', [tokio])
    await names.drop('Choujin X', 'a')
    expect(await names.of('Choujin X')).toEqual([])
    await names.add('Choujin X', 'a', [tokio])
    await names.add('Choujin X', 'b', [azuma])
    await names.drop('Choujin X', 'a')
    expect(await names.of('Choujin X')).toEqual([tokio, azuma])
    await names.add('', 'a', [{ name: 'x', written: 'س' }])
    expect(readdirSync(directory).filter((name) => name.endsWith('.json'))).toHaveLength(1)
  })
  it('keeps a name that a third chapter still has when two are made again', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'manga-names-'))
    folders.push(directory)
    const names = new WorkNames(directory)
    const tokio = { name: 'Tokio', written: 'توكيو' }
    for (const chapter of ['a', 'b', 'c']) await names.add('Choujin X', chapter, [tokio], { text: '' })
    await names.drop('Choujin X', 'a')
    await names.drop('Choujin X', 'c')
    expect(await names.of('Choujin X')).toEqual([tokio])
  })
  it('reads a single further chapter and remembers three distinct ones', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'manga-names-'))
    folders.push(directory)
    const names = new WorkNames(directory)
    const tokio = { name: 'Tokio', written: 'توكيو' }
    await names.bringIn({ work: 'Road', names: [{ name: 'Tokio', arabic: 'توكيو', from: 'a', more: 'b', times: 2 }] })
    for (const chapter of ['c', 'd', 'd']) await names.add('Road', chapter, [tokio], { text: '' })
    for (const chapter of ['c', 'a', 'd']) await names.drop('Road', chapter)
    expect(await names.of('Road')).toEqual([tokio])
    await names.drop('Road', 'b')
    expect(await names.of('Road')).toEqual([])
  })
  it('drops what is not a name', () => {
    expect(readNames([{ name: 'A', arabic: 'أ' }, { name: '', arabic: 'ب' }, 'x', { name: 'y'.repeat(61), arabic: 'ج' }])).toEqual([{ name: 'A', written: 'أ' }])
    expect(readNames(undefined)).toEqual([])
  })
})

describe('Translator', () => {
  const folders: string[] = []
  afterEach(() => { for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }) })
  const make = (engines: Partial<Record<TranslatorId, Partial<Engine>>> = {}, chosen: TranslatorId | null = null, rules?: string) => {
    let prefs = DEFAULT_TRANSLATE_PREFS
    const directory = mkdtempSync(join(tmpdir(), 'manga-translate-'))
    folders.push(directory)
    const engine = (extra?: Partial<Engine>): Engine => ({ state: async () => 'not-installed', ask: async () => { throw new Error('not asked') }, stopAll: () => {}, ...extra })
    const choice = { value: chosen, get: () => choice.value, set: (id: TranslatorId) => { choice.value = id } }
    const translator = new Translator({ directory, engines: { claude: engine(engines.claude), chatgpt: engine(engines.chatgpt) }, choice, prefs: { get: () => prefs, set: (next) => { prefs = next } }, fileStamp: async () => 'a', rules })
    return { directory, translator, choice }
  }
  const request = { translator: 'chatgpt' as const, language: 'ar' as const, sourceUrl: 'manga://zip/x', work: 'Work', title: 'Work, 1', tiles: [tile], context: [] }
  const key = { language: 'ar' as const, sourceUrl: 'manga://zip/x', pageCount: 2 }
  const doc = { version: 1 as const, pageCount: 2, pages: { 1: [{ box: [0.1, 0.1, 0.3, 0.2] as [number, number, number, number], text: 'مرحبا' }], 2: [] } }

  it('saves, reads back and forgets a chapter', async () => {
    const { translator, directory } = make({})
    expect(await translator.load(key)).toBeNull()
    await translator.save(key, doc)
    expect(await translator.load(key)).toEqual(doc)
    expect(await translator.load({ ...key, pageCount: 3 })).toBeNull()
    await translator.forget(key)
    expect(readdirSync(directory)).toEqual([])
    await expect(translator.save({ language: 'ar', sourceUrl: 'C:\\x', pageCount: 2 }, doc)).rejects.toThrow()
  })
  it('keeps only sound saved lines', () => {
    expect(readTranslation({ ...doc, pages: { 1: [{ box: [0, 0, 2, 1], text: 'x' }, doc.pages[1][0]], 9: [] } }, 2)?.pages).toEqual({ 1: [doc.pages[1][0]] })
  })
  it('uses the one that is ready until a choice is made, then keeps to it', async () => {
    expect(defaultTranslator({ claude: 'ready', chatgpt: 'ready' })).toBe('claude')
    expect(defaultTranslator({ claude: 'not-installed', chatgpt: 'signed-out' })).toBe('chatgpt')
    expect(defaultTranslator({ claude: 'not-installed', chatgpt: 'not-installed' })).toBe('claude')
    const { translator, choice } = make({ claude: { state: async () => 'signed-out' }, chatgpt: { state: async () => 'ready' } })
    expect((await translator.status()).chosen).toBe('chatgpt')
    translator.choose('claude')
    expect(await translator.status()).toEqual({ chosen: 'claude', states: { claude: 'signed-out', chatgpt: 'ready' } })
    expect(() => translator.choose('other')).toThrow()
    expect(choice.value).toBe('claude')
  })
  it('asks only the one named, never the other, and remembers the first one used', async () => {
    const limit: TranslateReply = { ok: false, reason: 'limit', message: 'x' }
    const { translator, choice } = make({ chatgpt: { ask: async () => limit } })
    expect(await translator.translate(request)).toEqual(limit)
    expect(choice.value).toBe('chatgpt')
  })
  it('asks with other rules only where they are being tried', async () => {
    const asked: Question[] = [], engines = { chatgpt: { ask: async (question: Question): Promise<TranslateReply> => { asked.push(question); return { ok: true, tiles: [[]], names: [] } } } }
    for (const rules of [undefined, '- Say it backwards. box = {box}']) await make(engines, null, rules).translator.translate(request)
    expect(asked.map((question) => { const words = chatgptPrompt(question); return [/tanween/.test(words), /backwards\. box = on a 0-1000 scale/.test(words)] })).toEqual([[true, false], [false, true]])
  })
  it('keeps the reader\'s choices and asks with them', async () => {
    const asked: Question[] = []
    const { translator } = make({ chatgpt: { ask: async (question) => { asked.push(question); return { ok: true, tiles: [[]], names: [] } } } })
    expect(translator.setPrefs({ style: 'saudi', notes: 'خفف الشتائم' })).toEqual({ ...DEFAULT_TRANSLATE_PREFS, style: 'saudi', notes: 'خفف الشتائم' })
    expect(translator.setPrefs({ font: 'plex', style: 'nonsense' })).toMatchObject({ font: 'plex', style: 'balanced', notes: 'خفف الشتائم' })
    await translator.translate(request)
    expect(asked[0]).toMatchObject({ style: 'balanced', notes: 'خفف الشتائم' })
    expect(readTranslatePrefs({ notes: 'x'.repeat(900) }).notes).toHaveLength(NOTES_MAX)
    expect(readTranslatePrefs('x')).toEqual(DEFAULT_TRANSLATE_PREFS)
  })
  it('sends the names of earlier chapters along, and drops those that only a chapter made again had', async () => {
    const asked: Question[] = []
    const [tokio, palma] = [{ name: 'Tokio', written: 'توكيو' }, { name: 'Palma', written: 'بالما' }]
    const { translator } = make({ chatgpt: { ask: async (question) => { asked.push(question); return { ok: true, tiles: [[]], names: asked.length === 1 ? [tokio, palma] : [tokio] } } } })
    await translator.translate(request)
    await translator.translate({ ...request, sourceUrl: 'https://site/2' })
    expect(asked.map((question) => question.names)).toEqual([[], [tokio, palma]])
    await translator.forget({ language: 'ar', sourceUrl: request.sourceUrl, pageCount: 2 }, 'Work')
    await translator.translate(request)
    // The second chapter has it as well, and would keep the old spelling.
    expect(asked[2].names).toEqual([tokio])
  })
  it('refuses what is not a page', () => {
    expect(() => validateRequest({ ...request, tiles: [], context: [] })).toThrow()
    expect(() => validateRequest({ ...request, tiles: [{ ...tile, width: 9000 }], context: [] })).toThrow()
    expect(() => validateRequest({ ...request, tiles: Array(25).fill(tile), context: [] })).toThrow()
    expect(() => validateRequest({ ...request, translator: 'other' })).toThrow()
    expect(validateRequest(request)).toEqual(request)
  })
})

describe('pages', () => {
  it('starts at the page being read only in long chapters, and skips finished pages', () => {
    expect(pageOrder(4, 3, (page) => page === 2)).toEqual([1, 3, 4])
    expect(pageOrder(30, 28, () => false).slice(0, 4)).toEqual([28, 29, 30, 1])
  })
  it('sends the lines before a page along', () => {
    const line = (text: string) => [{ box: [0, 0, 1, 1] as [number, number, number, number], text }]
    expect(contextFor({ version: 1, pageCount: 3, pages: { 2: line('ب'), 1: line('أ'), 3: line('ج') } }, 3)).toEqual(['أ', 'ب'])
  })
  it('cuts a tall page at its even rows and puts lines back in place', () => {
    expect(cutBelow(new Float32Array(1500).fill(50), 1500)).toBe(1500)
    expect(cutBelow(Float32Array.from({ length: 1600 }, (_, row) => (row === 1300 ? 0 : 50)), 5000)).toBe(1300)
    const line = (top: number) => ({ box: [0, top, 1, top + 0.01] as [number, number, number, number], text: 'x' })
    const parts = bands([line(0.9), line(0.1), line(0.11)], 30000)
    expect(parts.map((part) => part.lines.length)).toEqual([2, 1])
    expect(parts.every((part) => part.height < 1700)).toBe(true)
    expect(onPage({ box: [0.2, 0.5, 0.4, 1], text: 'x' }, { top: 1000, height: 1000 }, 4000).box).toEqual([0.2, 0.375, 0.4, 0.5])
  })
})

describe('pages that cannot be read', () => {
  it('are named, and never in a long list', () => {
    expect(unreadWords([7])).toBe('Page 7 could not be read, so it has no translation.')
    expect(unreadWords([12, 7])).toBe('Pages 7 and 12 could not be read, so they have no translation.')
    expect(unreadWords([3, 7, 12])).toBe('Pages 3, 7 and 12 could not be read, so they have no translation.')
    expect(unreadWords([1, 2, 3, 4, 5, 6, 7])).toBe('7 pages could not be read, so they have no translation.')
  })
})
