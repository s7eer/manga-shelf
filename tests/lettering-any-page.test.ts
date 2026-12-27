import { describe, expect, it } from 'vitest'
import { preparePage, type Placement } from '../src/renderer/src/translate/bubbles'
import type { Colour, Rect } from '../src/renderer/src/translate/cutout'
import { pageUnit } from '../src/renderer/src/translate/fit'
import { isLeftAlone, isSound } from '../src/renderer/src/translate/sounds'
import type { TranslatedLine } from '../src/shared/translate'
import { BLACK, DrawnPage, WHITE } from './drawn-page'
import { SLOW, took } from './slow'

/** Many made-up pages and boxes, with a repeatable chance printed by each test. */
const SEED = 20_261_227
const dice = (seed: number): (() => number) => {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0
    return state / 4_294_967_296
  }
}
const between = (next: () => number, low: number, high: number): number => low + next() * (high - low)
const oneOf = <T>(next: () => number, list: readonly T[]): T => list[Math.min(list.length - 1, Math.floor(next() * list.length))]

const PALETTE: readonly Colour[] = [[255, 255, 255], [0, 0, 0], [128, 128, 128], [25, 25, 25], [245, 240, 230], [220, 180, 120], [40, 90, 160], [250, 220, 120]]
const TEXTS = [
  '', ' ', '!', '!!!', '…', '.', '...', '؟', 'مرحبا', 'مرحبا يا صديقي', 'لا', 'هاااه!', 'こんにちは', 'Привет мир', 'Καλημέρα',
  'שלום', '😀🎉', 'مرحبا 😀 123', '\u064B\u064C', '\u0301\u0302', 'a'.repeat(500), 'مرحبا '.repeat(2000), '\n\t'
]

/** A made-up page with one of a few kinds of drawing, and sometimes see-through parts. */
function madePage(width: number, height: number, next: () => number): DrawnPage {
  const page = new DrawnPage(width, height, oneOf(next, PALETTE))
  if (width > 4 && height > 4) {
    const l = Math.floor(between(next, 0, width / 2)), t = Math.floor(between(next, 0, height / 2))
    const r = Math.floor(between(next, l + 1, width)), b = Math.floor(between(next, t + 1, height))
    const kind = Math.floor(next() * 6)
    if (kind === 0) page.bubble([l, t, r, b], oneOf(next, PALETTE), oneOf(next, PALETTE), 1 + Math.floor(next() * 3))
    else if (kind === 1) page.hatching([l, t, r, b], 2 + Math.floor(next() * 5), oneOf(next, PALETTE), oneOf(next, PALETTE))
    else if (kind === 2) {
      const paper = oneOf(next, PALETTE), ink = oneOf(next, PALETTE), gap = 3 + Math.floor(next() * 4), phase = Math.floor(next() * gap)
      page.paint([l, t, r, b], (x, y) => ((x + y + phase) % gap < 2 ? ink : paper))
    } else if (kind === 3) {
      const paper = oneOf(next, PALETTE), ink = oneOf(next, PALETTE), gap = 3 + Math.floor(next() * 4)
      page.paint([l, t, r, b], (x, y) => (x % gap < 2 && y % gap < 2 ? ink : paper))
    } else if (kind === 4 && width * height <= 40_000) page.paint([l, t, r, b], () => oneOf(next, PALETTE))
  }
  if (next() < 0.4 && width > 2 && height > 2) {
    const l = Math.floor(between(next, 0, width)), t = Math.floor(between(next, 0, height))
    const r = Math.min(width, l + Math.floor(between(next, 1, width))), b = Math.min(height, t + Math.floor(between(next, 1, height)))
    for (let y = t; y < b; y++) for (let x = l; x < r; x++) {
      const at = (y * width + x) * 4
      page.data[at + 3] = next() < 0.5 ? 0 : 128
      if (next() < 0.5) { page.data[at] = 0; page.data[at + 1] = 0; page.data[at + 2] = 0 }
    }
  }
  return page
}

