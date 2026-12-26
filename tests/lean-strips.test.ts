/** Leaning strips: how they share a row and a wall, where a picture lies in one, and the numbers cut out of it. */
import { describe, expect, it } from 'vitest'
import { widthOf } from '../src/renderer/src/home/day-page'
import type { Face } from '../src/renderer/src/home/faces'
import { lightOf } from '../src/renderer/src/home/number-light'
import { digitsOf, LINE, lightOver, numberSize } from '../src/renderer/src/strips/cut-number'
import { opensOf, pictureBehind, pictureInRuler, pictureInStrip, slipOf } from '../src/renderer/src/strips/strip-picture'
import { boneRows, GAP, highOf, inFirstRow, LEADER, perRow, rowPlan, wallRows, type Room, type Slot, type StripWork, type WallGroup } from '../src/renderer/src/strips/strip-rows'

const work = (key: string): StripWork => ({ key, name: `Work ${key}`, cover: `${key}.webp`, number: '12' })
const works = (count: number, name = 'w'): StripWork[] => Array.from({ length: count }, (_, i) => work(`${name}${i}`))
const slot = (key: string, weight?: number): Slot => ({ kind: 'work', key, work: work(key), ...(weight ? { weight } : {}) })
/** From the smallest window of the app to a large screen: beside the rail, without its margin and a scroll bar. */
const ROOMS: Room[] = [[720, 560], [1100, 700], [1600, 1000], [1920, 1080], [2560, 1400]].map(([wide, high]) => ({ wide: wide - (wide <= 1000 ? 76 : 88) - 24 - 15, high }))
const [SMALL, , USUAL] = ROOMS
const face = (x: number, y: number, sure = 1, half = 5): Face => ({ x, y, half, sure })

describe('one row', () => {
  it('fills the room beside the lean of its last strip, and the heavier one is wider', () => {
    const { places, wide, high, long } = rowPlan([slot('a', 2.1), slot('b', 1.5), { kind: 'line', key: 'here', words: 'You were here' }, slot('c'), slot('d')], USUAL, 'tall')
    expect(long).toBe(false)
    expect(wide).toBeCloseTo(USUAL.wide, 5)
    expect(places.reduce((all, place) => all + place.wide, 0) + GAP * 4 + slipOf(high) + 2).toBeCloseTo(wide, 5)
    expect(places[0].wide / places[3].wide).toBeCloseTo(2.1, 5)
    expect(places.map(({ leads }) => leads)).toEqual([true, false, false, false, false])
  })
  it('goes on past the edge of a small window instead of getting thin', () => {
    const plan = rowPlan(Array.from({ length: 7 }, (_, i) => slot(`s${i}`)), SMALL, 'tall')
    expect(plan.long).toBe(true)
    expect(plan.wide).toBeGreaterThan(SMALL.wide)
    expect(Math.min(...plan.places.map(({ wide }) => wide))).toBeGreaterThanOrEqual(130)
  })
  it('does not blow up a single strip, and has room for none', () => {
    expect(rowPlan([slot('a')], USUAL, 'low').places[0].wide).toBeLessThan(220)
    expect(rowPlan([], USUAL, 'low').places).toEqual([])
  })
  it('has room for as many as are said to fit', () => {
    for (const room of ROOMS.slice(1)) expect(rowPlan(Array.from({ length: inFirstRow(room) }, (_, i) => slot(`s${i}`)), room, 'tall').long).toBe(false)
  })
  it('is never higher than the screen allows', () => {
    for (const { high } of ROOMS) expect(highOf('tall', high)).toBeLessThanOrEqual(high * 0.36)
  })
})

