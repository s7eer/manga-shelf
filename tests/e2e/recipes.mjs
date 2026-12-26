// What a recipe can say, in the app itself. Two made-up sites are played by a server on this computer: one loads the parts of its pages later and has
// novels beside its comics, and is worked out from its address alone. The other one answers with data, and its recipe is there already.
import { createServer } from 'node:http'
import { deflateSync, crc32 } from 'node:zlib'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { allChapters, chooseSite, goHome, launchApp, openAddSite, openSiteWork, ROOT, shot as takeShot, sitesShown, siteWork } from './harness.mjs'

/** Once what fades in is there. */
const shot = async (page, name) => { await page.waitForTimeout(900); await takeShot(page, name) }
const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const USER_DATA = resolve(ROOT, '.tmp/recipes-userdata')
const LOADED = 'https://paper-moon.example', DATA = 'https://ink-harbour.example', API = 'https://api.ink-harbour.example'

const png = (width, height, shade) => {
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]); const out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4); return out }
  const head = Buffer.alloc(13); head.writeUInt32BE(width); head.writeUInt32BE(height, 4); head[8] = 8
  // A few bands, so that a picture can be told from an empty box.
  const rows = Buffer.concat(Array.from({ length: height }, (_, y) => Buffer.concat([Buffer.from([0]), Buffer.alloc(width, Math.floor(y / (height / 8)) % 2 ? shade : Math.min(255, shade + 60))])))
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
}
const covers = new Map()
const cover = (n) => covers.get(n) ?? covers.set(n, png(300, 450, 40 + (n * 37) % 150)).get(n)
const scan = png(1000, 1500, 170), long = png(800, 4000, 170)
const upTo = (count) => Array.from({ length: count }, (_, index) => index + 1)
const hoursAgo = (hours) => new Date(Date.now() - hours * 3_600_000).toISOString()

/* ---------- a site that loads the parts of its pages ---------- */
const NAMES = 'Silver Harbour Lantern Orchard Granite Whisper Meadow Thunder Compass Feather Marble Ribbon Candle Glacier Timber Velvet'.split(' ')
const id = (n) => `01J76XYEV8D84PT66XXN4N${String(n).padStart(4, '0')}`
const nameOf = (n) => `${NAMES[(n - 1) % NAMES.length]} Road${n > NAMES.length ? ' II' : ''}`
const isNovel = (n) => n % 8 === 0
const card = (n) => `<article><a href="/series/${id(n)}/${nameOf(n).replace(/ /g, '-')}"><img src="/covers/${n}.png" alt="${nameOf(n)} cover"></a><span class="badge">${isNovel(n) ? 'Novel' : 'Manhwa'}</span><a href="/chapters/${id(n * 100 + 30)}"><b>${nameOf(n)}</b><i></i><i></i><i></i><i></i><i></i><span>Chapter 30</span><time datetime="${hoursAgo(n)}">x</time></a></article>`
const row = (work, n) => `<a href="/chapters/${id(work * 100 + n)}"><span>Chapter ${n}</span><time datetime="${hoursAgo(24 * (31 - n))}">x</time></a>`
const more = (page) => `<button hx-get="${LOADED}/latest/${page}">View more</button>`
const story = upTo(60).map((n) => `<p>The road was long that night, and nobody knew where it would end (${n}).</p>`).join('')
const loaded = ({ pathname, searchParams }) => {
  const list = Number(/^\/latest\/(\d)$/.exec(pathname)?.[1] ?? 0)
  if (list) return list > 2 ? '' : upTo(16).map((n) => card(n + (list - 1) * 16)).join('') + more(list + 1)
  // The first of its orders is closed to programs, and other sites have such pages as well.
  if (pathname === '/') return `<nav><a href="/search">Search</a><button hx-get="/closed/hot?sort=popular">Now</button><button hx-get="/hot?sort=monthly_views">Month</button><a href="https://elsewhere.example/popular">Friends</a><a href="https://elsewhere.example/latest">Their news</a></nav>${upTo(16).map(card).join('')}${more(2)}`
  if (pathname === '/search') return '<form hx-get="/search/data"><input type="hidden" name="show" value="full"><input type="search" name="text"></form>'
  if (pathname === '/search/data') return upTo(32).filter((n) => nameOf(n).toLowerCase().includes(searchParams.get('text').toLowerCase())).map(card).join('')
  if (pathname === '/hot' || pathname === '/closed/hot') return upTo(12).reverse().map(card).join('')
  const work = Number(/^\/series\/01J76XYEV8D84PT66XXN4N(\d{4})/.exec(pathname)?.[1] ?? 0)
  if (/\/all$/.test(pathname)) return upTo(30).reverse().map((n) => row(work, n)).join('')
  if (work) return `<img src="/covers/${work}.png" alt="${nameOf(work)}"><h1>${nameOf(work)}</h1><strong>Description</strong><p>A bridge keeper finds a road that is on no map, and every night it is a little longer than before.</p>${row(work, 30)}${row(work, 29)}<button hx-get="/series/${id(work)}/all" hx-target="#chapter-list">Show all chapters</button>`
  const chapter = Number(/^\/chapters\/01J76XYEV8D84PT66XXN4N(\d{4})/.exec(pathname)?.[1] ?? 0)
  if (chapter && isNovel(Math.floor(chapter / 100))) return `<h1>Chapter ${chapter % 100}</h1><article class="entry-content">${story}</article>`
  if (/\/images$/.test(pathname)) return upTo(8).map((n) => `<img src="${LOADED}/scans/${chapter}/${n}.png" alt="Page ${n}">`).join('')
  return chapter ? `<section id="pages"></section><script>htmx.ajax("GET", "${LOADED}${pathname}/images")</script>` : null
}

