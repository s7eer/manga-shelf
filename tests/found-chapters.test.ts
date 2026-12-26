import { describe, expect, it, vi } from 'vitest'
import { choicesOf, firstChoice, isGuess, languagesOf, lastOf, linesOf, onRuler, reachWords, stockOf, type Place } from '../src/renderer/src/sites/chapters-there'
import { bookAt, evenLines, NARROW, pictureBeforeBook, spreadOf } from '../src/renderer/src/sites/found-spread'
import { PagesThere } from '../src/renderer/src/state/pages-there'
import { hereWords, missingWords } from '../src/renderer/src/strips/chapter-ruler'
import type { LookupResult } from '../src/shared/online'
import type { SourceChapter, SourceId, SourceMangaDetails } from '../src/shared/sources'

const chapter = (number: number | null, title = `Chapter ${number}`, extra: Partial<SourceChapter> = {}): SourceChapter => ({ url: `https://a.com/${title}/${number}`, title, number, dateText: null, ...extra })
const from = (first: number, last: number): SourceChapter[] => Array.from({ length: last - first + 1 }, (_, at) => chapter(first + at))
const newestFirst = (chapters: SourceChapter[]): SourceChapter[] => [...chapters].reverse()
const words = (chapters: SourceChapter[], last?: number): (string | null)[] => { const stock = stockOf(newestFirst(chapters)), ruler = onRuler(stock, last ?? lastOf([stock])); return [hereWords(ruler), missingWords(ruler)] }

describe('what a site has of a work', () => {
  it('is said on the ruler all sites share', () => {
    expect(words(from(1, 78), 327)).toEqual(['1 to 78', null])
    expect(words(from(1, 327), 327)).toEqual(['All 327', null])
    expect(words(from(216, 327), 327)).toEqual(['216 to 327', null])
    expect(words([...from(1, 15), ...from(17, 26)], 327)).toEqual(['1 to 26', '16 is missing'])
    expect(words([chapter(242)], 291)).toEqual(['Only 242', null])
  })
  it('counts neither halves nor a prologue, or one site would have "All 328"', () => expect(words([chapter(0), ...from(1, 10), chapter(10.5), ...from(11, 20)])).toEqual(['All 20', null]))
  it('is what can be read: chapters for sale are not there', () => {
    const stock = stockOf(newestFirst([...from(1, 197), chapter(198, 'Chapter 198', { locked: true }), chapter(199, 'Chapter 199', { locked: true })]))
    expect([stock.numbers.at(-1), stock.count]).toEqual([197, 197])
  })
  it('a notice with a number of its own is no chapter', () => {
    expect(words([...from(1, 40), chapter(9999, 'Notice')])).toEqual(['All 40', null])
    // Two that count on are chapters: the site lost what lies between.
    expect(words([...from(1, 40), chapter(90), chapter(91)])).toEqual(['1 to 91', '49 are missing'])
  })
  it('a list that begins again in every season is counted by its places', () => {
    const seasons = [...from(1, 80).map((one) => ({ ...one, title: `S1 - ${one.title}` })), ...from(1, 100).map((one) => ({ ...one, title: `S2 - ${one.title}`, url: `${one.url}/s2` }))]
    expect(words(seasons)).toEqual(['All 180', null])
    // Its first chapter once more, in better quality, is no new beginning.
    expect(words([...from(1, 40), chapter(1, 'Chapter 1 v2')])).toEqual(['All 40', null])
  })
  it('has chapters without any number', () => {
    expect(stockOf([chapter(null, 'Oneshot')])).toEqual({ numbers: [1], count: 1 })
    expect(stockOf([])).toEqual({ numbers: [], count: 0 })
  })
  it('the last chapter is the last one anywhere, or what a finished work has', () => {
    const stocks = [stockOf(newestFirst(from(1, 78))), stockOf(newestFirst(from(1, 26)))]
    expect([lastOf(stocks), lastOf(stocks, 327), lastOf([])]).toEqual([78, 327, 0])
    // AniList counts the prologue of a work whose last chapter is 78 everywhere.
    expect(lastOf(stocks, 79)).toBe(78)
  })
  it('AniList counts the extras of a finished work as well: where two sites end at the same chapter, that is the last one', () => {
    const last = (known: number, ...ends: number[]): number => lastOf(ends.map((end) => stockOf(newestFirst(from(1, end)))), known)
    expect([last(224, 220, 220, 25), last(705, 686, 686), last(116, 108, 108)]).toEqual([220, 686, 108])
    // Two that stopped long ago say nothing about the end, nor does one alone.
    expect([last(327, 78, 78), last(224, 220, 190), last(24, 20, 20)]).toEqual([327, 224, 24])
  })
  it('is not called all until two sites agree on the last chapter, or every site has answered', () => {
    const guess = (...reach: number[]): boolean => isGuess(reach.map((last) => stockOf(from(1, last))), true, null)
    expect([guess(78), guess(78, 26), guess(78, 26, 327), guess(78, 26, 327, 326)]).toEqual([true, true, true, false])
    expect([isGuess([stockOf(from(1, 78))], false, null), isGuess([stockOf(from(1, 78))], true, 78)]).toEqual([false, false])
  })
  it('is said on a button in its words', () => {
    const say = (chapters: SourceChapter[]): string => reachWords(stockOf(newestFirst(chapters)), 327)
    expect([from(1, 327), from(1, 78), from(216, 327), from(5, 23), [...from(1, 9), ...from(11, 327)], [chapter(null, 'Oneshot')]].map(say))
      .toEqual(['all 327', 'up to chapter 78', 'from chapter 216', 'chapters 5 to 23', 'up to chapter 327', 'one chapter'])
  })
})

