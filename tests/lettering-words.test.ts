import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'
import { describe, expect, it } from 'vitest'
import { setWords, type Letters, type Room } from '../src/renderer/src/translate/fit'
import type { Words } from '../src/renderer/src/translate/fit'

/** Every letter is half as wide as the font is large. */
const LETTERS: Letters = { width: (words) => words.length * 0.5, up: 0.4, down: 0.35, line: 1.3 }
const SIZES = { largest: 20, smallest: 10 }
const SEED = 20_261_227

const dice = (seed: number): (() => number) => {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0
    return state / 4_294_967_296
  }
}
const next50 = dice(50)

const TEXTS = [
  'نعم', 'لا', 'هاه؟!', 'انتظر قليلا', 'سأخبرك بكل شيء عندما نصل إلى البيت القديم خلف النهر',
  'مهلا، قطعة صغيرة، قطعة صغيرة!', 'هذا هو «دار نور» وبابها', 'آه، نسينا السلة بعيدا هنا.',
  'اتصل بـ LUNA غدا؟', 'ما هذا…؟!', 'هاهاهاهاها', `و${'آ'.repeat(9)}ه!!`,
  'ذهبنا إلى السوق ثم عدنا إلى البيت قبل الغروب', 'كلمة واحدة طويلة جدا قد لا تدخل في أي مكان ضيق أبدا',
  'رقم 12', '!!!', '…؟!', 'abc DEF 123', 'こんにちは世界', '😀 مرحبا 🎉', 'مرحبا بالعالم'.repeat(6)
]

/** A room of this shape, with optional holes and an old block. */
function roomOf(width: number, height: number, next: (() => number) | null, block?: Room['block']): Room {
  const free = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let isFree = true
    if (next) {
      const round = ((x + 0.5) / width * 2 - 1) ** 2 + ((y + 0.5) / height * 2 - 1) ** 2 <= 1
      isFree = round
      if (isFree && next() < 0.22) isFree = false
    }
    if (isFree) free[y * width + x] = 1
  }
  return { x: 50, y: 80, width, height, free, block: block ?? [Math.max(0.2, width * 0.2), height * 0.3, Math.max(0.8, width * 0.8), height * 0.7] }
}

const said = ({ rows }: Words): string => rows.map(({ text }) => text).join(' ')
const withoutSpace = (text: string): string => text.replace(/\s+/g, '')
const outside = ({ rows, size }: Words, { x, y, width, height, free }: Room): number =>
  rows.flatMap((row) => [-1, 1].flatMap((side) => [row.y - size * LETTERS.up, row.y + size * LETTERS.down].map((at) => [row.x + side * size * LETTERS.width(row.text) / 2 - x, at - y])))
    .filter(([px, py]) => px < 0 || py < 0 || px >= width || py >= height || !free[Math.floor(py) * width + Math.floor(px)]).length

