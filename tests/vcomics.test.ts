import { describe, expect, it } from 'vitest'
import { AddedSiteConnector } from '../src/main/sources/added-site'
import type { SiteDefinition } from '../src/shared/sites'

/* Pages of a site built with VComics, cut down to what is read of them. The site and every name in them are made up. */

const NOW = Date.parse('2026-12-25T20:00:00Z')
const at = 'https://linden.example'
const site: SiteDefinition = {
  id: 'custom:linden.example', name: 'Linden', baseUrl: at, language: 'en',
  recipe: { render: [], works: 'series/*', list: '/series/?page={n}&order=update', search: null, index: '/series-sitemap.xml', more: { at: '/' }, popular: { at: '/', under: 'Popular Today' }, comicsOnly: true }
}
const script = (data: string): string => `<script data-tsr-stream-part="">$_TSR.router=($R=>$R[0]={${data}})($R["tsr"])</script>`

function reader(pages: Record<string, string>, asked: string[] = [], definition: SiteDefinition = site, now = () => NOW): AddedSiteConnector {
  return new AddedSiteConnector(definition, { minIntervalMs: 0, maxRetries: 0, backoffMs: 0, now, fetch: async (url) => {
    const path = url.replace(definition.baseUrl, '')
    asked.push(path)
    return pages[path] === undefined ? new Response('', { status: 404 }) : new Response(pages[path])
  } })
}

interface Made { slug: string; type?: string; novel?: boolean; chapters?: [number: number, at: string, locked?: boolean][] }
let count = 10
const chaptersOf = (chapters: NonNullable<Made['chapters']>): string => chapters.map(([number, when, locked]) => `$R[${count++}]={id:${count},number:${number},title:"",slug:"chapter-${number}",createdAt:"${when}",hasPurchased:!1,isLocked:!${locked ? 0 : 1},isAccessible:!${locked ? 1 : 0}}`).join(',')
const post = ({ slug, type = 'MANHWA', novel = false, chapters = [[4, '2026-12-24T08:00:00.000Z']] }: Made): string =>
  `$R[${count++}]={id:${count},slug:"${slug}",postTitle:"Work ${slug.toUpperCase()}",featuredImage:"https://storage.test/up/${slug}.png",isNovel:!${novel ? 0 : 1},seriesType:"${type}",seriesStatus:"ONGOING",hot:!1,saleEndDate:null,genres:$R[${count++}]=[$R[${count++}]={id:1,name:"Action",color:""},$R[${count++}]={id:2,name:"School Life",color:""}],chapters:$R[${count++}]=[${chaptersOf(chapters)}],averageRating:9.1}`
const list = (works: Made[], page?: number): string => `<h1>Series</h1>${works.map(({ slug }) => `<a href="/series/${slug}"><img src="https://storage.test/small/${slug}.webp" alt=""><span>NEW</span></a>`).join('')}${script(`itemsPerPage:36,initialPosts:$R[9]=[${works.map(post).join(',')}]${page ? `,initialQueryState:$R[7]={page:${page},searchTerm:"",genres:""}` : ''}`)}`
const FIRST = '/series/?page=1&order=update'

