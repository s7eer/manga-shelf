import { describe, expect, it } from 'vitest'
import { clampZoom, pressMeans, Strokes, swipeDelta, wheelTurns, wheelZoom } from '../src/shared/gestures'

describe('swipeDelta', () => {
  it('ignores short or mostly vertical movements', () => {
    expect(swipeDelta(31, 0, true)).toBeNull()
    expect(swipeDelta(-31, 0, false)).toBeNull()
    expect(swipeDelta(60, 50, true)).toBeNull() // 60 < 1.3 * 50
    expect(swipeDelta(66, 50, true)).toBe(1)
  })
  it('right-to-left: swiping right is next, left is previous', () => {
    expect(swipeDelta(80, 5, true)).toBe(1)
    expect(swipeDelta(-80, 5, true)).toBe(-1)
  })
  it('left-to-right mirrors the direction', () => {
    expect(swipeDelta(80, 5, false)).toBe(-1)
    expect(swipeDelta(-80, 5, false)).toBe(1)
  })
})

describe('pressMeans', () => {
  it('goes by the side of the screen, all the way to the middle', () => {
    for (const x of [0, 40, 640, 700, 959]) expect(pressMeans(x, 1920, true)).toBe(1)
    for (const x of [1100, 1200, 1280, 1919]) expect(pressMeans(x, 1920, true)).toBe(-1)
  })
  it('goes on for a press in the middle and a little past it', () => {
    expect(pressMeans(960, 1920, true)).toBe(1)
    expect(pressMeans(1050, 1920, true)).toBe(1)
    expect(pressMeans(960, 1920, false)).toBe(1)
    expect(pressMeans(870, 1920, false)).toBe(1)
  })
  it('is the other way round where one reads left to right', () => {
    expect(pressMeans(1900, 1920, false)).toBe(1)
    expect(pressMeans(20, 1920, false)).toBe(-1)
  })
  it('leaves the middle third to the controls for a finger, and around a message', () => {
    expect([100, 960, 1800].map((x) => pressMeans(x, 1920, true, true))).toEqual([1, 'controls', -1])
    expect([100, 960, 1800].map((x) => pressMeans(x, 1920, false, true))).toEqual([-1, 'controls', 1])
  })
})

describe('clampZoom', () => {
  it('clamps to 0.25..5 with two decimals', () => {
    expect(clampZoom(0.1)).toBe(0.25)
    expect(clampZoom(9)).toBe(5)
    expect(clampZoom(1.1 * 1.1)).toBe(1.21)
  })
})

/** What two fingers on a touchpad send: they speed up, are lifted, and it runs on for `ms` in all, `px` far. */
function stroke(ms: number, px: number, { from = 0, every = 16, jitter = 0 } = {}): { by: number; at: number }[] {
  const count = Math.round(ms / every), slowing = ms / 5
  const parts = Array.from({ length: count }, (_, index) => (index < 5 ? (index + 1) / 5 : Math.exp(-(index - 4) * every / slowing)))
  const whole = parts.reduce((sum, part) => sum + part, 0)
  // Events come early or late, by a few ms.
  return parts.map((part, index) => ({ by: px * part / whole, at: from + index * every + (index % 3 - 1) * jitter }))
}
const turns = (pieces: { by: number; at: number }[]): (1 | -1)[] => {
  const strokes = new Strokes()
  return [...pieces].sort((a, b) => a.at - b.at).flatMap(({ by, at }) => strokes.push(by, at) ?? [])
}

