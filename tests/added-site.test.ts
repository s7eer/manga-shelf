import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { AddedSiteConnector } from '../src/main/sources/added-site'
import { checkSite, siteOrigin } from '../src/main/sources/detect-site'
import { SourceService } from '../src/main/sources/service'
import { SiteManager } from '../src/main/sites'
import { SiteStore } from '../src/main/site-store'
import { isPrivateAddress } from '../src/main/address-guard'
import { neighbour } from '../src/shared/chapter-order'
import type { SiteDefinition } from '../src/shared/sites'
import { oldestFirst, webChapters } from '../src/shared/web-series'
import { fakeSiteFetch, WORKS } from './fake-site'

const options = (site = {}) => ({ fetch: fakeSiteFetch(site), minIntervalMs: 0, maxRetries: 0, backoffMs: 0 })
const dir = mkdtempSync(join(tmpdir(), 'manga-sites-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('siteOrigin', () => {
  it('takes any page of a public site', () => {
    expect(siteOrigin('tidepool.example')).toBe('https://tidepool.example')
    expect(siteOrigin(' http://www.site.org/manga/x?y=1 ')).toBe('https://www.site.org')
  })
  it('takes an address that was copied out of an Arabic text, with the invisible marks around it', () => {
    expect(['\u200ftidepool.example', '\u202ahttps://tidepool.example/manga/x\u202c', '\u2066tidepool.example\u2069', 'tidepool.example\u200e', '\ufeffhttps://\u200btidepool.example'].map(siteOrigin)).toEqual(Array(5).fill('https://tidepool.example'))
  })
  it('refuses this computer, home networks and anything that is not a site', () => {
    expect([siteOrigin('tidepool.example.'), siteOrigin('localhost.'), siteOrigin('https://nas.local./x')]).toEqual(['https://tidepool.example', null, null])
    for (const bad of ['localhost', 'http://127.0.0.1/', '192.168.1.1', 'http://router.lan', 'http://[::1]/', 'file:///c:/x', 'https://a.com:8080', 'https://me:pw@a.com', 'hello', '']) expect(siteOrigin(bad), bad).toBeNull()
  })
  it('knows private addresses behind a public name', () => {
    expect(['10.0.0.1', '172.20.1.1', '192.168.0.9', '169.254.169.254', '127.0.0.1', '::1', 'fd00::1', '::ffff:10.0.0.1'].every(isPrivateAddress)).toBe(true)
    expect(['8.8.8.8', '172.40.0.1', '2606:4700::1'].some(isPrivateAddress)).toBe(false)
  })
})

