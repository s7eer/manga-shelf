/** What a recipe can say beside addresses of ordinary pages: parts that are loaded later, data in place of pages, comics and novels side by side. No network. */
import { describe, expect, it } from 'vitest'
import { normalizeRecipe } from '../src/main/site-recipe'
import { AddedSiteConnector } from '../src/main/sources/added-site'
import type { KeptList, KeptLists, SourceConnectorOptions } from '../src/main/sources/base'
import type { SiteDefinition, SiteRecipe } from '../src/shared/sites'
import type { NovelBlock } from '../src/shared/novel'

/* Every site and every name in here is made up. */

const HOME = 'https://paper-moon.example', API = 'https://api.paper-moon.example'
const NOW = Date.parse('2026-12-25T20:00:00Z')
type Answer = string | object | ((body: string) => string | object)
interface Asked { url: string; method: string; body: string; agent: string }

/** A site that has these answers, by address. */
function world(recipe: Partial<SiteRecipe> & { works: string }, answers: Record<string, Answer>, { language = 'en', name = 'Paper Moon', ...options }: Partial<SourceConnectorOptions> & { language?: SiteDefinition['language']; name?: string } = {}) {
  const asked: Asked[] = []
  const known = new Map(Object.entries(answers).map(([url, answer]) => [new URL(url, HOME).href, answer]))
  const checked = normalizeRecipe({ render: [], list: null, search: null, ...recipe })!
  expect(checked).toEqual({ render: [], list: null, search: null, ...recipe })
  const site = new AddedSiteConnector({ id: 'custom:paper-moon.example', name, baseUrl: HOME, language, recipe: checked }, {
    minIntervalMs: 0, maxRetries: 0, backoffMs: 0, now: () => NOW, ...options,
    fetch: async (url, init) => {
      const body = String(init.body ?? '')
      asked.push({ url, method: init.method ?? 'GET', body, agent: new Headers(init.headers).get('user-agent') ?? '' })
      const answer = known.get(url)
      const said = typeof answer === 'function' ? answer(body) : answer
      return said === undefined ? new Response('', { status: 404 }) : new Response(typeof said === 'string' ? said : JSON.stringify(said))
    }
  })
  return { site, asked, urls: () => asked.map(({ url }) => url.replace(HOME, '')), set: (url: string, answer: Answer) => known.set(new URL(url, HOME).href, answer) }
}
const lines = (blocks: NovelBlock[]): string[] => blocks.flatMap((block) => ('t' in block ? [block.t] : []))
const numbers = (count: number): number[] => Array.from({ length: count }, (_, index) => count - index)

