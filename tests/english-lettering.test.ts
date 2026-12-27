/** English lettering: capitals with marks, unusual letters and names, long words, prices, marks, small bubbles and long cries. */
import { describe, expect, it } from 'vitest'
import { setWords, type Letters, type Room } from '../src/renderer/src/translate/fit'
import type { Lettering } from '../src/shared/translate-prefs'

interface Placement { text: string; room: Room; tall: number; light: boolean; rim: boolean; patch: null; stays: boolean }
const LETTERING = '../src/renderer/src/translate/lettering'

const LETTERS: Letters = { width: (words) => words.length * 0.5, up: 0.4, down: 0.35, line: 1.3 }
function room(width: number, height: number, block: [number, number, number, number] = [width * 0.2, height * 0.3, width * 0.8, height * 0.7]): Room {
  const free = new Uint8Array(width * height).fill(1)
  return { x: 50, y: 80, width, height, free, block }
}
const strip = (text: string): string => text.replace(/[\s\-‐–—]/gu, '')

interface MockContext {
  direction: string
  font: string
  textAlign: string
  textBaseline: string
  drawn: string[]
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
  const ctx: MockContext = {
    direction: 'inherit', font: '', textAlign: '', textBaseline: '', drawn: [],
    save() {}, restore() {}, scale() {},
    measureText(text) {
      const size = Number(/([\d.]+)px/.exec(ctx.font)?.[1] ?? 10)
      const width = text.length * size * 0.5
      return { width, actualBoundingBoxLeft: width / 2, actualBoundingBoxRight: width / 2, actualBoundingBoxAscent: size * 0.4, actualBoundingBoxDescent: size * 0.1 }
    },
    fillText(text) { ctx.drawn.push(text) }, strokeText() {},
    set lineJoin(_value: string) {}, set lineWidth(_value: number) {}, set strokeStyle(_value: string) {}, set fillStyle(_value: string) {}
  }
  return ctx
}
const placement = (text: string, place = room(300, 120, [20, 20, 280, 100])): Placement => ({ text, room: place, tall: 0, light: false, rim: false, patch: null, stays: false })

describe('English lettering cases', () => {
  it('draws capitals with the letters and marks of names', async () => {
    const { setLine, drawPlacement } = await import(LETTERING) as {
      setLine(ctx: never, placement: Placement, lettering: Lettering, unit: number): { rows: { text: string }[] } | null
      drawPlacement(ctx: never, line: { rows: { text: string }[] }, lettering: Lettering): void
    }
    const ctx = mockContext(), english: Lettering = { font: 'playpen', size: 'medium', language: 'en' }
    const line = setLine(ctx as never, placement("Café Straße Istanbul ı, O'Brien-Smith"), english, 1)
    expect(line).not.toBeNull()
    drawPlacement(ctx as never, line!, english)
    expect(ctx.drawn.join(' ')).toContain('CAFÉ')
    expect(ctx.drawn.join(' ')).toContain('STRASSE')
    expect(ctx.drawn.join(' ')).toContain('ISTANBUL')
  })

  it('keeps every letter of every word in rooms of every size', () => {
    const texts = [
      'Hello, world!', 'Café Straße Istanbul ı', "O'Brien's well-known mis-take", '$19.99 (50% off)', 'Wait… what—now?!',
      'Chapter 12, Vol. 3, Room 204', 'The quick brown fox jumps over the lazy dog.', 'Supercalifragilisticexpialidocious'
    ]
    const lost: string[] = []
    for (const text of texts) for (const [w, h] of [[40, 30], [70, 130], [120, 90], [180, 240], [300, 90], [260, 200], [50, 400], [20, 14]]) {
      const out = setWords(text, room(w, h), LETTERS, { largest: 20, smallest: 10, small: 12, parted: 'marks', language: 'en', usual: 20 })
      const rows = out.rows.map((row) => row.text).join('')
      if (strip(rows) !== strip(text)) lost.push(`${text} in ${w}x${h}: ${JSON.stringify(out.rows.map((row) => row.text))}`)
    }
    expect(lost).toEqual([])
  })

  it('puts a long English cry down a tall place in rows, with its marks', () => {
    const high = room(80, 400, [15, 20, 65, 380])
    const out = setWords('AAAAAAAAH!!!', high, LETTERS, { largest: 40, smallest: 10, small: 12, parted: 'cry', language: 'en', usual: 40 })
    expect(out.rows.filter((row) => /\p{L}/u.test(row.text)).length).toBeGreaterThan(1)
    expect(strip(out.rows.map((row) => row.text).join(''))).toBe(strip('AAAAAAAAH!!!'))
    for (const row of out.rows) if (/\p{L}/u.test(row.text)) expect((row.text.match(/\p{L}/gu) ?? []).length).toBeGreaterThan(1)
  })
})