/* ---------- a site that answers with data ---------- */
const CHAPTERS = 240
const novel = (n) => ({ slug: `tale-${n}`, name: { full: `Tale of the ${NAMES[n - 1]}` }, poster: { large: `${DATA}/covers/${n}.png` }, count: CHAPTERS, about: 'A harbour master writes down every ship that never arrived, and one of them answers him.', tags: [{ name: 'Adventure' }], state: 'ongoing' })
const answers = ({ pathname, searchParams }) => {
  const page = Number(searchParams.get('page') ?? 1)
  if (pathname === '/novels') { const all = upTo(12).map(novel).filter(({ name }) => name.full.toLowerCase().includes((searchParams.get('q') ?? '').toLowerCase())); return { results: page === 1 ? all : [], total: all.length } }
  const [, slug, part, number] = /^\/novels\/([\w-]+)(?:\/(chapters)(?:\/(\d+))?)?$/.exec(pathname) ?? []
  if (!slug) return null
  if (number) return { number: Number(number), title: 'The ship', content: `<p>The harbour was quiet, and the ship in it was not on any list.</p>${story}` }
  if (part) return { results: upTo(CHAPTERS).reverse().slice((page - 1) * 50, page * 50).map((n) => ({ number: n, title: n % 2 ? 'The ship' : '', at: hoursAgo(24 * (CHAPTERS - n + 1)) })), total: CHAPTERS }
  return novel(Number(slug.split('-')[1]))
}
const RECIPE = {
  render: [], works: 'novel/*', list: 'https://api.{host}/novels?page={n}', search: 'https://api.{host}/novels?q={q}&page={n}', novels: true, work: 'https://api.{host}/novels/{2}',
  chapters: { at: 'https://api.{host}/novels/{2}/chapters?page={n}', chapter: '{url}/{@number}' }, pages: 'https://api.{host}/novels/{2}/chapters/{3}',
  data: { title: 'name.full', cover: 'poster.large', genres: 'tags.name', latest: 'count' }
}