describe('a site that loads the parts of its pages', () => {
  const id = (n: number): string => `01J76XYEV8D84PT66XXN4N${String(n).padStart(4, '0')}`
  const card = (n: number): string => `<article><a href="/series/${id(n)}/Work-${n}"><img src="/c/${n}.jpg" alt="Work ${n} cover"></a><a href="/chapters/${id(900 + n)}"><b>Work ${n}</b><i></i><i></i><i></i><i></i><span>Chapter ${n}</span><i></i><time datetime="2026-12-25T10:00:00Z">x</time></a></article>`
  const about = (n: number): string => `<article><a href="/series/${id(n)}/Work-${n}"><img src="/c/${n}.jpg" alt="Work ${n} cover"></a><div><b>Type:</b> <span>Manhwa</span></div><div><b>Tag(s): </b><span>Action,</span> <span>Drama</span></div></article>`
  const recipe = { works: 'series/#/*', list: '/find?offset={0+32}', more: { at: '/latest/{n}' }, about: '/find?offset={0+32}', search: '/find?text={q}&offset={0+32}', searchWords: 'plain' as const, chapters: { at: '/series/{2}/all' }, pages: '{url}/images' }
  const answers = {
    '/latest/1': numbers(12).map(card).join(''), '/latest/2': '', '/find?offset=0': numbers(12).map(about).join(''),
    [`/series/${id(3)}/Work-3`]: `<h1>Work 3</h1><strong>Description</strong><p>${'A long story about a road. '.repeat(3)}</p><a href="/chapters/${id(1)}">Read first</a>`,
    [`/series/${id(3)}/all`]: `<a href="/chapters/${id(2)}"><span>Chapter 2</span><time datetime="2026-12-24T10:00:00Z">x</time></a><a href="/chapters/${id(1)}"><span>Chapter 1</span><time datetime="2026-12-23T10:00:00Z">x</time></a>`,
    [`/chapters/${id(2)}`]: '<section id="pages"></section>', [`/chapters/${id(2)}/images`]: [1, 2].map((n) => `<img src="https://cdn.elsewhere.example/${n}.png" alt="Page ${n}">`).join('')
  }

  it('lists its newest works, and asks for more about them once', async () => {
    const { site, urls } = world(recipe, answers)
    const first = await site.browse(1)
    expect([first.items.length, first.hasMore, first.items[0]]).toEqual([12, true, {
      sourceId: 'custom:paper-moon.example', url: `${HOME}/series/${id(12)}/Work-12`, title: 'Work 12', thumbnail: `${HOME}/c/12.jpg`, latestChapter: 'Chapter 12', latestAt: Date.parse('2026-12-25T10:00:00Z'), kind: 'manhwa', genres: ['Action', 'Drama']
    }])
    await site.browse(1)
    expect((await site.newest()).items).toHaveLength(12)
    expect(urls()).toEqual(['/latest/1', '/find?offset=0', '/latest/1', '/latest/1'])
  })
  it('lists them all the same when nothing more is said, and does not ask for it every time', async () => {
    const { site, urls } = world(recipe, { ...answers, '/find?offset=0': 'nothing here' })
    expect((await site.browse(1)).items).toHaveLength(12)
    expect((await site.browse(1)).items[0].kind).toBeUndefined()
    expect(urls()).toEqual(['/latest/1', '/find?offset=0', '/latest/1'])
  })
  it('has the chapters of a work and the pages of a chapter at addresses of their own', async () => {
    const { site, urls } = world(recipe, answers)
    const work = await site.details(`${HOME}/series/${id(3)}/Work-3`)
    expect(work.chapters).toEqual([{ url: `${HOME}/chapters/${id(2)}`, title: 'Chapter 2', number: 2, dateText: '2026-12-24T10:00:00Z' }, { url: `${HOME}/chapters/${id(1)}`, title: 'Chapter 1', number: 1, dateText: '2026-12-23T10:00:00Z' }])
    // Two pages are a whole chapter where the site has an address for them.
    expect((await site.chapterPages(`${HOME}/chapters/${id(2)}`)).images).toEqual(['https://cdn.elsewhere.example/1.png', 'https://cdn.elsewhere.example/2.png'])
    expect(urls()).toEqual([`/series/${id(3)}/Work-3`, `/series/${id(3)}/all`, `/chapters/${id(2)}/images`])
  })
  it('is only sent words when its search takes signs for orders', async () => {
    const { site, urls } = world(recipe, { '/find?text=man%E2%80%99s%20road%202&offset=0': about(1), '/find?text=man%E2%80%99s%20road%202&offset=32': '' })
    expect((await site.search("man's -road: 2")).items.map(({ title }) => title)).toEqual(['Work 1'])
    expect(urls()).toEqual(['/find?text=man%E2%80%99s%20road%202&offset=0'])
  })
})