/** Any kind of box a language model can give: outside, reversed, of no size, all of the page, non-finite. */
function anyBox(next: () => number): Rect {
  const mode = Math.floor(next() * 12)
  const l = between(next, -0.4, 1.4), t = between(next, -0.4, 1.4)
  if (mode === 0) return [0, 0, 1, 1]
  if (mode === 1) return [0.5, 0.5, 0.5, 0.5]
  if (mode === 2) return [l, t, l + between(next, 0.01, 0.4), t + between(next, 0.01, 0.4)]
  if (mode === 3) return [l, t, l - between(next, 0.01, 0.5), t + between(next, 0.01, 0.4)]
  if (mode === 4) return [l, t, l + between(next, 0.01, 0.4), t - between(next, 0.01, 0.5)]
  if (mode === 5) return [l, t, l - between(next, 0.01, 0.5), t - between(next, 0.01, 0.5)]
  if (mode === 6) return [Math.abs(l) + 1.05, t, Math.abs(l) + 1.3, t + 0.2]
  if (mode === 7) return [-0.5, t, -0.2, t + 0.3]
  if (mode === 8) return [-0.2, Math.abs(t) + 1.05, 0.2, Math.abs(t) + 1.3]
  if (mode === 9) return [Number.NaN, t, l + 0.2, t + 0.2]
  if (mode === 10) return [l, t, Infinity, t + 0.2]
  return [l, t, l + between(next, 0, 1.2), t + between(next, 0, 1.2)]
}

function randomLine(next: () => number): TranslatedLine {
  const line: TranslatedLine = { text: oneOf(next, TEXTS), box: anyBox(next) }
  if (next() < 0.15) line.mended = true
  return line
}

describe('any page, any box, any text', () => {
  it('preparePage never throws (seed printed)', () => {
    const seed = SEED
    console.log(`lettering-any-page seed ${seed}`)
    const next = dice(seed), failures: string[] = []
    const SIZES: readonly [number, number][] = [[1, 1], [1, 2], [2, 1], [2, 2], [3, 3], [7, 5], [16, 16], [31, 47], [64, 48], [80, 120], [120, 80], [127, 193], [200, 160]]
    for (let index = 0; index < 180; index++) {
      const [width, height] = index < SIZES.length ? SIZES[index] : [1 + Math.floor(next() * 120), 1 + Math.floor(next() * 120)]
      const page = madePage(width, height, next)
      const lines = Array.from({ length: Math.floor(next() * 5) }, () => randomLine(next))
      const unit = next() < 0.2 ? 1 : pageUnit(width, height)
      const hasTitles = next() < 0.25
      try {
        preparePage(page, lines, unit, hasTitles)
      } catch (error) {
        failures.push(`case ${index} ${width}x${height} unit ${unit} titles ${hasTitles} lines ${JSON.stringify(lines)}: ${String(error)}`)
      }
    }
    expect(failures, `seed ${seed}\n${failures.slice(0, 8).join('\n')}`).toEqual([])
  })

  it('preparePage never throws on the longest and narrowest pages, with see-through parts', () => {
    const seed = SEED + 1
    console.log(`lettering-any-page seed ${seed}`)
    const next = dice(seed), failures: string[] = []
    const shapes: readonly [number, number][] = [[1, 12_000], [1200, 1], [1, 1]]
    for (const [width, height] of shapes) {
      const page = madePage(width, height, next)
      for (const text of ['مرحبا', '', '!', 'مرحبا '.repeat(200), 'こんにちは 😀']) {
        const line: TranslatedLine = { text, box: [0.2, 0.2, 0.8, 0.8] }
        try { preparePage(page, [line], pageUnit(width, height)) } catch (error) { failures.push(`${width}x${height} "${text}": ${String(error)}`) }
      }
    }
    const huge = new DrawnPage(1200, 12_000)
    try {
      preparePage(huge, [{ text: 'مرحبا', box: [0.45, 0.49, 0.55, 0.51] }, { text: 'こんにちは', box: [0.45, 0.49, 0.55, 0.51] }], pageUnit(1200, 12_000), true)
    } catch (error) { failures.push(`1200x12000: ${String(error)}`) }
    expect(failures, `seed ${seed}\n${failures.slice(0, 8).join('\n')}`).toEqual([])
  })
})

