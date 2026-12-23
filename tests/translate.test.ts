import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { claudeCandidates, claudeEnv, findClaude, type ClaudeCode, type ClaudeRun } from '../src/main/claude-code'
import { Translator, readRun, validateRequest } from '../src/main/translate'
import { claudeArgs, userMessage } from '../src/main/translate-prompt'
import { cleanLine, readAnswer, readTranslation, toFractions } from '../src/shared/translate'
import { background, preparePage, type Pixels } from '../src/renderer/src/translate/bubbles'
import { fit, wrap } from '../src/renderer/src/translate/fit'
import { contextFor, onPage, pageOrder, bands, cutBelow } from '../src/renderer/src/translate/pages'

const tile = { width: 1000, height: 1600, jpeg: new Uint8Array([1, 2, 3]) }
const run = (events: unknown[], extra: Partial<ClaudeRun> = {}): ClaudeRun => ({ code: 0, stdout: events.map((event) => JSON.stringify(event)).join('\n'), stderr: '', cancelled: false, ...extra })
const answer = { pages: [{ page: 1, items: [{ box: [100, 160, 300, 320], arabic: 'مرحبا' }] }] }

describe('reading the answer', () => {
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
    expect(readRun(run([{ type: 'result', is_error: false, structured_output: answer }]), request)).toEqual({ ok: true, tiles: [[{ box: [0.1, 0.1, 0.3, 0.2], text: 'مرحبا' }]] })
    expect(readRun(run([{ type: 'result', is_error: false, result: JSON.stringify(answer) }]), request).ok).toBe(true)
    expect(readRun(run([{ type: 'result', is_error: true, result: 'Not logged in · Please run /login' }]), request)).toMatchObject({ reason: 'signed-out' })
    expect(readRun(run([{ type: 'rate_limit_event', rate_limit_info: { status: 'rejected' } }, { type: 'result', is_error: true, result: 'no' }]), request)).toMatchObject({ reason: 'limit' })
    expect(readRun(run([], { cancelled: true }), request)).toMatchObject({ reason: 'cancelled' })
    expect(readRun(run([], { stdout: 'garbage' }), request)).toMatchObject({ reason: 'failed' })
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
    const args = claudeArgs()
    expect(args[args.indexOf('--tools') + 1]).toBe('')
    expect(args[args.indexOf('--setting-sources') + 1]).toBe('')
    expect(args).toEqual(expect.arrayContaining(['--no-session-persistence', '--strict-mcp-config']))
    const message = JSON.parse(userMessage({ title: 'A', tiles: [tile], context: ['سطر'] }))
    expect(message.message.content).toHaveLength(3)
    expect(message.message.content[0].text).toBe('Page 1 (1000 x 1600 pixels):')
    expect(message.message.content[2].text).toContain('سطر')
  })
})

