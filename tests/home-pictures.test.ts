/** How Home looks at a picture nobody has looked at before, and how it sets that picture so that its faces can be seen. */
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { findFaces, smallSize, type Face } from '../src/renderer/src/home/faces'
import { behindBook, sideOf, sidesOf, type Seen } from '../src/renderer/src/home/framing'
import { lookByEye, lookFor } from '../src/renderer/src/home/looks'
import { lightFor, lightOf } from '../src/renderer/src/home/number-light'
import { artVars, lightVars } from '../src/renderer/src/home/pic-vars'

type Dot = [number, number, number]
const draw = (width: number, height: number, dot: (x: number, y: number) => Dot): Uint8ClampedArray => {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set([...dot(x, y), 255], (y * width + x) * 4)
  return data
}
/** A drawn face as tall as `size`: hair above and beside it, two eyes, a mouth, a neck. Null outside of it. */
const face = (x: number, y: number, size: number): Dot | null => {
  const a = x / size, b = y / size
  for (const side of [-0.2, 0.2]) if (((a - side) / 0.1) ** 2 + ((b + 0.06) / 0.11) ** 2 < 1) return Math.hypot(a - side + 0.03, b + 0.1) < 0.035 ? [255, 255, 255] : [40, 30, 60]
  if (Math.abs(a) < 0.1 && Math.abs(b - 0.27) < 0.025) return [150, 60, 60]
  if ((a / 0.36) ** 2 + ((b - 0.05) / 0.45) ** 2 < 1 && b > -0.24 + 0.05 * Math.cos(a * 40)) return [250, 222, 200]
  if ((a / 0.52) ** 2 + ((b + 0.12) / 0.62) ** 2 < 1 && b < 0.4) return Math.round(x) % 4 ? [110, 60, 40] : [70, 35, 25]
  return Math.abs(a) < 0.13 && b > 0.3 && b < 0.75 ? [240, 208, 186] : Math.abs(a) < 0.7 && b > 0.62 ? [50, 60, 110] : null
}
const WIDE = smallSize(4.75), TALL = smallSize(0.69)

describe('faces in a picture', () => {
  it('is looked at in as many dots whatever its shape', () => {
    for (const { width, height } of [WIDE, TALL, smallSize(1)]) expect(Math.abs(width * height - 32_000)).toBeLessThan(400)
  })
  it('are found wherever they are, also beside something with far more lines and beside bare skin', () => {
    for (const at of [22, 50, 78]) {
      const [cx, cy] = [WIDE.width * at / 100, WIDE.height * 0.5], away = WIDE.width * (at < 50 ? 0.85 : 0.15), hand = WIDE.width * (at === 50 ? 0.85 : 0.5)
      const [first] = findFaces(draw(WIDE.width, WIDE.height, (x, y) => face(x - cx, y - cy, 40)
        ?? (Math.hypot(x - away, y - cy) < 34 ? ((x * 7 + y * 3) % 5 < 2 ? [20, 20, 20] : [225, 225, 225]) : Math.hypot((x - hand) / 1.6, y - cy) < 13 ? [250, 222, 200] : [90, 150, 210])), WIDE.width, WIDE.height)
      expect(Math.abs(first.x - at), `at ${at}: found at ${first.x}`).toBeLessThan(3)
      expect(Math.abs(first.y - 50)).toBeLessThan(15)
      expect(first.sure).toBeGreaterThan(0.5)
    }
  })
  it('are found on a cover too, below its lettering', () => {
    const [cx, cy] = [TALL.width * 0.62, TALL.height * 0.4]
    const { x, y, faces } = lookFor(draw(TALL.width, TALL.height, (px, py) => face(px - cx, py - cy, 44) ?? (py < 34 && (px >> 3) % 2 && (py >> 2) % 3 ? [200, 30, 40] : [240, 240, 235])), TALL.width, TALL.height)
    expect(Math.abs(x - 62)).toBeLessThan(6)
    expect(Math.abs(y - 40)).toBeLessThan(8)
    expect(faces!.reduce((all, { sure }) => all + sure, 0)).toBeLessThanOrEqual(1.01)
  })
  it('a picture with nothing in it, or a tiny one, breaks nothing', () => {
    for (const [width, height] of [[390, 82], [8, 8], [8, 40]]) for (const { x, y, half, sure } of findFaces(draw(width, height, () => [12, 12, 12]), width, height)) expect([x, y, half, sure].every(Number.isFinite)).toBe(true)
    expect(Number.isFinite(lookFor(draw(390, 82, () => [255, 255, 255]), 390, 82).far[0])).toBe(true)
  })
})

