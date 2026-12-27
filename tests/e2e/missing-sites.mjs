// Works came along from a version that had sites of its own, or from another computer, and their sites did not: the library is whole, what
// is saved opens, and the app leads to adding the sites, which then go on under the ids their works know. One of them does not answer
// where it was, and gets another address. The sites are played by move-sites.mjs. Pictures: .tmp/shots/missing-*.png.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chooseSite, goHome, launchApp, openSeriesSettings, openSheet, openSites, ROOT, shot } from './harness.mjs'
import { HARBOUR, kept, LANTERN, OLD, onOld, onSite, QUAY, SITES, startSites } from './move-sites.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => from + index)
const DATA = resolve(ROOT, '.tmp/missing-sites')
rmSync(DATA, { recursive: true, force: true }); mkdirSync(DATA, { recursive: true })
const read = (name) => JSON.parse(readFileSync(join(DATA, name), 'utf8'))
const until = async (check, ms = 15_000) => { for (const end = Date.now() + ms; Date.now() < end;) { try { const value = await check(); if (value) return value } catch { /* not yet */ } await new Promise((done) => setTimeout(done, 100)) } return false }

/* ---------- a library whose works are from four sites, of which one is here ---------- */
const road = onOld('silver-road'), way = onSite(QUAY, 'novel', 'the-long-way'), gin = onSite(LANTERN, 'series', 'gin-no-michi'), moon = onSite(HARBOUR, 'comic', 'paper-moon')
const follow = (sourceId, { page }, title) => ({ sourceId, url: page, title, thumbnail: null, followedAt: 1, checkedAt: Date.now() })
const at = (chapterKey, page, hours) => ({ chapterKey: String(chapterKey), page, variant: null, updatedAt: Date.now() - hours * 3_600_000 })
writeFileSync(join(DATA, 'library.json'), JSON.stringify({
  version: 1, readerPrefs: { mode: 'single', fit: 'height', zoom: 1 }, bookmarks: { road: [{ id: 'one', chapterKey: '12', page: 3, variant: null, createdAt: 1 }] }, read: { road: range(1, 23).map(String) },
  series: [kept('road', 'Silver Road', 'hazelwood', road.page, range(1, 30), road.urlOf), kept('way', 'The Long Way', 'custom:third-fake-site.com', way.page, range(1, 20), way.urlOf, { workKind: { kind: 'novel', from: 'site' } })],
  progress: { road: at(24, 4, 1), way: at(3, 5, 2) }, followed: [follow('hazelwood', road, 'Silver Road'), follow('custom:second-fake-site.com', gin, 'Gin no Michi'), follow('custom:fake-site.com', moon, 'Paper Moon')]
}))
writeFileSync(join(DATA, 'sites.json'), JSON.stringify({ version: 1, sites: SITES.sites.filter(({ id }) => id === 'custom:fake-site.com') }))
writeFileSync(join(DATA, 'settings.json'), JSON.stringify({ version: 1, autoLookupOnline: false }))
/** Its start page leads nowhere, so nobody finds out how it is read. A list says it. */
const LAMPS = ['Silver Lamp', 'Copper Lamp', 'Paper Lamp', 'Quiet Lamp'], slugOf = (title) => title.toLowerCase().replaceAll(' ', '-')
const quiet = (url) => {
  const [, first, slug, chapter] = url.pathname.split('/'), title = LAMPS.find((one) => slugOf(one) === slug)
  if (!first) return '<title>Quiet Harbour</title><h1>Quiet Harbour</h1><p>Closed on Mondays.</p>'
  if (first === 'all') return LAMPS.map((one) => `<div><a href="/w/${slugOf(one)}/"><img src="/covers/comic/${slugOf(one)}.png" alt="${one}"></a><h3><a href="/w/${slugOf(one)}/">${one}</a></h3></div>`).join('')
  if (first !== 'w' || !title) return null
  if (!chapter) return `<img src="/covers/comic/${slug}.png" alt="${title}"><h1>${title}</h1><ul>${range(1, 9).reverse().map((n) => `<li><a href="/w/${slug}/chapter-${n}/">Chapter ${n}</a></li>`).join('')}</ul>`
  return `<h1>${title}</h1>${range(1, 6).map((n) => `<p><img src="/scans/comic/silver-road/${chapter.slice(8)}/${n}.png"></p>`).join('')}`
}
const LIST = { version: 1, name: 'Quiet corner', sites: [{ name: 'Quiet Harbour', language: 'en', baseUrl: 'https://quiet-harbour.example', recipe: { render: [], works: 'w/*', list: '/all?page={n}', search: null } }] }
const sites = await startSites({ 'quiet-harbour.example': quiet, 'quiet-corner.example': (url) => (url.pathname === '/sites.json' ? LIST : null) }), env = { MANGA_SHELF_FAKE_SITE: sites.address, MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0', MANGA_SHELF_CALENDAR_OFF: '1' }
const errors = []
let app, page
const start = async () => { ({ app, page } = await launchApp({ userData: DATA, env })); page.on('pageerror', (error) => errors.push(error.message)); page.setDefaultTimeout(20_000); await page.waitForSelector('.series-card') }
const words = async (selector) => (await page.locator(selector).first().textContent()).replace(/\s+/g, ' ').trim()
const reading = (path) => page.waitForFunction((wanted) => [...document.querySelectorAll('.source-reader-image')].some((image) => image.naturalWidth > 0 && decodeURIComponent(image.src).includes(`scans/${wanted}.png`)), path, { timeout: 20_000 }).then(() => true, () => false)
const goOn = async (title) => { await page.click(`.series-card:has-text("${title}")`); await page.click('#read') }
const listed = () => page.evaluate(() => [...document.querySelectorAll('[data-testid=listed-site]')].map((row) => [row.dataset.site, row.querySelector('b > bdi').textContent, row.querySelector('.listed-end')?.textContent ?? '', row.querySelector('input')?.checked ?? null]))

/* ---------- the first start ---------- */
await start()
await page.waitForSelector('[data-testid=sites-left]')
ok(await words('[data-testid=sites-left] span') === 'Manga Shelf no longer has built-in sites. Add the 3 sites of your series, and they go on where you left off.', `it is said what to do: ${await words('[data-testid=sites-left]')}`)
const cards = (await page.locator('.following-card').allTextContents()).map((text) => text.replace(/\s+/g, ' '))
ok(cards.length === 3 && cards.filter((text) => /(?:hazelwood\.example|second-fake-site\.com) \(not added\)/.test(text)).length === 2, `every work is there, and says which site is not: ${cards.join(' | ')}`)
await shot(page, 'missing-1-home')
await page.click('#resume')
await page.waitForSelector('[data-testid=reader-error]')
ok(/You have not added this site/.test(await words('[data-testid=reader-error]')) && await words('#reader-retry') === 'Add the site', `a chapter that needs its site leads to adding it: ${await words('[data-testid=reader-error]')}`)
await shot(page, 'missing-2-reader')
await page.click('[aria-label=Layout] button:has-text("Vertical scroll")')
await page.waitForTimeout(400)
ok(await words('#reader-retry') === 'Add the site', `read downwards it says the same: ${await words('.source-reader-stage')}`)
await page.click('[aria-label=Layout] button:has-text("Single page")')
await goHome(page)
await goOn('The Long Way')
await page.waitForSelector('.novel-trouble')
ok(await words('.novel-trouble button') === 'Add the site', `and a novel does: ${await words('.novel-trouble')}`)
await page.waitForTimeout(500); await shot(page, 'missing-2-novel')
await goHome(page)
await page.evaluate(() => { const card = [...document.querySelectorAll('.following-card')].find((one) => /Silver Road/.test(one.textContent)); (card.querySelector('button') ?? card).click() })
await page.waitForSelector('[data-testid=site-silent]')
ok(/^hazelwood\.example is not one of your sites\./.test(await words('[data-testid=site-silent]')) && await words('#source-again') === 'Add hazelwood.example', `and so does the page of a work: ${await words('.site-work-head')}`)
await shot(page, 'missing-3-page')
ok(!sites.seen.some((line) => !line.startsWith('comic')), 'nobody is asked for a site that is not here')

/* ---------- all of them at once; one does not answer where it was ---------- */
sites.silent.add('hazelwood.example')
await page.click('[data-testid=sites-left] button:has-text("Add them")')
await page.waitForSelector('[data-testid=listed-sites]')
const before = await listed()
ok(before.length === 3 && before.every(([, , , isOn]) => isOn) && await page.locator('[data-testid=keep-list]').count() === 0 && await page.locator('[data-testid=sites-left]').count() === 0, `one press lays them open, and all are meant: ${JSON.stringify(before)}`)
await shot(page, 'missing-4-dialog')
await page.click('[data-testid=listed-take]')
await page.waitForFunction(() => document.querySelector('[data-testid=listed-sites]')?.dataset.phase === 'done', null, { timeout: 60_000 })
const after = Object.fromEntries((await listed()).map(([id, , end]) => [id, end]))
ok(after.hazelwood === 'Did not answerAnother address…' && after['custom:third-fake-site.com'] === 'Added' && after['custom:second-fake-site.com'] === 'Added' && await words('[data-testid=listed-done]') === '2 sites are added, and 1 is not.', `two are added, and the third can have another address: ${JSON.stringify(after)}`)
await shot(page, 'missing-5-done')
await page.click('[data-testid=listed-elsewhere]')
await page.waitForSelector('[data-testid=site-address]')
ok(await words('#add-site-title') === 'New address for hazelwood.example', `it is asked for: ${await words('#add-site-title')}`)
await page.fill('[data-testid=site-address]', 'new-hazelwood.example')
await page.click('[data-testid=site-check]')
await page.waitForSelector('[data-testid=site-ready], [data-testid=site-problem]', { timeout: 60_000 })
ok(await page.locator('[data-testid=site-ready]').count() === 1, `the new address is looked at like any other: ${await words('#add-site-dialog')}`)
await page.click('[data-testid=site-accept]')
await page.waitForFunction(() => !document.querySelector('#add-site-dialog')?.open)
ok(await until(() => read('library.json').series.find(({ id }) => id === 'road').web.url === 'https://new-hazelwood.example/manga/silver-road/'), `its works go along: ${read('library.json').series.find(({ id }) => id === 'road').web.url}`)
const now = read('sites.json').sites.map(({ id, baseUrl }) => `${id} ${baseUrl}`).sort()
ok(now.join() === `custom:fake-site.com ${HARBOUR},custom:second-fake-site.com ${LANTERN},custom:third-fake-site.com ${QUAY},hazelwood https://new-hazelwood.example`, `each has the id its works know it by: ${now.join(', ')}`)
await openSheet(page)
ok(await page.locator('[data-testid=missing-sites]').count() === 0, 'and nothing is missing any more')
await page.keyboard.press('Escape')

/* ---------- everything goes on ---------- */
await goHome(page)
await goOn('Silver Road')
ok(await reading('manga/silver-road/24/4'), 'the manga goes on at its chapter and its page')
await goHome(page)
await goOn('The Long Way')
await page.waitForSelector('#novel .novel-chunk [data-n]')
ok(await until(() => page.evaluate(() => { const top = document.querySelector('.novel-viewport').getBoundingClientRect().top + 80; return /Line [456] of chapter 3/.test([...document.querySelectorAll('#novel [data-n]')].find((one) => one.getBoundingClientRect().bottom > top)?.textContent ?? '') })), 'and the novel at its line')
await goHome(page)
const library = read('library.json')
ok(library.bookmarks.road.length === 1 && library.read.road.length >= 23 && library.followed.length === 3, 'bookmarks, read chapters and what is followed are as they were')
await page.waitForTimeout(900)
await app.close()

/* ---------- the next start, and a site that somebody removes ---------- */
await start()
await page.waitForTimeout(1500)
ok(await page.locator('[data-testid=sites-left]').count() === 0, 'at the next start nothing is said')
await openSites(page)
await chooseSite(page, 'Harbour')
await openSheet(page)
await page.locator('[data-testid=site-menu]').first().click()
await page.click('[data-testid=site-remove]'); await page.click('[data-testid=site-remove-confirm]')
await page.waitForTimeout(500)
await app.close()
await start()
await page.waitForTimeout(1500)
ok(read('sites.json').sites.length === 3 && await page.locator('[data-testid=sites-left]').count() === 0, 'nor when somebody has removed a site themselves')
await app.close()

/* ---------- no site at all: nothing is offered that nobody could answer ---------- */
writeFileSync(join(DATA, 'sites.json'), JSON.stringify({ version: 1, sites: [] }))
await start()
await goOn('Silver Road')
await page.waitForSelector('[data-testid=reader-error]')
ok(await page.locator('[data-testid=other-sites]').count() === 0 && await words('#reader-retry') === 'Add the site', `a chapter leads to adding its site, and to no other: ${await words('[data-testid=reader-error]')}`)
await goHome(page)
await page.click('.series-card:has-text("Silver Road")')
await openSeriesSettings(page)
await page.click('[data-testid=change-site]')
await page.waitForSelector('[data-testid=add-another]')
ok(await page.locator('.site-line.is-bone').count() === 0 && await words('section[data-testid=change-site]') === 'Where do you want to read it?new-hazelwood.exampleAll 30Add another site', `another site for it can only be added: ${await words('section[data-testid=change-site]')}`)
await shot(page, 'missing-6-nobody')
await app.close()

/* ---------- a site that nobody can work out from its address ---------- */
const lamp = onSite('https://quiet-harbour.example', 'w', 'silver-lamp')
writeFileSync(join(DATA, 'library.json'), JSON.stringify({ version: 1, readerPrefs: { mode: 'single', fit: 'height', zoom: 1 }, bookmarks: {}, read: {}, followed: [], series: [kept('lamp', 'Silver Lamp', 'quiet', lamp.page, range(1, 9), lamp.urlOf)], progress: { lamp: at(7, 3, 1) } }))
writeFileSync(join(DATA, 'sites.json'), JSON.stringify({ version: 1, sites: [] }))
await start()
await page.click('[data-testid=sites-left] button:has-text("Add it")')
await page.click('[data-testid=listed-take]')
await page.waitForSelector('[data-testid=listed-elsewhere]', { timeout: 60_000 })
ok(JSON.stringify(await listed()) === '[["quiet","quiet-harbour.example","No series were foundOpen a site list…",null]]' && await words('[data-testid=listed-done]') === 'Nothing was added.', `a site that nobody can work out leads to a list: ${JSON.stringify(await listed())}`)
await shot(page, 'missing-7-unreadable')
await page.click('[data-testid=listed-elsewhere]')
await page.fill('#add-site-dialog [data-testid=site-address]', 'https://quiet-corner.example/sites.json')
await page.click('#add-site-dialog [data-testid=site-check]')
await page.waitForSelector('[data-testid=listed-site] input')
await page.locator('[data-testid=listed-site] input').check()
await page.click('[data-testid=listed-take]')
await page.waitForFunction(() => !document.querySelector('#add-site-dialog')?.open, null, { timeout: 60_000 })
ok(read('sites.json').sites.map(({ id, name }) => `${id} ${name}`).join() === 'quiet Quiet Harbour', `out of the list it comes under the id its work knows: ${read('sites.json').sites.map(({ id, name }) => `${id} ${name}`)}`)
await goHome(page)
await goOn('Silver Lamp')
ok(await reading('comic/silver-road/7/3'), 'and the work goes on at its page')
ok(!errors.length, `no errors (${errors.join('; ')})`)
await app.close()
sites.close()
