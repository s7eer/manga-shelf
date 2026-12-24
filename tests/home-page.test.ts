/** The rules of the front page of the day: names, numbers, sizes, days and what is new. */
import { describe, expect, it } from 'vitest'
import type { Chapter, Library, Series } from '../src/shared/types'
import { clockOf, closedAt, dayOf, daysAgo, frontRow, hasCorner, inkOf, nearness, setName, shortNumber, shortTitle, sideOf, sidesOf, wallOf, widthOf } from '../src/renderer/src/home/day-page'
import { homeNews, isOpenNow } from '../src/renderer/src/home/home-news'
import { lightOf, lookByEye, lookFor } from '../src/renderer/src/home/looks'
import { nextUp } from '../src/shared/next-up'

const chapter = (number: number, label = `Chapter ${number}`): Chapter => ({ key: String(number), number, label, file: `${number}`, variants: [] })
const series = (id: string, count: number, more: Partial<Series> = {}): Series => ({
  id, title: id, rootPath: `F:/${id}`, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, chapters: Array.from({ length: count }, (_, i) => chapter(i + 1)), ...more
})
const library = (all: Series[], more: Partial<Library> = {}): Library => ({ version: 1, series: all, progress: {}, read: {}, bookmarks: {}, readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 }, followed: [], news: [], ...more })
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime()
const NOW = at(24, 12)

describe('the name in front', () => {
  it('stands as large as its room allows, and on more lines only where that makes it clearly bigger', () => {
    const one = setName('One Piece', 560, 190, 120)
    expect(one.lines).toEqual(['One Piece'])
    expect(one.wide).toBeLessThanOrEqual(560.5)
    const slime = setName('That Time I Got Reincarnated as a Slime', 560, 190, 120)
    expect(slime.lines.length).toBeGreaterThan(1)
    expect(slime.size * slime.lines.length).toBeLessThanOrEqual(190.5)
    for (const line of slime.lines) expect((inkOf(line) - 0.012 * line.length) * slime.size).toBeLessThanOrEqual(560.5)
  })
  it('cuts the endless name of a light novel, and an empty one breaks nothing', () => {
    const long = setName('word '.repeat(40), 560, 190, 120)
    expect(long.lines.join(' ').endsWith('…')).toBe(true)
    expect(setName(' ', 560, 190, 120).lines).toHaveLength(1)
  })
  it('knows the part of a long story by its own name, and touches no other', () => {
    expect(shortTitle("JoJo's Bizarre Adventure - Part 8 - Jojolion")).toBe('Jojolion')
    expect(shortTitle("JoJo's Bizarre Adventure: Part 8 - Jojolion")).toBe('Jojolion')
    for (const title of ['Tokyo Ghoul:re', 'Solo Leveling: Ragnarok', 'Berserk: The Flame Dragon Knight', 'Part 5']) expect(shortTitle(title)).toBe(title)
  })
})

describe('the numbers', () => {
  it('are short, also where a chapter has a letter or only a name', () => {
    expect(shortNumber(chapter(73))).toBe('73')
    expect(shortNumber(chapter(31.5))).toBe('31.5')
    expect(shortNumber(chapter(0, '0A - الفارس الأسود'))).toBe('0A')
    expect(shortNumber(chapter(41, 'الفصل 41: باب 41'))).toBe('41')
    expect(shortNumber(chapter(NaN, 'Extra: Rain'))).toBeNull()
  })
  it('are measured like the letters of the display face', () => {
    expect(widthOf('10')).toBeCloseTo((588 + 917 - 50) / 1000)
    expect(widthOf('')).toBe(0)
  })
  it('never stand on the face: it is on the other side, or the picture comes closer', () => {
    for (const x of [5, 20, 35, 50, 65, 80, 95]) for (const black of [0.2, 0.35, 0.5]) {
      const { zoom, flip } = sideOf({ x, ratio: 4.75 }, 1, 0.21, black)
      expect(zoom).toBeGreaterThanOrEqual(1)
      const lean = 0.21 * 0.169, full = Math.max(1, 0.21 * 4.75) * zoom, free = 1 - black - lean
      const middle = flip ? (1 - black - lean / 2) / 2 : (black + lean / 2 + 1) / 2
      const face = Math.min(0, Math.max(1 - full, middle - x / 100 * full)) + x / 100 * full
      const half = Math.min(0.075 * full, free / 2)
      if (zoom < 1.3) expect(flip ? face + half <= free + 0.002 : face - half >= black + lean - 0.002).toBe(true)
    }
  })
})

