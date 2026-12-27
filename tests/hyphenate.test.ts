/** Parting long English words with a hyphen, and lettering English left to right in capitals. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { faceOf, fontFamilyOf, fontOf, setWords, type Letters, type Room } from '../src/renderer/src/translate/fit'
import { cutOf } from '../src/renderer/src/translate/hyphenate'
import { Measured } from '../src/renderer/src/translate/rows'
import type { Placement } from '../src/renderer/src/translate/bubbles'
import type { Lettering } from '../src/shared/translate-prefs'

// The window's drawing code is checked with the window's own settings: only what is called here is named.
const LETTERING = '../src/renderer/src/translate/lettering'
interface Lettered { rows: { text: string }[]; size: number; rim: number }
const { drawPlacement, loadLettering, setLine } = await import(LETTERING) as {
  setLine(ctx: never, placement: Placement, lettering: Lettering, unit: number, whole?: boolean, names?: readonly string[]): Lettered | null
  drawPlacement(ctx: never, line: Lettered, lettering: Lettering): void
  loadLettering(lettering: Lettering): Promise<unknown>
}

const LETTERS: Letters = { width: (words) => words.length * 0.5, up: 0.4, down: 0.35, line: 1.3 }

function room(width: number, height: number, block: [number, number, number, number] = [width * 0.2, height * 0.3, width * 0.8, height * 0.7]): Room {
  const free = new Uint8Array(width * height).fill(1)
  return { x: 50, y: 80, width, height, free, block }
}

const letterCount = (text: string): number => (text.match(/\p{L}/gu) ?? []).length

afterEach(() => vi.unstubAllGlobals())

describe('where an English word may be parted', () => {
  it('breaks between two consonants with a vowel on both sides, and before one consonant between two vowels', () => {
    expect(cutOf('mistake')).toEqual({ at: 3, hyphen: true })
    expect(cutOf('commander')).toEqual({ at: 3, hyphen: true })
    expect(cutOf('remember')).toEqual({ at: 5, hyphen: true })
    expect(cutOf('Commander')).toEqual({ at: 3, hyphen: true })
    // Seven letters or more, at least three letters on each side.
    expect(cutOf('short')).toBeNull()
    expect(cutOf('mistake')!.at).toBeGreaterThanOrEqual(3)
    for (const word of ['mistake', 'commander', 'remember']) {
      const cut = cutOf(word)!
      expect(letterCount(word.slice(0, cut.at))).toBeGreaterThanOrEqual(3)
      expect(letterCount(word.slice(cut.at))).toBeGreaterThanOrEqual(3)
    }
  })
  it('takes an existing hyphen or compound split first', () => {
    expect(cutOf('well-known')).toEqual({ at: 5, hyphen: false })
    expect(cutOf('mis-take')).toEqual({ at: 4, hyphen: false })
    expect(cutOf('somethingElse')).toEqual({ at: 9, hyphen: true })
    expect(cutOf('extraordinary')).not.toBeNull()
    expect(cutOf('extraordinary')!.hyphen).toBe(true)
  })
  it('never breaks inside th, ch, sh, ph, ck, ng, qu', () => {
    for (const word of ['something', 'watching', 'pharmacy', 'chapters', 'shampoo', 'chicken', 'stronger', 'questions', 'nothing', 'teachings']) {
      const cut = cutOf(word)
      if (!cut) continue
      const pair = word.slice(cut.at - 1, cut.at + 1).toLowerCase()
      expect(['th', 'ch', 'sh', 'ph', 'ck', 'ng', 'qu'], `${word} at ${cut.at} (${pair})`).not.toContain(pair)
    }
  })
  it('never parts a name of the names book', () => {
    expect(cutOf('commander', ['Commander'])).toBeNull()
    expect(cutOf('commander', ['Marek Commander'])).toBeNull()
    expect(cutOf('mistake', ['mistake'])).toBeNull()
    expect(cutOf('commander', ['Marek'])).toEqual({ at: 3, hyphen: true })
    expect(cutOf('Commander', ['commander'])).toBeNull()
    // A hyphen and an apostrophe stay inside the name, also where only a part of a longer name is written.
    expect(cutOf('Jean-Luc', ['Jean-Luc Picard'])).toBeNull()
    expect(cutOf("O'Connell", ["O'Connell Smith"])).toBeNull()
  })
})

describe('a long word in a narrow bubble', () => {
  const options: { largest: number; smallest: number; small: number; parted: 'marks'; language: 'en'; usual: number; names?: readonly string[] } = { largest: 20, smallest: 10, small: 10, parted: 'marks', language: 'en', usual: 20 }
  const rows = (text: string, place: Room, more: Partial<typeof options> = {}): string[] => setWords(text, place, LETTERS, { ...options, ...more }).rows.map(({ text }) => text)

  it('is parted with a hyphen only when it would be small without it and grows by a fifth', () => {
    const narrow = room(70, 130, [10, 20, 60, 110])
    const plain = setWords('Commander', narrow, LETTERS, { ...options, parted: 'none' })
    const parted = setWords('Commander', narrow, LETTERS, options)
    expect(plain.size).toBeLessThan(16)
    expect(parted.size).toBeGreaterThanOrEqual(plain.size * 1.2)
    expect(parted.rows.map(({ text }) => text)).toEqual(['Com-', 'mander'])
    expect(parted.fits).toBe(true)
  })
  it('stays whole when it fits, and parts at most one word of a bubble', () => {
    const wide = room(260, 130, [30, 20, 230, 110])
    expect(rows('Commander', wide)).toEqual(['Commander'])
    expect(rows('Remarkable extraordinary', room(130, 160, [10, 20, 120, 140])).filter((row) => row.endsWith('-')).length).toBeLessThanOrEqual(1)
  })
  it('never parts a word that is a name, and Arabic never comes here', () => {
    const narrow = room(70, 130, [10, 20, 60, 110])
    expect(rows('Commander', narrow, { names: ['Commander'] })).toEqual(['Commander'])
    const arabic = setWords('المستودعات', room(40, 60, [5, 20, 35, 40]), LETTERS, { ...options, language: 'ar' })
    expect(arabic.rows.map(({ text }) => text).join('')).toBe('المستودعات')
  })
})

interface MockContext {
  direction: string
  font: string
  textAlign: string
  textBaseline: string
  drawn: { text: string; direction: string; font: string }[]
  save(): void
  restore(): void
  scale(): void
  measureText(text: string): { width: number; actualBoundingBoxLeft: number; actualBoundingBoxRight: number; actualBoundingBoxAscent: number; actualBoundingBoxDescent: number }
  fillText(text: string): void
  strokeText(text: string): void
  set lineJoin(value: string)
  set lineWidth(value: number)
  set strokeStyle(value: string)
  set fillStyle(value: string)
}

function mockContext(): MockContext {
  const stack: { direction: string }[] = []
  const ctx: MockContext = {
    direction: 'inherit', font: '', textAlign: '', textBaseline: '', drawn: [],
    save() { stack.push({ direction: ctx.direction }) },
    restore() { const before = stack.pop(); if (before) ctx.direction = before.direction },
    scale() {},
    measureText(text) {
      const size = Number(/([\d.]+)px/.exec(ctx.font)?.[1] ?? 10)
      const width = text.length * size * 0.5
      return { width, actualBoundingBoxLeft: width / 2, actualBoundingBoxRight: width / 2, actualBoundingBoxAscent: size * 0.4, actualBoundingBoxDescent: size * 0.1 }
    },
    fillText(text) { ctx.drawn.push({ text, direction: ctx.direction, font: ctx.font }) },
    strokeText() {},
    set lineJoin(_value: string) {},
    set lineWidth(_value: number) {},
    set strokeStyle(_value: string) {},
    set fillStyle(_value: string) {}
  }
  return ctx
}

const placement = (text: string): Placement => ({
  text, room: room(300, 120, [20, 20, 280, 100]), tall: 0, light: false, rim: false, patch: null, stays: false
})

describe('rows in English', () => {
  const options: { largest: number; smallest: number; small: number; parted: 'marks'; language: 'en'; usual: number } = { largest: 20, smallest: 10, small: 10, parted: 'marks', language: 'en', usual: 20 }
  it('keeps "Chapter 12", "Room 204" and "Vol. 3" in one row', () => {
    for (const kept of ['Chapter 12', 'Room 204', 'Vol. 3']) {
      const rows = setWords(`Wait ${kept} now`, room(100, 120, [20, 20, 80, 100]), LETTERS, options).rows.map(({ text }) => text)
      expect(rows.join(' ')).toBe(`Wait ${kept} now`)
      for (const row of rows) {
        expect(row, row).not.toMatch(/(?:Chapter|Room|Vol\.)$/)
        expect(row, row).not.toMatch(/^(?:12|204|3)\b/)
      }
    }
  })
  it('does not end a row with a word of the table', () => {
    const measured = new Measured('The book is very good', (text) => text.length * 0.5, 'marks', { language: 'en' })
    expect(measured.words).toEqual(['The', 'book', 'is', 'very', 'good'])
    expect(measured.words.map((_, at) => measured.ends(at))).toEqual([1, 0, 1, 1, 0])
  })
  it('never gives marks a row of their own, however narrow the bubble is', () => {
    expect(new Measured('Really?!', (text) => text.length * 0.5, 'marks', { language: 'en' }).hasMarks).toBe(false)
    for (const text of ['Really?!', 'You know what…?', 'Hard to starboard!!!', 'Some of ye look familiar…', 'Maybe?']) {
      const rows = setWords(text, room(46, 80, [8, 25, 38, 55]), LETTERS, options).rows.map((row) => row.text)
      expect(rows.join('').replace(/[\s-]/g, '')).toBe(text.replace(/\s/g, ''))
      expect(rows.every((row) => /\p{L}/u.test(row))).toBe(true)
    }
  })
})

describe('English lettering', () => {
  it('draws left to right and in capitals, while its stored text stays in ordinary letters', () => {
    const english: Lettering = { font: 'playpen', size: 'medium', language: 'en' }
    const ctx = mockContext()
    const line = setLine(ctx as never, placement('Hello, world!'), english, 1)
    expect(line?.rows.map(({ text }) => text).join(' ')).toBe('HELLO, WORLD!')
    expect(ctx.direction).toBe('ltr')
    drawPlacement(ctx as never, line!, english)
    expect(ctx.drawn.map(({ text }) => text).join(' ')).toBe('HELLO, WORLD!')
    expect(ctx.drawn.every(({ direction }) => direction === 'ltr')).toBe(true)
    expect(ctx.drawn[0].font).toContain('Playpen Sans Arabic')
  })
  it('keeps Arabic right to left and in its own letters', () => {
    const arabic: Lettering = { font: 'playpen', size: 'medium', language: 'ar' }
    const ctx = mockContext()
    const line = setLine(ctx as never, placement('مرحبا'), arabic, 1)
    expect(line?.rows.map(({ text }) => text)).toEqual(['مرحبا'])
    drawPlacement(ctx as never, line!, arabic)
    expect(ctx.drawn[0].direction).toBe('rtl')
  })
  it('takes the face and fallback of the language, and loads its probe', async () => {
    expect(faceOf('playpen', 'en').line).toBeCloseTo(1.15, 2)
    expect(faceOf('playpen', 'ar').line).toBe(1.5)
    expect(fontOf('playpen', 20, 'en')).toContain('"Playpen Sans Arabic", "Baloo Bhaijaan 2", "Segoe UI", sans-serif')
    expect(fontOf('playpen', 20, 'ar')).toContain('"Playpen Sans Arabic", "Readex Pro", "Segoe UI", sans-serif')
    expect(fontFamilyOf('baloo', 'en')).toContain('"Baloo Bhaijaan 2", "Playpen Sans Arabic"')
    const load = vi.fn(async () => [])
    vi.stubGlobal('document', { fonts: { load } })
    await loadLettering({ font: 'playpen', size: 'medium', language: 'en' })
    expect(load).toHaveBeenCalledWith(expect.stringContaining('Playpen Sans Arabic'), 'AaGgQq1?!')
  })
})
