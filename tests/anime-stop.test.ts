/** Where an anime stopped, read from what people have written at MangaUpdates. The texts are real ones from December 2026. */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { asksAniList, isRunning, readAnime, type Aired, type AnimeStop, type AnimeText } from '../src/shared/anime-stop'

const TODAY = '2026-12-26'
interface Real extends Partial<Aired> { start: string | null; end: string | null }
const REAL: Record<string, Real> = JSON.parse(readFileSync(resolve(__dirname, 'fixtures/anime-texts.json'), 'utf8'))
const textOf = (title: string): AnimeText => ({ start: REAL[title].start ?? '', end: REAL[title].end ?? '' })
const readReal = (title: string, today = TODAY): AnimeStop | null => {
  const { series, films = [], awaited } = REAL[title]
  return readAnime(textOf(title), series && { series, films, ...(awaited ? { awaited } : {}) }, today)
}
const read = (end: string, start = ''): AnimeStop | null => readAnime({ start, end })
/** "63 Season 1 | 181:14 Season 3", with "..." behind it when the anime goes on. */
const short = (stop: AnimeStop | null): string | null =>
  stop && stop.ends.map(({ season, chapter, page, name, until }) => (chapter === Infinity ? '...' : [`${season ? `S${season}/` : ''}${chapter}${page ? `:${page}` : ''}`, name, until].filter(Boolean).join(' '))).join(' | ')
/** The last end of all is one that no list has. */
const goesOn = (stop: AnimeStop | null): boolean => stop?.ends.at(-1)?.chapter === Infinity

