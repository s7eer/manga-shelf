/** The designs and the colours of the app: whatever is chosen can be read (docs/design-system.md, "Designs"). */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { lookOf, readLook, USUAL_LOOK } from '../src/shared/look/choice'
import { contrast, leastContrast, luminance, mainColour, typedColour } from '../src/shared/look/colour'
import { COLOURS, DESIGNS, designOf, INK } from '../src/shared/look/designs'
import { FOR_MARKS, FOR_WORDS, paletteAround, paletteOf } from '../src/shared/look/palette'
import { lightOver } from '../src/renderer/src/strips/cut-number'
import { lightFor, type Light, type NumberLight } from '../src/renderer/src/home/number-light'

const HARD = ['#ffff00', '#ffffff', '#000000', '#808080', '#767676', '#0000ff', '#00ff00', '#ff0000', '#00ffff', '#ff00ff', '#f5f6f8', '#fcf8ef', '#08090b', '#1e2128', '#7a5c00', '#c0ffc0', '#2b0000']
/** Every grey, and all around the colours in steps. */
const ALL = [...HARD, ...COLOURS.map(({ colour }) => colour), ...DESIGNS.map(({ colour }) => colour),
  ...Array.from({ length: 5 ** 3 }, (_, at) => `#${[at % 5, Math.floor(at / 5) % 5, Math.floor(at / 25)].map((part) => Math.round(part * 63.75).toString(16).padStart(2, '0')).join('')}`)]

describe.each(DESIGNS)('$name', (design) => {
  const { ground } = design, grounds = [ground.bg, ground.surface, ground.raised]

  it('has words that can be read', () => {
    for (const words of [ground.text, ground.soft, ground.muted]) expect(leastContrast(words, grounds)).toBeGreaterThanOrEqual(FOR_WORDS)
    expect(contrast(ground.on, ground.text)).toBeGreaterThanOrEqual(FOR_WORDS)
    expect(contrast(ground.on, ground.press)).toBeGreaterThanOrEqual(FOR_WORDS)
    expect(contrast(ground.dim, ground.bg)).toBeGreaterThanOrEqual(FOR_MARKS)
    const { '--leaf': leaf, '--gold': gold } = paletteOf(design)
    for (const colour of [leaf, gold]) expect(leastContrast(colour, grounds)).toBeGreaterThanOrEqual(FOR_WORDS)
    expect(contrast(gold, ground.on)).toBeGreaterThanOrEqual(FOR_WORDS)
  })

  it('makes any colour readable, on the page and around a page that is read', () => {
    const faults = ALL.flatMap((colour) => {
      const check = (name: string, on: string[], values: ReturnType<typeof paletteOf>) => {
        const { '--accent': mark, '--accent-plate': plate, '--on-accent': words, '--accent-soft': soft, '--accent-deep': deep } = values
        return [
          leastContrast(mark, on) < FOR_MARKS && 'mark', contrast(words, mark) < FOR_MARKS && 'sign on a mark',
          contrast(words, plate) < FOR_WORDS && 'words on it', leastContrast(soft, [...on, deep]) < FOR_WORDS && 'as words', leastContrast(plate, [on[0]]) < FOR_MARKS && 'plate'
        ].filter(Boolean).map((fault) => `${name} ${colour}: ${fault}`)
      }
      return [...check(design.name, grounds, paletteOf({ ground, colour })), ...check('on black', ['#000000', INK.ground.surface], paletteAround({ ground, colour }))]
    })
    expect(faults).toEqual([])
  })

  it('says in red what went wrong, whatever was chosen', () => {
    const red = paletteOf(design)['--red'], [r, g, b] = [1, 3, 5].map((at) => parseInt(red.slice(at, at + 2), 16))
    expect(r).toBeGreaterThan(Math.max(g, b) * 2.5)
    expect(leastContrast(red, [ground.bg, ground.surface, ground.raised])).toBeGreaterThanOrEqual(FOR_WORDS)
    expect(leastContrast(paletteOf(design)['--red-soft'], [...grounds, paletteOf(design)['--maroon']])).toBeGreaterThanOrEqual(FOR_WORDS)
    for (const colour of HARD) expect(paletteOf({ ground, colour })['--red']).toBe(red)
  })
})

it('the first design is the one that stands in system.css', () => {
  const css = readFileSync(join(__dirname, '../src/renderer/src/styles/system.css'), 'utf8')
  const there = new Map([...css.matchAll(/^ {2}(--[\w-]+): ([^;]+);/gm)].map(([, name, value]) => [name, value]))
  for (const [name, value] of Object.entries(paletteOf(INK))) expect(`${name} ${there.get(name)}`).toBe(`${name} ${value}`)
})

it('every design has the same values, a name and an id of its own', () => {
  expect(new Set(DESIGNS.flatMap(({ id, name }) => [id, name])).size).toBe(DESIGNS.length * 2)
  for (const design of DESIGNS) expect(Object.keys(paletteOf(design))).toEqual(Object.keys(paletteOf(INK)))
})

