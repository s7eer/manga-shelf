import { describe, expect, it } from 'vitest'
import { dataOf, goesOn, htmlInData, type DataReader } from '../src/main/sources/data-answers'
import { chaptersInData, pagesInData, textInData } from '../src/main/sources/data-chapters'
import { workInData, worksInData } from '../src/main/sources/data-works'
import { namesOf } from '../src/main/sources/data-names'
import type { SiteRecipe } from '../src/shared/sites'

/* Every site and every name in here is made up. */

const HOME = 'https://paper-moon.example'
const NOW = Date.parse('2026-12-25T20:00:00Z')
const reader = (recipe: Partial<SiteRecipe> = {}): DataReader => ({ home: HOME, works: recipe.works ?? 'works/*', names: namesOf(recipe), now: NOW, ...(recipe.coverAt ? { coverAt: recipe.coverAt } : {}) })
const uuid = (index: number): string => `1b5e1c0e-0000-4000-8000-00000000000${index}`

describe('a list in data', () => {
  const work = (slug: string, more: Record<string, unknown> = {}) => ({ id: slug.length, slug, title: `The ${slug}`, cover: `/covers/${slug}.jpg`, ...more })

  it('is found wherever it lies, by what its entries are', () => {
    const answer = { ok: true, menu: [{ name: 'News', url: '/news' }, { name: 'About', url: '/about' }, { name: 'Help', url: '/help' }, { name: 'Shop', url: '/shop' }], data: { page: 1, items: [work('road', { type: 'Manhwa', genres: [{ id: 1, name: 'Action' }, { id: 2, name: 'Drama' }], alt_titles: ['Silver Road'], latest_chapter: { number: 12, created_at: '2026-12-25T18:00:00Z' } }), work('sea', { genres: ['Romance'], latest_chapter: 'Chapter 3' }), work('hill')] } }
    expect(worksInData(answer, reader())).toEqual([
      { id: '4', url: `${HOME}/works/road`, title: 'The road', cover: `${HOME}/covers/road.jpg`, kind: 'manhwa', genres: ['Action', 'Drama'], names: ['Silver Road'], latestChapter: 'Chapter 12', latestAt: Date.parse('2026-12-25T18:00:00Z') },
      { id: '3', url: `${HOME}/works/sea`, title: 'The sea', cover: `${HOME}/covers/sea.jpg`, genres: ['Romance'], latestChapter: 'Chapter 3' },
      { id: '4', url: `${HOME}/works/hill`, title: 'The hill', cover: `${HOME}/covers/hill.jpg` }
    ])
  })
  it('or stands under a name, one part after the other', () => {
    const answer = { translated: [work('a'), work('b')], finished: [work('c'), work('d'), work('e')], written: [work('f')] }
    expect(worksInData(answer, reader(), { under: 'translated,written' }).map(({ title }) => title)).toEqual(['The a', 'The b', 'The f'])
  })
  it('can be one of chapters that name their work', () => {
    const answer = { results: [{ number: 20, title: 'الفصل العشرين', date: '2026-12-25T21:17:02.265889+02:00', novel: { id: 1, arabic: 'طريق الفضة', english: 'Silver Road', slug: 'silver-road', poster_url: 'https://media.paper-moon.example/a.small.png' } }, { number: 7, title: '', date: null, novel: { id: 2, arabic: 'جسر', english: 'work-391-1096', slug: 'work-391-1096', poster_url: '' } }] }
    const own = reader({ works: 'novel/*', data: { title: 'arabic|english', names: 'english' } })
    expect(worksInData(answer, own)).toEqual([
      { id: '1', url: `${HOME}/novel/silver-road`, title: 'طريق الفضة', cover: 'https://media.paper-moon.example/a.small.png', names: ['Silver Road'], latestChapter: 'Chapter 20', latestAt: Date.parse('2026-12-25T19:17:02.265Z') },
      // Where nobody gave a name, its address stands in the place of one.
      { id: '2', url: `${HOME}/novel/work-391-1096`, title: 'جسر', cover: null, latestChapter: 'Chapter 7' }
    ])
  })
  const wrapped: Partial<SiteRecipe> = {
    works: 'title/*', coverAt: 'https://uploads.{host}/covers/{slug}/{@cover}.512.jpg',
    data: { title: 'attributes.title', names: 'attributes.title,attributes.altTitles', cover: 'relations[type=cover].attributes.fileName', genres: 'attributes.tags[attributes.group=genre].attributes.name', tags: 'attributes.tags.attributes.name', kind: 'attributes.originalLanguage', rating: 'attributes.contentRating', languages: 'attributes.spoken', state: 'attributes.status', year: 'attributes.year', last: 'attributes.lastChapter', anew: 'attributes.resets', latest: 'attributes.newestChapter', number: 'attributes.chapter', name: 'attributes.title', volume: 'attributes.volume', at: 'attributes.openAt', elsewhere: 'attributes.externalUrl', work: 'relations[type=manga]', language: 'attributes.translatedLanguage', team: 'relations[type=group].id' }
  }
  const wrap = (index: number, attributes: Record<string, unknown> = {}) => ({ id: uuid(index), type: 'manga', attributes: { title: { 'ja-ro': `Michi ${index}` }, altTitles: [{ fr: 'Route' }, { ja: '道' }, { en: 'Road' }, { en: 'The Road' }, { pl: 'The Road' }], originalLanguage: 'ko', contentRating: 'safe', spoken: ['en', 'ar'], tags: [{ attributes: { group: 'genre', name: { en: 'Action' } } }, { attributes: { group: 'format', name: { en: 'Long Strip' } } }], ...attributes }, relations: [{ id: uuid(8), type: 'cover', attributes: { fileName: 'c.png' } }, { id: uuid(9), type: 'manga', related: 'sequel' }] })

  it('can wrap everything in boxes of its own', () => {
    expect(worksInData({ result: 'ok', data: [wrap(1), wrap(2, { spoken: [] })] }, reader(wrapped))).toEqual([{
      id: uuid(1), url: `${HOME}/title/${uuid(1)}`, title: 'Michi 1', cover: `https://uploads.paper-moon.example/covers/${uuid(1)}/c.png.512.jpg`, kind: 'manhwa', genres: ['Action', 'Long Strip'], rating: 'safe', languages: ['en', 'ar'],
      // The English name that is used in other languages too stands first. A language that nobody types here is left out.
      names: ['The Road', 'Road', '道']
    }])
  })
  it('says how far a work must have come', () => {
    const at = (attributes: Record<string, unknown>) => worksInData({ data: [wrap(1, attributes)] }, reader(wrapped))[0].atLeast
    expect([at({ status: 'ongoing', year: 2003 }), at({ status: 'completed', year: 2001, lastChapter: '323' }), at({ status: 'ongoing', year: 2026 }), at({ year: 1990, resets: true }), at({})]).toEqual([46, 322, undefined, undefined, undefined])
  })
  it('of chapters can have only the number of their work', () => {
    const chapter = (work: number, number: string | null, more: Record<string, unknown> = {}) => ({ id: uuid(7), type: 'chapter', attributes: { chapter: number, title: null, volume: null, openAt: '2026-12-25T18:00:00+00:00', externalUrl: null, ...more }, relations: [{ id: uuid(6), type: 'group' }, { id: uuid(work), type: 'manga' }] })
    const found = worksInData({ data: [chapter(1, '12'), chapter(2, null, { title: 'Afterword' }), chapter(1, '11'), chapter(3, '5', { externalUrl: 'https://elsewhere.example/5' }), chapter(4, null, { volume: '3' }), chapter(5, null)] }, reader(wrapped), { ofChapters: true })
    expect(found.map(({ id, latestChapter, latestAt }) => [id, latestChapter, latestAt])).toEqual([[uuid(1), 'Chapter 12', Date.parse('2026-12-25T18:00:00Z')], [uuid(2), 'Afterword', Date.parse('2026-12-25T18:00:00Z')], [uuid(4), 'Volume 3', Date.parse('2026-12-25T18:00:00Z')], [uuid(5), 'Oneshot', Date.parse('2026-12-25T18:00:00Z')]])
  })
  it('names the newest chapter by its number alone, where the site does', () => {
    expect(worksInData({ data: [wrap(1, { newestChapter: uuid(5) })] }, reader(wrapped))[0]).toMatchObject({ latestId: uuid(5) })
    expect(worksInData({ data: [wrap(1, { newestChapter: uuid(5) })] }, reader(wrapped))[0]).not.toHaveProperty('latestChapter')
  })
  it('goes on as long as it says so', () => {
    const at = (answer: object, page: number, count = 20, step = 20) => goesOn(answer, { page, count, step })
    expect([at({ next: 'http://x/?page=2' }, 1), at({ next: null, count: 90 }, 1), at({ total: 45 }, 2), at({ total: 45 }, 3), at({ meta: { last_page: 4 } }, 3), at({ meta: { last_page: 4 } }, 4), at({ hasMore: false }, 1), at({ totalCount: 21 }, 1)]).toEqual([true, false, true, false, true, false, false, true])
    // Nothing said: a full page may have another one behind it.
    expect([at({ data: [] }, 1, 20), at({ data: [] }, 1, 3)]).toEqual([true, false])
  })
  it('has works of this site alone, whatever the recipe calls their addresses', () => {
    for (const works of ['/elsewhere.example/*', '//elsewhere.example/*', '\\\\elsewhere.example\\*', 'https://elsewhere.example/*', '/\\elsewhere.example/*']) {
      const found = worksInData({ data: [{ slug: 'road', title: 'Road' }] }, reader({ works }))
      expect(found.map(({ url }) => new URL(url).hostname).filter((host) => host !== 'paper-moon.example'), works).toEqual([])
    }
  })
})