describe('checkSite', () => {
  it('learns a site from its address alone and reads it to the page images', async () => {
    const steps: string[] = []
    const found = await checkSite('fake-site.com', options(), (step, state) => { if (state !== 'running') steps.push(`${step}:${state}`) })
    expect(found).toMatchObject({ ok: true, pageWidth: 1100, samplePages: 8, gaps: false })
    expect(steps).toEqual(['open:ok', 'works:ok', 'search:ok', 'chapters:ok', 'pages:ok'])
    expect(found.site).toMatchObject({ id: 'custom:fake-site.com', name: 'Fake Site', language: 'en', recipe: { works: 'comic/*', render: [] } })

    const site = new AddedSiteConnector(found.site!, options())
    const [first, second] = [await site.browse(1), await site.browse(2)]
    expect(first.items.map((item) => item.title)).toEqual(WORKS.slice(0, 12).map((work) => work.title))
    expect(first.items[0].thumbnail).toBe(`https://fake-site.com/covers/${WORKS[0].slug}.png`)
    expect(second.items[0].title).toBe(WORKS[12].title)
    expect((await site.search('tango')).items.map((item) => item.title)).toEqual(['Silver Road Tango'])

    const details = await site.details(first.items[0].url)
    expect(details).toMatchObject({ title: WORKS[0].title, status: 'ongoing' })
    // All three pages of the list, newest first, without the side column's works.
    expect(details.chapters.map((chapter) => chapter.number)).toEqual(Array.from({ length: 30 }, (_, index) => 30 - index))
    expect(details.chapters[29]).toMatchObject({ title: 'Chapter 1', dateText: '3 days ago' })
    expect((await site.chapterPages(details.chapters[0].url)).images).toEqual(Array.from({ length: 8 }, (_, index) => `https://fake-site.com/scans/${WORKS[0].slug}/chapter-30/${index + 1}.png`))
  })

  it.each([
    ['a human check', { humanCheck: true }, 'human-check'],
    ['no chapters', { chapters: false }, 'no-chapters'],
    ['chapters without real pages', { pages: 2 }, 'no-pages'],
    ['a site of explicit works', { genre: 'Smut' }, 'explicit-site']
  ])('stops and says why: %s', async (_name, site, problem) => {
    const found = await checkSite('fake-site.com', options(site))
    expect(found).toMatchObject({ ok: false, problem })
    expect(found.site).toBeUndefined()
  })
  it('takes a site of mature works', async () => expect((await checkSite('fake-site.com', options({ genre: 'Mature' }))).ok).toBe(true))
  it('recognises a site of novels, and reads its text', async () => {
    const found = await checkSite('fake-site.com', options({ novels: true }))
    expect(found).toMatchObject({ ok: true, novels: true, site: { recipe: { novels: true } } })
    expect(found.pageWidth).toBeUndefined()
    const site = new AddedSiteConnector(found.site!, options({ novels: true }))
    expect(site.info.novels).toBe(true)
    expect((await site.browse(1)).items[0].kind).toBe('novel')
    const details = await site.details((await site.browse(1)).items[0].url)
    expect(details.kind).toBe('novel')
    const text = await site.novelChapter(details.chapters[29].url)
    expect(text.blocks).toHaveLength(40)
    expect(text.blocks[0]).toEqual({ k: 'p', t: 'Line 1 of chapter-1 tells how the silver road went on past the harbour and into the hills.' })
    // A site of pictures stays one, and the recipe survives the file it is kept in.
    expect((await checkSite('fake-site.com', options())).site!.recipe.novels).toBeUndefined()
    const file = join(dir, 'novel-sites.json')
    new SiteStore(file).save({ sites: [found.site!] })
    expect(new SiteStore(file).get().sites[0].recipe.novels).toBe(true)
  })
  it.each([
    ['every list begins in the middle: the site may only show the last chapters', () => 157, true],
    ['one story was taken over from somebody else', (work: number) => (work === 0 ? 157 : 1), false],
    ['no list begins late', () => 1, false],
    ['a list begins with chapter 3', () => 3, false]
  ])('looks where the lists begin: %s', async (_name, begins, gaps) => {
    const found = await checkSite('fake-site.com', options({ begins }))
    expect(found).toMatchObject({ ok: true, gaps })
  })
  it.each([
    ['none of the later chapters is there: the site keeps them for itself', '<p>Read on in our app.</p>', { ok: true, partly: true }],
    ['the later ones are sold, though the list does not say so', '<p>This chapter is locked. Please purchase it to read the full content.</p>', { ok: true, partly: undefined }],
    ['the site asks for a proof there', '<p>أكد أنك لست روبوت</p>', { ok: false, problem: 'human-check' }]
  ])('reads the first, a middle and the newest chapter of two works: %s', async (_name, later, outcome) => {
    const found = await checkSite('fake-site.com', options({ later }))
    expect({ ok: found.ok, ...('partly' in outcome ? { partly: found.partly } : { problem: found.problem }) }).toEqual(outcome)
  })
  it('takes no site whose text is scrambled on purpose', async () => {
    expect(await checkSite('fake-site.com', options({ novels: true, scrambled: true }))).toMatchObject({ ok: false, problem: 'no-pages' })
  })
  it('searches a site without a search by the map it gives to search engines', async () => {
    const site = fakeSiteFetch()
    const map = `<urlset>${WORKS.map((work) => `<url><loc>https://fake-site.com/comic/${work.slug}/</loc></url>`).join('')}</urlset>`
    const fetch = async (url: string) => { const at = new URL(url); return at.pathname === '/comic-sitemap.xml' ? new Response(map) : at.search && !at.searchParams.has('page') ? new Response('', { status: 404 }) : site(url) }
    const found = await checkSite('fake-site.com', { ...options(), fetch })
    expect(found.site!.recipe).toMatchObject({ search: null, index: '/comic-sitemap.xml' })
    expect((await new AddedSiteConnector(found.site!, { ...options(), fetch }).search('silver road t')).items.map((item) => item.url)).toEqual([`https://fake-site.com/comic/${WORKS[19].slug}/`])
  })
  it('does not take the start page for a search because it takes any address', async () => {
    const site = fakeSiteFetch()
    // It shows two more works at one time than at another.
    let turn = 0
    const start = (url: string) => { const at = new URL(url); if (at.pathname !== '/' || !at.searchParams.has('s')) return site(url); at.search = ''; turn++; return site(at.href).then(async (answer) => new Response(turn % 2 ? `${await answer.text()}<a href="/comic/${WORKS[20].slug}/"><img src="/covers/x.png" alt="${WORKS[20].title}"></a>` : await answer.text(), { headers: { 'content-type': 'text/html' } })) }
    expect((await checkSite('fake-site.com', { ...options(), fetch: start })).site!.recipe.search).toBeNull()
  })
  it('says when a site does not answer', async () => expect((await checkSite('gone.com', options())).problem).toBe('unreachable'))
  it('says when a site cannot prove it is the real one', async () => {
    const fetch = async () => { throw new Error('net::ERR_CERT_AUTHORITY_INVALID') }
    expect(await checkSite('unknown-cert.example', { ...options(), fetch })).toMatchObject({ ok: false, problem: 'certificate' })
  })
})