describe('Translator', () => {
  const folders: string[] = []
  afterEach(() => { for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }) })
  const make = (claude: Partial<ClaudeCode>, stamp = 'a') => {
    const directory = mkdtempSync(join(tmpdir(), 'manga-translate-'))
    folders.push(directory)
    return { directory, translator: new Translator({ directory, claude: { installed: () => true, ...claude } as ClaudeCode, fileStamp: async () => stamp }), stamp }
  }
  const key = { sourceUrl: 'manga://zip/x', pageCount: 2 }
  const doc = { version: 1 as const, pageCount: 2, pages: { 1: [{ box: [0.1, 0.1, 0.3, 0.2] as [number, number, number, number], text: 'مرحبا' }], 2: [] } }

  it('saves, reads back and forgets a chapter', async () => {
    const { translator, directory } = make({})
    expect(await translator.load(key)).toBeNull()
    await translator.save(key, doc)
    expect(await translator.load(key)).toEqual(doc)
    expect(await translator.load({ ...key, pageCount: 3 })).toBeNull()
    await translator.forget(key)
    expect(readdirSync(directory)).toEqual([])
    await expect(translator.save({ sourceUrl: 'C:\\x', pageCount: 2 }, doc)).rejects.toThrow()
  })
  it('keeps only sound saved lines', () => {
    expect(readTranslation({ ...doc, pages: { 1: [{ box: [0, 0, 2, 1], text: 'x' }, doc.pages[1][0]], 9: [] } }, 2)?.pages).toEqual({ 1: [doc.pages[1][0]] })
  })
  it('reports a missing program and a missing sign-in', async () => {
    expect(await make({ signedIn: async () => null }).translator.state()).toBe('not-installed')
    expect(await make({ signedIn: async () => false }).translator.state()).toBe('signed-out')
    expect(await make({ installed: () => false }).translator.translate({ title: '', tiles: [tile], context: [] })).toMatchObject({ reason: 'not-installed' })
  })
  it('refuses what is not a page', () => {
    expect(() => validateRequest({ title: 'x', tiles: [], context: [] })).toThrow()
    expect(() => validateRequest({ title: 'x', tiles: [{ ...tile, width: 9000 }], context: [] })).toThrow()
    expect(() => validateRequest({ title: 'x', tiles: Array(25).fill(tile), context: [] })).toThrow()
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

describe('bubbles', () => {
  /** A grey page with a white bubble (outlined) and dark "lettering" in it. */
  const drawn = (paper: [number, number, number], ink: [number, number, number]): Pixels => {
    const page = { data: new Uint8ClampedArray(200 * 200 * 4).fill(255), width: 200, height: 200 }
    const box = (l: number, t: number, r: number, b: number, colour: [number, number, number]) => {
      for (let y = t; y < b; y++) for (let x = l; x < r; x++) page.data.set(colour, (y * 200 + x) * 4)
    }
    box(0, 0, 200, 200, [120, 120, 120])
    box(38, 38, 162, 162, ink)
    box(41, 41, 159, 159, paper)
    for (let x = 80; x < 120; x += 10) box(x, 90, x + 4, 108, ink)
    return page
  }
  const at = (page: Pixels, x: number, y: number) => [...page.data.slice((y * 200 + x) * 4, (y * 200 + x) * 4 + 3)]

  it.each([['white', [255, 255, 255], [0, 0, 0], false], ['black', [10, 10, 10], [250, 250, 250], true], ['coloured', [250, 220, 120], [30, 20, 60], false]] as const)('cleans a %s bubble and leaves its outline', (_name, paper, ink, light) => {
    const page = drawn([...paper], [...ink])
    let painted = 0
    const [place] = preparePage(page, [{ box: [0.4, 0.45, 0.58, 0.54], text: 'مرحبا' }], () => { painted++ })
    expect(at(page, 82, 95)).toEqual([...paper])
    expect(at(page, 112, 95)).toEqual([...paper])
    expect(at(page, 39, 100)).toEqual([...ink])
    expect(painted).toBeGreaterThan(200)
    expect(place).toMatchObject({ light, plate: false })
    expect(place.rect[0]).toBeGreaterThan(41)
    expect(place.rect[2]).toBeLessThan(159)
    expect(place.rect[2] - place.rect[0]).toBeGreaterThan(50)
  })
  it('removes letters that touch the outline, inside their own box only', () => {
    const page = drawn([255, 255, 255], [0, 0, 0])
    for (let y = 98; y < 101; y++) for (let x = 41; x < 100; x++) page.data.set([0, 0, 0], (y * 200 + x) * 4)
    preparePage(page, [{ box: [0.4, 0.45, 0.61, 0.54], text: 'هاه' }], () => {})
    expect(at(page, 90, 99)).toEqual([255, 255, 255])
    expect(at(page, 60, 99)).toEqual([0, 0, 0])
  })
  it('gives text over busy art a plate instead', () => {
    const page = { data: new Uint8ClampedArray(100 * 100 * 4), width: 100, height: 100 }
    for (let i = 0; i < 10000; i++) page.data.set([(i * 97) % 256, (i * 57) % 256, (i * 31) % 256, 255], i * 4)
    expect(background(page, [10, 10, 90, 90]).share).toBeLessThan(0.5)
    expect(preparePage(page, [{ box: [0.1, 0.1, 0.9, 0.9], text: 'x' }], () => {})[0].plate).toBe(true)
  })
  it('fits text by its size and wraps between words only', () => {
    const measure = (size: number) => (part: string) => part.length * size * 0.5
    expect(wrap('aa bb cc', 5, (part) => part.length)).toEqual(['aa bb', 'cc'])
    expect(wrap('aaaaaaa', 5, (part) => part.length)).toBeNull()
    expect(fit('aa', 500, 200, measure).size).toBe(30)
    const small = fit('كلمة طويلة جدا هنا', 60, 60, measure)
    expect(small.size).toBeLessThan(20)
    expect(small.lines.length * small.size * 1.32).toBeLessThanOrEqual(60)
  })
})