/** Changed pixels between two pages, as coordinates. */
function changed(before: DrawnPage, after: DrawnPage): [number, number][] {
  const out: [number, number][] = []
  for (let y = 0; y < before.height; y++) for (let x = 0; x < before.width; x++) {
    const at = (y * before.width + x) * 4
    if (before.data[at] !== after.data[at] || before.data[at + 1] !== after.data[at + 1] || before.data[at + 2] !== after.data[at + 2]) out.push([x, y])
  }
  return out
}
const distanceToBox = ([px, py]: [number, number], [l, t, r, b]: Rect): number => Math.max(l - px, px - r, t - py, py - b, 0)

describe('what a patch may do', () => {
  it('lies within the page, and changes nothing far from the box', () => {
    const seed = SEED + 2
    console.log(`lettering-any-page seed ${seed}`)
    const next = dice(seed), failures: string[] = []
    const cases: string[] = []
    // Plain bubbles, bubbles over hatching, words with a rim over a screentone, and narrow or shifted boxes.
    for (let index = 0; index < 70; index++) {
      const width = 220 + Math.floor(next() * 180), height = 220 + Math.floor(next() * 180)
      const page = new DrawnPage(width, height, [120, 120, 120])
      const kind = index % 5
      if (kind === 0) page.bubble([30, 30, width - 30, height - 30], oneOf(next, [[255, 255, 255], [10, 10, 10], [250, 220, 120]] as Colour[]), oneOf(next, [BLACK, WHITE] as Colour[]), 2)
      else if (kind === 1) page.hatching([0, 0, width, height], 3 + (index % 4))
      else if (kind === 2) page.paint([0, 0, width, height], (x, y) => (x % 5 < 2 && y % 5 < 2 ? BLACK : WHITE))
      else if (kind === 3) page.paint([0, 0, width, height], (_x, y) => ((y * 7) % 23 < 6 ? BLACK : WHITE))
      else page.bubble([width * 0.15, height * 0.15, width * 0.85, height * 0.85], WHITE, BLACK, 2)
      const dot = 1 + Math.floor(next() * 4)
      const style = kind === 1 || kind === 2 || kind === 3 ? { dot, ink: WHITE, rim: WHITE } : { dot, ink: kind === 4 ? BLACK : oneOf(next, [BLACK, WHITE] as Colour[]) }
      const border = page.words(['HELLO', 'THE FOOL'], width / 2, height / 2, style)
      let [l, t, r, b] = border
      const shift = index % 4
      if (shift === 1) r = Math.round((l + r) / 2)
      if (shift === 2) { l += 2; t -= 2; r -= 2; b += 3 }
      if (shift === 3) { l -= dot * 6; t -= dot * 3; r += dot * 6; b += dot * 3 }
      const line = page.line(oneOf(next, ['مرحبا', 'مرحبا يا صديقي', 'طَق', '!!!']), [l, t, r, b])
      const before = page.copy()
      const [place] = preparePage(page, [line], pageUnit(width, height))
      const boxPx: Rect = [line.box[0] * width, line.box[1] * height, line.box[2] * width, line.box[3] * height]
      const name = `case ${index} ${width}x${height} kind ${kind} dot ${dot} box ${line.box.map((one) => one.toFixed(2)).join()}:`
      if (place.stays) {
        if (place.patch !== null) failures.push(`${name} stays but has a patch`)
        if (changed(before, page).length) failures.push(`${name} stays but the page changed`)
      }
      if (place.patch) {
        const { x, y, width: pw, height: ph } = place.patch
        if (x < 0 || y < 0 || x + pw > width || y + ph > height) failures.push(`${name} patch outside page ${JSON.stringify({ x, y, pw, ph })}`)
        const far = changed(before, page).reduce((most, point) => Math.max(most, distanceToBox(point, boxPx) / Math.max(place.tall, 1)), 0)
        cases.push(`${far.toFixed(2)}`)
        if (far > 3.5) failures.push(`${name} change ${far.toFixed(2)} times tall (${place.tall}) from box`)
      }
    }
    console.log(`lettering-any-page farthest changes (times tall): ${cases.join(' ')}`)
    expect(failures, `seed ${seed}\n${failures.slice(0, 8).join('\n')}`).toEqual([])
  })

  it('does not change the page far beside a tall narrow box', () => {
    const width = 600, height = 800
    const page = new DrawnPage(width, height, [120, 120, 120]).bubble([150, 200, 450, 380], WHITE, BLACK, 2)
    const box = page.words(['HELLO THE FOOL'], 300, 290, { dot: 3 }), tall = 21
    const narrow: Rect = [box[0], box[1] - 40, box[0] + 26, box[3] + 40], before = page.copy()
    const line = page.line('مرحبا', narrow)
    const [place] = preparePage(page, [line], pageUnit(width, height))
    const far = changed(before, page).reduce((most, point) => Math.max(most, distanceToBox(point, narrow)), 0)
    expect(far / Math.max(place.tall, tall)).toBeLessThanOrEqual(3.5)
  })
})