describe('two fingers on a touchpad', () => {
  const LENGTHS = [[300, 300], [450, 500], [700, 700], [1000, 1000], [1000, 2000], [1500, 1500], [1500, 3000], [2500, 6000]]
  it.each(LENGTHS)('one stroke of %i ms and %i px turns one page', (ms, px) => {
    for (const jitter of [0, 5]) for (const every of [8, 16]) {
      expect(turns(stroke(ms, px, { every, jitter }))).toEqual([1])
      expect(turns(stroke(ms, -px, { every, jitter }))).toEqual([-1])
    }
  })
  it('one stroke is one also on a busy PC, where pieces come late and say how far it went meanwhile', () => {
    let seed = 5
    const random = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647
    for (let round = 0; round < 400; round++) {
      const ms = 600 + random() * 1900, px = ms * (1 + random() * 1.5), up = ms * 0.12, runs = ms / 5
      const way = (t: number): number => (t < up ? t * t / up / 2 : up / 2 + runs * (1 - Math.exp(-(t - up) / runs))) * px / (up / 2 + runs)
      const pieces: { by: number; at: number }[] = []
      for (let at = 0, gone = 0; at < ms;) {
        at += random() < 0.12 ? 40 + random() * 140 : 8 + random() * 12
        const by = Math.round(way(at) - gone)
        if (by) pieces.push({ by, at })
        gone += by
      }
      expect(turns(pieces), `${Math.round(ms)} ms, ${Math.round(px)} px, round ${round}`).toEqual([1])
    }
  })
  it('a slow one turns a page too, and going on without a rest is still the same stroke', () => {
    expect(turns(Array.from({ length: 200 }, (_, index) => ({ by: 2, at: index * 16 })))).toEqual([1])
    expect(turns(Array.from({ length: 200 }, (_, index) => ({ by: 20, at: index * 16 })))).toEqual([1])
  })
  it('two strokes turn two pages, also when the first still runs on', () => {
    for (const pause of [350, 500, 900, 1600]) expect(turns([...stroke(1000, 1200), ...stroke(1000, 1200, { from: pause })])).toEqual([1, 1])
    expect(turns([0, 400, 800, 1200].flatMap((from) => stroke(400, 500, { from })))).toEqual([1, 1, 1, 1])
  })
  it('back is back, and fingers that come off a little askew turn nothing', () => {
    expect(turns([...stroke(500, 600), ...stroke(500, -600, { from: 520 })])).toEqual([1, -1])
    expect(turns([...stroke(500, 600), { by: -3, at: 505 }, { by: -4, at: 520 }, { by: -2, at: 536 }])).toEqual([1])
  })
  it('a piece that is as long as a notch by chance is still a piece', () => {
    const strokes = new Strokes()
    expect([2, 7, 46, 65, 108, 120, 111, 98, 240, 60, 20, 8].map((by, index) => wheelTurns(strokes, by, index * 16))).toEqual([0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0])
  })
  it('a touch that hardly moves turns nothing', () => {
    expect(turns(stroke(300, 60))).toEqual([])
    expect(turns([...stroke(200, 80), ...stroke(200, 80, { from: 1000 })])).toEqual([])
  })
})

describe('the wheel of a mouse', () => {
  it('turns a page for each notch, however quickly they follow each other, and several when they come at once', () => {
    const strokes = new Strokes()
    expect([120, 120, 120, -120, 360].map((by, index) => wheelTurns(strokes, by, index * 10))).toEqual([1, 1, 1, -1, 3])
  })
})

describe('the wheel with Ctrl', () => {
  /** However little the fingers moved, the browser calls each piece of a pinch a whole notch. */
  const pinch = (scale: number, pieces: number): number => {
    const piece = { deltaY: -100 * Math.log(scale) / pieces, wheelDeltaY: scale > 1 ? 120 : -120 }
    return Array.from({ length: pieces }, () => wheelZoom(piece, false)).reduce((zoom, factor) => zoom * factor, 1)
  }
  it('a pinch makes the page as much larger as the fingers went apart, in however many pieces it comes', () => {
    for (const scale of [1.3, 1.05, 0.8, 3]) for (const pieces of [5, 7, 60]) expect(pinch(scale, pieces)).toBeCloseTo(scale, 6)
  })
  it('a notch of a mouse is a step of a tenth, and three at once are three', () => {
    expect(wheelZoom({ deltaY: -100, wheelDeltaY: 120 }, true)).toBeCloseTo(1.1)
    expect(wheelZoom({ deltaY: 100, wheelDeltaY: -120 }, false)).toBeCloseTo(1 / 1.1)
    expect(wheelZoom({ deltaY: -300, wheelDeltaY: 360 }, true)).toBeCloseTo(1.331)
  })
  it('a notch is one too when nobody saw the key go down, also where Windows scrolls by a single line', () => {
    for (const deltaY of [-100, -33.3]) expect(wheelZoom({ deltaY, wheelDeltaY: 120 }, false)).toBeCloseTo(1.1)
  })
  it('with the key down a fine wheel gets there in smaller steps', () => {
    expect(Array.from({ length: 8 }, () => wheelZoom({ deltaY: -12.5, wheelDeltaY: 15 }, true)).reduce((a, b) => a * b, 1)).toBeCloseTo(1.1)
  })
})