describe('what stands at MangaUpdates', () => {
  it.each<[string, string | null]>([
    ['Berserk', '87:15 1997 | 91 Golden Age Arc | 249 2017'],
    ['One Piece', '1150 episode 1180'],
    ['Jujutsu Kaisen', '63 Season 1 | 137 Season 2 | 181:14 Season 3'],
    ['Tokyo Ghoul:re', '58 Season 1 | 179 Season 2'],
    ['Kingdom', '173 Season 1 | 260 Season 2 | 364 Season 3 | 441 Season 4 | 489 Season 5 | 540 Season 6, part 1'],
    ['Vinland Saga', '54 Season 1 | 100 Season 2'],
    ['Spy x Family', '38 Season 1, part 2 | 59 Season 2 | 87 Season 3'],
    ['Solo Leveling', '45 Season 1 | 110 Season 2'],
    ['Chainsaw Man', '38 Season 1 | 52 Reze Movie'],
    ['Hunter x Hunter', '2 1998 | 185:11 1999 Greed Island Final | 339 2011'],
    ['Blue Lock', '94 Season 1 | 149 Season 2'],
    ['Tower of God', 'S1/78 Season 1 | S2/110 Season 2'],
    ['Attack on Titan', '34 Season 1 | 50 Season 2 | 90 Season 3, part 2 | 139 Season 4, part 3'],
    ['Demon Slayer: Kimetsu no Yaiba', '54:4 Season 1 | 97 Season 2 | 127 Season 3 | 139 Season 4 | 156 Infinity Castle Movie 1'],
    ['Naruto', '238 Naruto | 699 Shippuden'],
    ['Bleach', '479 Bleach | 542 TYBW, part 1 | 609 TYBW, part 2 | 660 TYBW, part 3 | 686 TYBW, part 4'],
    ['My Hero Academia', '21 Season 1 | 70 Season 2 | 124 Season 3 | 190 Season 4 | 257 Season 5 | 327 Season 6 | 398 Season 7 | 431 Season 8'],
    ['One-Punch Man', '36 Season 1 | 85 Season 2 | 115 Season 3, part 1'],
    ['Dragon Ball', '194 Dragon Ball | 519 DBZ/Kai'],
    ['Death Note', '107'],
    ['Fairy Tail', '298 Season 1 | 419 Season 2 | 545 Final Season'],
    ['Haikyuu!!', '71 Season 1 | 149 Season 2 | 206 Season 3 | 292 Season 4, part 2 | 325 Dumpster Battle'],
    ['Dr. Stone', '60 Season 1 | 83 Season 2 | 89 Ryuusui | 142 Season 3, part 2 | 232 Season 4, part 3'],
    ['The Promised Neverland', '37 Season 1 | 181 Season 2'],
    ['Black Butler', '22 Season 1 | 36 Circus | 50 Murder | 65 Movie | 86 School | 108 Emerald'],
    ['Blue Exorcist', '15 Season 1, episode 18 | 34 Season 2 | 68 Season 3 | 99 Season 4 | 120 Season 5'],
    ['Oshi no Ko', '40 Season 1 | 80 Season 2 | 126 Season 3'],
    ["Frieren: Beyond Journey's End", '60 Season 1 | 80 Season 2'],
    ['Dandadan', '34 Season 1 | 71 Season 2'],
    ['Golden Kamuy', '69 Season 1 | 139 Season 2 | 200 Season 3 | 243 Season 4 | 302 Season 5'],
    ['Sakamoto Days', '74 Season 1, part 2'],
    ['Record of Ragnarok', '19 Season 1 | 54 Season 2, part 2 | 84 Season 3'],
    ['Fly Me to the Moon', '44 | 47 SNS + Seifuku | 107 Season 2 | 123 Joshikou-hen']
  ])('%s', (title, expected) => expect(short(readReal(title))).toBe(expected))

  it('puts several tellings of one story in the order of its chapters', () => {
    expect(short(readReal('Fruits Basket'))).toBe('35 Season 1 | 38 2001 | 97 Season 2 | 136 Season 3')
    expect(short(readReal('Ranma ½'))).toBe('99 Season 2 (2024) | 229 1989 | 332 OVA 10 + Movie 3')
  })
  it('goes by the chapter at which an anime leaves the manga for an ending of its own', () => {
    expect(short(readReal('Fullmetal Alchemist'))).toBe('29 2003, episode 34 | 108 Brotherhood')
    expect(short(readReal('Soul Eater'))).toBe('37 Episode 36')
    expect(short(readReal('Akame ga Kill!'))).toBe('38')
  })
  it('says with which episode a place was reached, and does not take the middle of a season for its end', () => {
    // The manga was no further when this was written, and the anime is.
    expect(short(readReal('Overlord'))).toBe('14 Season 1 | 52 Season 2 | 78 Season 4, episode 1 | ...')
    expect(['', ' Some differences'].map((note) => short(read(`Vol 5, Chap 40 (S2 EP 6)${note}`)))).toEqual(Array(2).fill('40 Season 2, episode 6 | ...'))
    expect(short(read('Vol 5, Chap 40 (S2 EP 6) Original story after that'))).toBe('40 Season 2, episode 6')
  })
  it('does not say that the anime stops with a film that jumped far ahead', () => {
    // The chapters from 198 to 222, 92 to 237 and 152 to 164 were never shown.
    expect(short(readReal('Slam Dunk'))).toBe('197 | 276 The First Slam Dunk | ...')
    expect(short(readReal('Gantz'))).toBe('91 | 280 Gantz:O | ...')
    expect(short(readReal('Rurouni Kenshin'))).toBe('106 Season 2 (2023) | 147 New Kyoto Arc | 151 1996, episode 62 | 179 Trust & Betrayal | ...')
    expect(short(read('Vol 12, Chap 110 (OVA)', 'Vol 11, Chap 100 (OVA)'))).toBe('110 OVA | ...')
    // A few chapters are left out by many of them.
    expect([goesOn(readReal('Naruto')), goesOn(readReal('Fly Me to the Moon')), goesOn(readReal('Kaguya-sama: Love Is War'))]).toEqual([false, false, false])
  })
  it('stops before a gap when an anime jumps over most of the last chapters', () => {
    // The film shows a little of 159 and 160, and nothing of 152 to 158.
    expect(short(readReal('Kaguya-sama: Love Is War'))).toBe('46 Season 1 | 101 Season 2 | 137 Season 3 | 151 Movie')
    expect(short(read('Vol 9, Chap 90 Page 3 (S1) Skipped Chap 81-89'))).toBe('80 Season 1')
    // A few of them, or many long before, are no gap at the end.
    expect(['Chap 81-85', 'Chap 40-70', 'Chap 84.5, 88', '3 episodes', ''].map((what) => short(read(`Vol 9, Chap 90 (S1) Skips ${what}`)))).toEqual(Array(5).fill('90 Season 1'))
    expect(short(read('Vol 1, Chap 6 (S1) Skips Chap 1-6'))).toBe('6 Season 1')
  })
  it('takes no season with a story of its own for a place in the manga, and does not say that the anime stops before it', () =>
    expect(short(readReal('Tokyo Ghoul'))).toBe('66 Season 1 | ...'))
  it('says nothing where nothing is said', () => {
    for (const title of ['The JOJOLands', 'A doujinshi of Mushoku Tensei', 'Vagabond', 'Usogui']) expect(readReal(title), title).toBeNull()
  })
})