describe('a work in data', () => {
  it('says all it says', () => {
    const answer = { data: { slug: 'road', title: 'Road', description: '<p>A story of a [road](https://x.example).</p>\n\n---\n\n- [Shop](https://y.example)', status: 'finished', author: { name: 'Somebody' }, artists: ['One', 'Two'], genres: ['Action'], thumbnail: 'https://c.paper-moon.example/1.jpg' } }
    expect(workInData(answer, reader(), `${HOME}/works/road`)).toMatchObject({ title: 'Road', description: 'A story of a road.', status: 'completed', author: 'Somebody', artist: 'One', genres: ['Action'], cover: 'https://c.paper-moon.example/1.jpg', names: [] })
    expect(workInData({ error: 'nothing here' }, reader(), `${HOME}/works/road`)).toBeNull()
  })
  it('is read in no time, whatever its story has in it, and has a name and a story of some length', () => {
    const start = process.cpuUsage()
    for (const sign of ['\n', '[', ' ', '-', '_', '*', '![', '](', '<', '\n-', '\n--- ']) workInData({ slug: 'road', title: 'Road', description: `a${sign.repeat(60_000)}a` }, reader(), `${HOME}/works/road`)
    const found = workInData({ slug: 'road', title: '('.repeat(200_000), description: 'x'.repeat(200_000) }, reader(), `${HOME}/works/road`)
    expect([found!.title.length <= 200, found!.description!.length <= 20_000]).toEqual([true, true])
    const { user, system } = process.cpuUsage(start)
    expect((user + system) / 1000).toBeLessThan(1500)
  })
  it('keeps the story in front of the line, in plain words', () => {
    const story = (description: string): string | null => workInData({ slug: 'road', title: 'Road', description }, reader(), `${HOME}/works/road`)!.description
    expect(story(`A long quiet story about a road and a harbour.\n\n---\n**Links:**\n- [Shop](https://shop.example/a)`)).toBe('A long quiet story about a road and a harbour.')
    expect(story(`A long quiet story about a road and a harbour.\r\n ***  \r\n[Shop](https://shop.example/a)`)).toBe('A long quiet story about a road and a harbour.')
    expect(story('See ![a map](https://a.example/m.png) and [the *old* harbour](https://a.example/h) [soon]')).toBe('See a map and the old harbour [soon]')
    // A line with nothing before it: then what stands behind it is the story.
    expect(story('Short.\n___\nA long quiet story about a road.')).toBe('Short.\n___\nA long quiet story about a road.')
  })
})