describe('the list of a site built with VComics', () => {
  const works: Made[] = [
    { slug: 'a', chapters: [[40, '2026-12-25T19:26:41.228Z', true], [39, '2026-12-12T17:07:45.202Z'], [38, '2026-12-06T18:34:20.182Z']] },
    { slug: "b's-road!", type: 'MANHUA', chapters: [[7, '2026-12-25T18:00:00.000Z']] },
    { slug: 'told', type: 'NOVEL', novel: true },
    { slug: 'c', type: 'MANGA', chapters: [[3, '2026-12-25T19:00:00.000Z', true], [2, '2026-12-24T19:00:00.000Z', true]] },
    { slug: 'd' }, { slug: 'e' }, { slug: 'f' }, { slug: 'g' }
  ]
  it('names the newest chapter that can be read, not the one that is still sold', async () => {
    const { items, hasMore } = await reader({ [FIRST]: list(works) }).browse(1)
    expect(items[0]).toEqual({
      sourceId: 'custom:linden.example', url: `${at}/series/a`, title: 'Work A', thumbnail: 'https://storage.test/up/a.png', kind: 'manhwa', genres: ['Action', 'School Life'],
      // 40 can open at any time: nobody can go by this list and say that nothing came.
      latestChapter: 'Chapter 39', latestAt: Date.parse('2026-12-12T17:07:45.202Z'), latestBy: NOW, sold: true
    })
    expect(items[1]).toMatchObject({ url: `${at}/series/b's-road!`, kind: 'manhua', latestChapter: 'Chapter 7', latestAt: Date.parse('2026-12-25T18:00:00.000Z') })
    expect([items[1].latestBy, items[1].sold]).toEqual([undefined, undefined])
    // Every chapter it names is sold: what can be read is older than the older one.
    expect([items[2].title, items[2].latestChapter, items[2].latestAt, items[2].latestBy]).toEqual(['Work C', null, Date.parse('2026-12-24T19:00:00.000Z'), NOW])
    expect(hasMore).toBe(true)
  })
  it('leaves its novels out', async () => {
    expect((await reader({ [FIRST]: list(works) }).browse(1)).items.map(({ title }) => title)).not.toContain('Work TOLD')
  })
  it('goes on when the site gives its first page once more, and ends when it does nothing else', async () => {
    const more = [...works, { slug: 'h' }, { slug: 'i' }]
    const pages = Object.fromEntries([1, 2, 3, 4, 5, 6].map((page) => [`/series/?page=${page}&order=update`, list(page === 3 ? more : works)]))
    const connector = reader(pages)
    await connector.browse(1)
    expect(await connector.browse(2)).toEqual({ items: [], hasMore: true, page: 2 })
    expect((await connector.browse(3)).items.map(({ title }) => title)).toContain('Work I')
    expect([await connector.browse(4), await connector.browse(5), await connector.browse(6)].map(({ items, hasMore }) => [items.length, hasMore])).toEqual([[0, true], [0, true], [0, false]])
  })
  it('is read from its links on the day the data has another shape', async () => {
    const plain = list(works).replace('initialPosts:', 'firstPosts:')
    const { items } = await reader({ [FIRST]: plain }).browse(1)
    expect([items.length, items[0].url, items[0].kind]).toEqual([8, `${at}/series/a`, undefined])
  })
})

describe('what is read most there', () => {
  const top = (slugs: string[]): string => slugs.map((slug, index) => `$R[${count++}]={id:${index + 1},title:"Work ${slug.toUpperCase()}",slug:"${slug}",coverImage:"https://storage.test/up/${slug}.png",tags:$R[${count++}]=[$R[${count++}]={name:"Drama",color:"#64748b1A"}]}`).join(',')
  const start = `${['f', 'g'].map((slug) => `<a href="/series/${slug}"><img src="https://storage.test/${slug}.webp" alt=""></a>`).join('')}<h2>Popular Today</h2>${script(
    `latestMangaPosts:$R[1]=[${['a', 'b'].map((slug) => post({ slug })).join(',')}],posts:$R[2]=[${['c', 'b', 'd'].map((slug) => post({ slug })).join(',')}],transformedTopSeries:$R[3]=[${top(['b', 'a', 'x'])}],posts:$R[4]=[$R[5]={id:1,slug:"news",title:"Site news"}]`)}`
  it('are the ten of the month, then the ones of the day, each once', async () => {
    const asked: string[] = []
    const { items } = await reader({ '/': start, [FIRST]: list(['g', 'f', 'e', 'd', 'c', 'b'].map((slug) => ({ slug }))) }, asked).mostRead()
    expect(items.map(({ title }) => title)).toEqual(['Work B', 'Work A', 'Work X', 'Work C', 'Work D'])
    // What the short list does not say stands in another one on the same page.
    expect([items[0].kind, items[0].latestChapter, items[2].kind, items[2].genres]).toEqual(['manhwa', 'Chapter 4', undefined, ['Drama']])
    expect(asked).toEqual(['/'])
  })
  it('are known of a site that somebody added, too', async () => {
    const added: SiteDefinition = { id: 'custom:some-site.com', name: 'Some', baseUrl: 'https://some-site.com', language: 'en', recipe: { render: [], works: 'series/*', list: '/series/?page={n}&order=update', search: null } }
    const newest = list(['g', 'f', 'e', 'd', 'c', 'b'].map((slug) => ({ slug })))
    expect((await reader({ '/': start, [FIRST]: newest }, [], added).mostRead()).items.map(({ title }) => title)).toEqual(['Work B', 'Work A', 'Work X', 'Work C', 'Work D'])
    // Without such a list its start page says nothing about readers.
    expect((await reader({ '/': list([{ slug: 'z' }, { slug: 'y' }, { slug: 'x' }, { slug: 'w' }, { slug: 'v' }]), [FIRST]: newest }, [], added).mostRead()).items).toEqual([])
  })
})

