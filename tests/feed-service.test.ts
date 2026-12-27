import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SourceId } from '../src/shared/sources'
import { DAY, disk, HOUR, NEW, NOW, play, PlayedSites, POPULAR, site, titles, work } from './feed-play'

beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ['Date', 'setTimeout', 'clearTimeout'] }) })
afterEach(() => { vi.useRealTimers() })
const pass = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms)

const A: SourceId = 'custom:first-site.com'
const B: SourceId = 'custom:second-site.com'
const C: SourceId = 'custom:third-site.com'
/** So many made-up works of a site, one every `each` hours, beginning `from` hours ago. */
const many = (id: SourceId, name: string, count: number, each: number, from = 0) =>
  Array.from({ length: count }, (_, at) => work(id, { title: `${name} number ${at + 1}`, hours: from + at * each, genres: ['Action'], latestChapter: `Chapter ${at + 1}` }))

describe('the page of all sites', () => {
  it('shows each work once, with every site that has it', async () => {
    const sites = new PlayedSites(
      { info: site(A, 'ar'), pages: [[work(A, { title: 'A Tale of Two Lamps', hours: 5, latestChapter: 'Chapter 4', genres: ['Drama'] })]] },
      { info: site(B, 'en'), pages: [[work(B, { title: 'A tale of two lamps!', hours: 2, latestChapter: 'Chapter 5', thumbnail: 'https://second-site.com/1.jpg' })]] }
    )
    const { service } = play(sites)
    expect(titles(await service.feed(NEW, 30))).toEqual([])
    await pass(500)
    const { works, more } = await service.feed(NEW, 30)
    expect(works).toMatchObject([{ title: 'A tale of two lamps!', latestChapter: 'Chapter 5', latestAt: NOW - 2 * HOUR, thumbnail: 'https://second-site.com/1.jpg', known: true, places: [{ sourceId: B, language: 'en' }, { sourceId: A, language: 'ar' }] }])
    expect(more).toBe(false)
    // With a language chosen it opens there.
    expect((await service.feed({ ...NEW, language: 'ar' }, 30)).works[0]).toMatchObject({ latestChapter: 'Chapter 4', places: [{ sourceId: A }, { sourceId: B }] })
    expect((await service.feed({ ...NEW, sites: [A] }, 30)).works[0].places).toHaveLength(1)
  })

  it('gives the same page whichever site answers first', async () => {
    const lists = (takes: number[]) => new PlayedSites(
      { info: site(A, 'ar'), takes: takes[0], pages: [[work(A, { title: 'Solo Leveling', hours: 400 }), work(A, { title: 'Ravens of the Old Town', names: ['The Raven Quarter'], hours: 3 })]], mostRead: [work(A, { title: 'One Piece' })] },
      { info: site(B, 'en'), takes: takes[1], pages: [[work(B, { title: 'The Raven Quarter', names: ['Quartier des corbeaux'], hours: 1 }), work(B, { title: 'Kingdom', hours: 30 })]] },
      { info: site(C, 'en'), takes: takes[2], pages: [[work(C, { title: 'Quartier des corbeaux', hours: 9 }), work(C, { title: 'One Piece', hours: 50 })]], mostRead: [work(C, { title: 'One Piece' })] }
    )
    const pages = []
    for (const takes of [[10, 10, 10], [900, 200, 50], [50, 900, 200], [200, 50, 900]]) {
      const { service } = play(lists(takes))
      await service.feed(POPULAR, 30)
      await pass(5000)
      pages.push(await service.feed(POPULAR, 30))
      vi.setSystemTime(NOW)
    }
    expect(titles(pages[0])).toEqual(['One Piece', 'Solo Leveling', 'Kingdom', 'The Raven Quarter'])
    expect(pages[0].works[3].places.map((place) => place.sourceId)).toEqual([B, A, C])
    for (const page of pages) expect(page.works).toEqual(pages[0].works)
  })

  it('waits for no silent site, and keeps what that one gave before', async () => {
    const sites = new PlayedSites({ info: site(A, 'en'), pages: [many(A, 'First', 3, 1)] }, { info: site(B, 'en'), pages: [many(B, 'Second', 3, 1)] }, { info: site(C, 'en'), pages: [many(C, 'Third', 3, 1)] })
    const kept = disk()
    const before = play(sites, kept)
    await before.service.feed(NEW, 30)
    await pass(1000)
    expect((await before.service.feed(NEW, 30)).works).toHaveLength(9)
    before.service.quit()
    // The next day one is gone and one takes forever.
    vi.setSystemTime(NOW + DAY)
    sites.of(A).fails = 'timeout'
    sites.of(B).takes = 60_000
    const { service } = play(sites, kept)
    const first = await service.feed(NEW, 30)
    expect(first.works).toHaveLength(9)
    expect(first.sites.map((one) => one.state)).toEqual(['asking', 'asking', 'asking'])
    await pass(4000)
    const now = await service.feed(NEW, 30)
    expect(now.works).toHaveLength(9)
    expect(now.sites.map((one) => one.state)).toEqual(['silent', 'asking', 'here'])
    expect(now.sites[0].trouble?.message).toMatch(/took too long/)
    expect(now.sites[0].at).toBeLessThan(now.sites[2].at!)
    expect(now.at).toBe(now.sites[2].at)
  })

  it('stands there at once without a connection', async () => {
    const sites = new PlayedSites({ info: site(A, 'en'), pages: [many(A, 'First', 5, 1)] }, { info: site(B, 'ar'), pages: [many(B, 'Second', 5, 1)] })
    const kept = disk()
    const before = play(sites, kept)
    await before.service.feed(NEW, 30)
    await pass(1000)
    const last = await before.service.feed(NEW, 30)
    sites.of(A).fails = sites.of(B).fails = 'offline'
    const covers: string[] = []
    const { service } = play(sites, kept, { noteCovers: (works) => covers.push(...works.map((one) => one.url)) })
    vi.setSystemTime(NOW + 3 * DAY)
    expect((await service.feed(NEW, 30)).works).toEqual(last.works)
    expect(covers).toHaveLength(10)
    await pass(5000)
    const now = await service.feed(NEW, 30)
    expect(now.works).toEqual(last.works)
    expect(now.sites.every((one) => one.state === 'silent')).toBe(true)
  })

  it('finds its way back when the clock of the computer was wrong', async () => {
    const nameless = Array.from({ length: 4 }, (_, at) => work(B, { title: `Second number ${at + 1}`, genres: ['Action'] }))
    const sites = new PlayedSites({ info: site(A, 'en'), pages: [many(A, 'First', 3, 10)] }, { info: site(B, 'en'), pages: [nameless] })
    const kept = disk()
    vi.setSystemTime(NOW + 400 * DAY)
    const ahead = play(sites, kept)
    await ahead.service.feed(NEW, 30)
    await pass(1000)
    ahead.service.quit()
    vi.setSystemTime(NOW)
    const { service } = play(sites, kept)
    const old = await service.feed(NEW, 30)
    expect(old.works.every((one) => one.time! <= NOW)).toBe(true)
    await pass(5000)
    const now = await service.feed(NEW, 30)
    expect(sites.asked.filter((one) => one === `${B} 1`)).toHaveLength(2)
    // The site without times is spread over two days again, and does not stand on top for a year.
    expect(now.works.map((one) => [one.title.slice(0, 6), Math.round((NOW - one.time!) / HOUR)])).toEqual([['First ', 0], ['Second', 6], ['First ', 10], ['Second', 18], ['First ', 20], ['Second', 30], ['Second', 42]])
  })

  it('says so when nothing has ever come', async () => {
    const { service } = play(new PlayedSites({ info: site(A, 'en'), pages: [], fails: 'offline' }))
    await service.feed(POPULAR, 30)
    await pass(100)
    expect(await service.feed(POPULAR, 30)).toMatchObject({ works: [], more: false, at: 0, sites: [{ sourceId: A, state: 'silent' }] })
  })

  it('shows nothing half made at the first start, and tells when there is something', async () => {
    const sites = new PlayedSites({ info: site(A, 'en'), pages: [many(A, 'First', 3, 1)], takes: 300 }, { info: site(B, 'en'), pages: [many(B, 'Second', 3, 1)], takes: 900 }, { info: site(C, 'en'), pages: [many(C, 'Third', 3, 1)], takes: 8000 })
    const { service, told } = play(sites)
    await service.feed(NEW, 30)
    await pass(700)
    expect((await service.feed(NEW, 30)).works).toEqual([])
    await pass(800)
    expect(told()).toBeGreaterThan(0)
    expect((await service.feed(NEW, 30)).works).toHaveLength(6)
  })
})