/** Calls setWords in a worker, so a loop that never ends can be stopped and seen. */
function inWorker(text: string, room: Room, sizes: Record<string, unknown>): Promise<{ result?: Words; error?: string; timedOut?: boolean }> {
  const fit = fileURLToPath(new URL('../src/renderer/src/translate/fit.ts', import.meta.url))
  const code = `
    const { workerData, parentPort } = require('node:worker_threads')
    const fs = require('node:fs'), path = require('node:path'), { stripTypeScriptTypes } = require('node:module')
    const cache = new Map()
    function toCommonJs(file) {
      let js = stripTypeScriptTypes(fs.readFileSync(file, 'utf8'), { mode: 'strip' })
      js = js.replace(/^\\s*import\\s+type\\s[^;]+;?\\s*$/gm, '').replace(/^\\s*export\\s+type\\s[^;]+;?\\s*$/gm, '')
      const names = []
      js = js.replace(/import\\s*\\{([^}]*)\\}\\s*from\\s*['"]([^'"]+)['"]/g, (_, list, spec) => 'const {' + list.replace(/\\btype\\s+\\w+\\s*,?/g, '') + "} = require('" + spec + "')")
      js = js.replace(/export\\s+(?:async\\s+)?(function|const|let|var|class)\\s+([A-Za-z0-9_$]+)/g, (_, kind, name) => { names.push(name); return kind + ' ' + name })
      return js + '\\nmodule.exports = { ' + names.join(', ') + ' }'
    }
    function load(file) {
      if (cache.has(file)) return cache.get(file).exports
      const module = { exports: {} }
      cache.set(file, module)
      const req = (spec) => {
        if (spec === './pages') return { TALL: 2.2 }
        if (spec.startsWith('.')) {
          let found = path.resolve(path.dirname(file), spec)
          if (!found.endsWith('.ts')) found = fs.existsSync(found + '.ts') ? found + '.ts' : path.join(found, 'index.ts')
          return load(found)
        }
        return require(spec)
      }
      new Function('require', 'module', 'exports', toCommonJs(file))(req, module, module.exports)
      return module.exports
    }
    try {
      const { setWords } = load(workerData.fit)
      const width = (words) => words.length * 0.5
      const letters = { width, up: 0.4, down: 0.35, line: 1.3 }
      const result = setWords(workerData.text, workerData.room, letters, workerData.sizes)
      parentPort.postMessage({ result: JSON.parse(JSON.stringify(result)) })
    } catch (error) {
      parentPort.postMessage({ error: String(error) })
    }
  `
  return new Promise((resolve) => {
    const worker = new Worker(code, { eval: true, workerData: { fit, text, room, sizes } })
    let done = false
    const finish = (answer: { result?: Words; error?: string; timedOut?: boolean }): void => {
      if (done) return
      done = true
      clearTimeout(timer)
      void worker.terminate()
      resolve(answer)
    }
    const timer = setTimeout(() => finish({ timedOut: true }), 1200)
    worker.once('message', (answer) => finish(answer))
    worker.once('error', (error) => finish({ error: String(error) }))
  })
}