describe('a site whose chapters come with a question', () => {
  const work = '/works/silver-road/'
  const row = (n: number): string => `<li data-id="${400 + n}"><a class="row chapter" href="/x9k${n}q/"><span class="row__number">${n}</span><span class="row__title">${n % 2 ? `الجسر ${n + 7}` : ''}</span></a></li>`
  const page = `<h1>طريق الفضة</h1><div data-work="77" data-key="a1b2"></div><ul>${numbers(40).slice(0, 10).map(row).join('')}</ul>`
  const rows = (from: number) => ({ ok: true, data: { html: numbers(40).slice(from, from + 20).map(row).join(''), pages: 2 } })
  const recipe = { works: 'works/*', novels: true as const, chapters: { at: '/ask?of={@data-work}&page={n}', chapter: '/?p={@data-id}' } }

  it('is asked what the page of the work says, and every chapter gets the address that stays', async () => {
    const { site, urls } = world(recipe, { [work]: page, '/ask?of=77&page=1': rows(0), '/ask?of=77&page=2': rows(20) }, { language: 'ar' })
    const { chapters, kind } = await site.details(HOME + work)
    expect([chapters.length, kind, chapters.slice(0, 2)]).toEqual([40, 'novel', [{ url: `${HOME}/?p=440`, title: 'الفصل 40', number: 40, dateText: null }, { url: `${HOME}/?p=439`, title: 'الفصل 39: الجسر 46', number: 39, dateText: null }]])
    expect(urls()).toEqual([work, '/ask?of=77&page=1', '/ask?of=77&page=2'])
  })
  it('can be asked with POST, and has another place where the first one is empty', async () => {
    const send = { works: 'works/*', chapters: { at: '/ask', send: 'action=chapters&work={@data-work}&key={@data-key}', else: '{url}/all' } }
    const list = '<a href="/works/silver-road/chapter-1/">Chapter 1</a>'
    const { site, asked } = world(send, { [work]: page.replace(/<ul>.*<\/ul>/s, ''), '/ask': (body) => (body === 'action=chapters&work=77&key=a1b2' ? list : ''), '/works/silver-road/all': list })
    expect((await site.details(HOME + work)).chapters.map(({ title }) => title)).toEqual(['Chapter 1'])
    expect(asked.map(({ method, body }) => `${method} ${body}`)).toEqual(['GET ', 'POST action=chapters&work=77&key=a1b2'])
    const other = world({ ...send, chapters: { ...send.chapters, send: 'work={@data-other}' } }, { [work]: page.replace(/<ul>.*<\/ul>/s, ''), '/works/silver-road/all': list })
    expect([(await other.site.details(HOME + work)).chapters.length, other.asked.length]).toEqual([1, 2])
  })
  it('keeps a long list, and needs one question the next time', async () => {
    const saved = new Map<string, KeptList>()
    const lists: KeptLists = { list: async (url) => saved.get(url) ?? null, keepList: async (url, list) => { saved.set(url, list) } }
    const plain = { works: 'works/*', chapters: { at: '{url}/list?page={n}' } }
    const list = (from: number): string => numbers(60).slice(from, from + 20).map((n) => `<a href="/works/silver-road/${n}/">Chapter ${n}</a>`).join('')
    const { site, urls } = world(plain, { [work]: '<h1>Silver Road</h1>', '/works/silver-road/list?page=1': list(0), '/works/silver-road/list?page=2': list(20), '/works/silver-road/list?page=3': list(40) }, { lists })
    expect([(await site.details(HOME + work)).chapters.length, urls().length]).toEqual([60, 6])
    expect([(await site.details(HOME + work)).chapters.length, urls().slice(6)]).toEqual([60, [work, '/works/silver-road/list?page=1']])
  })
})