describe('where to read it', () => {
  const place = (id: string, language: string | null, chapters: SourceChapter[] | 'asking' | 'silent', rank = 0): Place => ({
    site: { id: id as SourceId, name: id, baseUrl: `https://${id}`, language: 'en', hasSearch: true }, url: id, rank, language,
    state: typeof chapters === 'string' ? chapters : 'here', stock: typeof chapters === 'string' ? null : stockOf(newestFirst(chapters))
  })
  const lead = (...given: Parameters<typeof choicesOf>): string[] => choicesOf(...given).map((choice) => `${choice.language}: ${choice.place?.url ?? '?'}`)
  const PLACES = [place('thistle', 'ar', from(1, 26)), place('inkwell', 'en', from(216, 327)), place('northwind', 'en', from(1, 327)), place('hazelwood', 'ar', from(1, 78)), place('heather', 'ar', 'silent')]

  it('each language has its best site: with the beginning, then with the most chapters', () => {
    expect(languagesOf([place('a', 'fr', 'asking'), place('b', 'en', 'asking'), place('c', null, 'asking'), place('d', 'ar', 'asking')])).toEqual(['ar', 'en', 'fr'])
    expect(lead(PLACES, null)).toEqual(['ar: hazelwood', 'en: northwind'])
    // The one it is read on comes first in its language.
    expect(lead(PLACES, 'thistle' as SourceId)).toEqual(['ar: thistle', 'en: northwind'])
  })
  it('a language without a chapter has no button, and one whose sites have not answered keeps its place', () => {
    expect(lead([place('a', 'ar', 'asking'), place('b', 'en', from(1, 5)), place('c', 'fr', from(1, 9))], null)).toEqual(['ar: ?', 'en: b'])
    // Another language is offered where it is the only one.
    expect(lead([place('c', 'fr', from(1, 9))], null)).toEqual(['fr: c'])
    // One that did not say what it has still leads somewhere: to the page of the work there.
    expect(lead([place('a', 'ar', 'silent'), place('b', 'ar', []), place('c', 'en', 'silent'), place('d', 'en', from(1, 5))], null)).toEqual(['ar: a', 'en: d'])
  })
  it('the lines stand as they came until most is here, then the fullest come first', () => {
    expect(linesOf(PLACES, null, { calm: false })).toEqual(['thistle', 'inkwell', 'northwind', 'hazelwood', 'heather'])
    expect(linesOf(PLACES, null, { calm: true })).toEqual(['northwind', 'hazelwood', 'thistle', 'inkwell', 'heather'])
    expect(linesOf(PLACES, 'hazelwood', { calm: true })[0]).toBe('hazelwood')
  })
  it('sites with the same chapters stand as in the list of sites, whoever answers first', () => {
    const [northwind, marble, inkwell] = [place('northwind', 'en', from(1, 327), 2), place('marble', 'en', from(1, 327), 9), place('inkwell', 'en', from(1, 200), 1)]
    for (const came of [[northwind, marble, inkwell], [marble, inkwell, northwind], [inkwell, marble, northwind]]) {
      expect(linesOf(came, null, { calm: true })).toEqual(['northwind', 'marble', 'inkwell'])
      expect(lead(came, null)).toEqual(['en: northwind'])
    }
  })
  it('what stays keeps its place, and what comes late goes behind the rest', () => {
    const early = [place('thistle', 'ar', from(1, 26)), place('inkwell', 'en', 'asking')], late = [place('thistle', 'ar', from(1, 26)), place('inkwell', 'en', from(216, 327)), place('hazelwood', 'ar', from(1, 78)), place('northwind', 'en', from(1, 327))]
    expect(linesOf(late, null, { before: linesOf(early, null, { calm: true }), calm: true })).toEqual(['thistle', 'inkwell', 'northwind', 'hazelwood'])
    expect(lead(late, null, choicesOf(early, null))).toEqual(['ar: thistle', 'en: northwind'])
    // Its page is empty: the button leads to the next best.
    expect(lead([place('thistle', 'ar', []), place('hazelwood', 'ar', from(1, 78))], null, choicesOf(late, null, choicesOf(early, null)))).toEqual(['ar: hazelwood'])
  })
  it('somebody who does not know the work begins where its beginning is', () => {
    const choices = choicesOf([place('hazelwood', 'ar', from(127, 291)), place('northwind', 'en', from(1, 291))], null)
    expect(choices[firstChoice(choices)].language).toBe('en')
    expect(firstChoice(choicesOf(PLACES, null))).toBe(0)
    expect(firstChoice([])).toBe(0)
  })
})