describe('a list of chapters with holes', () => {
  it('is asked for as a whole where the site has the theme Madara', async () => {
    const row = (number: number): string => `<li class="wp-manga-chapter"><a href="https://some-site.com/manga/a-road/chapter-${number}/">Chapter ${number}</a></li>`
    const asked: string[] = []
    const site = new AddedSiteConnector({ id: 'custom:some-site.com', name: 'S', baseUrl: 'https://some-site.com', language: 'en', recipe: { render: [], works: 'manga/*', list: null, search: null } }, { ...options(), fetch: async (url, init) => {
      asked.push(`${init.method ?? 'GET'} ${url.replace('https://some-site.com', '')}`)
      return new Response(init.method === 'POST' ? Array.from({ length: 40 }, (_, index) => row(40 - index)).join('') : `<body class="wp-manga"><h1>A Road</h1><ul>${row(40)}${row(39)}${row(1)}</ul></body>`)
    } })
    expect((await site.details('https://some-site.com/manga/a-road/')).chapters).toHaveLength(40)
    expect(asked.slice(0, 2)).toEqual(['GET /manga/a-road/', 'POST /manga/a-road/ajax/chapters/'])
  })
})

describe('a novel that counts anew in every volume', () => {
  const at = 'https://some-site.com/story/a-tower/'
  const site = (html: string, novels = true) => new AddedSiteConnector({ id: 'custom:some-site.com', name: 'S', baseUrl: 'https://some-site.com', language: 'en', recipe: { render: [], works: 'story/*', list: null, search: null, ...(novels ? { novels: true as const } : {}) } }, { ...options(), fetch: async () => new Response(html) })
  const row = (words: string, day = 'November 3, 2026'): string => `<li><a href='${at}a-tower-${words.toLowerCase().replace(/[^a-z0-9]+/g, '-')}/'>${words}</a><div><time>${day}</time></div></li>`
  const page = (rows: string[]): string => `<h1>A Tower</h1><ol>${rows.join('')}</ol>`
  const words = ['Book 1: Volume 13 Chapter 9, Stairs', 'Book 1: Volume 13 Chapter 10, 100 Lamps', 'A Tower – Book 1: Volume 13 Side Story 2, The Doors 2', 'Book 1: Volume 14 Chapter 1, Rain', 'Book 1: Volume 14 Chapter 2,', 'Book 1: Volume 14 Chapter 2, Wind (Part 2)',
    'Book 1: Volume 14 Chapter 9, Hail', 'Book 1: Volume 14 Chapter S1, The Guest', 'A Tower – Book 1 Epilogue', 'Book 2: Volume 1 Chapter 0, Snow', 'Book 2: Volume 1 Chapter 1, Ice', 'Book 2: Volume 1 Bonus Chapter 1']
  const rows = words.map((name) => row(name))
  const inOrder = [
    'Book 1: Volume 13 - Chapter 9 - Stairs', 'Book 1: Volume 13 - Chapter 10 - 100 Lamps', 'Book 1: Volume 13 - Side Story 2, The Doors 2', 'Book 1: Volume 14 - Chapter 1 - Rain', 'Book 1: Volume 14 - Chapter 2', 'Book 1: Volume 14 - Chapter 2 - Wind (Part 2)',
    'Book 1: Volume 14 - Chapter 9 - Hail', 'Book 1: Volume 14 - Chapter S1, The Guest', 'Book 1 Epilogue', 'Book 2: Volume 1 - Chapter 0 - Snow', 'Book 2: Volume 1 - Chapter 1 - Ice', 'Book 2: Volume 1 - Bonus Chapter 1'
  ]
  it.each([['the first volume', rows], ['the last one', [...rows].reverse()]])('is read volume by volume, whether its page begins with %s', async (_name, listed) => {
    const { chapters } = await site(page(listed)).details(at)
    expect(oldestFirst(chapters).map(({ title }) => title)).toEqual(inOrder)
    // In the library too, where every volume is a part of the contents.
    expect(webChapters(chapters, { novel: true }).map(({ label }) => label)).toEqual(inOrder)
    expect(chapters.at(-1)).toMatchObject({ number: 9, volume: 'Book 1: Volume 13' })
    // After the last chapter of a volume comes the first one of the next.
    expect(neighbour(chapters, `${at}a-tower-a-tower-book-1-epilogue/`, 1)?.title).toBe('Book 2: Volume 1 - Chapter 0 - Snow')
  })
  it('one that counts on through its volumes keeps its short names', async () => {
    const { chapters } = await site(page(['Vol. 1 Chapter 1: Rain', 'Vol. 1 Chapter 2: Wind', 'Vol. 2 Chapter 3: Hail', 'Vol. 2 Chapter 4: Snow'].map((words) => row(words)))).details(at)
    expect(chapters.map(({ title, volume }) => [title, volume])).toEqual([['Chapter 4 - Snow', 'Vol. 2'], ['Chapter 3 - Hail', 'Vol. 2'], ['Chapter 2 - Wind', 'Vol. 1'], ['Chapter 1 - Rain', 'Vol. 1']])
  })
  it('chapters of one number stay in the order of a page that begins with the oldest', async () => {
    const { chapters } = await site(page(['Chapter 1', 'Chapter 2: Rain (1)', 'Chapter 2: Rain (2)', 'Chapter 3'].map((words) => row(words)))).details(at)
    expect(oldestFirst(chapters).map(({ title }) => title)).toEqual(['Chapter 1', 'Chapter 2 - Rain (1)', 'Chapter 2 - Rain (2)', 'Chapter 3'])
  })
  it('is no matter for a comic: there a volume is only a label', async () => {
    const { chapters } = await site(page(['Vol. 1 Chapter 1', 'Vol. 1 Chapter 2', 'Vol. 2 Chapter 2', 'Vol. 2 Chapter 3'].map((words) => row(words))), false).details(at)
    expect(chapters.every((chapter) => !('volume' in chapter))).toBe(true)
  })
})