describe('a site of novels that answers with data', () => {
  const work = (n: number, more = {}) => ({ slug: `n${n}`, arabic: `رواية ${n}`, english: `Novel ${n}`, poster_url: `https://img.paper-moon.example/${n}.small.jpg`, num_chapters: n, genre: [{ arabic: 'أكشن', english: 'Action' }], ...more })
  const recipe: Partial<SiteRecipe> & { works: string } = {
    works: 'novel/*', novels: true, list: 'https://api.{host}/novels?page={n}', search: 'https://api.{host}/novels?q={q}&page={n}', more: { at: 'https://api.{host}/week', apart: true }, popular: { at: 'https://api.{host}/home', under: 'ours,theirs' },
    work: 'https://api.{host}/novels/{2}', chapters: { at: 'https://api.{host}/chapters/{2}?page={n}', chapter: '{url}/{@number}' }, pages: 'https://api.{host}/chapters/{2}/{3}', tiny: '.small.', full: '.cover.',
    data: { title: 'arabic|english', names: 'english', cover: 'poster_url', genres: 'genre.(arabic|english)', latest: 'num_chapters', work: 'novel' }
  }
  const week = { results: numbers(100).map((n) => ({ number: n, date: '2026-12-25T10:00:00Z', novel: work(n) })) }
  const answers = {
    [`${API}/week`]: week, [`${API}/novels?page=1`]: { count: 60, next: `${API}/novels?page=2`, results: numbers(30).map((n) => work(n + 200)) }, [`${API}/novels?page=2`]: { count: 60, next: null, results: numbers(30).map((n) => work(n + 230)) },
    [`${API}/home`]: { theirs: [work(3)], ours: [work(1), work(2)], news: [] }, [`${API}/novels?q=road&page=1`]: { count: 1, next: null, results: [work(5)] },
    [`${API}/novels/n5`]: work(5, { about: `${'قصة عن طريق. '.repeat(5)}`, status: 'مكتملة' }),
    [`${API}/chapters/n5?page=1`]: { count: 3, next: null, results: [{ number: 3, title: 'الجسر', date: '2026-12-25' }, { number: 2, title: '1271', date: '2026-12-24' }, { number: 1, title: '1.1+1.2', date: '2026-12-23' }] },
    [`${API}/chapters/n5/3`]: { number: 3, title: 'الجسر', content: '<p>الفصل الثالث</p><p>كان الجسر طويلًا.</p><p>اقرأ الفصول على موقع قمر الورق</p>' }, [`${API}/chapters/n5/2`]: { number: 2, title: '', content: null }
  }
  const novels = () => world(recipe, answers, { language: 'ar', name: 'Paper Moon — قمر الورق' })

  it('shows what is new in parts, and then the catalog from its start', async () => {
    const { site, urls } = novels()
    const pages = [await site.browse(1), await site.browse(2), await site.browse(3), await site.browse(4), await site.browse(5)]
    expect(pages.map(({ items, hasMore }) => [items.length, hasMore, items[0].title])).toEqual([[34, true, 'رواية 100'], [34, true, 'رواية 66'], [32, true, 'رواية 32'], [30, true, 'رواية 230'], [30, false, 'رواية 260']])
    expect(pages[0].items[0]).toEqual({ sourceId: 'custom:paper-moon.example', url: `${HOME}/novel/n100`, title: 'رواية 100', thumbnail: 'https://img.paper-moon.example/100.cover.jpg', latestChapter: 'الفصل 100', latestAt: Date.parse('2026-12-25T10:00:00Z'), kind: 'novel', genres: ['أكشن'], names: ['Novel 100'] })
    expect((await site.newest()).items).toHaveLength(100)
    expect((await site.mostRead()).items.map(({ url }) => url.slice(-2))).toEqual(['n1', 'n2', 'n3'])
    expect((await site.search('road')).items.map(({ title }) => title)).toEqual(['رواية 5'])
    expect(urls()).toEqual([`${API}/week`, `${API}/novels?page=1`, `${API}/novels?page=2`, `${API}/week`, `${API}/home`, `${API}/novels?q=road&page=1`])
  })
  it('has a work, its chapters and their text there', async () => {
    const { site, urls } = novels()
    const { chapters, status, latestChapter, description } = await site.details(`${HOME}/novel/n5`)
    expect([status, latestChapter, description?.length, chapters.map(({ url, title }) => [url.replace(HOME, ''), title])]).toEqual(['completed', 'الفصل 3: الجسر', 64, [['/novel/n5/3', 'الفصل 3: الجسر'], ['/novel/n5/2', 'الفصل 2'], ['/novel/n5/1', 'الفصل 1: 1.1+1.2']]])
    const text = await site.novelChapter(`${HOME}/novel/n5/3`)
    // The name once more, and the advert of the site, are no part of the story.
    expect([text.title, lines(text.blocks)]).toEqual(['الفصل 3: الجسر', ['كان الجسر طويلًا.']])
    await expect(site.novelChapter(`${HOME}/novel/n5/2`)).rejects.toMatchObject({ code: 'locked' })
    expect(urls()).toEqual([`${API}/novels/n5`, `${API}/chapters/n5?page=1`, `${API}/chapters/n5/3`, `${API}/chapters/n5/2`])
  })
})

