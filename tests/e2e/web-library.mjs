// Works read on a site as part of the library: read once and they are under "Recently read" with the
// place kept; "Add to library" gives them a shelf with volumes; new chapters are marked; nothing is
// downloaded. A fake site on this computer answers as fake-site.com.
import { createServer } from 'node:http'
import { deflateSync, crc32 } from 'node:zlib'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chooseSite, goHome, launchApp, openAddSite, openSiteWork, ROOT, shot } from './harness.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const USER_DATA = resolve(ROOT, '.tmp/web-library-userdata')
const png = (width, height) => {
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]); const out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4); return out }
  const head = Buffer.alloc(13); head.writeUInt32BE(width); head.writeUInt32BE(height, 4); head[8] = 8
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.alloc((width + 1) * height))), chunk('IEND', Buffer.alloc(0))])
}
const cover = png(200, 300)
const scan = png(1100, 1600)
const works = ['silver-alpha', 'silver-bravo', 'silver-charlie', 'silver-delta', 'silver-echo', 'silver-foxtrot', 'silver-golf', 'silver-hotel', 'silver-india', 'silver-juliett', 'silver-kilo', 'silver-lima']
const titleOf = (slug) => slug.replace(/(^|-)(\w)/g, (_, dash, letter) => `${dash ? ' ' : ''}${letter.toUpperCase()}`)
let chapters = 24
/** How long the site takes to answer with a chapter's pages (ms). */
let slow = 0
const server = createServer((request, response) => {
  const url = new URL(request.url, 'https://fake-site.com')
  const html = (body) => { response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); response.end(`<html><head><meta property="og:site_name" content="Fake Site"></head><body>${body}</body></html>`) }
  if (/^\/(covers|scans)\//.test(url.pathname)) { response.writeHead(200, { 'content-type': 'image/png' }); return response.end(url.pathname.startsWith('/covers/') ? cover : scan) }
  const [, , slug, chapter] = url.pathname.split('/')
  if (url.pathname === '/') return html(works.map((work) => `<div><a href="/comic/${work}/"><img src="/covers/${work}.png" alt="${titleOf(work)}"></a><h3><a href="/comic/${work}/">${titleOf(work)}</a></h3></div>`).join(''))
  if (!works.includes(slug)) { response.writeHead(404); return response.end() }
  if (chapter) return void setTimeout(() => html(`<h1>${titleOf(slug)}</h1><div>${[1, 2, 3, 4, 5, 6].map((page) => `<p><img src="/scans/${slug}/${chapter}/${page}.png"></p>`).join('')}</div>`), slow)
  return html(`<div><img src="/covers/${slug}.png" alt="${titleOf(slug)}"><h1>${titleOf(slug)}</h1></div><ul>${Array.from({ length: chapters }, (_, index) => chapters - index).map((number) => `<li><a href="/comic/${slug}/chapter-${number}/">Chapter ${number}</a></li>`).join('')}</ul>`)
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const env = { MANGA_SHELF_FAKE_SITE: `http://127.0.0.1:${server.address().port}`, MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0' }
const errors = []
const saved = async () => { await page.waitForTimeout(700); return JSON.parse(readFileSync(join(USER_DATA, 'library.json'), 'utf8')) }
const pageShown = (number) => page.waitForFunction((wanted) => (document.querySelector('#spread')?.dataset.pages ?? '').split(',').includes(String(wanted)) && document.querySelector('.source-reader-image')?.naturalWidth > 0, number, { timeout: 15000 })
const openWork = async (name) => {
  await goHome(page)
  await page.click('[data-testid=topbar-browse]')
  await chooseSite(page, 'My Site')
  await openSiteWork(page, name)
  await page.locator('.source-chapter-open').first().waitFor()
}

let { app, page } = await launchApp({ userData: USER_DATA, fresh: true, env })
page.on('pageerror', (error) => errors.push(error.message))
await page.click('[data-testid=topbar-browse]')
await openAddSite(page)
await page.fill('[data-testid=site-address]', 'fake-site.com')
await page.click('[data-testid=site-check]')
await page.waitForSelector('[data-testid=site-ready]', { timeout: 30000 })
await page.fill('[data-testid=site-name]', 'My Site')
await page.click('[data-testid=site-accept]')
await page.locator('[data-testid=lean-work]').first().waitFor()

// 1) Reading is enough: the work and the place in it are kept, off the shelf.
await openWork('Silver Alpha')
await page.locator('.source-chapter-open:has-text("Chapter 12")').click()
await pageShown(1)
await page.keyboard.press('ArrowLeft')
await pageShown(3)
await goHome(page)
await page.waitForSelector('#hero-title')
ok(/Silver Alpha/.test(await page.textContent('#hero-title')) && /Chapter 12/.test(await page.textContent('#hero-details')), `Home continues the web work: ${await page.textContent('#hero-details')}`)
ok(/^00/.test(await page.textContent('#series-count')), 'a work that was only read is not on the shelf')
await page.click('#resume')
await pageShown(3)
ok(true, 'Resume opens the chapter on the site at the same page')
await page.keyboard.press('End')
await pageShown(6)
ok((await saved()).read[Object.keys((await saved()).read)[0]]?.includes('12'), 'reading to the last page marks the chapter read')

await openWork('Silver Bravo')
await page.locator('.source-chapter-open:has-text("Chapter 1")').first().click()
await pageShown(1)
await page.waitForTimeout(400)
await goHome(page)
ok(/Silver Alpha/.test(await page.textContent('.wall')), 'the work read before stands under it, with its number')

// 2) On the shelf: volumes with covers and the site's cover, read online.
await openWork('Silver Alpha')
ok(/Read chapter 13/.test(await page.textContent('#source-resume')), 'chapter 12 was read to its last page: the work page offers the next one')
ok(await page.locator('.source-chapter.is-read').count() === 1, 'and marks the chapter that was read')
await page.click('#source-to-library')
await page.waitForFunction(() => /Open in library/.test(document.querySelector('#source-to-library')?.textContent ?? ''))
await page.click('#source-to-library')
await page.waitForSelector('.book.is-chosen')
ok(await page.locator('.book').count() === 3, `its ${chapters} chapters stand as volumes on a shelf`)
ok(/Volume 2/.test(await page.textContent('#detail-title')), 'the shelf opens where reading stopped')
await page.waitForFunction(() => document.querySelector('.book.is-chosen .cover-art')?.naturalWidth === 200, null, { timeout: 10000 })
ok(true, 'the site’s cover is shown')
// A menu closes when the page under it moves, and Escape would leave the page then: it is moved before.
await page.locator('.chapter-more').first().scrollIntoViewIfNeeded()
await page.waitForTimeout(300)
await page.locator('.chapter-more').first().click()
await page.waitForSelector('[data-testid=pop-menu]')
ok(await page.locator('[data-testid=pop-menu] button', { hasText: 'Upscale' }).count() === 0, 'nothing offers to upscale files that do not exist')
await page.keyboard.press('Escape')
await shot(page, 'web-library-series')
await page.click('[data-chapter="13"]')
await pageShown(1)
await page.keyboard.press('b')
await page.click('[data-back]')
await page.waitForSelector('#bookmarks')
ok(/Chapter 13/.test(await page.textContent('#bookmarks')), 'a bookmark on a web page is listed with its volume')
await goHome(page)
await page.waitForSelector('.card-site')
ok(/^01/.test(await page.textContent('#series-count')) && /My Site/.test(await page.textContent('.series-card')), 'the shelf on Home has it, with its site')
await shot(page, 'web-library-home')
// The cross on Home: the work is off Home, and nothing of it is lost.
const onHome = (name) => page.locator(`.recent-entry:has-text("${name}")`).count()
const placeOf = (library, title) => library.progress[library.series.find((series) => series.title === title)?.id]
const placeBefore = JSON.stringify(placeOf(await saved(), 'Silver Bravo'))
const takeOff = async () => { await page.hover('.recent-entry:has-text("Silver Bravo")'); await page.click('.recent-entry:has-text("Silver Bravo") .recent-remove') }
await takeOff()
ok(await onHome('Silver Bravo') === 0, 'a work that was only read can be removed from Home')
const told = page.locator('[data-testid=notice]:has-text("Silver Bravo")')
ok(/“Silver Bravo” is off Home/.test(await told.textContent()), `and that is said: ${await told.textContent()}`)
await shot(page, 'web-library-off-home')
// The work on the shelf was looked up meanwhile, and its notice has an "Undo" of its own.
await told.locator('[data-testid=notice-action]:has-text("Undo")').click()
await page.waitForSelector('.recent-entry:has-text("Silver Bravo")')
ok(true, 'Undo puts it back')
await takeOff()
const library = await saved()
ok(library.series.length === 2 && JSON.stringify(placeOf(library, 'Silver Bravo')) === placeBefore, 'its place is still in the library')
const onShelf = library.series.filter((series) => series.web.shelved)
ok(onShelf.length === 1 && onShelf[0].title === 'Silver Alpha' && onShelf[0].chapters.length === chapters, 'the library file has the work on the shelf, its site and its chapters')
await page.click('[data-testid=topbar-browse]')
await page.locator('[data-testid=lean-work]').first().waitFor()
ok(!(await page.locator('[data-testid=since-row] .lean[data-focus-key^="own "]').allTextContents()).some((words) => /Silver Bravo/.test(words)), 'the row of what is read on sites leaves it out too')
await app.close()

// 3) After a restart it is all there, and a new chapter on the site is marked.
chapters = 26
;({ app, page } = await launchApp({ userData: USER_DATA, env }))
page.on('pageerror', (error) => errors.push(error.message))
await page.waitForSelector('.series-card')
ok(await page.locator('.card-missing').count() === 0, 'no "folder not found" on a web work')
ok(await onHome('Silver Bravo') === 0 && !/Silver Bravo/.test(await page.textContent('#hero-title')), 'after a restart it is still off Home')
await openWork('Silver Bravo')
ok(/chapter 1\b/i.test(await page.textContent('#source-resume')), `its own page knows where reading stopped: ${await page.textContent('#source-resume')}`)
await page.click('#source-resume')
await pageShown(1)
await goHome(page)
await page.waitForSelector('#hero-title')
ok(/Silver Bravo/.test(await page.textContent('#hero-title')), 'read on, it is on Home again')
await page.click('.series-card')
await page.click('[data-focus-key=series-settings]')
ok(await page.locator('[data-testid=edition-settings]').count() === 0, 'its settings have no folders')
await page.click('[data-testid=rescan-series]')
await page.waitForSelector('text=2 new chapters.')
await page.keyboard.press('Escape')
ok(/26 chapters.*2 new/.test(await page.textContent('#shelf-count')), `new chapters are found: ${await page.textContent('#shelf-count')}`)
await page.click('[data-focus-key="volume-3"]')
await page.click('[data-chapter="25"]')
await pageShown(1)
await page.click('[data-back]')
await page.waitForFunction(() => / 1 new/.test(document.querySelector('#shelf-count')?.textContent ?? ''))
ok(true, 'opening one takes its mark away')

// 4) The next chapter is fetched while the last pages are read: it opens on its pages, not on blank paper.
slow = 700
await page.click('[data-chapter="25"]')
await pageShown(1)
await page.keyboard.press('End')
await pageShown(6)
await page.waitForTimeout(1600)
await page.keyboard.press('ArrowLeft')
await page.waitForSelector('.end-card')
await page.waitForFunction(() => !document.querySelector('.flip-leaf'))
await page.evaluate(() => {
  window.__blank = 0
  const tick = () => { if (document.querySelector('.reader-stage.is-loading') || [...document.querySelectorAll('.source-reader-image')].some((image) => !image.naturalWidth)) window.__blank++; requestAnimationFrame(tick) }
  tick()
})
await page.keyboard.press('ArrowLeft')
await page.waitForFunction(() => /Chapter 26/.test(document.querySelector('#source-reader-title')?.textContent ?? ''))
await pageShown(2)
const blank = await page.evaluate(() => window.__blank)
ok(blank === 0, `on a slow site the next chapter opens on its pages (${blank} blank frames)`)
await app.close()
server.close()
ok(errors.length === 0, `no page errors (${errors.join('; ')})`)
