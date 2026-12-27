// One work on several sites: its pictures are gone on one of them and there on another, its name is written differently, and
// what the search over all sites says of that. Two made-up sites on this computer answer as fake-site.com and second-fake-site.com.
import { createServer } from 'node:http'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { drawPng } from './fixtures.mjs'
import { chooseSite, launchApp, openSheet, openSiteWork, ROOT, shot } from './harness.mjs'
import { NORTHWIND } from './made-up-sites.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const nap = (ms) => new Promise((done) => setTimeout(done, ms))
const USER_DATA = resolve(ROOT, '.tmp/other-sites-userdata')
rmSync(USER_DATA, { recursive: true, force: true }); mkdirSync(USER_DATA, { recursive: true })

/* ---------- the two sites ---------- */
const page1 = drawPng(700, 1000, (x, y) => [210, 200 - y / 12, 170])
const page2 = drawPng(700, 1000, (x, y) => [90, 120 + y / 12, 190])
const cover = drawPng(480, 720, (x, y) => [40 + y / 6, 60, 120])
const strip = drawPng(700, 5200, (x, y) => [60, 90 + y / 60, 160])
const names = (list) => list.map((title) => ({ title, slug: title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') }))
/** The first site has the chapters and has lost the pictures of the early ones. */
const FIRST = names(['The Miller’s Road', 'Tall Harbour', 'Copper Moon', 'Paper Fox', 'Winter Lamp', 'Quiet Engine', 'Salt Garden', 'Glass Orchard'])
const SECOND = names(["The Miller's Road", 'Tall Harbour', 'Iron Meadow', 'Blue Lantern', 'Seven Bridges', 'Old Compass', 'Green Thunder', 'Night Ferry'])
/** This one leaves its address: the old one leads to the new one from then on, and every link on its pages is for the new one. */
const TALES = names(['Amber Tale', 'Birch Tale', 'Cloud Tale', 'Dune Tale', 'Ember Tale', 'Frost Tale'])
let away = false
/** Only a search finds these, twenty at a time. */
const LONG = names(Array.from({ length: 47 }, (_, index) => `Long Way ${index + 1}`))
const asked = []
/** The connection is gone: nobody is asked, and nobody answers. */
let gone = false
const server = createServer((request, response) => {
  // Northwind never answers.
  if (gone || request.url.startsWith('/@northwind.example')) return request.socket.destroy()
  const url = new URL(request.url, 'https://fake-site.com')
  asked.push(url.pathname + url.search)
  const html = (body) => { response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); response.end(`<!doctype html><html><head><title>Fake</title></head><body>${body}</body></html>`) }
  const missing = () => { response.writeHead(404, { 'content-type': 'text/html' }); response.end('gone') }
  const picture = (bytes) => { response.writeHead(200, { 'content-type': 'image/png', 'content-length': bytes.length }); response.end(bytes) }
  const there = url.pathname.startsWith('/@moved-fake-site.com')
  if (there) url.pathname = url.pathname.replace('/@moved-fake-site.com', '')
  const [, kind, slug, chapter, file] = url.pathname.split('/')
  if (kind === 'covers') return picture(cover)
  if (kind === 'lost') return missing()
  if (kind === 'scans') return picture(slug === 'tall-harbour' ? strip : file === '2.png' ? page2 : page1)
  if (there || kind === 'tale' || kind === 'tales') {
    const at = `https://${there || away ? 'moved' : 'old'}-fake-site.com`
    const tale = TALES.find((entry) => entry.slug === slug)
    if (slug && !tale) return missing()
    if (chapter) return html(`<h1>${tale.title}</h1><a href="${at}/tale/${slug}/">Back</a>${Array.from({ length: 6 }, (_, index) => `<p><img src="/scans/${slug}/${chapter}/${index + 1}.png"></p>`).join('')}`)
    const menu = ['tales', 'about', 'news', 'team', 'rules', 'help'].map((name) => `<a href="${at}/${name}">${name}</a>`).join('') + '<a href="#">Menu</a>'
    if (slug) return html(`${menu}<div><img src="/covers/${slug}.png" alt="${tale.title}"><h1>${tale.title}</h1></div><ul>${Array.from({ length: 9 }, (_, index) => 9 - index).map((number) => `<li><a href="${at}/tale/${slug}/chapter-${number}/">Chapter ${number}</a></li>`).join('')}</ul>`)
    return html(menu + TALES.map((entry) => `<div><a href="${at}/tale/${entry.slug}/"><img src="/covers/${entry.slug}.png" alt="${entry.title}"></a><h3><a href="${at}/tale/${entry.slug}/">${entry.title}</a></h3></div>`).join(''))
  }
  const [works, family, find] = kind === 'manga' || kind === 'find' ? [SECOND, 'manga', 'find'] : [FIRST, 'comic', 'search']
  const cards = (list, next = '') => html(list.map((work) => `<div><a href="/${family}/${work.slug}/"><img src="/covers/${work.slug}.png" alt="${work.title}"></a><h3><a href="/${family}/${work.slug}/">${work.title}</a></h3></div>`).join('') + next || '<p>Nothing</p>')
  // Like a real site: the words have to stand in the name exactly as it is written there.
  if (kind === find) {
    const wanted = (url.searchParams.get('q') ?? '').toLowerCase(), at = Number(url.searchParams.get('page') ?? 1)
    const found = [...works, ...(works === FIRST ? LONG : [])].filter((work) => work.title.toLowerCase().includes(wanted))
    return cards(found.slice((at - 1) * 20, at * 20), found.length > at * 20 ? `<a href="/${find}?q=${encodeURIComponent(wanted)}&amp;page=${at + 1}">Next</a>` : '')
  }
  if (url.pathname === '/' || (kind === family && !slug)) return cards(works)
  const work = works.find((entry) => entry.slug === slug)
  if (!work) return missing()
  if (chapter) {
    const lost = family === 'comic' && Number(chapter.replace('chapter-', '')) < 10
    return html(`<h1>${work.title}</h1><div>${Array.from({ length: slug === 'tall-harbour' ? 4 : 6 }, (_, index) => `<p><img src="/${lost ? 'lost' : 'scans'}/${slug}/${chapter}/${index + 1}.png"></p>`).join('')}</div>`)
  }
  return html(`<div><img src="/covers/${slug}.png" alt="${work.title}"><h1>${work.title}</h1></div><ul>${Array.from({ length: 12 }, (_, index) => 12 - index).map((number) => `<li><a href="/${family}/${slug}/chapter-${number}/">Chapter ${number}</a></li>`).join('')}</ul>`)
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const site = (id, name, family, find) => ({ id: `custom:${id}`, name, baseUrl: `https://${id}`, language: 'en', recipe: { render: [], works: `${family}/*`, list: `/${family === 'comic' ? '' : 'manga/'}?page={n}`, search: `/${find}?q={q}` } })
writeFileSync(resolve(USER_DATA, 'sites.json'), JSON.stringify({
  version: 1, sites: [site('fake-site.com', 'First Site', 'comic', 'search'), site('second-fake-site.com', 'Second Site', 'manga', 'find'),
    { id: 'custom:old-fake-site.com', name: 'Old Site', baseUrl: 'https://old-fake-site.com', language: 'en', recipe: { render: [], works: 'tale/*', list: '/tales?page={n}', search: null } }, NORTHWIND]
}))
const env = { MANGA_SHELF_FAKE_SITE: `http://127.0.0.1:${server.address().port}`, MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0', MANGA_SHELF_WATCH: 'off' }

/* ---------- the app ---------- */
const errors = []
const start = async () => {
  const started = await launchApp({ userData: USER_DATA, env })
  started.page.on('pageerror', (error) => errors.push(error.message))
  return started
}
let { app, page } = await start()
const words = async (selector) => ((await page.locator(selector).first().textContent({ timeout: 5000 }).catch(() => null)) ?? '(nothing)').replace(/\s+/g, ' ').trim()
const openWork = async (siteName, title) => {
  await page.click('[data-testid=topbar-browse]')
  await chooseSite(page, siteName)
  await openSiteWork(page, title)
  await page.waitForSelector('.source-chapter-open')
}
const openChapter = (number) => page.locator('.source-chapter-open', { hasText: new RegExp(`Chapter ${number}\\b`) }).first().click()
const drawn = (timeout = 15000) => page.waitForFunction(() => [...document.querySelectorAll('.source-reader-image')].some((image) => image.complete && image.naturalWidth === 700), null, { timeout }).then(() => true, () => false)

/* ---------- the pictures of a chapter are gone ---------- */
await openWork('First Site', 'Miller')
await openChapter(3)
await page.waitForSelector('[data-testid=reader-render-error]')
const said = await page.waitForFunction(() => /missing from the site/.test(document.querySelector('[data-testid=reader-render-error]')?.textContent ?? ''), null, { timeout: 8000 }).then(() => true, () => false)
ok(said && /^2 pages are missing from the site\./.test(await words('[data-testid=reader-render-error]')), `the notice says that the site does not have the pages: ${await words('[data-testid=reader-render-error]')}`)
ok(/This page is missing from the site/.test(await words('[data-testid=page-failed]')), 'and so does the page')
await shot(page, 'other-sites-1-gone')
await page.click('[data-testid=reader-render-error] [data-testid=other-sites]')
await page.waitForFunction(() => /Also on|None of/.test(document.querySelector('[data-testid=other-sites-list]')?.textContent ?? ''), null, { timeout: 15000 })
ok(/Also on 1 site.*Second Site.*English.*12 chapters/.test(await words('[data-testid=other-sites-list]')), `the chapter is found on another site, though that one writes the name with ' and not with ’: ${await words('[data-testid=other-sites-list]')}`)
await shot(page, 'other-sites-2-found')
await page.locator('[data-testid=other-site]', { hasText: 'Second Site' }).click()
// It was opened here, so the library knows it: whether it is read there from now on is asked first.
await page.click('#move-dialog[open] [data-testid=move-look]')
ok(await drawn(), 'and pressing it opens its pages there')
ok(await words('#source-reader-title') === 'Chapter 3' && !(await page.locator('[data-testid=reader-render-error]').count()), `the same chapter, without a notice (${await words('#source-reader-title')})`)

/* ---------- the same in a strip ---------- */
await page.keyboard.press('Escape')
await openWork('First Site', 'Tall Harbour')
await openChapter(12)
await page.waitForSelector('.strip-chapter .source-reader-image')
ok(await drawn(), 'a chapter whose pictures are there opens as a strip')
await page.keyboard.press('Escape')
await page.waitForSelector('.source-chapter-open')
await openChapter(4)
await page.waitForFunction(() => /missing from the site/.test(document.querySelector('[data-testid=reader-render-error]')?.textContent ?? ''), null, { timeout: 15000 })
await page.click('[data-testid=reader-render-error] [data-testid=other-sites]')
await page.locator('[data-testid=other-site]', { hasText: 'Second Site' }).click({ timeout: 15000 })
await page.click('#move-dialog[open] [data-testid=move-look]')
ok(await drawn(), 'in a strip the other site opens as well')
await nap(900)
ok(await words('#source-reader-title') === 'Chapter 4' && asked.some((path) => path.startsWith('/scans/tall-harbour/chapter-4/')), `and stays at that chapter (${await words('#source-reader-title')})`)
await shot(page, 'other-sites-3-strip')

/* ---------- a search on one site goes on after its first page ---------- */
await page.keyboard.press('Escape')
await page.click('[data-testid=topbar-browse]')
await chooseSite(page, 'First Site')
await page.fill('#site-search', 'long way')
await page.press('#site-search', 'Enter')
await page.waitForSelector('[data-testid=lean-work]:has-text("Long Way 1")')
await shot(page, 'other-sites-4-search')
const found = new Set()
for (let turn = 0; turn < 40 && found.size < 47; turn++) {
  for (const name of await page.locator('[data-testid=lean-work] strong').allTextContents()) found.add(name)
  await page.mouse.move(700, 500)
  await page.mouse.wheel(0, 600)
  await nap(200)
}
ok(found.size === 47, `all 47 works can be reached by scrolling, and not only the first twenty (${found.size})`)
ok(asked.filter((path) => path.startsWith('/search?q=long')).join(' ') === '/search?q=long%20way /search?q=long%20way&page=2 /search?q=long%20way&page=3', 'with one request a page')

/* ---------- nothing was found: is it because nobody answered? ---------- */
const search = async (query) => {
  await page.locator('.field-clear').click({ timeout: 2000 }).catch(() => {})
  await page.locator('[data-testid=sites-reset]').click({ timeout: 1000 }).catch(() => {})
  await page.fill('#site-search', query)
  await page.press('#site-search', 'Enter')
  await page.waitForSelector('[data-testid=found-status][data-done]', { timeout: 20000 })
}
await search('nowhere to be found')
ok(await words('#sources-title') === 'No site has it' && /Northwind.* did not$/.test(await words('[data-testid=found-status]')) && /^Ask .*Northwind.* again$/.test(await words('[data-testid=search-again]')), `with some sites silent, that is said: ${await words('[data-testid=found-status]')}`)
await shot(page, 'other-sites-5-some-silent')
gone = true
await search('salt garden')
ok(await words('#sources-title') === 'No site answered' && !/No site has it|Japanese/.test(await words('main')), `without a connection nobody says that there is no such work: ${await words('[data-testid=found-nothing]')}`)
await shot(page, 'other-sites-6-no-connection')
gone = false
await page.click('[data-testid=search-again]')
ok(await page.waitForSelector('[data-testid=found-best]:has-text("Salt Garden")', { timeout: 20000 }).then(() => true, () => false), 'and Try again finds it once the connection is back')

/* ---------- a site leaves its address ---------- */
await page.locator('.field-clear').click().catch(() => {})
await openWork('Old Site', 'Amber Tale')
await page.click('.source-follow')
await nap(700)
await app.close()
away = true
;({ app, page } = await start())
await page.waitForSelector('.following-card')
await page.locator('.following-card').first().click()
await page.waitForSelector('[data-testid=site-silent]', { timeout: 20000 })
ok(/^Old Site has another address now\.$/.test(await words('[data-testid=site-silent]')), `a followed work says why it does not open: ${await words('[data-testid=site-silent]')}`)
await page.click('#source-again:has-text("Open Sites")')
await page.waitForSelector('[data-testid=site-moved]', { timeout: 20000 })
await chooseSite(page, 'First Site')
await openSheet(page)
const moved = page.locator('.slice', { hasText: 'Old Site' })
ok(/^Moved\s*See where/.test((await moved.textContent()).trim()), `its slice says so as well: ${(await moved.textContent()).trim()}`)
await moved.locator('[data-testid=site-slice]').click()
await page.waitForSelector('[data-testid=site-moved]', { timeout: 20000 })
ok(await page.locator('.slice.is-on').count() === 1, 'and a press shows this site alone, whatever was chosen')
await page.keyboard.press('Escape')
ok(/^Old Site has movedIts address is now moved-fake-site\.com\./.test(await words('[data-testid=site-moved]')), `a site that has moved does not look empty: ${await words('[data-testid=site-moved]')}`)
await shot(page, 'other-sites-7-moved')
await page.click('[data-testid=site-new-address]')
await page.waitForSelector('[data-testid=site-ready], [data-testid=site-problem]', { timeout: 60000 })
ok(await page.locator('[data-testid=site-ready]').count() === 1, `its new address is checked at once: ${await words('#add-site-dialog')}`)
await shot(page, 'other-sites-8-new-address')
await page.click('[data-testid=site-accept]')
await page.waitForFunction(() => !document.querySelector('[data-testid=site-moved]'), null, { timeout: 20000 })
await page.waitForSelector('[data-testid=lean-work]:has-text("Birch Tale")', { timeout: 20000 })
await openSiteWork(page, 'Amber Tale')
await page.waitForSelector('.source-chapter-open')
ok(await page.locator('.source-chapter-open').count() === 9 && /Following/.test(await words('.source-follow')), `and the followed work goes on there (${await page.locator('.source-chapter-open').count()} chapters, ${await words('.source-follow')})`)
const definition = JSON.parse(readFileSync(resolve(USER_DATA, 'sites.json'), 'utf8')).sites.find((entry) => entry.name === 'Old Site')
ok(definition.id === 'custom:old-fake-site.com' && definition.baseUrl === 'https://moved-fake-site.com', `the site is the same one (${definition.id} at ${definition.baseUrl})`)

await app.close()
server.close()
ok(errors.length === 0, `no page errors (${errors.join('; ')})`)