describe('a site of comics that answers with data', () => {
  const key = (n: number): string => `0000000${n}-aaaa-4bbb-8ccc-000000000000`
  const work = (n: number) => ({ id: key(n), attributes: { title: { en: `Work ${n}` }, last: key(n + 4) } })
  const chapter = (n: number, of: number, language = 'en', team = 't1') => ({ id: key(n), attributes: { chapter: String(n), title: null, at: `2026-12-2${n}T10:00:00Z`, language }, links: [{ type: 'work', id: key(of) }, { type: 'team', id: team }] })
  const recipe: Partial<SiteRecipe> & { works: string } = {
    works: 'title/*', openly: true, steady: '/data/', list: 'https://api.{host}/works?offset={0+20}', more: { at: 'https://api.{host}/chapters?offset={0+100}', works: 'https://api.{host}/works?ids[]={ids}' },
    popular: { at: 'https://api.{host}/works?sort=read', chapters: 'https://api.{host}/chapters?ids[]={ids}' }, work: 'https://api.{host}/works/{2}', chapters: { at: 'https://api.{host}/works/{2}/chapters', chapter: '/chapter/{@id}' },
    pages: 'https://api.{host}/server/{2}', pageAt: '{@server}/data/{@chapter.folder}/{@file}',
    data: { title: 'attributes.title', latest: 'attributes.last', number: 'attributes.chapter', name: 'attributes.title', at: 'attributes.at', language: 'attributes.language', team: 'links[type=team].id', work: 'links[type=work]', images: 'chapter.files' }
  }
  const ids = (list: number[]): string => list.map((n) => `ids%5B%5D=${key(n)}`).join('&')
  const answers = {
    [`${API}/chapters?offset=0`]: { data: [chapter(8, 1), chapter(7, 2), chapter(6, 1), chapter(5, 3), chapter(4, 4), chapter(3, 5)], total: 6 }, [`${API}/works?${ids([1, 2, 3, 4, 5])}`]: { data: [5, 4, 3, 2, 1].map(work) },
    [`${API}/works?sort=read`]: { data: [work(3), work(1), work(2)] }, [`${API}/chapters?${ids([7, 5, 6])}`]: { data: [chapter(5, 1), chapter(6, 2, 'fr')] }, [`${API}/works/${key(1)}`]: { data: { ...work(1), description: 'x' } },
    [`${API}/works/${key(1)}/chapters`]: { data: [chapter(4, 1), chapter(3, 1), { ...chapter(3, 1, 'en', 't2'), id: key(9) }, { ...chapter(3, 1, 'fr'), id: key(8) }] },
    [`${API}/server/${key(4)}`]: { server: 'https://s1.elsewhere.example', chapter: { folder: 'h7', files: ['1-a.png', '2-b.png'] } }
  }
  it('joins its newest chapters with their works, and its works with their newest chapters', async () => {
    const { site, asked } = world(recipe, answers)
    const newest = [[1, 8], [2, 7], [3, 5], [4, 4], [5, 3]]
    expect((await site.newest()).items.map(({ url, latestChapter }) => [url.slice(-36), latestChapter])).toEqual(newest.map(([n, at]) => [key(n), `Chapter ${at}`]))
    // The look for new chapters goes by their works' numbers: it needs one question.
    expect(asked).toHaveLength(1)
    expect((await site.browse(1)).items.map(({ title, latestChapter }) => [title, latestChapter])).toEqual(newest.map(([n, at]) => [`Work ${n}`, `Chapter ${at}`]))
    // A chapter in another language is no news here, and one that is not known says nothing.
    expect((await site.mostRead()).items.map(({ title, latestChapter }) => [title, latestChapter])).toEqual([['Work 3', null], ['Work 1', 'Chapter 5'], ['Work 2', null]])
    expect(new Set(asked.map(({ agent }) => agent.replace(/\/.*/, '')))).toEqual(new Set(['MangaShelf']))
  })
  it('has each chapter once, in one language, and pictures that keep their name on every server', async () => {
    const { site } = world(recipe, answers)
    expect((await site.details(`${HOME}/title/${key(1)}`)).chapters.map(({ url, title, language }) => [url, title, language])).toEqual([[`${HOME}/chapter/${key(4)}`, 'Chapter 4', 'en'], [`${HOME}/chapter/${key(3)}`, 'Chapter 3', 'en']])
    const { images } = await site.chapterPages(`${HOME}/chapter/${key(4)}`)
    expect(images).toEqual(['https://s1.elsewhere.example/data/h7/1-a.png', 'https://s1.elsewhere.example/data/h7/2-b.png'])
    expect([images[0], images[0].replace('s1', 's2')].map(site.pictureName!)).toEqual(Array(2).fill('custom:paper-moon.example data/h7/1-a.png'))
  })
  it('keeps a cover where it lies, whatever the recipe says of the large one', async () => {
    for (const [tiny, full] of [['https://paper-moon.example', 'https://elsewhere.example'], ['paper-moon', 'elsewhere'], ['/c/', '@elsewhere.example/c/'], ['1.jpg', '1.large.jpg']]) {
      const recipe = normalizeRecipe({ render: [], works: 'novel/*', list: 'https://api.{host}/novels?page={n}', search: null, tiny, full, data: { title: 'title', cover: 'cover' } })!
      const site = new AddedSiteConnector({ id: 'custom:paper-moon.example', name: 'Paper Moon', baseUrl: HOME, language: 'en', recipe }, { minIntervalMs: 0, maxRetries: 0, backoffMs: 0, now: () => NOW, fetch: async () => new Response(JSON.stringify({ results: [{ slug: 'a', title: 'A', cover: '/c/1.jpg' }] })) })
      const [{ thumbnail }] = (await site.browse(1)).items
      expect([tiny, new URL(thumbnail!).hostname, new URL(thumbnail!).username]).toEqual([tiny, 'paper-moon.example', ''])
    }
  })
  it('leaves out novels that cannot be read here', async () => {
    const recipe = { works: 'title/*', comicsOnly: true as const, list: 'https://api.{host}/works?page={n}', search: 'https://api.{host}/works?q={q}', data: { title: 'title', kind: 'kind' } }
    const both = { data: [{ id: 'a1', title: 'Comic One', kind: 'Manga' }, { id: 'a2', title: 'Novel Two', kind: 'Novel' }] }
    const { site } = world(recipe, { [`${API}/works?page=1`]: both, [`${API}/works?q=one`]: both })
    expect([(await site.browse(1)).items, (await site.search('one')).items].map((items) => items.map(({ title }) => title))).toEqual([['Comic One'], ['Comic One']])
  })
})