describe('a site whose list goes by name', () => {
  const nameless = (from: number, count: number) => Array.from({ length: count }, (_, at) => work(B, { title: `Second number ${from + at}`, genres: ['Action'], latestChapter: `Chapter ${from + at}` }))
  const sites = () => new PlayedSites({ info: site(A, 'en'), pages: [many(A, 'First', 3, 1)] }, { info: site(B, 'en', { undated: true }), pages: [nameless(1, 20), nameless(21, 20), nameless(41, 5)], mostRead: nameless(3, 2) })

  it('has nothing new, but stands among what is read most', async () => {
    const played = sites()
    const { service } = play(played)
    await service.feed(NEW, 30)
    await pass(5000)
    const { works, more } = await service.feed(NEW, 30)
    expect([titles({ works }), more]).toEqual([['First number 1', 'First number 2', 'First number 3'], false])
    await service.feed(NEW, 60)
    expect(played.asked).not.toContain(`${B} 2`)
    expect((await service.feed(POPULAR, 30)).works).toHaveLength(23)
  })
  it('shows all it has where it is chosen: the best known first, and no day', async () => {
    const played = sites()
    const { service } = play(played)
    const ask = { ...NEW, sites: [B] }
    await service.feed(ask, 10)
    await pass(5000)
    const first = await service.feed(ask, 10)
    expect(titles(first).slice(0, 2)).toEqual(['Second number 3', 'Second number 4'])
    expect(first.works.every((one) => one.time === undefined)).toBe(true)
    for (const count of [20, 30, 40, 50]) { await service.feed(ask, count); await pass(500) }
    expect((await service.feed(ask, 50)).works).toHaveLength(45)
    // Beside another site its works come after everything that has a time.
    await service.feed({ ...NEW, sites: [A, B] }, 60)
    await pass(5000)
    const both = await service.feed({ ...NEW, sites: [A, B] }, 60)
    expect(titles(both).slice(0, 4)).toEqual(['First number 1', 'First number 2', 'First number 3', 'Second number 3'])
  })
  it('has something new when another chapter is seen there', async () => {
    const played = sites()
    const { service } = play(played)
    await service.feed(NEW, 30)
    await pass(1000)
    played.of(B).pages[0][4] = { ...played.of(B).pages[0][4], latestChapter: 'Chapter 6' }
    vi.setSystemTime(NOW + HOUR)
    await service.feed(NEW, 30)
    await pass(5000)
    expect((await service.feed(NEW, 30)).works[0]).toMatchObject({ title: 'Second number 5', latestChapter: 'Chapter 6' })
  })
})