describe('a wall', () => {
  const day = (key: string, known: number, rest = 0, more: Partial<WallGroup> = {}): WallGroup => ({ key, name: key, known: works(known, `${key}-k`), rest: works(rest, `${key}-r`), ...more })
  const keysOf = (rows: ReturnType<typeof wallRows>) => rows.flatMap(({ slots }) => slots.flatMap((one) => (one.kind === 'work' ? one.key : [])))
  it.each(ROOMS)('shows every known work once and in its order, in a window with $wide px', (room) => {
    const groups = [day('today', 24, 18), day('yesterday', 11, 9), day('week', 40)], rows = wallRows(groups, room)
    const known = groups.flatMap((group) => group.known.map(({ key }) => key)), shown = keysOf(rows)
    expect(shown.filter((key) => key.includes('-k'))).toEqual(known)
    expect(new Set(shown).size).toBe(shown.length)
    for (const { slots } of rows) expect(rowPlan(slots, room, 'low').wide).toBeLessThanOrEqual(room.wide + 1)
  })
  it('lets the best known work of a day lead, nearly twice as wide, and names the day over it', () => {
    const [first] = wallRows([day('Today', 30, 4)], USUAL)
    expect(first.slots[0]).toMatchObject({ kind: 'work', key: 'Today-k0', weight: LEADER, over: 'Today' })
    expect(first.slots.slice(1).some((one) => 'weight' in one || one.over)).toBe(false)
  })
  it.each(ROOMS)('gives the name of a day no more room than there is up to the next one, in a window with $wide px', (room) => {
    const named = (groups: WallGroup[]): { name: string; from: number; room?: number }[] => {
      const { places } = rowPlan(wallRows(groups, room)[0].slots, room, 'low'), from = places.map((_, at) => places.slice(0, at).reduce((all, { wide }) => all + wide + GAP, 0))
      return places.flatMap(({ slot }, at) => (slot.over ? [{ name: slot.over, from: from[at], room: places[at].room }] : []))
    }
    const [first, second, ...others] = named([day('Since yesterday', 1), day('This week', 1), day('Before', 30)])
    expect([first.name, second.name]).toEqual(['Since yesterday', 'This week'])
    expect(first.room).toBeLessThan(second.from - first.from)
    // Its longest word ends before the next name begins: 17 px high, behind the line that goes down to the strip.
    expect(widthOf('yesterday') * 17 + 11).toBeLessThan(second.from - first.from)
    // Behind the last one there is nothing.
    expect((others.at(-1) ?? second).room).toBeUndefined()
    // The red line is no place for a name either.
    const { places } = rowPlan([{ ...slot('a'), over: 'Since yesterday' }, { kind: 'line', key: 'here' }, slot('b')], room, 'low')
    expect(places[0].room).toBeLessThan(places[0].wide + GAP)
  })
  it('has no leader on a day with few works, after the red line, or where nobody wants one', () => {
    const leads = (group: WallGroup) => wallRows([group], USUAL)[0].slots.some((one) => 'weight' in one)
    expect([leads(day('a', 4)), leads(day('b', 30, 0, { line: {} })), leads(day('c', 30, 0, { leads: false }))]).toEqual([false, false, false])
  })
  it('fills a row with works few know and keeps the others behind one plate, with their number', () => {
    const per = perRow(USUAL), rows = wallRows([day('Today', per - 3, 20, { count: 30, leads: false })], USUAL)
    expect(rows).toHaveLength(1)
    const plate = rows[0].slots.at(-1)!
    expect(plate).toMatchObject({ kind: 'rest', count: 28 })
    expect(plate.kind === 'rest' && plate.covers[0]).toBe('Today-r2.webp')
    expect(plate.kind === 'rest' && plate.covers).toHaveLength(20)
  })
  it('begins a day in the row of the last one only while a good part of that is empty', () => {
    const per = perRow(USUAL)
    expect(wallRows([day('a', 3), day('b', 3)], USUAL)).toHaveLength(1)
    expect(wallRows([day('a', per - 1), day('b', 3)], USUAL)).toHaveLength(2)
  })
  it('keeps the rows that stand when more works come behind them', () => {
    const list = works(200), few = wallRows([{ key: 'all', known: list.slice(0, 60) }], USUAL, { more: true }), many = wallRows([{ key: 'all', known: list }], USUAL, { more: true })
    expect(many.slice(0, few.length)).toEqual(few)
    expect(rowPlan(few.at(-1)!.slots, USUAL, 'low').wide).toBeCloseTo(USUAL.wide, 5)
  })
  it('begins a row of its own where a day goes on below, and shows only full ones while more is on its way', () => {
    const per = perRow(USUAL), open = day('week', 3, 0), on = (known: number, rest = 0) => day('week+1', known, rest, { apart: true, leads: false })
    const lengths = (groups: WallGroup[], more: boolean) => wallRows(groups, USUAL, { more }).map(({ slots }) => slots.length)
    expect(lengths([open, on(per * 2 + 4, 9)], true)).toEqual([3, per, per])
    expect(lengths([open, on(4, 9)], true)).toEqual([3])
    expect(lengths([open, on(4, 9)], false)).toEqual([3, per])
    expect(lengths([open, on(4, 9), day('before', 3)], true)).toEqual([3, per, 3])
  })
  it('leaves out a day without works, and says where nothing is known yet what will stand there', () => {
    expect(wallRows([day('a', 0), day('b', 0, 0)], USUAL)).toEqual([])
    const bones = boneRows(USUAL, 2, { name: 'Today' })
    expect(bones[0].slots[0]).toMatchObject({ kind: 'bone', weight: LEADER, over: 'Today' })
    for (const { slots } of bones) expect(rowPlan(slots, USUAL, 'low').wide).toBeCloseTo(USUAL.wide, 5)
  })
})