describe('what stays the same', () => {
  it('the same page and lines give the same result twice', () => {
    const seed = SEED + 3
    console.log(`lettering-any-page seed ${seed}`)
    const next = dice(seed)
    for (let index = 0; index < 8; index++) {
      const width = 180 + Math.floor(next() * 120), height = 200 + Math.floor(next() * 160)
      const original = madePage(width, height, next)
      const boxes = Array.from({ length: 3 }, () => { const x = between(next, 0.1, 0.7), y = between(next, 0.1, 0.7); return original.line('مرحبا', [x * width, y * height, (x + 0.2) * width, (y + 0.15) * height]) })
      const [first, second] = [original.copy(), original.copy()]
      const set = (page: DrawnPage): Placement[] => preparePage(page, boxes.map((line) => ({ ...line })), pageUnit(width, height), index % 2 === 0)
      const one = set(first), two = set(second)
      expect(changed(first, second), `seed ${seed} case ${index}`).toEqual([])
      expect(one.length, `seed ${seed} case ${index}`).toBe(two.length)
      for (const at of one.keys()) {
        expect(one[at], `seed ${seed} case ${index} line ${at}`).toMatchObject({ text: two[at].text, tall: two[at].tall, light: two[at].light, rim: two[at].rim, stays: two[at].stays })
        expect(one[at].room, `seed ${seed} case ${index} room ${at}`).toEqual(two[at].room)
        expect(one[at].patch, `seed ${seed} case ${index} patch ${at}`).toEqual(two[at].patch)
      }
    }
  })

  it('the order of other lines does not change an isolated line', () => {
    const seed = SEED + 4
    console.log(`lettering-any-page seed ${seed}`)
    const next = dice(seed)
    for (let index = 0; index < 6; index++) {
      const width = 320 + Math.floor(next() * 120), height = 340 + Math.floor(next() * 120)
      const fill = new DrawnPage(width, height, [120, 120, 120])
      const cells: Rect[] = [[20, 20, width / 2 - 20, height / 2 - 20], [width / 2 + 20, 20, width - 20, height / 2 - 20], [20, height / 2 + 20, width / 2 - 20, height - 20], [width / 2 + 20, height / 2 + 20, width - 20, height - 20]]
      const lines: TranslatedLine[] = []
      cells.forEach((cell, number) => {
        fill.bubble(cell, oneOf(next, [WHITE, [10, 10, 10], [250, 220, 120]] as Colour[]), oneOf(next, [BLACK, WHITE] as Colour[]), 2)
        const box = fill.words(['HELLO', 'THE FOOL'], (cell[0] + cell[2]) / 2, (cell[1] + cell[3]) / 2, { dot: 1 + (number % 2) })
        lines.push(fill.line('مرحبا يا صديقي', box))
      })
      const orders = [[0, 1, 2, 3], [3, 2, 1, 0], [1, 3, 0, 2]]
      const results = orders.map((order) => {
        const page = fill.copy()
        const placements = preparePage(page, order.map((at) => ({ ...lines[at] })), pageUnit(width, height))
        const byLine = new Map<number, Placement>()
        order.forEach((at, spot) => byLine.set(at, placements[spot]))
        return { page, byLine }
      })
      for (const other of results.slice(1)) {
        expect(changed(results[0].page, other.page), `seed ${seed} case ${index}`).toEqual([])
        for (const at of [0, 1, 2, 3]) {
          const a = results[0].byLine.get(at)!, b = other.byLine.get(at)!
          expect(a, `seed ${seed} case ${index} line ${at}`).toEqual(b)
        }
      }
    }
  })

  it('leaves the page alone where no patch covers it, and does not change the lines given', () => {
    const seed = SEED + 5
    console.log(`lettering-any-page seed ${seed}`)
    const next = dice(seed), failures: string[] = []
    for (let index = 0; index < 60; index++) {
      const width = 160 + Math.floor(next() * 140), height = 180 + Math.floor(next() * 140)
      const page = madePage(width, height, next)
      const lines = Array.from({ length: 1 + Math.floor(next() * 3) }, () => randomLine(next))
      const given = JSON.stringify(lines)
      const before = page.copy(), [placements] = [preparePage(page, lines, pageUnit(width, height), false)]
      if (JSON.stringify(lines) !== given) failures.push(`case ${index}: lines changed`)
      const covered = new Uint8Array(width * height)
      for (const { patch } of placements) if (patch) for (let y = 0; y < patch.height; y++) for (let x = 0; x < patch.width; x++) {
        if (patch.data[(y * patch.width + x) * 4 + 3]) covered[(y + patch.y) * width + x + patch.x] = 1
      }
      for (const [x, y] of changed(before, page)) if (!covered[y * width + x]) { failures.push(`case ${index}: pixel ${x},${y} changed outside every patch`); break }
      for (const placement of placements) if (placement.stays && placement.patch) failures.push(`case ${index}: stays with a patch`)
    }
    expect(failures, `seed ${seed}\n${failures.slice(0, 8).join('\n')}`).toEqual([])
  })

  it('leaves the page untouched when a line stays', () => {
    const page = new DrawnPage(600, 800).bubble([150, 200, 450, 380], WHITE, BLACK), box = page.words(['...'], 300, 290, { dot: 3 })
    const before = page.copy(), [place] = preparePage(page, [{ text: '…', box: [box[0] / 600, box[1] / 800, box[2] / 600, box[3] / 800] }], pageUnit(600, 800))
    expect(place).toMatchObject({ stays: true, patch: null })
    expect(changed(before, page)).toEqual([])
    const cover = new DrawnPage(600, 800).hatching([0, 0, 600, 800], 9), title = cover.words(['HOLE'], 300, 300, { dot: 6, rim: WHITE }), drawn = cover.copy()
    const [kept] = preparePage(cover, [{ text: 'الحفرة', box: [title[0] / 600, title[1] / 800, title[2] / 600, title[3] / 800] }], pageUnit(600, 800), true)
    expect(kept).toMatchObject({ stays: true, patch: null })
    expect(changed(drawn, cover)).toEqual([])
  })
})

