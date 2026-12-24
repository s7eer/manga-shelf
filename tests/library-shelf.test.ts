import { describe, expect, it } from 'vitest'
import { countKinds, countShelves, isOn, kindThatExists, shelfColumns, sortWorks } from '../src/renderer/src/library/arrange-works'
import { findWorks, foldName, mistakesToStart, soundOf } from '../src/renderer/src/library/find-works'
import { markEntries } from '../src/renderer/src/library/mark-entries'
import { factsOf, namesOf, partName, realVolume, sizeOfWork } from '../src/renderer/src/library/work-facts'
import { emptyLibrary, type Chapter, type Library, type Series } from '../src/shared/types'
import { seriesVolumes } from '../src/shared/volumes'

const chapter = (number: number, more: Partial<Chapter> = {}): Chapter => ({ key: String(number), number, label: `Chapter ${number}`, file: `${number}.cbz`, variants: [], pageCount: 20, ...more })
const chapters = (count: number): Chapter[] => Array.from({ length: count }, (_, index) => chapter(index + 1))
const work = (title: string, more: Partial<Series> = {}): Series => ({
  id: title, title, rootPath: `F:/Manga/${title}`, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', chapters: chapters(10), addedAt: 0, ...more
})
const facts = (series: Series, library: Partial<Library> = {}) => factsOf(series, { ...emptyLibrary(), ...library })
const place = (chapterKey: string, page = 5, updatedAt = 1) => ({ chapterKey, page, variant: null, updatedAt })