describe('its newest comics', () => {
  const latest = (slugs: string[]): string => `latestMangaPosts:$R[1]=[${slugs.map((slug) => post({ slug })).join(',')}],latestNovelPosts:$R[2]=[${post({ slug: 'told', type: 'NOVEL', novel: true })}]`
  const start = `<h2>Popular Today</h2>${script(`${latest(['a', 'b', 'c', 'd', 'e', 'f'])},transformedTopSeries:$R[3]=[$R[4]={id:1,title:"Work B",slug:"b",coverImage:"https://storage.test/up/b.png"}]`)}`
  // The list has novels in between, so that fewer comics find a place on its first page.
  const mixed = list(['a', 'n1', 'n2', 'b', 'n3', 'c', 'd', 'e'].map((slug) => (/n\d/.test(slug) ? { slug, type: 'NOVEL', novel: true } : { slug })))
  it('are the ones its start page names, which says in the same answer what is read most', async () => {
    const asked: string[] = []
    const connector = reader({ '/': start, [FIRST]: mixed, [FIRST.replace('1', '2')]: list(['f', 'g', 'h', 'i', 'j', 'k'].map((slug) => ({ slug }))) }, asked)
    expect((await connector.browse(1)).items.map(({ title }) => title)).toEqual(['Work A', 'Work B', 'Work C', 'Work D', 'Work E', 'Work F'])
    expect((await connector.mostRead()).items.map(({ title }) => title)).toEqual(['Work B'])
    expect(asked).toEqual(['/'])
    // The catalog goes on behind them.
    expect((await connector.browse(2)).items.map(({ title }) => title)).toEqual(['Work F', 'Work G', 'Work H', 'Work I', 'Work J', 'Work K'])
  })
  it('go on with the page that was asked for: one that calls itself the first is passed over, whatever is on it', async () => {
    // "Y" and "Z" are too old for the start page, and still on the first page of the list.
    const again = list(['a', 'b', 'c', 'd', 'y', 'z'].map((slug) => ({ slug })), 1)
    const page = (number: number): string => FIRST.replace('1', String(number))
    const connector = reader({ '/': start, [page(2)]: again, [page(3)]: list(['a', 'b', 'c', 'd', 'e', 'f'].map((slug) => ({ slug })), 3), [page(4)]: again, [page(5)]: again, [page(6)]: again })
    await connector.browse(1)
    expect(await connector.browse(2)).toEqual({ items: [], hasMore: true, page: 2 })
    expect((await connector.browse(3)).items).toHaveLength(6)
    expect([await connector.browse(4), await connector.browse(5), await connector.browse(6)].map(({ items, hasMore }) => [items.length, hasMore])).toEqual([[0, true], [0, true], [0, false]])
  })
  it('come out of the list on the day the start page has none', async () => {
    const { items } = await reader({ '/': '<h1>Linden</h1>', [FIRST]: mixed }).browse(1)
    expect(items.map(({ title }) => title)).toEqual(['Work A', 'Work B', 'Work C', 'Work D', 'Work E'])
  })
})