describe('an anime that goes on', () => {
  it('counts both parts of a season with or without a comma', () => {
    const series = ['2020-01-01', '2021-01-01', '2022-01-01', '2023-01-01']
    for (const name of ['Season 2, part 2', 'Season 2 Part 2']) {
      const text = { start: '', end: `Vol 9, Chap 59 (${name})` }
      expect(asksAniList(text)).toBe(true)
      expect(goesOn(readAnime(text, { series: series.slice(0, 3), films: [] }, TODAY))).toBe(false)
      expect(goesOn(readAnime(text, { series, films: [] }, TODAY))).toBe(true)
    }
  })
  it('is known by a season that begins where the last one ended, and by "TBA"', () => {
    expect(short(readReal('Black Clover'))).toBe('270 Season 1 | ...')
    // AniList does not know of its third season.
    expect(short(readReal('Mushoku Tensei: Jobless Reincarnation'))).toBe('51 Season 1, part 2 | 117 Season 2, part 2 | ...')
    expect(short(readReal('That Time I Got Reincarnated as a Slime'))).toBe('52 Season 1 | 86 Season 2, part 2 | 118 Season 3 | ...')
    expect(short(read('Vol 5, Chap 40 (S1) / TBA'))).toBe('40 Season 1 | ...')
    expect(short(read('Vol 5, Chap 40 (S1) / Vol 9 (S2)'))).toBe('40 Season 1 | ...')
    expect(short(read('S1, Chap 78 (S1)', 'S1, Chap 0 (S1) / S2, Chap 1 (S2)'))).toBe('S1/78 Season 1 | ...')
    // Its next season begins inside the chapter in which the last one stopped.
    expect(short(read('Vol 7, Chap 54 Page 4 (S1)', 'Vol 1, Chap 1 (S1) / Vol 7, Chap 54 Page 5 (S2)'))).toBe('54:4 Season 1 | ...')
  })
  it('stops where the text says for as long as its next season has not begun', () => {
    expect(short(readReal('Shangri-La Frontier'))).toBe('58 Season 1 | 126 Season 2')
    expect([readReal('Shangri-La Frontier', '2027-01-09'), readReal('Shangri-La Frontier', '2027-01-10')].map(goesOn)).toEqual([false, true])
    const said = { start: 'Vol 1, Chap 1 (S1) / Vol 5, Chap 41 (S2)', end: 'Vol 5, Chap 40 (S1)' }
    expect([undefined, { series: ['2024-04-01'], films: [] }, { series: ['2024-04-01'], films: [], awaited: true as const }].map((aired) => goesOn(readAnime(said, aired, TODAY)))).toEqual([true, true, false])
  })
  it('is known by AniList, when more series have been shown than the text speaks of', () => {
    expect(short(readReal('The Apothecary Diaries'))).toBe('40 Season 1 | 85 Season 2 | ...')
    expect(short(readReal('Tokyo Revengers'))).toBe('73 Season 1 | 125 Season 2 | 185 Season 3 | ...')
    expect(short(readReal('The Apothecary Diaries', '2026-10-01'))).toBe('40 Season 1 | 85 Season 2')
    // The day a season begins is known before it comes.
    expect([readReal('One-Punch Man', '2027-01-08'), readReal('One-Punch Man', '2027-01-09')].map(goesOn)).toEqual([false, true])
  })
  it('is known by a film that came after its last series', () => {
    expect(short(readReal('Made in Abyss'))).toBe('25 Season 1 | 38 Movie 3 | 60 Season 2 | ...')
    expect(goesOn(readReal('Made in Abyss', '2026-10-22'))).toBe(false)
    // The text speaks of it already.
    expect(goesOn(readReal('Fruits Basket'))).toBe(false)
  })
  it('is known by a series that came after the film with which the text ends', () => {
    const shown = { series: ['2022-10-12', '2027-04-05'], films: ['2025-09-19'] }
    expect(['2027-04-04', '2027-04-05'].map((today) => goesOn(readAnime(textOf('Chainsaw Man'), shown, today)))).toEqual([false, true])
    // Five series for four seasons: which entry is which nobody knows, and the film is the newest of all.
    expect(goesOn(readReal('Demon Slayer: Kimetsu no Yaiba'))).toBe(false)
  })
  it('is not guessed at where nobody knows which entry of AniList is meant', () => {
    expect(['Dragon Ball', 'Naruto', 'Slam Dunk', 'One Piece', 'Usogui'].map((title) => asksAniList(textOf(title)))).toEqual([false, false, false, false, false])
    expect(['Death Note', 'Jujutsu Kaisen', 'Black Clover', 'Chainsaw Man'].map((title) => asksAniList(textOf(title)))).toEqual([true, true, true, true])
  })
  it('is known to be out of date soon', () =>
    expect(['One Piece', 'Black Clover', 'Shangri-La Frontier', 'Tokyo Revengers', 'Jujutsu Kaisen'].map((title) => isRunning(textOf(title), readReal(title)!))).toEqual([true, true, true, true, false]))
})