describe('one line about a work', () => {
  it('says how large it is before it is started', () => {
    expect(facts(work('A', { volumeMap: [5, 5] })).line).toBe('2 volumes · 10 chapters')
    expect(facts(work('A', { chapters: chapters(1) })).line).toBe('1 chapter')
  })

  it('names no volumes when nobody knows them', () => {
    expect(sizeOfWork(work('A', { chapters: chapters(30) }))).toBe('30 chapters')
    // Frozen while the first chapters arrived: two chapters say nothing about 110.
    expect(sizeOfWork(work('A', { chapters: chapters(110), volumeMap: [2] }))).toBe('110 chapters')
  })

  it('calls a part of a webtoon by its chapters, and a part of a manga by its volume', () => {
    const tens = { number: 2, chapters: chapters(20).slice(10) }
    expect(partName(work('A', { chapters: chapters(20) }), tens)).toEqual({ short: '2', long: 'Volume 2' })
    const manhwa = work('A', { chapters: chapters(20), workKind: { kind: 'manhwa', from: 'site' } })
    expect(partName(manhwa, tens)).toEqual({ short: '11\u201320', long: 'Chapters 11\u201320' })
    expect(partName({ ...manhwa, volumeMap: [10, 10] }, tens).long).toBe('Volume 2')
  })

  it('counts only volumes that a list knows: the newest chapters stand behind them in tens', () => {
    const manga = work('A', { chapters: chapters(30), volumeMap: [5, 5, 5], volumesByNumber: true, workKind: { kind: 'manga', from: 'mangadex' } })
    expect(sizeOfWork(manga)).toBe('3 volumes · 30 chapters')
    expect(seriesVolumes(manga).map((volume) => partName(manga, volume).long)).toEqual(['Volume 1', 'Volume 2', 'Volume 3', 'Chapters 16\u201325', 'Chapters 26\u201330'])
    expect(seriesVolumes(manga).map((volume) => realVolume(manga, volume))).toEqual([1, 2, 3, null, null])
    // Volumes that are not here do not count.
    expect(sizeOfWork(work('A', { chapters: chapters(12).slice(5), volumeMap: [5, 5, 5], volumesByNumber: true }))).toBe('2 volumes · 7 chapters')
    // With no list at all the shelf of a manga is called as it always was.
    const unknown = { ...manga, volumeMap: null }
    expect([sizeOfWork(unknown), partName(unknown, seriesVolumes(unknown)[2]).long, realVolume(unknown, seriesVolumes(unknown)[2])]).toEqual(['30 chapters', 'Volume 3', null])
  })

  it('counts files that are whole volumes as volumes, and loose chapters beside them as chapters', () => {
    const books = Array.from({ length: 3 }, (_, i) => ({ ...chapters(1)[0], key: `v${i + 1}`, number: i + 1, label: `Volume ${i + 1}`, file: `v${i + 1}.cbz` }))
    const loose = chapters(30).slice(27)
    expect(sizeOfWork(work('A', { chapters: books }))).toBe('3 volumes')
    expect(facts(work('A', { chapters: books }), { read: { A: ['v1', 'v2', 'v3'] } }).line).toBe('All 3 volumes read')
    expect(facts(work('A', { chapters: books }), { read: { A: ['v1'] } }).line).toBe('Volume 2 · 2 of 3')
    const both = work('A', { chapters: [...books, ...loose] })
    expect(sizeOfWork(both)).toBe('3 volumes · 3 chapters')
    expect(partName(both, { number: 3, chapters: [books[2]] }).long).toBe('Volume 3')
    expect(partName(both, { number: 4, chapters: loose }).long).toBe('Chapters 28\u201330')
  })

  it('does not claim to know a work that nobody has named', () => {
    expect([facts(work('A')).kind, facts(work('A')).kindKnown]).toEqual(['manga', false])
    expect(facts(work('A', { workKind: { kind: 'manga', from: 'you' } })).kindKnown).toBe(true)
  })

  it('says how far along its reader is', () => {
    const reading = facts(work('A'), { progress: { A: place('4', 10) }, read: { A: ['1', '2', '3'] } })
    expect(reading).toMatchObject({ state: 'reading', line: 'Chapter 4 of 10', along: 0.35 })
    const finished = facts(work('A'), { progress: { A: place('4', 20) }, read: { A: ['4'] } })
    expect(finished).toMatchObject({ line: 'Chapter 5 of 10', along: 0.4 })
    expect(facts(work('A'), { read: { A: chapters(10).map(({ key }) => key) } })).toMatchObject({ state: 'finished', along: 1, line: 'All 10 chapters read' })
    expect(facts(work('A'))).toMatchObject({ state: 'waiting', along: 0 })
  })

  it('counts places where the numbers do not run through', () => {
    const seasons = [chapter(1, { key: '1' }), chapter(2, { key: '2' }), chapter(1, { key: '1~2', label: 'S2 - Chapter 1' })]
    expect(facts(work('A', { chapters: seasons }), { progress: { A: place('1~2') } }).line).toBe('S2 - Chapter 1 · 3 of 3')
    const extra = [chapter(1), chapter(1.5), chapter(2), chapter(Number.NaN, { key: 'x', label: 'Extra: Rain' })]
    expect(facts(work('A', { chapters: extra }), { progress: { A: place('x') } }).line).toBe('Extra: Rain · 4 of 4')
    expect(facts(work('A', { chapters: extra }), { progress: { A: place('1.5') } }).line).toBe('Chapter 1.5 of 2')
  })
})

describe('tabs and shelves', () => {
  const works = [
    facts(work('A', { newChapters: ['10'], workKind: { kind: 'manhwa', from: 'anilist' } }), { progress: { A: place('4') } }),
    facts(work('B', { chapters: [chapter(1, { kind: 'text' })] })),
    facts(work('C'))
  ]
  it('name only what exists, with counts', () => {
    expect(countKinds(works)).toEqual([{ key: 'manga', count: 1 }, { key: 'manhwa', count: 1 }, { key: 'novel', count: 1 }])
    expect(countShelves(works)).toEqual([{ key: 'reading', count: 1 }, { key: 'new', count: 1 }, { key: 'waiting', count: 2 }])
  })
  it('forgets a chosen tab once its last work is gone', () => {
    expect(kindThatExists(works, 'manhwa')).toBe('manhwa')
    expect(kindThatExists(works, 'comic')).toBeNull()
    expect(kindThatExists(works.slice(0, 1), 'manhwa')).toBeNull()
  })
  it('lets a work stand on two shelves', () => {
    expect([isOn('reading', works[0]), isOn('new', works[0]), isOn('finished', works[0])]).toEqual([true, true, false])
  })
})