describe('the order that was given', () => {
  const later = (id: SourceId, name: string) => [work(id, { title: name, hours: -1, latestChapter: 'Chapter 9', genres: ['Action'] })]

  it('is made anew once the sites have answered, as long as nobody scrolls', async () => {
    const sites = new PlayedSites({ info: site(A, 'en'), pages: [many(A, 'First', 40, 1)] }, { info: site(B, 'en'), pages: [many(B, 'Second', 40, 1)] })
    const kept = disk()
    const before = play(sites, kept)
    await before.service.feed(NEW, 10)
    await pass(1000)
    vi.setSystemTime(NOW + DAY)
    sites.of(A).pages[0].unshift(...later(A, 'Brand new here'))
    sites.of(B).pages[0].unshift(...later(B, 'Brand new there'))
    sites.of(B).takes = 1500
    const { service } = play(sites, kept)
    const old = titles(await service.feed(NEW, 10))
    expect(old[0]).toBe('First number 1')
    // One site has answered: the page stands still.
    await pass(1000)
    expect(titles(await service.feed(NEW, 10))).toEqual(old)
    await pass(3000)
    expect(titles(await service.feed(NEW, 10)).slice(0, 3)).toEqual(['Brand new here', 'Brand new there', 'First number 1'])
  })

  it('leaves a work under its day while somebody scrolls, though it has a new chapter by now', async () => {
    const sites = new PlayedSites({ info: site(A, 'en'), pages: [many(A, 'First', 40, 1)] })
    const kept = disk()
    const before = play(sites, kept)
    await before.service.feed(NEW, 10)
    await pass(1000)
    vi.setSystemTime(NOW + DAY)
    const list = sites.of(A).pages[0]
    list.unshift({ ...list.splice(5, 1)[0], latestAt: NOW + DAY, latestChapter: 'Chapter 99' })
    const { service } = play(sites, kept)
    const old = (await service.feed(NEW, 10)).works[5]
    await service.feed(NEW, 20)
    await pass(3000)
    expect((await service.feed(NEW, 20)).works[5]).toMatchObject({ id: old.id, time: old.time, latestChapter: 'Chapter 99' })
    await pass(11 * 60_000)
    expect((await service.feed(NEW, 10)).works[0]).toMatchObject({ id: old.id, time: NOW + DAY })
  })

  it('stays when somebody has scrolled; what is new comes behind', async () => {
    const sites = new PlayedSites({ info: site(A, 'en'), pages: [many(A, 'First', 40, 1)] })
    const kept = disk()
    const before = play(sites, kept)
    await before.service.feed(NEW, 10)
    await pass(1000)
    vi.setSystemTime(NOW + DAY)
    sites.of(A).pages[0].unshift(...later(A, 'Brand new here'))
    sites.of(A).takes = 1000
    const { service } = play(sites, kept)
    const old = titles(await service.feed(NEW, 10))
    await service.feed(NEW, 20)
    await pass(3000)
    const now = await service.feed(NEW, 30)
    expect(titles(now).slice(0, 10)).toEqual(old)
    expect(titles(now)[20]).toBe('Brand new here')
    // When the page is opened again later, it is at the top.
    await pass(11 * 60_000)
    expect(titles(await service.feed(NEW, 10))[0]).toBe('Brand new here')
  })

  it('is not worked out again for somebody who only scrolls on, until something comes', async () => {
    const sites = new PlayedSites({ info: site(A, 'en'), pages: [many(A, 'First', 40, 1)] })
    const { service } = play(sites)
    await service.feed(NEW, 10)
    await pass(1000)
    const first = await service.feed(NEW, 10), further = await service.feed(NEW, 20)
    expect(further.works).toHaveLength(20)
    // The very same works: nothing was judged, put in order or said once more.
    expect(further.works.slice(0, 10).every((one, at) => one === first.works[at])).toBe(true)
    await pass(61_000)
    const later = await service.feed(NEW, 20)
    expect(later.works[0]).not.toBe(first.works[0])
    expect(later.works).toEqual(further.works)
  })

  it('is made anew when somebody asks for it', async () => {
    const sites = new PlayedSites({ info: site(A, 'en'), pages: [many(A, 'First', 40, 1)] })
    const { service, told } = play(sites)
    await service.feed(NEW, 10)
    await pass(1000)
    await service.feed(NEW, 30)
    sites.of(A).pages[0].unshift(...later(A, 'Brand new here'))
    const before = told()
    await service.refresh()
    await pass(1000)
    expect(told()).toBeGreaterThan(before)
    expect(titles(await service.feed(NEW, 30))[0]).toBe('Brand new here')
    expect(sites.asked.filter((one) => one === `${A} 1`)).toHaveLength(2)
  })

  it('puts works nobody knows behind the others of the same page', async () => {
    const list = [work(A, { title: 'Nobody Knows This Tale', hours: 0 }), ...many(A, 'Known', 30, 1, 1)]
    const { service } = play(new PlayedSites({ info: site(A, 'en'), pages: [list] }))
    await service.feed(NEW, 10)
    await pass(1000)
    const page = await service.feed(NEW, 10)
    expect(page.works.map((one) => one.known)).toEqual([...Array(9).fill(true), false])
    expect(titles(page)[9]).toBe('Nobody Knows This Tale')
    expect(titles(await service.feed(NEW, 20)).slice(0, 10)).toEqual(titles(page))
  })
})