describe('the pages of a work on its sites', () => {
  const details = (extra: Partial<SourceMangaDetails>): LookupResult<SourceMangaDetails> => ({ ok: true, value: { sourceId: 'hazelwood', url: 'a', title: 'A', thumbnail: null, latestChapter: null, description: null, author: null, artist: null, genres: [], status: 'unknown', chapters: newestFirst(from(1, 5)), ...extra } })
  const play = () => {
    const open = new Map<string, (answer: LookupResult<SourceMangaDetails>) => void>(), asked: string[] = []
    const pages = new PagesThere((_site, url) => { asked.push(url); return new Promise((done) => open.set(url, done)) })
    const say = async (url: string, answer: LookupResult<SourceMangaDetails> = details({})) => { open.get(url)!(answer); await Promise.resolve(); await new Promise((done) => setTimeout(done)) }
    return { pages, asked, say, want: (...urls: string[]) => pages.want(urls.map((url) => ({ sourceId: 'hazelwood', url }))) }
  }
  const failed: LookupResult<SourceMangaDetails> = { ok: false, error: 'timeout', message: '' }

  it('are asked three at a time, and nobody who is not wanted any more', async () => {
    const { pages, asked, say, want } = play()
    want('a', 'b', 'c', 'd', 'e')
    expect(asked).toEqual(['a', 'b', 'c'])
    await say('b')
    expect(asked).toEqual(['a', 'b', 'c', 'd'])
    pages.rest()
    await say('a')
    expect(asked).toHaveLength(4)
    expect([...pages.get()].map(([url, page]) => `${url} ${page.state}`).sort()).toEqual(['a here', 'b here', 'c asking', 'd asking'])
  })
  it('are kept for the visit, and a silent one is asked when the connection is back', async () => {
    const { pages, asked, say, want } = play()
    want('a', 'b')
    await say('a'); await say('b', failed)
    want('a', 'b')
    expect(asked).toEqual(['a', 'b'])
    pages.forgetSilent(); want('a', 'b')
    expect(asked).toEqual(['a', 'b', 'b'])
  })
  it('are asked anew after a while; what they said stays until they say something else', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const { pages, asked, say, want } = play()
    want('a'); await say('a')
    vi.setSystemTime(Date.now() + 20 * 60_000)
    want('a')
    expect([asked.length, pages.get().get('a')!.state]).toEqual([2, 'here'])
    await say('a', failed)
    expect(pages.get().get('a')).toMatchObject({ state: 'here', stock: { count: 5 } })
    vi.useRealTimers()
  })
  it('tell their language, their story in plain words and who made it', async () => {
    const { pages, say, want } = play()
    want('a', 'b')
    await say('a', details({ language: 'ar', description: '<p>A story.</p><p>Of two.</p>', author: 'Sette', artist: 'Sette' }))
    await say('b', { ok: false, error: 'explicit', message: '' })
    expect(pages.get().get('a')).toMatchObject({ language: 'ar', story: 'A story.\n\nOf two.', by: 'Sette' })
    expect(pages.get().get('b')!.state).toBe('refused')
  })
})