describe('the menu of a chapter', () => {
  const series = work('A', { chapters: chapters(5) })
  const offers = (at: number, read: string[]) => {
    const calls: string[] = []
    const items = markEntries(series, series.chapters[at - 1], new Set(read), (keys, value) => calls.push(`${keys.join('')}${value ? '+' : '-'}`))
    for (const item of items) item.run()
    return items.map(({ label }, index) => `${label}: ${calls[index]}`)
  }
  it('offers only what changes something', () => {
    expect(offers(1, [])).toEqual(['Mark as read: 1+'])
    expect(offers(3, [])).toEqual(['Mark as read: 3+', 'Mark as read up to here: 123+'])
    expect(offers(3, ['1', '2', '3'])).toEqual(['Mark as unread: 3-'])
    expect(offers(2, ['1', '2', '3', '4'])).toEqual(['Mark as unread: 2-', 'Mark as unread from here on: 2345-'])
  })
  it('means the same chapter when a page count or a look at the folder has replaced it since the menu opened', () => {
    const calls: string[][] = []
    const opened = series.chapters[2]
    const items = markEntries(work('A', { chapters: chapters(6) }), opened, new Set(), (keys) => calls.push([...keys]))
    items.find(({ label }) => label === 'Mark as read up to here')!.run()
    expect(calls).toEqual([['1', '2', '3']])
    // Its file was deleted meanwhile: there is nothing left to mark.
    expect(markEntries(work('A', { chapters: chapters(2) }), opened, new Set(), () => undefined)).toEqual([])
  })
})

describe('the order of the library', () => {
  const library = { progress: { A: place('1', 1, 50), C: place('1', 1, 90) } }
  const works = [
    facts(work('The Zoo', { id: 'Z', addedAt: 40, chaptersAt: 99 }), library),
    facts(work('A 10', { id: 'A', addedAt: 10 }), library),
    facts(work('A 2', { id: 'B', addedAt: 30 }), library),
    facts(work('Çelik', { id: 'C', addedAt: 20 }), library)
  ]
  const order = (sort: Parameters<typeof sortWorks>[1]) => sortWorks(works, sort).map(({ series }) => series.id).join('')
  it('is by last read, newest chapter, name or when it was added', () => {
    expect(order('read')).toBe('CAZB')
    expect(order('newest')).toBe('ZBCA')
    expect(order('name')).toBe('BACZ')
    expect(order('added')).toBe('ZBCA')
  })
})

describe('columns of covers', () => {
  it('lets a few works fill the row, and keeps the last row of many as full as it can be', () => {
    expect(shelfColumns(6, 1444)).toBe(6)
    expect(shelfColumns(2, 1444)).toBe(6)
    expect(shelfColumns(14, 1444)).toBe(7)
    expect(shelfColumns(60, 1444)).toBe(6)
    expect(shelfColumns(64, 1444)).toBe(8)
    expect(shelfColumns(20, 340)).toBe(2)
  })
})

