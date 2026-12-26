import { describe, expect, it } from 'vitest'
import { FACES, pageUnit, setWords, sizeFor, type Letters, type Room, type Words } from '../src/renderer/src/translate/fit'
import { LETTERING_FONTS } from '../src/shared/translate-prefs'

/** Every letter is half as wide as the font is large. */
const LETTERS: Letters = { width: (words) => words.length * 0.5, up: 0.4, down: 0.35, line: 1.3 }
const SIZES = { largest: 20, smallest: 10 }

/** A round or a square room of this size at (50, 80) on the page. The old lettering stood in its middle. */
function room(width: number, height: number, round = true, block = [width * 0.2, height * 0.3, width * 0.8, height * 0.7]): Room {
  const free = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (!round || ((x + 0.5) / width * 2 - 1) ** 2 + ((y + 0.5) / height * 2 - 1) ** 2 <= 1) free[y * width + x] = 1
  return { x: 50, y: 80, width, height, free, block: block as Room['block'] }
}

/** How many corners of the rows lie outside the room. */
function outside({ rows, size }: Words, { x, y, width, height, free }: Room): number {
  return rows.flatMap((row) => [-1, 1].flatMap((side) => [row.y - size * LETTERS.up, row.y + size * LETTERS.down].map((at) => [row.x + side * size * LETTERS.width(row.text) / 2 - x, at - y])))
    .filter(([px, py]) => px < 0 || py < 0 || px >= width || py >= height || !free[Math.floor(py) * width + Math.floor(px)]).length
}

/** How much of the size of the letters is free beside the rows, and above the first and below the last one. */
function air({ rows, size }: Words, { x, y, width, height, free }: Room): { beside: number; above: number } {
  const isFree = (px: number, py: number): boolean => px >= 0 && py >= 0 && px < width && py < height && free[py * width + px] === 1
  const until = (px: number, py: number, dx: number, dy: number): number => { let steps = 0; while (isFree(px + dx * (steps + 1), py + dy * (steps + 1))) steps++; return steps }
  let beside = Infinity, above = Infinity
  rows.forEach((row, number) => {
    const half = size * LETTERS.width(row.text) / 2, l = Math.ceil(row.x - half - x), r = Math.floor(row.x + half - x) - 1, t = Math.ceil(row.y - size * LETTERS.up - y), b = Math.floor(row.y + size * LETTERS.down - y) - 1
    for (let py = t; py <= b; py++) beside = Math.min(beside, until(l, py, -1, 0), until(r, py, 1, 0))
    for (let px = l; px <= r; px++) above = Math.min(above, number ? Infinity : until(px, t, 0, -1), number < rows.length - 1 ? Infinity : until(px, b, 0, 1))
  })
  return { beside: beside / size, above: above / size }
}

const said = ({ rows }: Words): string => rows.map(({ text }) => text).join(' ')