describe('what a site calls the newest', () => {
  const card = (slug: string): string => `<div><a href="/series/${slug}"><img src="/c/${slug}.jpg" alt="${slug}"></a><h3><a href="/series/${slug}">${slug}</a></h3></div>`
  const connector = (recipe: Partial<SiteDefinition['recipe']>, answers: Record<string, string>, asked: string[] = []) => new AddedSiteConnector(
    { id: 'custom:some-site.com', name: 'S', baseUrl: 'https://some-site.com', language: 'ar', recipe: { render: [], works: 'series/*', list: null, search: null, ...recipe } },
    { fetch: async (url) => { const at = url.replace('https://some-site.com', ''); asked.push(at); return answers[at] === undefined ? new Response('', { status: 404 }) : new Response(answers[at]) }, minIntervalMs: 0, maxRetries: 0, backoffMs: 0 }
  )
  const titles = (listing: { items: { title: string }[] }) => listing.items.map((item) => item.title)

  it('comes first, and the catalog in its own order after it', async () => {
    // Copperline: its catalog begins with works that ended years ago; what came out today stands on its start page, under a slider of famous ones.
    const pages = {
      '/': `<meta name="keywords" content="الفصول , اخر الفصول"><div>${['famous-a', 'famous-b', 'famous-c'].map(card).join('')}</div><h1><span>اخر الفصول</span></h1><div>${['new-a', 'new-b', 'old-b'].map(card).join('')}</div>`,
      '/series/?page=1': ['old-a', 'old-b', 'old-c', 'old-d', 'old-e', 'old-f'].map(card).join(''), '/series/?page=2': ['old-g', 'old-h', 'old-i', 'old-j', 'old-k', 'old-l'].map(card).join('')
    }
    const asked: string[] = []
    const site = connector({ list: '/series/?page={n}', newest: 'اخر الفصول', tiny: 'new-' }, pages, asked)
    const first = await site.browse(1)
    // The covers there are tiny copies, named after the real ones.
    expect(first.items.map((item) => item.thumbnail)).toEqual(['https://some-site.com/c/a.jpg', 'https://some-site.com/c/b.jpg', 'https://some-site.com/c/old-b.jpg'])
    const moving = connector({ list: '/series/?page={n}', newest: 'x', tiny: 'new-' }, { '/': pages['/'].replaceAll('.jpg', '.gif') })
    expect((await moving.browse(1)).items.find((item) => item.title === 'new-a')?.thumbnail).toBe('https://some-site.com/c/new-a.gif')
    expect([titles(first), first.hasMore]).toEqual([['new-a', 'new-b', 'old-b'], true])
    expect(titles(await site.browse(2))[0]).toBe('old-a')
    expect(titles(await site.browse(3))[0]).toBe('old-g')
    expect(asked).toEqual(['/', '/series/?page=1', '/series/?page=2'])
    // The words are gone one day: then it is the whole start page.
    expect(titles(await connector({ list: '/series/?page={n}', newest: 'اخر الفصول' }, { ...pages, '/': ['famous-a', 'famous-b', 'famous-c'].map(card).join('') }).browse(1))).toHaveLength(3)
  })
  it('shows the cover that a small copy was cut out of, and the copy where the site has nothing else', async () => {
    const uploads = 'https://some-site.com/wp-content/uploads/2026/06'
    // Poplar: 110 and 175 pixels wide, and shown up to 446 wide.
    const small = (name: string, end = 'jpg'): string => `<div><a href="/series/${name}/"><img src="${uploads}/${name}-110x150.${end}" srcset="${uploads}/${name}-110x150.${end} 110w, ${uploads}/${name}-175x238.${end} 175w" alt="${name}"></a><h3><a href="/series/${name}/">${name}</a></h3></div>`
    const wide = `<div><a href="/series/wide/"><img srcset="${uploads}/wide-350x476.jpg 350w" alt="wide"></a><h3><a href="/series/wide/">wide</a></h3></div>`
    const asked: string[] = []
    const letGo: string[] = []
    const site = new AddedSiteConnector({ id: 'custom:some-site.com', name: 'Some', baseUrl: 'https://some-site.com', language: 'en', recipe: { render: [], works: 'series/*', list: '/?page={n}', search: null } }, { ...options(), backoffMs: 0, fetch: async (url) => {
      asked.push(url)
      if (url.includes('page=')) return new Response(['one', 'two', 'three', 'four'].map((name) => small(name)).join('') + small('moving', 'gif') + wide)
      const lost = new ReadableStream({ cancel() { letGo.push(url) } })
      return url.endsWith('/two.jpg') ? new Response(lost, { status: 404 }) : url.endsWith('/three.jpg') ? new Response('busy', { status: 503 }) : new Response('picture', { headers: { 'content-type': 'image/jpeg' } })
    } })
    const covers = (await site.browse(1)).items.map((item) => item.thumbnail)
    expect(covers).toEqual([`${uploads}/one.jpg`, `${uploads}/two.jpg`, `${uploads}/three.jpg`, `${uploads}/four.jpg`, `${uploads}/moving-175x238.gif`, `${uploads}/wide-350x476.jpg`])
    asked.length = 0
    expect((await site.openImage(covers[0]!, { signal: new AbortController().signal })).status).toBe(200)
    expect((await site.openImage(covers[1]!, { signal: new AbortController().signal })).status).toBe(200)
    expect(letGo).toEqual([`${uploads}/two.jpg`])
    expect((await site.fetchImage(covers[1]!)).contentType).toBe('image/jpeg')
    // A site that is only busy still has it: the small copy would be kept in its place for good.
    expect((await site.openImage(covers[2]!, { signal: new AbortController().signal })).status).toBe(503)
    await expect(site.fetchImage(covers[2]!)).rejects.toMatchObject({ code: 'down' })
    expect([...new Set(asked)]).toEqual([`${uploads}/one.jpg`, `${uploads}/two.jpg`, `${uploads}/two-175x238.jpg`, `${uploads}/three.jpg`])
  })
  it('lends its cover to the page of a work that has none', async () => {
    const site = connector({ list: '/series/?page={n}' }, { '/series/?page=1': ['new-a', 'new-b', 'old-a', 'old-b', 'old-c', 'old-d'].map(card).join(''), '/series/new-a': '<h1>New A</h1><ul><li><a href="/series/new-a/chapter-1">Chapter 1</a></li></ul>' })
    expect((await site.details('https://some-site.com/series/new-a')).thumbnail).toBeNull()
    await site.browse(1)
    expect((await site.details('https://some-site.com/series/new-a')).thumbnail).toBe('https://some-site.com/c/new-a.jpg')
  })
  it('is shown in parts when the site has everything on one page', async () => {
    // Breeze: 155 works under "Latest Updates".
    const site = connector({ home: '/latest' }, { '/latest': Array.from({ length: 95 }, (_, index) => card(`work-${index + 1}`)).join('') })
    const parts = [await site.browse(1), await site.browse(2), await site.browse(3), await site.browse(4)]
    expect(parts.map((part) => [part.items.length, part.items[0]?.title, part.hasMore])).toEqual([[40, 'work-1', true], [40, 'work-41', true], [15, 'work-81', false], [0, undefined, false]])
  })
  it('reads the picture of a card whose link has none, and the name without its translation', async () => {
    // Marble, "Recently Released Chapters": the picture leads to the chapter, the name to the work.
    const row = (id: number, slug: string, name: string, english: string): string => `<div><a href="/chapters/${id}-1/${slug}-chapter-9"><figure><img data-src="https://c.com/i/${id}.jpeg" alt="${name} Chapter 9"></figure></a><div class="px-1"><a href="/chapters/${id}-1/${slug}-chapter-9"><div>#9</div></a><a href="/manga/${id}/${slug}"><div class="text-sm">${name}</div><div class="text-xs">${english}</div></a><div><time-ago datetime="2026-12-24T14:11:14Z">2026-12-24</time-ago></div></div></div>`
    const site = connector({ works: 'manga/#/*', home: '/chapters' }, { '/chapters': `<div class="grid">${row(6287, 'ichizu-na-hito', 'Ichizu na Hito', 'A Wholehearted Person')}${row(9069, 'ao-no-hako', 'Ao no Hako?', 'Blue Box')}${row(7, 'x-y', 'X Y', '')}</div>` })
    expect((await site.browse(1)).items.map((item) => [item.title, item.thumbnail])).toEqual([['Ichizu na Hito', 'https://c.com/i/6287.jpeg'], ['Ao no Hako?', 'https://c.com/i/9069.jpeg'], ['X Y', 'https://c.com/i/7.jpeg']])
  })
})