describe('two books on one line', () => {
  const place = (x: number, wide: number, digits: number) => ({ seen: { x, ratio: 4.75 }, size: { column: 'pair' as const, wide, high: 0.168, size: 0.17 }, black: digits * 0.15 + 0.016 })
  it('never have their numbers side by side: 848 and 73 were read as 84,873', () => {
    for (let a = 5; a < 100; a += 5) for (let b = 5; b < 100; b += 5) {
      const [left, right] = sidesOf(place(a, 0.58, 3), place(b, 0.42, 2))
      expect(left.flip && !right.flip, `faces at ${a} and ${b}`).toBe(false)
    }
  })
  it('the right one turns, and a book that is fine as it is stays', () => {
    expect(sidesOf(place(20, 0.58, 3), place(47, 0.42, 2)).map(({ flip }) => flip)).toEqual([true, true])
    expect(sidesOf(place(80, 0.58, 3), place(80, 0.42, 2)).map(({ flip }) => flip)).toEqual([false, false])
  })
})

describe('the wall', () => {
  const books = (count: number) => Array.from({ length: count }, (_, i) => ({ no: String((i + 1) * 37) }))
  it('holds one large book, two under it, and fills the side when little came out', () => {
    expect([wallOf(books(6), 0), wallOf(books(6), 2), wallOf(books(6), 4)].map(({ pair, beside }) => [pair.length, beside.length])).toEqual([[2, 2], [2, 1], [2, 0]])
    expect(wallOf([], 3)).toEqual({ first: null, pair: [], beside: [] })
    expect(wallOf(books(1), 0).pair).toHaveLength(0)
    expect(wallOf(books(2), 0)).toMatchObject({ pair: [], beside: [{}] })
  })
  it('gives two books on one line digits of the same size, and together they fill it', () => {
    const { pair } = wallOf([{ no: '3' }, { no: '73' }, { no: '1190.5' }, { no: null }], 3)
    expect(pair[0].size.size).toBe(pair[1].size.size)
    expect(pair[0].size.wide + pair[1].size.wide).toBeCloseTo(1)
    expect(Math.min(...pair.map(({ size }) => size.wide))).toBeGreaterThan(0.15)
  })
})

describe('the library', () => {
  it('stands large to small by when a book was put down', () => {
    expect([0, 1, 3, 10, 30, 400, Infinity].map((days) => Number(nearness(days).toFixed(2)))).toEqual([1, 1, 0.79, 0.55, 0.5, 0.5, 0.5])
    expect(frontRow([1, 1, 0.8, 0.5, 0.5], 1500)).toBe(5)
    expect(frontRow(Array(60).fill(0.5), 1500)).toBe(11)
    expect(frontRow([], 1500)).toBe(0)
  })
  it('puts its name over the small covers only where it has room', () => {
    expect(hasCorner([1, 1, 0.5, 0.5, 0.5, 0.5], 1440, 56)).toBe(true)
    expect(hasCorner([1, 1, 1, 1, 0.5, 0.5, 0.5], 1440, 56)).toBe(false)
    expect(hasCorner([1, 0.5, 0.5], 1440, 30)).toBe(false)
  })
})

describe('days', () => {
  it('go by the calendar', () => {
    expect([daysAgo(at(24, 0, 1), NOW), daysAgo(at(23, 23, 59), at(24, 0, 5)), daysAgo(at(17, 12), NOW), daysAgo(NOW + 60_000, NOW)]).toEqual([0, 1, 7, 0])
    expect([at(24, 2), at(23, 22), at(21, 9), at(13, 9)].map((time) => dayOf(time, NOW))).toEqual(['Today', 'Yesterday', 'Monday', '13 Dec'])
    expect(clockOf(at(23, 22, 5))).toBe('22:05')
    expect(closedAt(at(23, 22, 22), NOW)).toBe('You closed it yesterday at 22:22')
    expect(closedAt(at(21, 20, 45), NOW)).toBe('You closed it on Monday at 20:45')
    expect(closedAt(at(1, 9), NOW)).toBe('You closed it on 1 Dec')
  })
})