describe('a site with comics and novels', () => {
  const card = (n: number, kind: string): string => `<article><a href="/works/w${n}"><img src="/c/${n}.jpg" alt="Work ${n}"></a><span class="badge">${kind}</span><a href="/works/w${n}/2">Chapter 2</a></article>`
  const list = [card(1, 'Manhwa'), card(2, 'Novel'), card(3, 'Manhua'), card(4, 'Novel'), card(5, 'Manhwa')].join('')
  const story = numbers(40).map((n) => `<p>Line ${n} of a story that goes on for a while, as stories do.</p>`).join('')
  const recipe = { works: 'works/*', list: '/works?page={n}', search: '/works?q={q}', alsoNovels: true as const }
  const answers = {
    '/works?page=1': list, '/works?q=work': list, '/works?kind=novel&page=1': card(2, 'Novel') + card(4, 'Novel') + card(6, 'Novel'),
    '/works/w2/2': `<h1>Work 2 - Chapter 2</h1><img src="/art.jpg" alt=""><article class="entry-content">${story}</article>`, '/works/w1/2': `<h1>Work 1</h1><div class="reading-content">${[1, 2, 3, 4].map((n) => `<img src="/p/${n}.jpg">`).join('')}</div>`
  }
  it('lists both, or its novels alone', async () => {
    const { site, urls } = world(recipe, answers)
    expect([site.info.alsoNovels, site.info.novels]).toEqual([true, undefined])
    expect((await site.browse(1)).items.map(({ kind }) => kind)).toEqual(['manhwa', 'novel', 'manhua', 'novel', 'manhwa'])
    expect((await site.browse(1, 'novel')).items.map(({ title }) => title)).toEqual(['Work 2', 'Work 4'])
    expect((await site.search('work', 'novel')).items.map(({ title }) => title)).toEqual(['Work 2', 'Work 4'])
    expect((await world({ ...recipe, novelList: '/works?kind=novel&page={n}' }, answers).site.browse(1, 'novel')).items.map(({ title }) => title)).toEqual(['Work 2', 'Work 4', 'Work 6'])
    expect(urls()).toEqual(['/works?page=1', '/works?page=1', '/works?q=work'])
  })
  it('says of a chapter that it is text, and reads it', async () => {
    const { site } = world(recipe, answers)
    expect(await site.chapterPages(`${HOME}/works/w2/2`)).toEqual({ chapterUrl: `${HOME}/works/w2/2`, images: [], text: true })
    expect(lines((await site.novelChapter(`${HOME}/works/w2/2`)).blocks)).toHaveLength(40)
    expect((await site.chapterPages(`${HOME}/works/w1/2`)).images).toHaveLength(4)
  })
  it('writes the signs in a name as the site does', async () => {
    const data = `<script data-tsr-stream-part="">$_TSR.router=($R=>$R[0]={initialPosts:$R[1]=[$R[2]={id:1,slug:"rank-1: the king's",postTitle:"Rank 1",isNovel:!0,chapters:$R[3]=[]}]})($R["tsr"])</script>`
    const { site } = world({ works: 'works/*', list: '/works?page={n}', alsoNovels: true, rawNames: true }, { '/works?page=1': data })
    expect((await site.browse(1)).items.map(({ url, kind }) => [url, kind])).toEqual([["https://paper-moon.example/works/rank-1: the king's", 'novel']])
  })
})