/** Every question for a page, in its order. */
const asked = []
const server = createServer((request, response) => {
  const [, host, path] = /^\/@([^/]+)(\/.*)$/.exec(request.url) ?? []
  const url = new URL(path ?? '/', `https://${host}`)
  const send = (type, body, status = 200) => { response.writeHead(status, { 'content-type': type }); response.end(body) }
  if (/^\/covers\//.test(url.pathname)) return send('image/png', cover(Number(url.pathname.split('/').pop().split('.')[0])))
  // The third work is drawn in long pictures.
  if (/^\/scans\//.test(url.pathname)) return send('image/png', /^\/scans\/3\d\d\//.test(url.pathname) ? long : scan)
  asked.push(`https://${host}${path}`)
  if (url.pathname === '/robots.txt') return send('text/plain', 'User-agent: *\nDisallow: /closed')
  if (host === 'api.ink-harbour.example') { const said = answers(url); return said ? send('application/json', JSON.stringify(said)) : send('application/json', '{}', 404) }
  const body = host === 'paper-moon.example' ? loaded(url) : null
  return typeof body === 'string' ? send('text/html; charset=utf-8', /^\/(?:latest|hot|search\/data)|\/(?:all|images)$/.test(url.pathname) ? body : `<!doctype html><html lang="en"><head><meta property="og:site_name" content="Paper Moon"></head><body>${body}</body></html>`) : send('text/html', '<title>404</title>', 404)
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))

rmSync(USER_DATA, { recursive: true, force: true })
mkdirSync(USER_DATA, { recursive: true })
writeFileSync(resolve(USER_DATA, 'sites.json'), JSON.stringify({ version: 1, sites: [{ id: 'custom:ink-harbour.example', name: 'Ink Harbour', baseUrl: DATA, language: 'en', recipe: RECIPE }] }))
const env = { MANGA_SHELF_FAKE_SITE: `http://127.0.0.1:${server.address().port}`, MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0' }
const { app, page } = await launchApp({ userData: USER_DATA, env })
const openSites = async () => { await page.click('[data-testid=topbar-browse]'); await page.waitForSelector('[data-testid=sites-plate]') }
const count = (selector) => page.locator(selector).count()
const search = async (words) => { await page.fill('#site-search', words); await page.press('#site-search', 'Enter') }

/* ---------- 1. worked out from its address alone ---------- */
await openSites()
await openAddSite(page)
await page.fill('[data-testid=site-address]', 'paper-moon.example')
await page.click('[data-testid=site-check]')
await page.waitForSelector('[data-testid=site-ready], [data-testid=site-problem]', { timeout: 60_000 })
ok(await count('[data-testid=site-ready]') === 1, `a site that loads the parts of its pages is understood from its address: ${(await page.textContent('#add-site-dialog')).replace(/\s+/g, ' ').slice(0, 160)}`)
await shot(page, 'recipes-1-added')
await page.click('[data-testid=site-accept]')
await sitesShown(page, 'Paper Moon')
const stored = () => JSON.parse(readFileSync(resolve(USER_DATA, 'sites.json'), 'utf8')).sites.find((site) => site.id === 'custom:paper-moon.example')?.recipe
for (let wait = 0; wait < 50 && !(existsSync(resolve(USER_DATA, 'sites.json')) && stored()); wait++) await page.waitForTimeout(100)
const recipe = stored()
ok(recipe?.list === '/latest/{n}' && recipe.search === '/search/data?show=full&text={q}' && recipe.chapters?.at === '/series/{2}/all' && recipe.pages === '{url}/images' && recipe.popular?.at === '/hot?sort=monthly_views' && recipe.alsoNovels === true,
  `and what was found out is kept: ${JSON.stringify(recipe)}`)
await page.waitForFunction(() => document.querySelectorAll('[data-testid=lean-work] img').length >= 16 && [...document.querySelectorAll('[data-testid=lean-work] img')].slice(0, 6).every((image) => image.naturalWidth > 0), null, { timeout: 15_000 }).catch(() => {})
ok(await count('[data-testid=lean-work]') >= 16, `its newest works are there (${await count('[data-testid=lean-work]')})`)
await shot(page, 'recipes-2-works')
await search('harbour')
await page.waitForFunction(() => document.querySelectorAll('[data-testid=lean-work]').length === 2, null, { timeout: 15_000 }).catch(() => {})
ok(await count('[data-testid=lean-work]') === 2, `its search finds a work (${await count('[data-testid=lean-work]')})`)
await openSiteWork(page, 'Harbour Road')
await page.locator('.source-chapter-open').first().waitFor()
await allChapters(page)
ok(await count('.source-chapter-open') === 30, `a work has all its chapters, and not only the two on its page (${await count('.source-chapter-open')})`)
await shot(page, 'recipes-3-work')
await page.locator('.source-chapter-open').first().click()
await page.waitForFunction(() => document.querySelector('.source-reader-image')?.naturalWidth === 1000, null, { timeout: 15_000 }).catch(() => {})
ok(/of 8/.test(await page.textContent('#counter')), `the pages of a chapter come from where the site has them: ${await page.textContent('#counter')}`)
await shot(page, 'recipes-4-reader')

/* ---------- one that is read downwards ---------- */
await goHome(page)
await openSites()
await chooseSite(page, 'Paper Moon')
await search('lantern')
await siteWork(page, 'Lantern Road').waitFor()
await openSiteWork(page, 'Lantern Road')
await page.locator('.source-chapter-open').first().waitFor()
await page.locator('.source-chapter-open').first().click()
await page.waitForFunction(() => /^\d+%/.test(document.querySelector('#counter')?.textContent ?? ''), null, { timeout: 15_000 }).catch(() => {})
ok(/^0%/.test(await page.textContent('#counter')), `a chapter of long pictures turns into a strip by itself, and says how far one is: ${await page.textContent('#counter')}`)

/* ---------- a novel on the same site ---------- */
await goHome(page)
await openSites()
await chooseSite(page, 'Paper Moon')
await search('thunder')
await siteWork(page, 'Thunder Road').waitFor()
await openSiteWork(page, 'Thunder Road')
await page.locator('.source-chapter-open').first().waitFor()
await page.locator('.source-chapter-open').first().click()
const isNovelOpen = await page.waitForSelector('#novel .novel-chunk [data-n]', { timeout: 15_000 }).then(() => true, () => false)
ok(isNovelOpen && /The road was long that night/.test(await page.textContent('#novel')) && await count('#source-reader') === 0, 'a novel beside its comics opens in the reader for novels')
await shot(page, 'recipes-5-novel')

/* ---------- 2. a site that answers with data ---------- */
await goHome(page)
await openSites()
await chooseSite(page, 'Ink Harbour')
await siteWork(page, 'Tale of the Lantern').waitFor({ timeout: 15_000 }).catch(() => {})
await page.waitForFunction(() => [...document.querySelectorAll('[data-testid=lean-work] img')].slice(0, 6).every((image) => image.naturalWidth > 0), null, { timeout: 15_000 }).catch(() => {})
ok(await count('[data-testid=lean-work]') === 12, `the works of a site that answers with data (${await count('[data-testid=lean-work]')})`)
await shot(page, 'recipes-6-data-works')
await openSiteWork(page, 'Tale of the Lantern')
await page.locator('.source-chapter-open').first().waitFor()
ok(/never arrived, and one of them answers him/.test(await page.textContent('#source-manga')), 'its story comes out of the data')
await shot(page, 'recipes-7-data-work')
const lists = () => asked.filter((url) => url.startsWith(`${API}/novels/tale-3/chapters?`)).length
ok(lists() === 5, `a long list of chapters is asked for page by page (${lists()})`)
await page.locator('.source-chapter-open').first().click()
await page.waitForSelector('#novel .novel-chunk [data-n]', { timeout: 15_000 }).catch(() => {})
ok(/the ship in it was not on any list/.test(await page.textContent('#novel').catch(() => '')), 'and its text is read there')
await shot(page, 'recipes-8-data-novel')
await app.close()

/* ---------- the next start ---------- */
const again = await launchApp({ userData: USER_DATA, env })
const before = lists()
const work = await again.page.evaluate((url) => window.mangaShelf.sourceManga('custom:ink-harbour.example', url), `${DATA}/novel/tale-3`)
ok(work.ok && work.value.chapters.length === CHAPTERS && work.value.chapters[0].url === `${DATA}/novel/tale-3/${CHAPTERS}`, `after a start the whole list is there (${work.value?.chapters.length})`)
ok(lists() - before === 1, `with one question for it (${lists() - before})`)
ok(!asked.some((url) => /\/closed|elsewhere/.test(url)), 'nobody else was asked, and nothing that is closed')
await again.app.close()
server.close()