describe('what came out', () => {
  const web = { sourceId: '3asq' as const, url: 'https://3asq.online/manga/berserk/', thumbnail: null, shelved: true, checkedAt: 1 }
  const found = (work: string, number: number, seenAt: number, more = {}) => ({ sourceId: '3asq' as const, work, workTitle: 'Berserk', thumbnail: null, url: `${work}${number}/`, title: `Chapter ${number}`, seenAt, ...more })
  it('is one line for each work, from sites and from folders, the newest first', () => {
    const berserk = series('Berserk', 3, { web, rootPath: web.url })
    berserk.chapters = berserk.chapters.map((one) => ({ ...one, file: `${web.url}${one.number}/` }))
    const local = series('Choujin X', 80, { newChapters: ['79', '80'], chaptersAt: at(24, 3) })
    const old = series('Old', 5, { newChapters: ['5'], chaptersAt: at(10, 3) })
    const news = homeNews(library([berserk, local, old], { news: [found(web.url, 2, at(22, 9)), found(web.url, 3, at(22, 9)), found(web.url, 1, at(22, 9), { opened: true })] }), NOW)
    expect(news.map(({ title, no, count }) => [title, no, count])).toEqual([['Choujin X', '80', 2], ['Berserk', '3', 2]])
    expect(news[1].series).toBe(berserk)
  })
  it('also of a work that is only followed, with a number however its site writes it', () => {
    const work = 'https://3asq.online/manga/x/'
    const [news] = homeNews(library([], { followed: [{ sourceId: '3asq', url: work, title: 'X', thumbnail: null, followedAt: 1 }], news: [{ ...found(work, 7, NOW), title: 'الفصل ١١٩٠' }] }), NOW)
    expect(news).toMatchObject({ series: null, no: '1190', count: 1, page: { sourceId: '3asq', url: work } })
  })
  it('can be read now when everything before it was', () => {
    const work = series('A', 5, { newChapters: ['5'], chaptersAt: NOW })
    const [news] = homeNews(library([work]), NOW)
    const place = { chapterKey: '4', page: 9, variant: null, updatedAt: 1 }
    expect(isOpenNow(news, nextUp(work, place, new Set(['1', '2', '3', '4'])))).toBe(true)
    expect(isOpenNow(news, nextUp(work, { ...place, chapterKey: '2' }, new Set(['1'])))).toBe(false)
    expect(isOpenNow(news, null)).toBe(false)
  })
})

describe('where to look in a picture', () => {
  /** A calm picture with fine lines and skin in one place. */
  const picture = (from: number, to: number) => {
    const data = new Uint8ClampedArray(190 * 40 * 4)
    for (let y = 0; y < 40; y++) for (let x = 0; x < 190; x++) {
      const drawn = x >= from && x < to && y > 6 && y < 34
      const colour = drawn ? ((x + y) % 3 ? [236, 190, 160] : [30, 20, 20]) : [40, 60, 90]
      data.set([...colour, 255], (y * 190 + x) * 4)
    }
    return data
  }
  it('finds the busy place, and another one far from it', () => {
    for (const from of [20, 90, 150]) {
      const { x, far } = lookFor(picture(from, from + 24), 190, 40)
      expect(Math.abs(x - (from + 12) / 1.9)).toBeLessThan(8)
      expect(Math.abs(far[0] - x)).toBeGreaterThan(30)
    }
  })
  it('knows how bright it is, and a colour of its own', () => {
    expect(lightOf(new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255]))).toEqual({ light: 0.5, own: 'rgb(185 190 200)' })
    expect(lightOf(new Uint8ClampedArray([250, 60, 30, 255])).own).toBe('rgb(250 60 30)')
  })
  it('was set by eye for a picture, not for a work', () => {
    expect(lookByEye('https://s4.anilist.co/file/anilistcdn/media/manga/banner/30002-3TuoSMl20fUX.jpg')?.x).toBe(62)
    expect(lookByEye('https://s4.anilist.co/file/anilistcdn/media/manga/banner/30002-another.jpg')).toBeUndefined()
  })
})