/** What CSS makes of a grey of the picture under a number: screen or multiply with one layer, then dodge or burn. */
function under(value: number, { raise, dodge, sink, burn }: NumberLight, light: boolean): string {
  const parts = (light ? sink : raise).match(/\d+/g)!.map((part) => Number(part) / 255)
  const made = parts.map((part) => (light ? 1 - Math.min(1, (1 - value * part) / (1 - burn / 100)) : Math.min(1, (1 - (1 - value) * (1 - part)) / (1 - dodge / 100))))
  return `#${made.map((part) => Math.round(part * 255).toString(16).padStart(2, '0')).join('')}`
}
describe('a number cut out of a picture', () => {
  const picture = (of: (x: number, y: number) => number, own: string): Light => ({ across: 20, squares: Array.from({ length: 300 }, (_, at) => Math.round(of(at % 20, Math.floor(at / 20)) * 35).toString(36)).join(''), own })
  const OWN = ['rgb(255 255 0)', 'rgb(0 255 255)', 'rgb(0 255 0)', 'rgb(0 0 255)', 'rgb(255 90 40)', 'rgb(185 190 200)', 'rgb(40 20 60)']
  const KINDS: [string, (x: number, y: number) => number, number[]][] = [
    ['white', () => 1, [1]], ['black', () => 0, [0]], ['grey', () => 0.5, [0.5]], ['pale', () => 0.86, [0.86]],
    ['half white, half black', (x) => (x < 10 ? 1 : 0), [0, 1]]
  ]
  const lights = (light: Light): [string, NumberLight][] => [
    ['strips', lightOver(light, { left: 0, top: 0, wide: 200, high: 150 }, { left: 0, top: 0, wide: 200, high: 150 })],
    ['Home', lightFor(light, 20 / 15, { zoom: 1, flip: false, x: 50, y: 50 }, 200, 150, 200, { count: 4, wide: 200, high: 150 })]
  ]
  it.each(DESIGNS.filter(({ ground }) => ground.light))('stands out from the page of $name', ({ ground }) => {
    const faults = OWN.flatMap((own) => KINDS.flatMap(([kind, of, values]) => lights(picture(of, own)).flatMap(([where, light]) =>
      values.map((value) => contrast(under(value, light, true), ground.bg)).filter((found) => found < FOR_MARKS).map((found) => `${where}, ${kind}, ${own}: ${found.toFixed(2)}`))))
    expect(faults).toEqual([])
  })
  it('a line of white in a dark picture is no hole in the number', () => {
    for (const own of OWN) for (const [, light] of lights(picture((x) => (x === 9 ? 1 : 0.1), own))) expect(contrast(under(1, light, true), '#f5f6f8')).toBeGreaterThan(1.7)
  })
  it('keeps the picture: a dark one is hardly touched, and light and dark in it stay apart', () => {
    for (const [, light] of lights(picture((x) => (x < 10 ? 1 : 0), 'rgb(185 190 200)'))) expect(luminance(under(1, light, true))).toBeGreaterThan(luminance(under(0, light, true)) + 0.1)
    for (const [, { burn }] of lights(picture(() => 0.1, 'rgb(185 190 200)'))) expect(burn).toBe(0)
  })
})

describe('what was chosen', () => {
  it('is read out of a file with whatever stands in it', () => {
    for (const raw of [undefined, null, 'ink', 5, [], {}, { design: 'gone', light: 7, dark: '', colour: 'red', follow: 'yes', own: '#12' }]) expect(readLook(raw)).toEqual(USUAL_LOOK)
    const choice = { design: 'paper', follow: true, light: 'paper', dark: 'night', colour: '#12ab9f', own: '#12ab9f' }
    expect(readLook(choice)).toEqual(choice)
  })
  it('follows Windows with one design for light and one for dark', () => {
    const choice = { ...USUAL_LOOK, design: 'gold', light: 'paper', dark: 'matcha' }
    const on = (follow: boolean, dark: boolean) => lookOf({ ...choice, follow }, dark, { windows: null, work: null }).id
    expect([on(false, true), on(false, false)]).toEqual(['gold', 'gold'])
    expect([on(true, true), on(true, false)]).toEqual(['matcha', 'paper'])
  })
  it('takes the colour from where it was chosen, and that of the design where there is none', () => {
    const night = designOf('night')!, of = (colour: typeof USUAL_LOOK.colour, windows: string | null = '#123456', work: string | null = '#654321') => lookOf({ ...USUAL_LOOK, design: 'night', colour }, true, { windows, work }).colour
    expect([of('design'), of('windows'), of('work'), of('#abcdef')]).toEqual([night.colour, '#123456', '#654321', '#abcdef'])
    expect([of('windows', null), of('work', '#123456', null)]).toEqual([night.colour, night.colour])
  })
  it('understands a typed colour', () => {
    expect(['#FF8800', 'f80', ' ff8800 ', '#f8', 'red', '', '#ff88001'].map(typedColour)).toEqual(['#ff8800', '#ff8800', '#ff8800', null, null, null, null])
  })
})

describe('the colour of a picture', () => {
  const picture = (...parts: [number, number[]][]): Uint8ClampedArray => new Uint8ClampedArray(parts.flatMap(([count, colour]) => Array.from({ length: count }, () => [...colour, 255]).flat()))
  const channels = (hex: string | null) => [1, 3, 5].map((at) => parseInt(hex!.slice(at, at + 2), 16))
  it('is the one most of its colourful parts share', () => {
    const [r, g, b] = channels(mainColour(picture([700, [250, 250, 250]], [200, [30, 60, 200]], [60, [220, 40, 40]])))
    expect(b).toBeGreaterThan(Math.max(r, g) * 1.4)
    const red = channels(mainColour(picture([300, [200, 20, 30]], [100, [200, 30, 20]])))
    expect(red[0]).toBeGreaterThan(Math.max(red[1], red[2]) * 1.8)
  })
  it('is none in black and white', () => expect(mainColour(picture([500, [255, 255, 255]], [300, [0, 0, 0]], [200, [120, 121, 119]]))).toBeNull())
})