describe('a picture in a strip', () => {
  const SHAPES = [{ wide: 290, high: 350, below: 72 }, { wide: 113, high: 180, below: 36 }, { wide: 80, high: 67, below: 26 }, { wide: 505, high: 400, below: 90 }]
  it.each([0.45, 0.68, 1, 1.78, 4.75])('covers the strip and what is cut out under it, whatever its shape (%f)', (ratio) => {
    for (const shape of SHAPES) for (const at of [face(2, 2), face(50, 30), face(98, 97)]) {
      const { left, top, wide, high } = pictureInStrip({ x: at.x, y: at.y, ratio, faces: [at] }, shape)
      expect(left).toBeLessThanOrEqual(0)
      expect(top).toBeLessThanOrEqual(0)
      expect(left + wide).toBeGreaterThanOrEqual(shape.wide + slipOf(shape.high) - 0.01)
      expect(top + high).toBeGreaterThanOrEqual(shape.high + shape.below - 0.01)
      expect(wide / high).toBeCloseTo(ratio, 5)
    }
  })
  it('shows the face, also one far aside', () => {
    const shape = SHAPES[0], slip = slipOf(shape.high)
    for (const x of [8, 36, 74, 92]) {
      const { left, top, wide, high } = pictureInStrip({ x, y: 40, ratio: 4.75, faces: [face(x, 40)] }, shape), at = left + x / 100 * wide, foot = slip * (1 - (top + 0.4 * high) / shape.high)
      expect(at).toBeGreaterThan(foot)
      expect(at).toBeLessThan(foot + shape.wide)
    }
  })
  it('shows one panel of a picture that is made of several', () => {
    for (const shape of SHAPES) {
      const { left, wide } = pictureInStrip({ x: 42.3, y: 45, part: 0.157, ratio: 4.75 }, shape), reach = 0.157 / 2 * wide, middle = left + 0.423 * wide
      expect(middle - reach).toBeLessThan(12)
      expect(middle + reach).toBeGreaterThan(shape.wide + slipOf(shape.high) - 12)
    }
  })
  it('opens over what the picture still has at its sides, and no further', () => {
    const shape = SHAPES[1], tight = pictureInStrip({ x: 50, y: 30, ratio: 0.68 }, shape), roomy = pictureInStrip({ x: 50, y: 30, ratio: 4.75 }, shape)
    expect(opensOf(tight, shape).left + opensOf(tight, shape).right).toBeLessThan(20)
    expect(opensOf(roomy, shape)).toEqual({ left: 96, right: 96 })
  })
  it('lies in a ruler where there are chapters, with its face in the longest stretch', () => {
    const box = pictureInRuler({ x: 30, y: 20, ratio: 4.75, faces: [face(30, 20)] }, [[0, 40], [620, 1430]], 230)
    expect(box.left).toBeLessThanOrEqual(0)
    expect(box.left + box.wide).toBeGreaterThanOrEqual(1430 + slipOf(230) - 0.01)
    const at = box.left + 0.3 * box.wide
    expect(at < 40 || at > 420).toBe(true)
    // Its head is not cut off.
    expect(box.top + 0.2 * box.high).toBeGreaterThan(20)
  })
})

describe('a number cut out of a picture', () => {
  it('is as large as its strip allows, and ends before the next one', () => {
    for (const { wide, high } of [{ wide: 113, high: 180 }, { wide: 144, high: 350 }, { wide: 80, high: 67 }]) for (const text of ['5', '31.5', '1343', '10234']) {
      const size = numberSize(text, wide, digitsOf(high, wide))
      expect(size).toBeGreaterThanOrEqual(18)
      if (size > 18) expect(widthOf(text) * size).toBeLessThanOrEqual(wide * 0.81)
    }
    expect(numberSize('291', 290, 50, true)).toBeGreaterThan(numberSize('291', 290, 50))
  })
  const picture = (dot: (x: number, y: number) => number) => {
    const data = new Uint8ClampedArray(60 * 88 * 4)
    for (let y = 0; y < 88; y++) for (let x = 0; x < 60; x++) data.set([dot(x, y), dot(x, y), dot(x, y), 255], (y * 60 + x) * 4)
    return lightOf(data, 60, 88)
  }
  const [box, part] = [{ left: 0, top: -190, wide: 150, high: 220 }, { left: 0, top: 0, wide: 74, high: 24 }]
  const raised = (raise: string) => { const [r, g, b] = raise.match(/\d+/g)!.map(Number); return (0.299 * r + 0.587 * g + 0.114 * b) / 255 }
  it('is light enough to be read over the blackest picture', () => {
    const { raise, dodge } = lightOver(picture(() => 0), box, part)
    // What is seen of black: `raise` alone, made brighter by `dodge`. 3 : 1 against the page is .10 of light, .35 as a value.
    expect(raised(raise) / (1 - dodge / 100)).toBeGreaterThan(0.4)
  })
  it('leaves a bright picture as it is, and looks only at what lies under it', () => {
    expect(lightOver(picture(() => 250), box, part).dodge).toBe(0)
    const dark = lightOver(picture((_, y) => (y > 70 ? 10 : 250)), box, part), bright = lightOver(picture((_, y) => (y > 70 ? 250 : 10)), box, part)
    expect(dark.dodge).toBeGreaterThan(bright.dodge)
  })
  it('stands alone with the face in the middle of it', () => {
    const { left, top, wide, high } = pictureBehind({ x: 40, y: 30, ratio: 0.68, faces: [face(40, 30)] }, 120, 50)
    expect([left <= 0, left + wide >= 120, top <= 0, top + high >= 50]).toEqual([true, true, true, true])
    expect(top + 0.3 * high).toBeCloseTo(25, 0)
    expect(LINE).toBeLessThan(1)
  })
})