describe('the page of a work', () => {
  const chapter = (number: number, more: string, title = ''): string => `$R[${count++}]={id:${number},slug:"chapter-${String(number).replace('.', '-')}",number:${number},title:"${title}",chapterStatus:"PUBLIC",featuredImage:"",createdAt:"2026-12-0${Math.ceil(number)}T10:00:00.000Z",${more}}`
  const open = 'becameFreeAt:null,isPermanentlyLocked:!1,isLocked:!1,likesCount:2'
  const work = `<meta property="og:title" content="Work A Manhwa - Linden"><meta property="og:image" content="${at}/api/og-image/series/a.webp"><h1>Work A</h1>
    <a href="/series/a/chapter-4"><span>Chapter 4</span><span>3 days</span></a><a href="/series/other/chapter-900">Chapter 900</a>${script(
    `suggested:$R[1]={post:$R[2]={id:4,slug:"other",postTitle:"Other"}},post:$R[3]={id:552,slug:"a",postTitle:"Work A",postContent:"\\x3Cp>A long road,\\x3C/p>\\n\\x3Cp>and nobody on it.\\x3C/p>",isNovel:!1,featuredImage:"https://storage.test/up/a.png",alternativeTitles:"Road A / 길",artist:"",seriesType:"MANHWA",seriesStatus:"COMPLETED",genres:$R[4]=[$R[5]={id:1,name:"Drama",color:""}],author:"Somebody"},initialChapters:$R[6]=[${[
      chapter(4, 'unlockAt:null,becameFreeAt:null,isPermanentlyLocked:!1,isLocked:!0'), chapter(3, 'becameFreeAt:"2026-12-20T10:00:00.000Z",isLocked:!1', 'The \\"end\\"'), chapter(2.5, open), chapter(1, open, 'Chapter 1'), chapter(9, open).replace('PUBLIC', 'DRAFT')
    ].join(',')}],totalChapterCount:4`)}`
  it('has every chapter there is, where the page itself shows only some', async () => {
    const { chapters, ...about } = await reader({ '/series/a': work }).details(`${at}/series/a`)
    expect(chapters).toEqual([
      { url: `${at}/series/a/chapter-4`, title: 'Chapter 4', number: 4, dateText: '2026-12-04T10:00:00.000Z', locked: true },
      // For somebody who does not buy chapters it came out on the day it opened.
      { url: `${at}/series/a/chapter-3`, title: 'Chapter 3 - The "end"', number: 3, dateText: '2026-12-20T10:00:00.000Z' },
      { url: `${at}/series/a/chapter-2-5`, title: 'Chapter 2.5', number: 2.5, dateText: '2026-12-03T10:00:00.000Z' },
      { url: `${at}/series/a/chapter-1`, title: 'Chapter 1', number: 1, dateText: '2026-12-01T10:00:00.000Z' }
    ])
    expect(about).toEqual({
      sourceId: 'custom:linden.example', url: `${at}/series/a`, title: 'Work A', thumbnail: 'https://storage.test/up/a.png', latestChapter: 'Chapter 4', kind: 'manhwa', status: 'completed',
      description: 'A long road, and nobody on it.', author: 'Somebody', artist: null, genres: ['Drama'], names: ['Road A', '길']
    })
  })
  it('gives the pages of a chapter in their order, with their sizes', async () => {
    const image = (name: string, order: number, width: number): string => `$R[${count++}]={id:${order},url:"https://storage.test/pages/${name}.webp",order:${order},width:${width},height:5000,filesize:void 0}`
    const read = `<img src="https://storage.test/pages/p1.webp">${script(`chapter:$R[1]={id:7,slug:"chapter-3",number:3,isNovel:!1,isLocked:!1,isAccessible:!0,publicContentHtml:"",publicImages:$R[2]=[${image('p2', 1, 800)},${image('p1', 0, 1600)},${image('p3', 2, 0)}]}`)}`
    const sold = script('chapter:$R[1]={id:8,slug:"chapter-4",number:4,isNovel:!1,isLocked:!0,isAccessible:!1,publicImages:$R[2]=[]}')
    const connector = reader({ '/series/a/chapter-3': read, '/series/a/chapter-4': sold })
    expect(await connector.chapterPages(`${at}/series/a/chapter-3`)).toEqual({
      chapterUrl: `${at}/series/a/chapter-3`, images: ['p1', 'p2', 'p3'].map((name) => `https://storage.test/pages/${name}.webp`), sizes: [{ width: 1600, height: 5000 }, { width: 800, height: 5000 }, null]
    })
    await expect(connector.chapterPages(`${at}/series/a/chapter-4`)).rejects.toMatchObject({ code: 'locked' })
  })
})