describe('a line of the story and the rule of sounds', () => {
  it('only a sound or marks alone can make a line stay', () => {
    const seed = SEED + 6
    console.log(`lettering-any-page seed ${seed}`)
    const next = dice(seed), box: Rect = [100, 100, 150, 200]
    const story = ['غدا نلتقي في السوق', 'هذه ليست قصة', 'الحفرة', 'قصيدة', 'نعم!', 'شكرًا!', 'انتظر!', 'ماذا؟', 'ساكاموتو!', 'مرحبا يا صديقي', 'هيا بنا', 'أوه', '!!!', '…']
    const failures: string[] = []
    for (let index = 0; index < 200; index++) {
      const text = index < story.length ? story[index] : oneOf(next, TEXTS)
      const found = {
        block: [between(next, -10, 40), between(next, -10, 40), between(next, 20, 160), between(next, 20, 200)] as Rect,
        list: Array.from({ length: Math.floor(next() * 12) }, () => box),
        isPartial: next() < 0.4,
        overDrawing: next() < 0.5
      }
      const left = isLeftAlone(text, found, box)
      const marks = /^[!\s]+$/.test(text)
      if (left && !isSound(text) && !marks && /\p{L}/u.test(text)) failures.push(`"${text}" left in its language`)
    }
    expect(failures, `seed ${seed}\n${failures.slice(0, 8).join('\n')}`).toEqual([])
  })

  it('a story line is never left by preparePage unless isSound says so', () => {
    const seed = SEED + 7
    console.log(`lettering-any-page seed ${seed}`)
    const next = dice(seed), failures: string[] = []
    const story = ['غدا نلتقي في السوق', 'هذه ليست قصة', 'مرحبا يا صديقي', 'الحفرة', 'هل سمعت ذلك؟', '!!!', '…']
    for (let index = 0; index < 40; index++) {
      const width = 200 + Math.floor(next() * 120), height = 240 + Math.floor(next() * 140)
      const page = new DrawnPage(width, height, [120, 120, 120])
      if (index % 2) page.bubble([40, 40, width - 40, height - 40], WHITE, BLACK, 2)
      else page.hatching([0, 0, width, height], 3)
      const box = page.words(['HO', 'DO', 'FO'], width / 2, height / 2, index % 2 ? { dot: 3 } : { dot: 3, rim: WHITE })
      const text = story[index % story.length]
      const [place] = preparePage(page, [page.line(text, [box[0] - 20, box[1] - 10, box[2] + 20, box[3] + 10])], pageUnit(width, height))
      if (place.stays && !isSound(text) && !/^[!\s]+$/.test(text)) failures.push(`case ${index} "${text}" stayed`)
    }
    expect(failures, `seed ${seed}\n${failures.slice(0, 8).join('\n')}`).toEqual([])
  })
})

