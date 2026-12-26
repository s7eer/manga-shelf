/** The name over the page of a work: how it is broken into lines, and which shape its head has. */
import { describe, expect, it } from 'vitest'
import { headOf, isRtlName, nameLines } from '../src/renderer/src/site-work/name-lines'

/** Letters nobody has measured: about as wide as the Arabic ones. */
const measure = (text: string): number => text.length * 0.55
const lines = (name: string, wide = 1430, tall = 280) => nameLines(name, { wide, tall, most: 150, lines: 3 }, measure).lines

describe('the lines of a name', () => {
  it('break where a reader pauses, and come out even', () => {
    expect(lines('JoJo no Kimyou na Bouken Part 4: Daiyamondo wa Kudakenai')).toEqual(['JoJo no Kimyou', 'na Bouken Part 4:', 'Daiyamondo wa Kudakenai'])
    expect(lines('Solo Leveling: Ragnarok', 1000)).toEqual(['Solo Leveling:', 'Ragnarok'])
    expect(lines('Shangri-La Frontier', 960)).toEqual(['Shangri-La', 'Frontier'])
    expect(lines('The Long Winter Stories - Part 8 - Lanterns')).toHaveLength(2)
  })
  it('a name of any length fits its room', () => {
    for (const name of ['A', 'Kaijuu Hachigou no Hanashi to Sono Ato no Koto ga Nagaku Tsuzuku Monogatari de Aru Koto wo Shiru Mono wa Sukunai Desu yo ne Hontou ni', 'ملحمة سليل الخوف', '進撃の巨人 外伝 悔いなき選択', 'Donaudampfschifffahrtselektrizitaetenhauptbetriebswerkbauunterbeamtengesellschaft']) {
      for (const wide of [600, 940, 1430, 2380]) {
        const set = nameLines(name, { wide, tall: 280, most: 150, lines: 3 }, measure)
        expect(set.wide, `${name} in ${wide}`).toBeLessThanOrEqual(wide + 1)
        expect(set.lines.length).toBeLessThanOrEqual(3)
        expect(set.size * set.lines.length).toBeLessThanOrEqual(281)
      }
    }
  })
  it('a long name ends with a sign that there is more of it', () => expect(lines(Array.from({ length: 40 }, () => 'word').join(' ')).at(-1)).toMatch(/…$/))
  it('knows on which side a name begins', () => expect(['ملحمة سليل الخوف', 'Shangri-La', '進撃の巨人'].map(isRtlName)).toEqual([true, false, false]))
})

describe('the head of the page', () => {
  const room = { wide: 1430, window: 1600, high: 1000 }
  const shape = (name: string, cover = false, at = room) => { const { shape: is, lines: { length } } = headOf(name, at, cover, measure); return `${is} ${length}` }
  it('has what belongs to it beside a short name, and under a long one', () => {
    expect(shape('Vagabond')).toBe('beside 1')
    expect(shape('Shangri-La Frontier')).toBe('wide 1')
    expect(shape('JoJo no Kimyou na Bouken Part 4: Daiyamondo wa Kudakenai')).toBe('wide 3')
  })
  it('leaves room for everything that can be done in one row, or has the line to itself', () => {
    for (const window of [1280, 1366, 1440, 1536, 1600, 1920]) {
      const wide = window - 170, head = headOf('Vagabond', { wide, window, high: 900 }, false, measure)
      expect([window, head.shape === 'wide' || wide - head.wide >= 663]).toEqual([window, true])
    }
    expect([shape('Vagabond', false, { wide: 1196, window: 1366, high: 768 }), shape('Vagabond', false, { wide: 1750, window: 1920, high: 1040 })]).toEqual(['wide 1', 'beside 1'])
  })
  it('has its cover at the end where there is no wide picture, as high as the words beside it', () => {
    const head = headOf('Solo Leveling: Ragnarok', room, true, measure)
    expect([head.shape, head.lines.length]).toEqual(['cover', 2])
    expect(head.cover).toBeGreaterThanOrEqual(300)
    expect(head.cover).toBeLessThanOrEqual(440)
    expect(head.wide + head.cover * 0.69 + 48).toBeLessThanOrEqual(1431)
  })
  it('grows with a large window: a name that filled the page still does', () => {
    const large = { wide: 2389, window: 2560, high: 1400 }
    for (const [at, least] of [[room, 1380], [large, 2300]] as const) expect(headOf('Shangri-La Frontier', at, false, measure).wide).toBeGreaterThan(least)
    expect(shape('Vagabond', false, large)).toBe('beside 1')
    expect(headOf('Solo Leveling: Ragnarok', large, true, measure).cover).toBeGreaterThan(500)
  })
  it('stands under each other in a narrow window', () => {
    const narrow = { wide: 600, window: 720, high: 560 }
    expect(shape('Vagabond', false, narrow)).toBe('wide 1')
    expect(shape('Solo Leveling: Ragnarok', true, narrow)).toBe('wide 2')
  })
})