describe('the chapters of a work in data', () => {
  const url = `${HOME}/works/road`
  it('have an address of their own, or one that is made of the work and their number', () => {
    const list = (more: (n: number) => Record<string, unknown>) => ({ results: [3, 2, 1].map((number) => ({ number, title: number === 2 ? 'The Bridge' : `Chapter ${number}`, date: '2026-12-01T10:00:00Z', ...more(number) })) })
    expect(chaptersInData(list((n) => ({ slug: `chapter-${n}` })), reader(), url)).toEqual([
      { url: `${url}/chapter-3`, title: 'Chapter 3', number: 3, dateText: '2026-12-01T10:00:00Z' }, { url: `${url}/chapter-2`, title: 'Chapter 2 - The Bridge', number: 2, dateText: '2026-12-01T10:00:00Z' }, { url: `${url}/chapter-1`, title: 'Chapter 1', number: 1, dateText: '2026-12-01T10:00:00Z' }
    ])
    expect(chaptersInData(list(() => ({})), reader(), url, '{url}/{@number}').map((chapter) => chapter.url)).toEqual([3, 2, 1].map((n) => `${url}/${n}`))
    expect(chaptersInData(list((n) => ({ id: `x${n}` })), reader(), url, '/chapter/{@id}').map((chapter) => chapter.url)).toEqual([3, 2, 1].map((n) => `${HOME}/chapter/x${n}`))
    expect(chaptersInData(list((n) => ({ url: `/read/${n}` })), reader(), url).map((chapter) => chapter.url)).toEqual([3, 2, 1].map((n) => `${HOME}/read/${n}`))
  })
  it('are sold where they say so, or have a price, and those that lie elsewhere are none', () => {
    const chapters = [{ number: 4, slug: 'c-4', is_locked: true }, { number: 3, slug: 'c-3', price: 20 }, { number: 2, slug: 'c-2', price: 0 }, { number: 1, slug: 'c-1', external_url: 'https://elsewhere.example/1' }]
    expect(chaptersInData({ chapters }, reader(), url).map(({ number, locked }) => [number, locked])).toEqual([[4, true], [3, true], [2, undefined]])
  })
  it('are read in one language, and each of them once', () => {
    const one = (number: number, language: string, team: string) => ({ number, slug: `${number}-${language}-${team}`, language, group: team })
    const chapters = [one(3, 'en', 'a'), one(3, 'en', 'b'), one(3, 'fr', 'c'), one(2, 'en', 'b'), one(2, 'ar', 'd'), one(1, 'en', 'b'), one(1, 'ar', 'd')]
    // Arabic has at least half of what English has.
    expect(chaptersInData({ chapters }, reader(), url).map((chapter) => chapter.url.split('/').pop())).toEqual(['2-ar-d', '1-ar-d'])
    expect(chaptersInData({ chapters: chapters.filter(({ language }) => language !== 'ar') }, reader(), url).map((chapter) => chapter.url.split('/').pop())).toEqual(['3-en-b', '2-en-b', '1-en-b'])
    expect(chaptersInData({ chapters }, reader(), url)[0]).toMatchObject({ language: 'ar' })
  })
  it('have a day only where it can be one', () => {
    const at = (date: unknown) => chaptersInData({ chapters: [{ number: 1, title: 'One', slug: 'one', date }] }, reader(), `${HOME}/works/road`)[0].dateText
    expect([1_798_000_000, 1_798_000_000_000].map(at)).toEqual(Array(2).fill(new Date(1_798_000_000_000).toISOString()))
    expect([1e21, 1_798_000_000_000_000_000, 0, -5].map(at)).toEqual([null, null, null, null])
  })
  it('have names of some length', () => {
    const [chapter] = chaptersInData({ chapters: [{ number: 1, title: 'x'.repeat(100_000), slug: 'one' }, { number: 2, title: 'Two', slug: 'two' }] }, reader(), `${HOME}/works/road`)
    expect(chapter.title.length).toBeLessThanOrEqual(220)
  })
})