describe('a plain bubble keeps its white paper', () => {
  const COLOURS: readonly [string, Colour, Colour][] = [
    ['black on white', WHITE, BLACK], ['white on black', [10, 10, 10], [250, 250, 250]], ['coloured', [250, 220, 120], [30, 20, 60]]
  ]
  it('nothing changes but the letters at any size of page and letters 8 to 120', () => {
    const heights = [8, 9, 10, 12, 16, 24, 32, 48, 64, 80, 96, 120]
    const failures: string[] = []
    for (const [name, paper, ink] of COLOURS) for (const letterHeight of heights) {
      const rows = ['HELLO'], text = 'مرحبا'
      const probe = new DrawnPage(1, 1)
      const box = probe.words(rows, 0, 0, { height: letterHeight, ink })
      const margin = Math.max(5, Math.ceil(letterHeight * 0.35))
      const radius = Math.ceil(Math.hypot(Math.max(Math.abs(box[0]), Math.abs(box[2])), Math.max(Math.abs(box[1]), Math.abs(box[3])))) + 4 + margin
      const size = 2 * radius + 12, cx = size / 2, cy = size / 2
      const page = new DrawnPage(size, size, [120, 120, 120]).bubble([cx - radius, cy - radius, cx + radius, cy + radius], paper, ink, 2)
      const empty = page.copy()
      const written = page.words(rows, cx, cy, { height: letterHeight, ink })
      const [place] = preparePage(page, [page.line(text, written)], pageUnit(size, size))
      const wrong = page.unlike(empty)
      if (wrong) failures.push(`${name} at ${letterHeight}px on ${size}x${size}: ${wrong} pixels differ (stays ${place.stays}, rim ${place.rim}, tall ${place.tall})`)
    }
    expect(failures, failures.slice(0, 12).join('\n')).toEqual([])
  })

  it('keeps it on a small bubble of a large page too', () => {
    const failures: string[] = []
    for (const [name, paper, ink] of COLOURS) for (const [letterHeight, size] of [[8, 1200], [10, 1200], [16, 1600], [24, 1600]] as const) {
      const rows = ['HI'], text = 'مرحبا'
      const probe = new DrawnPage(1, 1), box = probe.words(rows, 0, 0, { height: letterHeight, ink })
      const margin = Math.max(6, Math.ceil(letterHeight * 0.6))
      const radius = Math.ceil(Math.hypot(Math.max(Math.abs(box[0]), Math.abs(box[2])), Math.max(Math.abs(box[1]), Math.abs(box[3])))) + 6 + margin
      const cx = size / 2, cy = size / 2
      const page = new DrawnPage(size, size, [120, 120, 120]).bubble([cx - radius, cy - radius, cx + radius, cy + radius], paper, ink, 2)
      const empty = page.copy()
      const written = page.words(rows, cx, cy, { height: letterHeight, ink })
      const [place] = preparePage(page, [page.line(text, written)], pageUnit(size, size))
      const wrong = page.unlike(empty)
      if (wrong) failures.push(`${name} ${letterHeight}px on ${size}: ${wrong} differ (tall ${place.tall}, rim ${place.rim})`)
    }
    expect(failures).toEqual([])
  })
})