describe('setting words into a bubble', () => {
  const TEXT = 'سأخبرك بكل شيء عندما نصل إلى البيت القديم خلف النهر'

  it('follows the shape of the bubble, and loses no word', () => {
    const place = room(260, 200), words = setWords(TEXT, place, LETTERS, SIZES)
    expect(words.fits).toBe(true)
    expect(said(words)).toBe(TEXT)
    expect(outside(words, place)).toBe(0)
    // The rows in the middle are the long ones.
    const long = words.rows.map(({ text }) => LETTERS.width(text))
    expect(long.length).toBeGreaterThan(2)
    expect(Math.max(...long)).toBeGreaterThan(long[0])
    expect(Math.max(...long.slice(1, -1))).toBe(Math.max(...long))
  })
  it.each([[260, 200], [180, 240], [120, 300], [300, 90], [150, 120], [90, 90]])('keeps every letter inside a bubble of %i to %i, or says that it is too small', (width, height) => {
    for (const text of ['لا', 'هاه؟!', 'انتظر قليلا', TEXT, `${TEXT} ${TEXT}`]) {
      const place = room(width, height), words = setWords(text, place, LETTERS, SIZES)
      expect(said(words)).toBe(text)
      if (words.fits) expect(outside(words, place)).toBe(0)
      else expect(words.size).toBe(SIZES.smallest)
    }
  })
  it('is as large as wanted where there is room, and smaller where there is not', () => {
    expect(setWords('نعم', room(260, 200), LETTERS, SIZES).size).toBe(20)
    expect(setWords(TEXT, room(150, 130), LETTERS, SIZES).size).toBeLessThan(20)
  })
  it('stands where the old lettering stood', () => {
    // Two people can speak in one bubble, or a bubble goes on into another one.
    const [{ x, y }] = setWords('نعم', room(400, 300, false, [40, 30, 100, 60]), LETTERS, SIZES).rows
    expect(Math.abs(x - 50 - 70)).toBeLessThan(25)
    expect(Math.abs(y - 80 - 45)).toBeLessThan(25)
  })
  it('has air on both sides instead of a row from edge to edge', () => {
    for (const [width, height, round, text] of [[140, 100, false, 'نحو الميناء...'], [230, 180, true, TEXT], [170, 170, true, TEXT], [150, 190, true, TEXT]] as const) {
      const place = room(width, height, round), words = setWords(text, place, LETTERS, SIZES)
      expect(air(words, place).beside).toBeGreaterThan(0.4)
      expect(words.size).toBeGreaterThan(SIZES.largest * 0.8)
    }
  })
  it('has air above and below in a low sign', () => {
    const place = room(70, 100, false, [8, 16, 62, 84]), words = setWords('مخبز الحي باب خمسة', place, LETTERS, SIZES)
    expect(words.rows).toHaveLength(4)
    expect(air(words, place).above).toBeGreaterThan(0.25)
    expect(words.size).toBeGreaterThan(17)
  })
  it('moves away from an edge that is near, when there is room on the other side', () => {
    const place = room(180, 90, false, [90, 25, 170, 65]), words = setWords('قف مكانك!', place, LETTERS, SIZES)
    expect(words.size).toBeGreaterThan(19)
    expect(air(words, place).beside).toBeGreaterThan(0.4)
    // No further than it has to.
    expect(Math.abs(words.rows[0].x - 180)).toBeLessThan(15)
  })
  it('is not upset by a box without any size', () => {
    expect(setWords('نعم', room(200, 100, false, [100, 50, 100, 50]), LETTERS, SIZES)).toMatchObject({ size: 20, fits: true })
  })
  it('finds the place between what reaches in from the sides, before it writes over anything', () => {
    // The old lettering stood in the middle of 0 to 60. At its height something reaches in from the left up to 15, and the outline from the right to 57.
    const place = room(60, 60, false, [8, 14, 52, 46])
    for (let y = 0; y < 60; y++) { place.free.fill(0, y * 60 + 57, y * 60 + 60); if (y > 22 && y < 32) place.free.fill(0, y * 60, y * 60 + 15) }
    const words = setWords('هاااه؟!', place, LETTERS, SIZES)
    expect(words.fits).toBe(true)
    expect(outside(words, place)).toBe(0)
  })
  it('does not end a row with a word that leans on the next one', () => {
    const rows = setWords('ذهبت إلى البيت في المساء', room(150, 120, false, [30, 30, 120, 90]), LETTERS, SIZES).rows.map(({ text }) => text.split(' ').at(-1))
    expect(rows.length).toBeGreaterThan(1)
    expect(rows).not.toContain('إلى')
    expect(rows).not.toContain('في')
  })
  it('does not become small only to stand in one row', () => {
    const words = setWords('آه، نسينا السلة بعيدا هنا.', room(235, 120, false, [23, 42, 211, 78]), LETTERS, SIZES)
    expect(words.rows).toHaveLength(2)
    expect(words.size).toBeGreaterThan(19)
  })
  it('rather ends a row at a comma, and keeps a name in quotes together', () => {
    const rows = (text: string, width: number): string[] => setWords(text, room(width, 130, false, [width * 0.2, 30, width * 0.8, 100]), LETTERS, SIZES).rows.map((row) => row.text)
    expect(rows('مهلا، قطعة صغيرة، قطعة صغيرة!', 165)).toEqual(['مهلا،', 'قطعة صغيرة،', 'قطعة صغيرة!'])
    expect(rows('هذا هو «دار نور» وبابها', 135)).not.toContainEqual(expect.stringMatching(/«دار$/))
  })
  it('begins a row with the word that leans on the next one, also with a letter in front of it', () => {
    const ends = (text: string, width: number): (string | undefined)[] => setWords(text, room(width, 130, false, [width * 0.2, 30, width * 0.8, 100]), LETTERS, SIZES).rows.slice(0, -1).map((row) => row.text.split(' ').at(-1))
    for (const width of [120, 140, 160, 180]) for (const text of ['جبل بعيد لكن فيه عيون ماء وظل', 'جلسنا هناك ولم يقل أحد شيئا بعدها']) for (const word of ['لكن', 'ولم']) expect(ends(text, width)).not.toContain(word)
  })
  it('writes over the edge, whole and large enough to be read, where there is no room at all', () => {
    const words = setWords(TEXT, room(40, 30), LETTERS, SIZES)
    expect(words).toMatchObject({ fits: false, size: 10 })
    expect(said(words)).toBe(TEXT)
    expect(words.rows[0].x).toBeCloseTo(70)
  })
})

describe('the size of the lettering', () => {
  const lettering = { font: 'baloo', size: 'medium' } as const

  it('is the same next to the page, however large the picture of the page is', () => {
    expect(sizeFor(lettering, pageUnit(728, 1087)) / 1087).toBeCloseTo(sizeFor(lettering, pageUnit(1115, 1600)) / 1600)
    expect(pageUnit(760, 30_000)).toBeLessThan(1)
    expect(sizeFor({ ...lettering, size: 'large' }, 1)).toBeGreaterThan(sizeFor(lettering, 1))
    expect(Object.keys(FACES)).toEqual([...LETTERING_FONTS])
  })
  it('is even where the old letters are about as large as usual: they are measured in whole pixels', () => {
    const usual = sizeFor(lettering, 1)
    for (const tall of [16, 18, 20, 21]) expect(sizeFor(lettering, 1, tall) / usual).toBeCloseTo(1, 1)
    // Louder is still larger.
    expect(sizeFor(lettering, 1, 28)).toBeGreaterThan(usual * 1.25)
  })
  it('is that of the old lettering where somebody shouts, and smaller where they whisper', () => {
    const usual = sizeFor(lettering, 1)
    expect(sizeFor(lettering, 1, 18)).toBe(usual)
    expect(sizeFor(lettering, 1, 70)).toBeGreaterThan(usual * 3)
    expect(sizeFor(lettering, 1, 10)).toBeLessThan(usual)
    expect(sizeFor(lettering, 1, 4)).toBeGreaterThan(usual * 0.7)
  })
})