describe('the search of a site that keeps its own to itself', () => {
  const entry = (slug: string): string => `<url><loc>${at}/series/${slug}</loc><lastmod>2026-12-21T20:51:42.404Z</lastmod><image:image><image:loc>https://storage.test/up/I&apos;m ${slug.length}.webp</image:loc></image:image></url>`
  const map = (slugs: string[]): string => `<?xml version="1.0" encoding="UTF-8"?><urlset>${slugs.map(entry).join('')}</urlset>`
  const MAP = '/series-sitemap.xml'

  it('goes by the map it gives to search engines: a name is its address without the signs at its end', async () => {
    const connector = reader({ [MAP]: map(['king-of-the-hill-5ntuxhrv', 'the-kings-everything2', 'king&apos;s-road%3A-dawn', 'king-of-the-hill-novel', 'solo-leveling', '100%-king', 'news/king-of-news']) })
    const { items } = await connector.search('king')
    expect(items.map(({ title, url }) => [title, url])).toEqual([
      ['King Of The Hill', `${at}/series/king-of-the-hill-5ntuxhrv`], ['The Kings Everything', `${at}/series/the-kings-everything2`], ["King's Road: Dawn", `${at}/series/king's-road%3A-dawn`], ['100% King', `${at}/series/100%-king`]
    ])
    expect(items[0]).toMatchObject({ sourceId: 'custom:linden.example', latestChapter: null, thumbnail: "https://storage.test/up/I'm%2025.webp" })
    expect((await connector.search('leveling solo')).items).toHaveLength(1)
  })
  it('gives a work the address its lists give it, whatever signs are in it', async () => {
    const connector = reader({ [MAP]: map(['a-road%3A-the-king&apos;s%2Bcrown!', 'b', 'c', 'd', 'e']), [FIRST]: list(["a-road:-the-king's+crown!", 'b', 'c', 'd', 'e'].map((slug) => ({ slug }))) })
    const [listed] = (await connector.browse(1)).items
    expect(listed.url).toBe(`${at}/series/a-road%3A-the-king's%2Bcrown!`)
    expect((await connector.search('road')).items.map(({ url }) => url)).toEqual([listed.url])
  })
  it('finds a work by the name its lists give it, and by a longer one than its address has', async () => {
    const connector = reader({ [MAP]: map(['a', 'omniscient-crow', 'the-crow']), [FIRST]: list(['a', 'b', 'c', 'd', 'e'].map((slug) => ({ slug }))) })
    expect((await connector.search("Omniscient Crow's Viewpoint")).items.map(({ title }) => title)).toEqual(['Omniscient Crow'])
    expect((await connector.search('The Crow Alone')).items).toEqual([])
    await connector.browse(1)
    expect((await connector.search('work a')).items.map(({ title, url }) => [title, url])).toEqual([['Work A', `${at}/series/a`]])
  })
  it('leaves novels out: by their address, and by what the lists have said of them', async () => {
    const connector = reader({ [MAP]: map(['silent-road-novel', 'silent-road-(novel)', 'silent-road-novel-2', 'road-in-a-silly-novel', 'the-novels-road', 'told-road']), [FIRST]: list([{ slug: 'road-in-a-silly-novel' }, { slug: 'told-road', type: 'NOVEL', novel: true }, { slug: 'c' }, { slug: 'd' }, { slug: 'e' }, { slug: 'f' }]) })
    const found = async (): Promise<[string, string | undefined][]> => (await connector.search('road')).items.map(({ url, kind }) => [url.split('/').pop()!, kind])
    expect(await found()).toEqual([['the-novels-road', undefined], ['told-road', undefined]])
    await connector.browse(1)
    expect(await found()).toEqual([['road-in-a-silly-novel', 'manhwa'], ['the-novels-road', undefined]])
  })
  it('asks for it once a day, and sooner when a work is not on it', async () => {
    const asked: string[] = []
    let now = NOW
    const pages = { [MAP]: map(['a-road']) }
    const connector = reader(pages, asked, site, () => now)
    await connector.search('road')
    now += 20 * 3_600_000
    await connector.search('road')
    expect(asked).toHaveLength(1)
    pages[MAP] = map(['a-road', 'new-moon'])
    expect((await connector.search('moon')).items).toHaveLength(1)
    // Found or not, not every search asks anew.
    await connector.search('nothing like it')
    expect(asked).toHaveLength(2)
    now += 25 * 3_600_000
    await connector.search('road')
    expect(asked).toHaveLength(3)
  })
})