describe('a picture is set', () => {
  const one = (x: number, sure = 1, half = 5, y = 45): Face => ({ x, y, half, sure })
  const seen = (...faces: Face[]): Seen => ({ x: faces[0].x, y: faces[0].y, ratio: 4.75, faces })
  /** The part of the picture that stands free, in hundredths of it. */
  const free = ({ zoom, flip, x }: { zoom: number; flip: boolean; x: number }, black: number, wide = 1, high = 0.21) => {
    const lean = high * 0.169, full = Math.max(wide, high * 4.75) * zoom, middle = flip ? (wide - black - lean / 2) / 2 : (black + lean / 2 + wide) / 2
    const left = Math.min(0, Math.max(wide - full, middle - x / 100 * full))
    return flip ? [-left / full * 100, (wide - black - lean - left) / full * 100] : [(black + lean - left) / full * 100, (wide - left) / full * 100]
  }
  it('with its number where fewer faces may be, when it is not sure of any', () => {
    expect(sideOf(seen(one(30, 0.3), one(70, 0.25), one(85, 0.25)), 1, 0.21, 0.45).flip).toBe(false)
    expect(sideOf(seen(one(70, 0.3), one(30, 0.25), one(15, 0.25)), 1, 0.21, 0.45).flip).toBe(true)
  })
  it('as it is, when no face is in the way', () => {
    expect(sideOf(seen(one(80)), 1, 0.21, 0.45)).toMatchObject({ zoom: 1, flip: false })
    expect(sideOf(seen(one(20)), 1, 0.21, 0.45)).toMatchObject({ zoom: 1, flip: true })
  })
  it('closer, when a face in the middle would be covered, and with two faces side by side when both have room', () => {
    const side = sideOf(seen(one(50)), 1, 0.21, 0.5), [from, to] = free(side, 0.5)
    expect(side.zoom).toBeGreaterThan(1)
    expect(from <= 45.1 && to >= 54.9, `${from} to ${to}`).toBe(true)
    const both = sideOf(seen(one(40, 0.5, 4), one(62, 0.5, 4)), 0.5, 0.168, 0.2), [a, b] = free(both, 0.2, 0.5, 0.168)
    expect(a <= 36.5 && b >= 65.5, `${a} to ${b}`).toBe(true)
  })
  it('with its number on the side that is asked for, as far from the face as it goes', () => {
    expect(sideOf(seen(one(80)), 1, 0.21, 0.45, true)).toMatchObject({ flip: true })
  })
  it('beside another one so that the numbers do not touch, and the one turns that loses less', () => {
    const place = (...faces: Face[]) => ({ seen: seen(...faces), size: { column: 'pair' as const, wide: 0.5, high: 0.168, size: 0.17 }, black: 0.27 })
    // Alone, the left book has its number on the right and the right one on the left.
    expect(sidesOf(place(one(10)), place(one(90))).map(({ flip }) => flip)).not.toEqual([true, false])
    expect(sidesOf(place(one(10, 1)), place(one(90, 0.4))).map(({ flip }) => flip)).toEqual([true, true])
    expect(sidesOf(place(one(10, 0.4)), place(one(90, 1))).map(({ flip }) => flip)).toEqual([false, false])
  })
  it('behind the open book with a face in the gap before it', () => {
    for (const x of [8, 30, 50, 66]) {
      const { left, wide, top } = behindBook(seen(one(x, 1, 3)), false, 560, 1500, 345)
      expect(left + x / 100 * wide, `a face at ${x}`).toBeGreaterThan(560)
      expect(left + x / 100 * wide).toBeLessThan(1500 * 0.625)
      expect(left).toBeLessThanOrEqual(560)
      expect(left + wide).toBeGreaterThanOrEqual(1500)
      expect(top).toBeLessThanOrEqual(0)
    }
    // The likeliest one would lie under the book: then the other one is shown.
    const { left, wide } = behindBook(seen(one(97, 0.55, 3), one(30, 0.4, 3)), false, 560, 1500, 345)
    expect(Math.abs(left + 0.3 * wide - 763)).toBeLessThan(60)
  })
  it('pictures that were set by eye stay as they are', () => {
    const seven = { '126693-MuGVrfQfbEx8': 54.5, '39982-NvKY73cU2h51': 62, '55515-J5JG2JLZqHU1': 47, '30002-3TuoSMl20fUX': 62, '85611-xK7DMNtc0MNZ': 23, '101517-FrJtb3Th3HtF': 20.5, '30013-hbbRZqC5MjYh': 47.6 }
    for (const [name, x] of Object.entries(seven)) {
      const look = lookByEye(`https://s4.anilist.co/file/anilistcdn/media/manga/banner/${name}.jpg`)!
      expect(look).toMatchObject({ x })
      expect(look.faces).toBeUndefined()
      // With a number of two digits on the large tile, and one of three in a pair: as in 1.9.5.
      const [large, small] = [sideOf({ ...look, ratio: 4.75 }, 1, 1 / 4.75, 0.475), sideOf({ ...look, ratio: 4.75 }, 0.55, 0.168, 0.33)]
      expect([large, small].map(({ zoom, flip }) => [zoom.toFixed(2), flip]), name).toEqual(BEFORE[name])
    }
  })
})
/** How 1.9.5 set them. */
const BEFORE: Record<string, [string, boolean][]> = {
  '126693-MuGVrfQfbEx8': [['1.10', false], ['1.00', false]],
  '39982-NvKY73cU2h51': [['1.00', false], ['1.00', false]],
  '55515-J5JG2JLZqHU1': [['1.15', true], ['1.00', true]],
  '30002-3TuoSMl20fUX': [['1.00', false], ['1.00', false]],
  '85611-xK7DMNtc0MNZ': [['1.00', true], ['1.00', true]],
  '101517-FrJtb3Th3HtF': [['1.00', true], ['1.00', true]],
  '30013-hbbRZqC5MjYh': [['1.15', true], ['1.00', true]]
}