describe('the work set large', () => {
  const ROOM = { wide: 1473, high: 1000 }
  it('its name is broken evenly, behind a colon first, and never at a short word', () => {
    expect(evenLines(['JoJo no', 'Kimyou na Bouken Part 4:', 'Daiyamondo wa Kudakenai'])).toEqual(['JoJo no Kimyou', 'na Bouken Part 4:', 'Daiyamondo wa Kudakenai'])
    expect(evenLines(['Vagabond'])).toEqual(['Vagabond'])
    expect(evenLines(['Solo', 'Leveling: Ragnarok'])).toEqual(['Solo Leveling:', 'Ragnarok'])
  })
  it('the picture is as high as the words beside it', () => {
    const one = spreadOf('Vagabond', ROOM, 44), two = spreadOf('Shangri-La Frontier', ROOM, 44)
    expect([one.high, one.name.lines, one.narrow]).toEqual([390, ['Vagabond'], false])
    expect(two.name.lines).toEqual(['Shangri-La', 'Frontier'])
    expect(two.high).toBeGreaterThan(two.name.size * 2 + 200)
    expect(one.words + one.picture).toBeLessThan(ROOM.wide)
  })
  it('in a narrow window the name has the whole width, and the rest stands beside the picture on the first screen', () => {
    for (const [wide, high, end] of [[605, 560, 21], [605, 700, 21], [NARROW - 1, 700, 28]]) {
      const plan = spreadOf('Vagabond', { wide, high }, end), name = plan.name.size * 1.2
      expect(plan.narrow).toBe(true)
      expect(plan.name.wide).toBeGreaterThan((wide - end) * 0.75)
      expect(plan.words + plan.picture).toBeLessThan(wide)
      // Room for a button in each language, and under the head of the page all of it ends well inside the window.
      expect(plan.words).toBeGreaterThan(354)
      expect(152 + name + 12 + plan.high).toBeLessThan(high - 60)
      // The closed book leaves a piece of the picture free.
      expect(bookAt(plan)).toBeGreaterThan(60)
    }
  })
  it('in a large window name and picture grow with it', () => {
    const one = spreadOf('Vagabond', ROOM, 44), large = spreadOf('Vagabond', { wide: 2433, high: 1400 }, 44)
    expect(large.high / 1400).toBeCloseTo(one.high / 1000, 2)
    expect(large.name.wide / large.words).toBeCloseTo(one.name.wide / one.words, 1)
  })
  it('a face stands between the leaning edge and the book, and the picture leaves no gap', () => {
    for (const plan of [spreadOf('Vagabond', ROOM, 44), spreadOf('Vagabond', { wide: 973, high: 700 }, 33), spreadOf('Vagabond', { wide: 2433, high: 1400 }, 44)]) {
      const book = bookAt(plan)
      for (const seen of [{ x: 43, y: 34, ratio: 4.75 }, { x: 5, y: 80, ratio: 4.75 }, { x: 97, y: 10, ratio: 4.75 }, { x: 50, y: 30, ratio: 0.68 }]) {
        const { left, top, width, height } = pictureBeforeBook(seen, plan, book), face = left + seen.x / 100 * width
        expect(left).toBeLessThanOrEqual(0); expect(top).toBeLessThanOrEqual(0)
        expect(left + width).toBeGreaterThanOrEqual(plan.picture); expect(top + height).toBeGreaterThanOrEqual(plan.high)
        if (seen.x === 43) { expect(face).toBeGreaterThan(plan.high * 0.169); expect(face).toBeLessThan(book) }
      }
    }
  })
  it('the picture comes closer where the book would cut a face in half: a cover often has it in the middle', () => {
    for (const plan of [spreadOf('Vagabond', ROOM, 44), spreadOf('Vagabond', { wide: 973, high: 700 }, 33)]) {
      const book = bookAt(plan), whole = Math.max(plan.picture, plan.high * 0.7)
      for (const x of [45, 50]) {
        const seen = { x, y: 34, ratio: 0.7, faces: [{ x, y: 34, half: 15, sure: 0.9 }] }, { left, top, width, height } = pictureBeforeBook(seen, plan, book)
        const face = left + x / 100 * width, edge = plan.high * 0.169 * (1 - (top + 0.34 * height) / plan.high)
        // The middle of the face stands in the middle of the gap, and the picture is no closer than Home brings one.
        expect(Math.abs(face - (edge + book) / 2)).toBeLessThan(book * 0.12)
        expect(width / whole).toBeGreaterThan(1.1); expect(width / whole).toBeLessThan(1.52)
        expect(left).toBeLessThanOrEqual(0); expect(left + width).toBeGreaterThanOrEqual(plan.picture)
      }
      // One that stands free already stays nearly as large as it is.
      expect(pictureBeforeBook({ x: 28, y: 34, ratio: 0.7, faces: [{ x: 28, y: 34, half: 12, sure: 0.9 }] }, plan, book).width).toBeLessThan(whole * 1.13)
    }
  })
})