describe('how people write', () => {
  it.each<[string, string | null]>([
    ['Vol 5, Chap 40 - Vol 7, Chap 60', '60'], ['Chap 40 - Chap 60', '60'],
    ['S2, Ch 40 - S2, Ch 60 Page 5', 'S2/60:5'],
    ['Vol 8, Chap 63 (S1) - Vol 16, Chap 137 (S2)', '63 Season 1 | 137 Season 2'],
    ['Vol 8, Chap 63 (S1), Vol 16, Ch 137 (S2)', '63 Season 1 | 137 Season 2'],
    ['v8 c63 [S1] v16 c137 [S2]', '63 Season 1 | 137 Season 2'],
    ['S1, Chap 78 (S1), S2, Chap 110 (S2)', 'S1/78 Season 1 | S2/110 Season 2'],
    ['Chap 63 (S1); Ch. 137 (S2)', '63 Season 1 | 137 Season 2'],
    ['Chap 63 (S1) Skips Chap 62.5, Chap 61', '63 Season 1'],
    ['Chap 63 (Skips Chap 62.5, Chap 61)', '63'],
    ['Vol 72, Chap 699 (Shippuden) / Vol 73, Chap 700 adapted in Boruto EP 24', '699 Shippuden'],
    ['Vol 72, Chap 699 (Shippuden) / Vol 73, Chap 700 skipped by the anime', '699 Shippuden'],
    ['Chap 699 / Vol 73, Chap 700 was omitted', '699'],
    ['Vol 113, Chap 1,150', '1150'], ['Chap 12,345-123,456', '123456'],
    ['Chap 1,150 (As of EP 1180)', '1150 episode 1180'], ['Chap 12,34', '12'], ['Chap 12,3456', '12'], ['Chap 1234,567', '1234'],
    ['Vol 5, Chap 40 (As of Season 3 Episode 5)', '40 Season 3 episode 5'],
    ['Vol 5, Chap 40 (As of Season 3, Episode 5)', '40 Season 3 episode 5'],
    ['Vol 5, Chap 40 (As of S3EP5)', '40 Season 3 episode 5'],
    ['Vol 5, Chap 40 (S2 EP 6-7)', '40 Season 2, episode 7 | ...'],
    ['Vol 5, Chap 40 (S2 Ep 6-7) Some differences', '40 Season 2, episode 7 | ...'],
    ['Chap 40 (As of S2 EP 6-7)', '40 Season 2 episode 7'],
    ['vol. 8 ch. 63 pg 14 [S1]', '63:14 Season 1'], ['Volume 8, Chapter 63, Page 3-14 (Season 2 Part 2)', '63:14 Season 2, part 2'], ['Vol 8, Chap 62-63 (S1)', '63 Season 1'],
    ['v8 c63.5', '63.5'], ['Chap 45 (S1)', '45 Season 1'], ['S1: Vol 8, Chap 63 / S2: Vol 16, Chap 137', '63 Season 1 | 137 Season 2'],
    // A slash is missing, a line begins anew, a bracket was never closed.
    ['Vol 8, Chap 63 (S1), Vol 16, Chap 137 (S2)', '63 Season 1 | 137 Season 2'], ['Vol 8, Chap 63 (S1)\nVol 16, Chap 137 (S2)', '63 Season 1 | 137 Season 2'],
    ['Vol 8, Chap 63 (S1)<br />Vol 16, Chap 137 (S2)', '63 Season 1 | 137 Season 2'], ['Vol 8, Chap 63 (S1 / Vol 16, Chap 137 (S2)', '63 Season 1 | 137 Season 2'],
    ['Vol 5, Chap 40 (S3 as of EP 5)', '40 Season 3 episode 5'], ['Vol 5, Chap 40 (As of S3 EP 5)', '40 Season 3 episode 5'], ['Vol 5, Chap 40 (S3) As of Episode 5', '40 Season 3 episode 5'],
    // What is done with the story is no name, and neither is "TV".
    ['Vol 5, Chap 40 (Skips a lot)', '40'], ['Vol 5, Chap 40 (TV)', '40'], ['Vol 5, Chap 40 (Deviates from Ep 19)', '40'], ['Vol 5, Chap 40 (Taken from the)', '40'], ['Vol 5, Chap 40 (S)', '40'], ['Vol 5, Chap 40 Abridged', '40'], ['Vol 5, Chap 40 (S1) / Skips Chap 5-7', '40 Season 1'],
    ['Vol 72, Chap 699 (S1) / Chap 700 adapted in another anime', '699 Season 1'],
    // A film that ends where a season does tells that season again.
    ['Vol 5, Chap 40 (S1) / Vol 5, Chap 40 (Recap Movie)', '40 Season 1'],
    // The prologue of a work has chapters like 0-9: that is no 9.
    ['Vol 3, Chap 0-9 (S1)', null], ['Vol 3, Chap 0 (S1)', null],
    // Some of it counts by seasons of the work and some does not.
    ['S1, Chap 78 (S1) / Chap 110 (S2)', null]
  ])('%s', (end, expected) => expect(short(read(end))).toBe(expected))

  it('makes nothing of nonsense', () => {
    for (const end of ['', ' ', '/', '???', 'TBA', 'N/A', '(((', 'Vol', 'Chap', 'Vol 8', 'Chap -5', 'Chap x', 'chapter eight', 'The End', '1/2/3', '(S1)', 'Vol 12 (S1) / Vol 20 (S2)', 'Chap 99999999999', '\u0000', '💥'.repeat(500)]) expect(read(end), end.slice(0, 40)).toBeNull()
    expect(short(read(`Vol 8, Chap 63 (${'x'.repeat(5000)}`))).toBe('63')
    expect(short(read('Vol 8, Chap 63 (<b onclick="x">S1</b>)'))).toBe('63 Season 1')
  })
})