describe('finding a work', () => {
  const berserk = work('Berserk', { anilist: { title: 'Berserk', romaji: 'Berserk', english: 'Berserk', native: 'ベルセルク', synonyms: ['Берсерк'] } as unknown as Series['anilist'] })
  const titan = work('Attack on Titan', { aliases: ['Shingeki no Kyojin'], anilist: { title: 'Attack on Titan', synonyms: ['هجوم العمالقة'] } as unknown as Series['anilist'] })
  const shelf = [berserk, titan, work('Jujutsu Kaisen'), work('Tokyo Ghoul:re'), work("JoJo's Bizarre Adventure - Part 8 - Jojolion"), work('One Piece'), work('Solo Leveling'),
    work('مانجا', { web: { sourceId: '3asq', url: 'https://3asq.online/manga/vinland-saga/', thumbnail: null, shelved: true, checkedAt: 0 } }), work('طريق الفضة'), work('The Ravages of Time')]
  const find = (query: string) => findWorks(shelf, query, namesOf).map(({ title }) => title)

  it('by a part of its name, in any order and without its signs', () => {
    expect(find('ghoul')).toEqual(['Tokyo Ghoul:re'])
    expect(find('TOKYO GHOUL RE')).toEqual(['Tokyo Ghoul:re'])
    expect(find('kaisen juj')).toEqual(['Jujutsu Kaisen'])
    expect(find('onepiece')).toEqual(['One Piece'])
    expect(find('jojos')).toEqual(["JoJo's Bizarre Adventure - Part 8 - Jojolion"])
    expect(find('  ')).toHaveLength(shelf.length)
  })

  it('by another name: AniList’s, one the reader gave, the one in its address', () => {
    expect(find('shingeki')).toEqual(['Attack on Titan'])
    expect(find('هجوم العمالقه')).toEqual(['Attack on Titan'])
    expect(find('ベルセ')).toEqual(['Berserk'])
    expect(find('vinland')).toEqual(['مانجا'])
  })

  it('with small typing mistakes', () => {
    expect(find('berzerk')).toEqual(['Berserk'])
    expect(find('bersrek')).toEqual(['Berserk'])
    expect(find('jujustu kaisen')).toEqual(['Jujutsu Kaisen'])
    expect(find('tokyo goul')).toEqual(['Tokyo Ghoul:re'])
    expect(find('ravges')).toEqual(['The Ravages of Time'])
  })

  it('in Arabic letters for a Latin name, and the other way round', () => {
    expect(find('بيرسيرك')).toEqual(['Berserk'])
    expect(find('بيرزيرك')).toEqual(['Berserk'])
    expect(find('جوجوتسو كايسن')).toEqual(['Jujutsu Kaisen'])
    expect(find('طوكيو غول')).toEqual(['Tokyo Ghoul:re'])
    expect(find('سولو ليفلينج')).toEqual(['Solo Leveling'])
    expect(find('ون بيس')).toEqual(['One Piece'])
    expect(findWorks([work('بيرسيرك'), work('ناروتو')], 'naruto', namesOf).map(({ title }) => title)).toEqual(['ناروتو'])
  })

  it('in Arabic letters for names with an English ’s, an X, and words that are written apart or together', () => {
    const more = [...shelf, work('Choujin X'), work('Hunter x Hunter'), work('Blue Lock'), work('Dandadan'), work('Kaiju No. 8')]
    const hear = (query: string) => findWorks(more, query, namesOf).map(({ title }) => title)
    expect(hear('جوجو')).toContain("JoJo's Bizarre Adventure - Part 8 - Jojolion")
    expect(hear('جوجو')[0]).not.toBe('Kaiju No. 8')
    expect(hear('جوجو ليون')).toEqual(["JoJo's Bizarre Adventure - Part 8 - Jojolion"])
    expect(hear('جوجوليون')[0]).toBe("JoJo's Bizarre Adventure - Part 8 - Jojolion")
    expect(hear('تشوجين اكس')).toEqual(['Choujin X'])
    expect(hear('شوجين إكس')).toEqual(['Choujin X'])
    expect(hear('هانتر x')).toEqual(['Hunter x Hunter'])
    expect(hear('هنتر اكس هنتر')).toEqual(['Hunter x Hunter'])
    expect(hear('بلو لوك')).toEqual(['Blue Lock'])
    expect(hear('دان دا دان')).toEqual(['Dandadan'])
    expect(hear('كايجو')[0]).toBe('Kaiju No. 8')
    // A name in Latin letters is still found the way it is written.
    expect(hear('jojo')).toEqual(["JoJo's Bizarre Adventure - Part 8 - Jojolion"])
    expect(hear('x')).toEqual(['Choujin X', 'Hunter x Hunter'])
  })

  it('reads Arabic letters that are written in several ways as one', () => {
    expect(find('طريق الفضه')).toEqual(['طريق الفضة'])
    expect(foldName('أُسْطُورَة ١٢')).toBe('اسطوره 12')
  })

  it('finds nothing where nothing is called that', () => {
    for (const query of ['naruto', 'xyz', 'كرة القدم', '99']) expect(find(query)).toEqual([])
  })

  it('puts the best answer first', () => {
    const two = [work('Tokyo Ghoul:re'), work('Ghost Tokyo Ghoul'), work('Tokyo Ghoul')]
    expect(findWorks(two, 'tokyo ghoul', namesOf).map(({ title }) => title)).toEqual(['Tokyo Ghoul', 'Tokyo Ghoul:re', 'Ghost Tokyo Ghoul'])
  })

  it('counts mistakes only up to where somebody has typed', () => {
    expect(mistakesToStart('bers', 'berserk')).toBe(0)
    expect(mistakesToStart('besr', 'berserk')).toBe(1)
    expect(soundOf('berserk')).toBe(soundOf('بيرسيرك'))
  })
})