describe('a chapter in data', () => {
  it('names its pages, with their sizes', () => {
    expect(pagesInData({ chapter: { id: 1, pages: [{ url: '/s/2.webp', width: 800, height: 1200, order: 2 }, { url: '/s/1.webp', width: 800, height: 1100, order: 1 }] }, more: ['/s/9.webp'] }, reader())).toEqual({ images: [`${HOME}/s/1.webp`, `${HOME}/s/2.webp`], sizes: [{ width: 800, height: 1100 }, { width: 800, height: 1200 }] })
    expect(pagesInData({ data: { list: ['https://cdn.example/1.jpg', 'https://cdn.example/2.jpg', 'https://cdn.example/3.jpg'] } }, reader())?.images).toHaveLength(3)
  })
  it('or only the files, and where they lie', () => {
    const answer = { server: 'https://node7.example', chapter: { folder: 'ab12', files: ['1-x.png', '2-y.png'], small: ['1.jpg', '2.jpg', '3.jpg'] } }
    expect(pagesInData(answer, reader({ data: { images: 'chapter.files' } }), '{@server}/data/{@chapter.folder}/{@file}{@chapter.suffix}')?.images).toEqual(['https://node7.example/data/ab12/1-x.png', 'https://node7.example/data/ab12/2-y.png'])
  })
  it('or its text, in pieces', () => {
    expect(textInData({ number: 5, title: 'x', content: [['<p>One.', '<p>Two.'], ['<p>Three.']] }, reader())).toBe('<p>One.\n<p>Two.\n<p>Three.')
    expect(textInData({ number: 5, title: 'x' }, reader())).toBeNull()
  })
  it('has nothing of all this when it is something else', () => {
    expect(pagesInData({ ok: true }, reader())).toBeNull()
    expect([dataOf('<html>'), dataOf('{broken'), dataOf(' {"a":1}')]).toEqual([undefined, undefined, { a: 1 }])
    expect(htmlInData({ success: true, data: { html: '<li><a href="/a">A</a></li>', note: 'plain' } })).toBe('<li><a href="/a">A</a></li>')
    expect(htmlInData({ success: true, data: [] })).toBeNull()
  })
})