describe('SiteManager', () => {
  const manager = (file: string) => {
    const service = new SourceService({ connectors: [] })
    return { service, sites: new SiteManager({ file: join(dir, file), service, connector: options(), isPublicHost: async () => true }) }
  }
  it('adds, renames, moves and removes a site, and remembers it', async () => {
    const { service, sites } = manager('a.json')
    // The app brings none along.
    expect(service.list()).toEqual([])
    const found = await sites.check('fake-site.com', () => {})
    expect(found.works).toHaveLength(5)
    expect(found.works[0]).toEqual({ title: 'Silver Road Alpha', cover: expect.stringMatching(/^data:image\/png;base64,/), latestChapter: 'Chapter 30' })
    sites.add(found.site!)
    expect((await sites.check('https://fake-site.com/x', () => {})).problem).toBe('already-added')
    sites.rename('custom:fake-site.com', 'Mine')
    sites.move('custom:fake-site.com', { ...found.site!, baseUrl: 'https://new-home.com' })
    expect(manager('a.json').service.list().at(-1)).toMatchObject({ id: 'custom:fake-site.com', name: 'Mine', baseUrl: 'https://new-home.com' })
    sites.remove('custom:fake-site.com')
    expect(manager('a.json').service.list().some((info) => info.id === 'custom:fake-site.com')).toBe(false)
  })
  it('keeps what is known of a site that only changed its address', () => {
    const { sites } = manager('moved.json')
    const site = (host: string, recipe: Partial<SiteDefinition['recipe']>): SiteDefinition => ({ id: `custom:${host}`, name: host, baseUrl: `https://${host}`, language: 'en', recipe: { render: [], works: 'series/*', list: null, search: null, ...recipe } })
    const full = site('copperline.example', { list: '/series/?page={n}', search: '/search?keyword={q}', newest: 'Out now', popular: { at: '/', under: 'Most read' }, tiny: 'thumbnail_' })
    const whole = site('breeze.example', { index: '/browse', home: '/latest' }), last = site('alder.example', { list: '/all?page={n}' })
    for (const one of [full, whole, last]) sites.add(one)
    const at = (recipe: Partial<SiteDefinition['recipe']>): SiteDefinition['recipe'] => {
      sites.move(full.id, { ...full, baseUrl: 'https://new-home.com', recipe: { render: [], works: full.recipe.works, list: full.recipe.list, search: null, ...recipe } })
      return new SiteStore(join(dir, 'moved.json')).get().sites.find(({ id }) => id === full.id)!.recipe
    }
    // Its newest works on the start page, the full covers, and a search the check did not find.
    expect(at({})).toEqual(full.recipe)
    expect(at({ search: '/find?q={q}' })).toEqual({ ...full.recipe, search: '/find?q={q}' })
    // One without a search has a page with all of its works in its place.
    sites.move(whole.id, { ...whole, baseUrl: 'https://new-breeze.com', recipe: { render: [], works: whole.recipe.works, list: null, search: null, index: undefined } })
    const kept = new SiteStore(join(dir, 'moved.json')).get().sites
    expect(kept[1].recipe).toEqual(whole.recipe)
    // Whichever is changed stays in its place.
    expect(kept.map(({ id }) => id)).toEqual([full.id, whole.id, last.id])
    // Another list or other addresses: it was built anew.
    const anew = { render: [], works: 'title/*', list: '/all?page={n}', search: null }
    expect(at(anew)).toEqual(anew)
  })
  it('survives a damaged file', () => {
    const file = join(dir, 'c.json')
    writeFileSync(file, '{"sites":[{"id":"custom:x.com"},{"id":"No Site","name":"n","baseUrl":"https://x.com","recipe":{"works":"a/*"}}],"removed":[7],"addresses":{"custom:x.com":["https://y.com"]}}')
    expect(new SiteStore(file).get()).toEqual({ sites: [], addresses: { 'custom:x.com': ['https://y.com'] } })
    // Its copy stands in for it, and what could not be read is kept aside, not written over.
    writeFileSync(file, '{broken')
    expect(new SiteStore(file).get()).toEqual({ sites: [], addresses: { 'custom:x.com': ['https://y.com'] } })
    expect(readdirSync(dir).some((name) => name.startsWith('c.json.corrupt-'))).toBe(true)
    for (const name of [file, `${file}.bak`]) writeFileSync(name, '{broken')
    expect(new SiteStore(file).get()).toEqual({ sites: [] })
    writeFileSync(file, JSON.stringify({ sites: [{ id: 'custom:x.com', name: 'n', baseUrl: 'https://x y', recipe: { works: 'a/*' } }] }))
    expect(new SiteStore(file).get().sites).toEqual([])
  })
  it('keeps what a later version noted about a site, until that is learned anew', () => {
    const file = join(dir, 'later.json')
    const recipe = { render: [], works: 'manga/*', list: null, search: null }
    const site = { id: 'custom:a.com', name: 'A', baseUrl: 'https://a.com', language: 'ja', mood: 'new', recipe: { ...recipe, pagesFrom: 'api' } }
    const strange = { id: 'custom:feed.com', name: 'Feed', feed: 'https://feed.com/rss' }
    writeFileSync(file, JSON.stringify({ version: 1, sites: [strange, site], hidden: ['custom:b.com'], order: ['custom:a.com'] }))
    const saved = () => JSON.parse(readFileSync(file, 'utf8'))
    const store = new SiteStore(file)
    expect(store.get().sites.map((entry) => entry.id)).toEqual(['custom:a.com'])
    store.save(store.get())
    expect(saved()).toEqual({ version: 1, sites: [strange, site], hidden: ['custom:b.com'], order: ['custom:a.com'] })
    // Another name, and a site that was checked again: its new recipe has nothing of the old one.
    const again = new SiteStore(file)
    const [known] = again.get().sites
    again.save({ ...again.get(), sites: [{ ...known, name: 'B', recipe: { ...known.recipe, works: 'series/*' } }] })
    expect(saved().sites).toEqual([strange, { ...site, name: 'B', recipe: { ...recipe, works: 'series/*' } }])
    again.save({ ...again.get(), sites: [] })
    expect(saved().sites).toEqual([strange])
  })
})