describe('asking the sites', () => {
  it('asks each once in ten minutes', async () => {
    const sites = new PlayedSites({ info: site(A, 'en'), pages: [many(A, 'First', 5, 1)], mostRead: many(A, 'Often', 5, 1) })
    const { service } = play(sites)
    for (let call = 0; call < 5; call++) { await service.feed(NEW, 5); await pass(60_000) }
    expect(sites.asked).toEqual([`${A} 1`, `${A} most`])
    await pass(6 * 60_000)
    await service.feed(NEW, 5)
    await pass(1000)
    expect(sites.asked).toEqual([`${A} 1`, `${A} most`, `${A} 1`, `${A} most`])
  })

  it('leaves a site alone that asked for a pause', async () => {
    const sites = new PlayedSites({ info: site(A, 'en'), pages: [], fails: 'rate-limited' })
    const { service } = play(sites)
    for (let minute = 0; minute < 14; minute++) { await service.feed(NEW, 5); await pass(60_000) }
    expect(sites.asked).toHaveLength(1)
    await pass(2 * 60_000)
    await service.feed(NEW, 5)
    expect(sites.asked).toHaveLength(2)
  })

  it('leaves a site alone that does not answer, and for longer one that keeps programs out', async () => {
    const sites = new PlayedSites({ info: site(A, 'en'), pages: [], fails: 'down' }, { info: site(B, 'en'), pages: [], fails: 'human-check' })
    const { service } = play(sites)
    await service.feed(NEW, 5)
    await pass(1000)
    for (let call = 0; call < 5; call++) { await service.feed(NEW, 5); await pass(1000) }
    expect(sites.asked).toEqual([`${A} 1`, `${B} 1`])
    await pass(2 * 60_000)
    expect((await service.feed(NEW, 5)).sites[1].trouble).toMatchObject({ shut: true })
    await pass(1000)
    expect(sites.asked).toEqual([`${A} 1`, `${B} 1`, `${A} 1`])
    await pass(HOUR)
    await service.feed(NEW, 5)
    await pass(1000)
    expect(sites.asked.filter((one) => one === `${B} 1`)).toHaveLength(2)
  })

  it('asks only the sites that can have something for the page', async () => {
    const sites = () => new PlayedSites(
      { info: site(A, 'ar'), pages: [many(A, 'First', 5, 1)] }, { info: site(B, 'en'), pages: [many(B, 'Second', 5, 1)] },
      { info: site('larkspur', 'ar', { novels: true }), pages: [[work('larkspur', { title: 'A Novel of Rain', kind: 'novel', hours: 1 })]] },
      { info: site('lotus', 'ar', { alsoNovels: true }), pages: [many('lotus', 'Comic', 5, 1)], novels: [[work('lotus', { title: 'A Novel of Snow', kind: 'novel', hours: 2 })]] }
    )
    const asks = async (ask: Partial<typeof NEW>): Promise<string[]> => {
      const played = sites()
      const { service } = play(played)
      await service.feed({ ...NEW, ...ask }, 5)
      await pass(1000)
      return played.asked.filter((one) => !one.endsWith('most'))
    }
    expect(await asks({ language: 'ar' })).toEqual([`${A} 1`, 'larkspur 1', 'lotus 1'])
    expect(await asks({ kind: 'novel' })).toEqual(['larkspur 1', 'lotus novel 1'])
    expect(await asks({ kind: 'manga' })).toEqual([`${A} 1`, `${B} 1`, 'lotus 1'])
    expect(await asks({ sites: [B] })).toEqual([`${B} 1`])
  })

  it('asks for the next page of a site only when somebody scrolls on and comes near its end', async () => {
    // The first site brings a work an hour, the second one a day.
    const sites = new PlayedSites(
      { info: site(A, 'en'), takes: 200, pages: [many(A, 'Quick a', 20, 1), many(A, 'Quick b', 20, 1, 20), many(A, 'Quick c', 20, 1, 40), many(A, 'Quick d', 20, 1, 60), many(A, 'Quick e', 20, 1, 80)] },
      { info: site(B, 'en'), pages: [many(B, 'Slow a', 60, 24), many(B, 'Slow b', 30, 24, 1440)] }
    )
    const asked = (id: string) => sites.asked.filter((one) => one.startsWith(id) && !one.endsWith('most')).map((one) => Number(one.split(' ')[1]))
    const { service } = play(sites)
    for (let call = 0; call < 5; call++) { expect((await service.feed(NEW, 600)).more).toBe(call > 0); await pass(1000) }
    // However many are wanted at first, nobody is asked for more than a first page.
    expect([asked(A), asked(B)]).toEqual([[1], [1]])
    const other = { ...NEW, language: 'en' as const }
    for (let call = 0; call < 3; call++) { await service.feed(other, 10); await pass(1000) }
    // Twenty are shown and thirty more are to be ready. The slow site reaches far beyond that.
    for (let call = 0; call < 4; call++) await service.feed(other, 20)
    expect([asked(A), asked(B)]).toEqual([[1, 2], [1]])
    // One page for every step, however often the window asks.
    for (let call = 0; call < 4; call++) { await pass(1000); await service.feed(other, 20) }
    expect(asked(A)).toEqual([1, 2])
    for (let count = 30; count <= 60; count += 10) { await service.feed(other, count); await pass(1000) }
    expect(asked(A)).toEqual([1, 2, 3, 4, 5])
    expect(asked(B).length).toBeLessThanOrEqual(2)
    const times = (await service.feed(other, 60)).works.map((one) => one.time!)
    expect(times).toHaveLength(60)
    expect(times).toEqual([...times].sort((a, b) => b - a))
  })

  it('goes on until the last page, and stops where nothing fits', async () => {
    const pages = Array.from({ length: 9 }, (_, page) => Array.from({ length: 10 }, (_one, at) => work(A, { title: `Page ${page} work ${at}`, kind: 'manga', genres: ['Drama'], hours: page * 10 + at })))
    const { service } = play(new PlayedSites({ info: site(A, 'en'), pages }))
    await service.feed(POPULAR, 30)
    await pass(1000)
    let count = 30
    for (let more = true; more && count < 900; count += 30) { more = (await service.feed(POPULAR, count)).more; await pass(1000); more &&= (await service.feed(POPULAR, count)).more }
    expect((await service.feed(POPULAR, count)).works).toHaveLength(90)
    const sites = new PlayedSites({ info: site(A, 'en'), pages })
    const barren = play(sites)
    const wanted = { ...POPULAR, kind: 'manhua' as const }
    await barren.service.feed(wanted, 30)
    await pass(1000)
    let more = true
    for (let step = 1; more && step < 20; step++) { await barren.service.feed(wanted, 30 + step * 30); await pass(1000); ({ more } = await barren.service.feed(wanted, 30 + step * 30)) }
    expect(more).toBe(false)
    expect(sites.asked.length).toBeLessThan(6)
  })

  it('says under which day a work stands, and how well known it is', async () => {
    const sites = new PlayedSites({ info: site(A, 'en'), pages: [[work(A, { title: 'Kingdom' }), work(A, { title: 'Nobody Knows This Tale' })]] }, { info: site(B, 'en'), pages: [[work(B, { title: 'One Piece', hours: 30 })]], mostRead: [work(B, { title: 'Vagabond' })] })
    const { service } = play(sites)
    await service.feed(NEW, 30)
    await pass(1000)
    const { works } = await service.feed(NEW, 30)
    // The first site prints no times: its list is spread over two days.
    expect(works.map((one) => [one.title, (NOW - one.time!) / HOUR, one.latestAt !== undefined])).toEqual([['Kingdom', 12, false], ['One Piece', 30, true], ['Nobody Knows This Tale', 36, false]])
    expect(works[1].fame).toBeGreaterThan(works[0].fame)
    expect(works[2].fame).toBe(1.5)
    const popular = (await service.feed(POPULAR, 30)).works
    expect(popular.find((one) => one.title === 'Vagabond')).toMatchObject({ known: true })
    expect(popular.find((one) => one.title === 'Vagabond')?.time).toBeUndefined()
  })

  it('shows nothing of a site that has closed, and still names it', async () => {
    const sites = new PlayedSites({ info: site(A, 'en'), pages: [many(A, 'First', 3, 1)] }, { info: site(B, 'en'), pages: [many(B, 'Second', 3, 1)] })
    const { service } = play(sites)
    await service.feed(NEW, 30)
    await pass(1000)
    expect((await service.feed(NEW, 30)).works).toHaveLength(6)
    sites.of(A).info = { ...sites.of(A).info, closed: true }
    sites.of(A).fails = 'closed'
    await pass(11 * 60_000)
    await service.feed(NEW, 30)
    await pass(1000)
    const now = await service.feed(NEW, 30)
    expect(now.works.map(({ places }) => places.map(({ sourceId }) => sourceId))).toEqual([[B], [B], [B]])
    expect(now.sites.map((one) => [one.sourceId, one.state])).toEqual([[A, 'silent'], [B, 'here']])
  })

  it('forgets a site that was removed, and reads one anew that has moved', async () => {
    const sites = new PlayedSites({ info: site(A, 'en'), pages: [many(A, 'First', 3, 1)] }, { info: site(B, 'en'), pages: [many(B, 'Second', 3, 1)] })
    const { service } = play(sites)
    await service.feed(NEW, 30)
    await pass(1000)
    expect((await service.feed(NEW, 30)).works).toHaveLength(6)
    sites.of(A).info = { ...sites.of(A).info, baseUrl: 'https://moved-site.com' }
    sites.played.delete(B)
    const now = await service.feed(NEW, 30)
    expect(now.works).toHaveLength(0)
    expect(now.sites).toMatchObject([{ sourceId: A, state: 'asking' }])
    await pass(1000)
    expect((await service.feed(NEW, 30)).works).toHaveLength(3)
  })

  it('asks a site at once at its new address, also when it rests after the old one', async () => {
    const sites = new PlayedSites({ info: site(A, 'en'), pages: [many(A, 'First', 3, 1)], fails: 'moved' })
    const { service } = play(sites)
    await service.feed(NEW, 30)
    await pass(1000)
    Object.assign(sites.of(A), { fails: undefined, info: { ...sites.of(A).info, baseUrl: 'https://moved-site.com' } })
    expect((await service.feed(NEW, 30)).sites).toMatchObject([{ sourceId: A, state: 'asking' }])
    await pass(1000)
    expect((await service.feed(NEW, 30)).works).toHaveLength(3)
  })

  it('asks one site again by hand, and no other', async () => {
    const sites = new PlayedSites({ info: site(A, 'en'), pages: [many(A, 'First', 3, 1)] }, { info: site(B, 'en'), pages: [many(B, 'Second', 3, 1)], fails: 'down' })
    const { service } = play(sites)
    await service.feed(NEW, 30)
    await pass(1000)
    sites.of(B).fails = undefined
    sites.asked.length = 0
    await service.refresh([B])
    await pass(1000)
    expect(sites.asked).toEqual([`${B} 1`, `${B} most`])
    expect((await service.feed(NEW, 30)).works).toHaveLength(6)
  })

  it('knows of a site that is not chosen that it does not answer, and asks it again by hand', async () => {
    const sites = new PlayedSites({ info: site(A, 'en'), pages: [many(A, 'First', 3, 1)] }, { info: site(B, 'ar'), pages: [many(B, 'Second', 3, 1)], fails: 'down' }, { info: site(C, 'ar'), pages: [many(C, 'Third', 3, 1)] })
    const { service } = play(sites)
    const only = { ...NEW, sites: [A] }
    // Nobody has asked the others yet: nothing is said of them.
    expect((await service.feed(only, 30)).others).toEqual([])
    await service.feed(NEW, 30)
    await pass(1000)
    const now = await service.feed(only, 30)
    expect(now.sites).toMatchObject([{ sourceId: A, state: 'here' }])
    expect(now.others).toMatchObject([{ sourceId: B, state: 'silent' }])
    sites.of(B).fails = undefined
    sites.asked.length = 0
    await service.refresh([B])
    await pass(1000)
    expect(sites.asked).toEqual([`${B} 1`, `${B} most`])
    expect((await service.feed(only, 30)).others).toEqual([])
  })

  it('asks further pages only of sites whose lists do not reach as far back as somebody scrolled', async () => {
    const sites = new PlayedSites(
      { info: site(A, 'en'), pages: [many(A, 'Busy', 10, 0.1), many(A, 'Busier', 10, 0.1, 1), many(A, 'Busiest', 10, 0.1, 2)] }, { info: site(B, 'en'), pages: [many(B, 'Calm', 10, 12), many(B, 'Calmer', 10, 12, 120)] }
    )
    const { service } = play(sites)
    await service.feed(NEW, 600)
    await pass(1000)
    expect((await service.feed(NEW, 600)).more).toBe(true)
    sites.asked.length = 0
    await service.feed(NEW, 660, NOW - 6 * HOUR)
    await pass(1000)
    expect(sites.asked).toEqual([`${A} 2`])
    // Down to the end of all lists.
    await service.feed(NEW, 660, 0)
    await service.feed(NEW, 720, 0)
    await pass(1000)
    expect(sites.asked).toEqual([`${A} 2`, `${A} 3`, `${B} 2`])
  })
})