describe('setting words in any room', () => {
  it('never cuts or loses a row or a word, and never gives a size of 0 or NaN (seed printed)', () => {
    const seed = SEED
    console.log(`lettering-words seed ${seed}`)
    const next = dice(seed), failures: string[] = []
    const SHAPES: readonly [number, number, (() => number) | null][] = [[0.5, 0.5, null], [1, 1, null], [2, 8, null], [8, 2, null], [8, 8, null], [15, 40, null], [40, 15, null], [30, 30, null], [70, 100, null], [120, 60, null], [60, 90, null], [40, 40, next], [90, 60, next], [140, 100, next]]
    const cases: [string, Room, string, typeof SIZES & { small?: number; keep?: boolean; parted?: 'none' | 'marks' | 'cry' }][] = []
    for (let index = 0; index < 320; index++) {
      const text = index < TEXTS.length ? TEXTS[index] : TEXTS[Math.floor(next() * TEXTS.length)]
      let room: Room
      if (index < SHAPES.length) {
        const [width, height, holes] = SHAPES[index]
        room = roomOf(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)), holes, holes ? undefined : [Math.max(0.2, width * 0.2), height * 0.3, Math.max(0.8, width * 0.8), height * 0.7])
      } else {
        const width = 1 + Math.floor(next() * 150), height = 1 + Math.floor(next() * 120)
        const holes = next() < 0.5 ? null : dice(Math.floor(next() * 1e9))
        room = roomOf(width, height, holes, [width * 0.2 * next(), height * 0.25, width * (0.5 + 0.4 * next()), height * (0.5 + 0.4 * next())])
        if (next() < 0.15) room.free.fill(0)
      }
      const sizes = { largest: 8 + Math.floor(next() * 30), smallest: 4 + Math.floor(next() * 10), small: next() < 0.4 ? 6 + Math.floor(next() * 8) : undefined, keep: next() < 0.3, parted: (['none', 'marks', 'cry'] as const)[Math.floor(next() * 3)] }
      cases.push([text, room, `case ${index}`, sizes])
      let words: Words
      try {
        words = setWords(text, room, LETTERS, { largest: sizes.largest, smallest: sizes.smallest, small: sizes.small, keep: sizes.keep, parted: sizes.parted })
      } catch (error) {
        failures.push(`case ${index} "${text}" room ${room.width}x${room.height}: threw ${String(error)}`)
        continue
      }
      const name = `case ${index} "${text.slice(0, 30)}" room ${room.width}x${room.height} sizes ${JSON.stringify(sizes)}:`
      if (!(words.size > 0) || !Number.isFinite(words.size)) failures.push(`${name} size ${words.size}`)
      if (text && !words.rows.length) failures.push(`${name} no rows`)
      if (sizes.parted === undefined || sizes.parted === 'none') {
        if (said(words) !== text) failures.push(`${name} wrote "${said(words)}"`)
      } else if (withoutSpace(said(words)) !== withoutSpace(text)) failures.push(`${name} wrote "${said(words)}"`)
      for (const row of words.rows) {
        if (!row.text) failures.push(`${name} empty row`)
        if (!Number.isFinite(row.x) || !Number.isFinite(row.y)) failures.push(`${name} row at ${row.x},${row.y}`)
        if (words.fits && (row.x < room.x - 0.01 || row.x > room.x + room.width + 0.01 || row.y < room.y - 0.01 || row.y > room.y + room.height + 0.01)) failures.push(`${name} fitted row middle ${row.x},${row.y} outside room`)
      }
      if (words.fits && outside(words, room) !== 0) failures.push(`${name} fits but ${outside(words, room)} corners outside free paper`)
    }
    expect(cases.length).toBe(320)
    expect(failures, `seed ${seed}\n${failures.slice(0, 10).join('\n')}`).toEqual([])
  })

  it('ends on no room at all, with a whole word and a size above zero', async () => {
    const cases: [string, string, Room][] = [
      ['no room and no old block', 'نعم', { x: 50, y: 80, width: 0, height: 0, free: new Uint8Array(0), block: [0, 0, 0, 0] }],
      ['no width at all', 'نعم هذا كلام', { x: 50, y: 80, width: 0, height: 100, free: new Uint8Array(0), block: [0, 20, 0, 80] }],
      ['no height at all', 'نعم هذا كلام', { x: 50, y: 80, width: 100, height: 0, free: new Uint8Array(0), block: [20, 0, 80, 0] }],
      ['one free pixel and no old block', 'نعم', { x: 0, y: 0, width: 1, height: 1, free: Uint8Array.from([1]), block: [0, 0, 0, 0] }],
      ['room with holes and no old block', 'مرحبا يا صديقي', roomOf(20, 20, next50, [0, 0, 0, 0])],
      ['room filled solid and no old block', 'مرحبا يا صديقي', roomOf(40, 30, null, [10, 10, 10, 10])]
    ]
    const answers: string[] = []
    for (const [name, text, room] of cases) {
      const answer = await inWorker(text, room, SIZES)
      if (answer.timedOut) { answers.push(`${name}: did not finish`); continue }
      if (answer.error) { answers.push(`${name}: threw ${answer.error}`); continue }
      const words = answer.result!
      if (!(words.size > 0) || !Number.isFinite(words.size)) { answers.push(`${name}: size ${words.size}`); continue }
      if (withoutSpace(said(words)) !== withoutSpace(text)) { answers.push(`${name}: wrote "${said(words)}"`); continue }
      if (!words.rows.length) { answers.push(`${name}: no rows`); continue }
      if (words.rows.some((row) => !Number.isFinite(row.x) || !Number.isFinite(row.y))) { answers.push(`${name}: row at NaN`); continue }
    }
    expect(answers).toEqual([])
  })
})