describe('time on made-up pages', () => {
  it('an ordinary page of 1100 x 1600 with twelve lines is under one second', async () => {
    const width = 1100, height = 1600, page = new DrawnPage(width, height, [120, 120, 120]), lines: TranslatedLine[] = []
    for (let row = 0; row < 4; row++) for (let column = 0; column < 3; column++) {
      const l = 20 + column * 355, t = 20 + row * 395, cell: Rect = [l, t, l + 340, t + 380]
      page.bubble(cell, WHITE, BLACK, 2)
      const box = page.words(['HELLO', 'THE FOOL'], l + 170, t + 190, { dot: 4 })
      lines.push(page.line('مرحبا يا صديقي', box))
    }
    const ms = await took(() => preparePage(page, lines, pageUnit(width, height)))
    process.stdout.write(`lettering-any-page ordinary page ${ms.toFixed(1)} ms\n`)
    expect(ms).toBeLessThan(1000 * SLOW)
  })

  it('a page of thousands of thin strokes is under 300 ms for one place', async () => {
    const width = 1200, height = 800
    // In each 12 x 12 square a one-pixel diagonal stroke 11 pixels long.
    const page = new DrawnPage(width, height).paint([0, 0, width, height], (x, y) => { const cx = x % 12, cy = y % 12; return cx === cy && cx < 11 ? BLACK : WHITE })
    const line = page.line('مرحبا', [12, 24, 1187, 731])
    const ms = await took(() => preparePage(page, [line], pageUnit(width, height)))
    process.stdout.write(`lettering-any-page thousand strokes ${ms.toFixed(1)} ms\n`)
    expect(ms).toBeLessThan(300 * SLOW)
  })

  it('a screentone all over with a box that is not nowhere, one box over the whole page, and a hundred boxes stay under one second', async () => {
    const results: string[] = []
    // Screentone, about 40,000 dots, box not caught by isNowhere because its height is not over 0.6 of a 1200 wide page.
    const tone = new DrawnPage(1200, 900).paint([0, 0, 1200, 900], (x, y) => (x % 4 < 2 && y % 4 < 2 ? BLACK : WHITE))
    let ms = await took(() => preparePage(tone, [tone.line('مرحبا', [100, 100, 1100, 800])], pageUnit(1200, 900)))
    results.push(`tone ${ms.toFixed(1)}`)
    expect(ms, 'screentone all over').toBeLessThan(1000 * SLOW)
    // One box over the whole page, with long enough text that the box is not discarded as nowhere.
    const diagonal = new DrawnPage(1100, 1600).hatching([0, 0, 1100, 1600], 4)
    ms = await took(() => preparePage(diagonal, [diagonal.line('مرحبا '.repeat(40), [0, 0, 1100, 1600])], 1))
    results.push(`whole ${ms.toFixed(1)}`)
    expect(ms, 'box over the whole page').toBeLessThan(1000 * SLOW)
    // A hundred small bubbles on one ordinary page.
    const many = new DrawnPage(1100, 1600), lines: TranslatedLine[] = []
    for (let row = 0; row < 10; row++) for (let column = 0; column < 10; column++) {
      const l = 10 + column * 108, t = 10 + row * 158, cell: Rect = [l, t, l + 98, t + 148]
      many.bubble(cell, WHITE, BLACK, 1)
      const box = many.words(['HI'], l + 49, t + 74, { dot: 1 })
      lines.push(many.line('مرحبا', box))
    }
    ms = await took(() => preparePage(many, lines, pageUnit(1100, 1600)))
    results.push(`hundred ${ms.toFixed(1)}`)
    expect(ms, 'a hundred boxes').toBeLessThan(1000 * SLOW)
    process.stdout.write(`lettering-any-page worst pages ms: ${results.join(', ')}\n`)
  })
})