describe('the light in a number', () => {
  /** Black on the left, a mid blue in the middle, white on the right. */
  const light = lightOf(draw(WIDE.width, WIDE.height, (x) => (x < WIDE.width * 0.5 ? [6, 6, 8] : x < WIDE.width * 0.75 ? [70, 110, 190] : [250, 250, 250])), WIDE.width, WIDE.height)
  const brightness = (colour: string): number => { const [r, g, b] = colour.match(/\d+/g)!.map(Number); return (0.299 * r + 0.587 * g + 0.114 * b) / 255 }
  const digits = { count: 2, wide: 0.45, high: 0.21 }
  const over = (flip: boolean) => lightFor(light, 4.75, { zoom: 1, flip, x: 50, y: 45 }, 1, 1 / 4.75, 0.466, digits)
  it('knows how bright each part of a picture is, and one colour of its own', () => {
    const rows = light.squares.length / light.across
    expect(Number.isInteger(rows)).toBe(true)
    expect(light.squares.length).toBeLessThan(400)
    expect([light.squares[0], light.squares[light.across - 1]]).toEqual(['1', 'y'])
    expect(light.own).toBe('rgb(70 110 190)')
    expect(lightOf(new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255]), 2, 1).own).toBe('rgb(185 190 200)')
  })
  it('is enough where the picture is black just there, however bright the rest of it is', () => {
    const { raise, dodge } = over(false)
    // As the page lays it over the picture: screen first, then dodge.
    expect((1 - (1 - brightness('6 6 8')) * (1 - brightness(raise))) / (1 - dodge / 100)).toBeGreaterThan(0.33)
    // It is the work's own colour still.
    const [r, , b] = raise.match(/\d+/g)!.map(Number)
    expect(b).toBeGreaterThan(r)
  })
  it('leaves a picture that is bright enough as it is', () => {
    const { raise, dodge } = over(true)
    expect(dodge).toBe(0)
    expect(brightness(raise)).toBeLessThan(0.15)
  })
  it('does not break on a cover, on a number with a letter or on a picture of one dot', () => {
    for (const [width, height] of [[TALL.width, TALL.height], [1, 1]]) {
      const { raise, dodge } = lightFor(lightOf(draw(width, height, () => [0, 0, 0]), width, height), width / height, { zoom: 1.3, flip: true, x: 90, y: 5 }, 0.4, 0.168, 0.3, { count: 4, wide: 0.284, high: 0.1 })
      expect(raise).toMatch(/^rgb\(\d+ \d+ \d+\)$/)
      expect(dodge).toBeGreaterThan(0)
    }
  })
})

describe('what the rules of a picture have to be told', () => {
  const STYLES = resolve(import.meta.dirname, '../src/renderer/src/styles')
  const sheets = new Map(readdirSync(STYLES).filter((name) => name.endsWith('.css')).map((name) => [name, readFileSync(join(STYLES, name), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')]))
  const names = (text: string, pattern: RegExp): Set<string> => new Set([...text.matchAll(pattern)].map(([, name]) => name))
  it('is all of what they ask for and no stylesheet sets', () => {
    // The calendar went on giving a value that Home had given another name: a black hole stood where the day of its works was.
    const rules = [...sheets.get('home.css')!.matchAll(/(?:^|\n)([^{}\n]*\.pic\b[^{}]*)\{([^{}]*)\}/g)].filter(([, selector]) => !selector.includes('.came')).map(([, , body]) => body).join('\n')
    const set = names([...sheets.values()].join('\n'), /[{;\s](--[\w-]+)\s*:/g)
    // The turn in which the pictures come is not of the picture.
    const asked = [...names(rules, /var\((--[\w-]+)\)/g)].filter((name) => !set.has(name) && name !== '--turn')
    const art = { url: 'x', ratio: 4.75, x: 40, y: 45, isCover: false, far: [70, 45] as [number, number], ...lightOf(draw(WIDE.width, WIDE.height, () => [90, 60, 40]), WIDE.width, WIDE.height) }
    const given = { ...artVars(art), ...lightVars(art, '24', { wide: 1, high: 0.25, size: 0.3 }, { zoom: 1, flip: false, x: 40, y: 45 }) }
    expect(asked.sort()).toEqual(Object.keys(given).sort())
    expect(asked).toContain('--raise')
    // Without a picture there is nothing to look through.
    expect(lightVars(null, '24', { wide: 1, high: 0.25, size: 0.3 }, { zoom: 1, flip: false, x: 50, y: 50 })).toEqual({})
  })
})
