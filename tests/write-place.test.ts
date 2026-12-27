import { describe, expect, it } from 'vitest'
import type { TranslatedLine } from '../src/shared/translate'
import { bubbleAt, type OnPage } from '../src/renderer/src/reader/bubble-at'
import { inPiece, linesInPiece, outOfPiece, pieceRound } from '../src/renderer/src/translate/pages'
import { brokenLike, placesFor, type Place } from '../src/renderer/src/translate/write-place'

const right = ({ left, width }: Place): number => left + width, foot = ({ top, height }: Place): number => top + height
const apart = (one: Place, two: Place): boolean => foot(one) <= two.top || foot(two) <= one.top

describe('the two pieces while somebody writes', () => {
  it('lie over the bubble, with the original above it', () => {
    const { times, own, original } = placesFor({ left: 440, top: 560, width: 280, height: 180 }, 20, 1600, 1000)
    expect([times, own]).toEqual([1, { left: 440, top: 560, width: 280, height: 180 }])
    expect(original).toEqual({ left: 440, top: 374, width: 280, height: 180 })
  })
  it('have the original below where there is no room above, and stay at the edge where the page has it', () => {
    const { own, original } = placesFor({ left: 0, top: 20, width: 140, height: 130 }, 20, 1600, 1000)
    expect([own.left, own.top, original.top]).toEqual([0, 20, 156])
  })
  it.each([[60, 40, 8], [900, 700, 30], [300, 480, 22], [120, 60, 10]])('are both whole in every window (%i by %i)', (width, height, letter) => {
    for (const [wide, tall] of [[1600, 1000], [1100, 700], [800, 560]]) for (const left of [-30, 0, 500, wide - 40]) for (const top of [-40, 0, 200, tall - 60]) {
      const { own, original } = placesFor({ left, top, width, height }, letter, wide, tall)
      for (const one of [own, original]) expect([one.left >= 0, one.top >= 0, right(one) <= wide + 0.01, foot(one) <= tall + 0.01], JSON.stringify([left, top, wide, tall])).toEqual([true, true, true, true])
      expect(apart(own, original)).toBe(true)
    }
  })
  it('grow until small letters can be read', () => {
    expect(placesFor({ left: 700, top: 400, width: 100, height: 60 }, 8.5, 1600, 1000).times).toBe(2)
    expect(placesFor({ left: 700, top: 400, width: 100, height: 60 }, 15.5, 1600, 1000).times).toBe(1)
  })
})

describe('typed words', () => {
  it('break where the rows of the bubble do, and stay as long as they were', () => {
    expect(brokenLike('واحد اثنان ثلاثة', ['واحد اثنان', 'ثلاثة'])).toBe('واحد اثنان\nثلاثة')
    expect(brokenLike('واحد  اثنان ', ['واحد', 'اثنان'])).toBe('واحد\n اثنان ')
    expect(brokenLike(' واحد\nاثنان', ['واحد اثنان'])).toBe(' واحد اثنان')
    expect(brokenLike('', ['ا'])).toBe('')
  })
})

describe('the bubble somebody points at', () => {
  const line = (text: string, box: TranslatedLine['box']): OnPage => ({ line: { text, box } })
  const lines = [line('one', [0.1, 0.1, 0.3, 0.2]), line('two', [0.35, 0.1, 0.5, 0.2]), line('large', [0.05, 0.05, 0.9, 0.9])]
  const at = (x: number, y: number, list = lines, anyway = false): string | undefined => bubbleAt(list, x, y, 700, 1000, anyway)?.line.text
  it('is the nearest one, with a little room round it', () => {
    expect(at(0.2, 0.15, lines.slice(0, 2))).toBe('one')
    expect(at(0.33, 0.15, lines.slice(0, 2))).toBe('two')
    expect(at(0.2, 0.23, lines.slice(0, 2))).toBe('one')
    expect(at(0.2, 0.5, lines.slice(0, 2))).toBeUndefined()
    expect(at(0.2, 0.5, lines.slice(0, 2), true)).toBe('one')
    expect(at(0.5, 0.5, [])).toBeUndefined()
  })
  it('is the small one inside a large one, and also where its new words stand', () => {
    expect(at(0.2, 0.15)).toBe('one')
    expect(at(0.5, 0.5)).toBe('large')
    expect(at(0.8, 0.8, [{ ...lines[0], words: [0.75, 0.75, 0.85, 0.85] }])).toBe('one')
  })
})

describe('the piece of a page for one bubble', () => {
  it('has room round the bubble and ends with the page', () => {
    const [l, t, r, b] = pieceRound([0.4, 0.4, 0.6, 0.45], 1000, 1500)
    expect([l, r].map((part) => Math.round(part * 1000))).toEqual([180, 820])
    expect((b - t) * 1500).toBeGreaterThan(400)
    expect(pieceRound([0, 0.95, 0.1, 1], 1000, 1500).map((part) => part >= 0 && part <= 1)).toEqual([true, true, true, true])
    // In a strip that is forty times as tall as wide it is no taller than elsewhere.
    const strip = pieceRound([0.4, 0.5, 0.6, 0.502], 800, 32000)
    expect((strip[3] - strip[1]) * 32000).toBeLessThan(800)
  })
  it('knows a place in it and on the page', () => {
    const piece = [0.2, 0.3, 0.6, 0.5] as const, box = [0.3, 0.35, 0.4, 0.4] as const
    outOfPiece(inPiece([...box], [...piece]), [...piece]).forEach((part, at) => expect(part).toBeCloseTo(box[at], 10))
    expect(inPiece([0.2, 0.3, 0.6, 0.5], [...piece]).map((part) => Math.round(part * 1000) / 1000)).toEqual([0, 0, 1, 1])
  })
})

describe('the lines of a part of a page', () => {
  const line = (box: [number, number, number, number]) => ({ text: 'أين القبطان؟', box })
  it('are those whose middle lies in it, at their places in that part', () => {
    const lines = [line([0.1, 0.2, 0.3, 0.4]), line([0.6, 0.2, 0.8, 0.4])]
    expect(linesInPiece(lines, [0, 0, 0.5, 1]).map(({ box }) => box)).toEqual([[0.2, 0.2, 0.6, 0.4]])
    expect(linesInPiece(lines, [0.5, 0, 1, 1]).map(({ box }) => box.map((side) => Math.round(side * 1000) / 1000))).toEqual([[0.2, 0.2, 0.6, 0.4]])
  })
  it('end at its edge when they reach over it', () => {
    expect(linesInPiece([line([0.3, 0.2, 0.6, 0.4])], [0, 0, 0.5, 1]).map(({ box }) => box)).toEqual([[0.6, 0.2, 1, 0.4]])
    expect(linesInPiece([line([0.3, 0.2, 0.6, 0.4])], [0.5, 0, 1, 1])).toEqual([])
  })
})
