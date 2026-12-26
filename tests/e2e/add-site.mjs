// Adding a site through the app: a fake manga site on this computer answers as fake-site.com.
import { createServer } from 'node:http'
import { deflateSync, crc32 } from 'node:zlib'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { chooseSite, launchApp, openAddSite, openSheet, openSiteWork, ROOT, shot, sitesShown, goHome } from './harness.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const USER_DATA = resolve(ROOT, '.tmp/add-site-userdata')
const DOWNLOADS = resolve(ROOT, '.tmp/add-site-downloads')
rmSync(DOWNLOADS, { recursive: true, force: true })
mkdirSync(DOWNLOADS, { recursive: true })

const png = (width, height) => {
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]); const out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4); return out }
  const head = Buffer.alloc(13); head.writeUInt32BE(width); head.writeUInt32BE(height, 4); head[8] = 8
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.alloc((width + 1) * height))), chunk('IEND', Buffer.alloc(0))])
}
const cover = png(200, 300)
const scan = png(1100, 1600)
const works = 'Alpha Bravo Charlie Delta Echo Foxtrot Golf Hotel India Juliett Kilo Lima Mike November'.split(' ').map((name) => ({ slug: `silver-${name.toLowerCase()}`, title: `Silver ${name}` }))
const card = ({ slug, title }) => `<div><a href="/comic/${slug}/"><img src="/covers/${slug}.png" alt="${title}"></a><h3><a href="/comic/${slug}/">${title}</a></h3></div>`
let locked = false
/** How long the site takes for a page. */
let slow = 0
const server = createServer(async (request, response) => {
  if (slow) await new Promise((done) => setTimeout(done, slow))
  const url = new URL(request.url, 'https://fake-site.com')
  const html = (body) => { response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); response.end(`<html><head><meta property="og:site_name" content="Fake Site"></head><body>${body}</body></html>`) }
  const image = (data) => { response.writeHead(200, { 'content-type': 'image/png' }); response.end(data) }
  if (locked) return html('<title>Just a moment...</title><script>window._cf_chl_opt={}</script>')
  if (url.pathname.startsWith('/covers/')) return image(cover)
  if (url.pathname.startsWith('/scans/')) return image(scan)
  const [, , slug, chapter] = url.pathname.split('/')
  const query = url.searchParams.get('s')?.toLowerCase()
  if (url.pathname === '/') return html(works.filter((work) => !query || work.title.toLowerCase().includes(query)).map(card).join(''))
  const work = works.find((entry) => entry.slug === slug)
  if (!work) { response.writeHead(404); return response.end() }
  if (chapter) return html(`<h1>${work.title}</h1><div>${[1, 2, 3, 4, 5, 6].map((page) => `<p><img src="/scans/${slug}/${chapter}/${page}.png"></p>`).join('')}</div>`)
  return html(`<div><img src="/covers/${slug}.png" alt="${work.title}"><h1>${work.title}</h1></div><ul>${[4, 3, 2, 1].map((number) => `<li><a href="/comic/${slug}/chapter-${number}/">Chapter ${number}</a></li>`).join('')}</ul>`)
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const env = { MANGA_SHELF_FAKE_SITE: `http://127.0.0.1:${server.address().port}`, MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0', MANGA_SHELF_PICK_WEB_DOWNLOAD: DOWNLOADS }

const openSites = async (page) => { await page.click('[data-testid=topbar-browse]'); await page.waitForSelector('[data-testid=sites-plate]') }
const check = async (page, address) => {
  await openAddSite(page)
  await page.fill('[data-testid=site-address]', address)
  await page.click('[data-testid=site-check]')
  await page.waitForSelector('[data-testid=site-ready], [data-testid=site-problem]', { timeout: 30000 })
}
const close = async (page) => { await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('#add-site-dialog').open) }

let { app, page } = await launchApp({ userData: USER_DATA, fresh: true, env })
await openSites(page)
await openSheet(page)
const ready = await page.locator('[data-testid=site-slice]').count()
ok(ready > 4, `ready-made sites are listed beside the built-in ones (${ready})`)

await check(page, 'http://192.168.1.1/')
ok(/doesn’t look like a site address/.test(await page.textContent('[data-testid=site-problem]')), 'an address on the home network is refused')
await close(page)
locked = true
await check(page, 'fake-site.com')
ok(/prove you are human/.test(await page.textContent('[data-testid=site-problem]')), 'a human check is named as the reason')
await close(page)
locked = false

await check(page, 'fake-site.com/some/page')
ok(await page.locator('[data-testid=site-ready]').count() === 1, 'the site is understood from its address')
ok(/Page quality: Sharp/.test((await page.textContent('[data-testid=site-quality]')).replace(/\s+/g, ' ')), `page quality is shown: ${await page.textContent('[data-testid=site-quality]')}`)
ok(await page.locator('.site-covers img').evaluateAll((images) => images.length === 4 && images.every((image) => image.naturalWidth === 200)), 'covers from the site are shown')
await shot(page, 'add-site-ready')
await page.fill('[data-testid=site-name]', 'My Site')
await page.click('[data-testid=site-accept]')
await sitesShown(page, 'My Site')
await page.waitForFunction((count) => document.querySelectorAll('[data-testid=lean-work]').length === count, works.length, { timeout: 15000 }).catch(() => {})
ok(await page.locator('[data-testid=lean-work]').count() === works.length, 'the new site opens with its works')
await page.waitForFunction(() => document.querySelector('[data-testid=lean-work] img')?.naturalWidth === 200)
ok(true, 'covers load through the app')

await page.fill('#site-search', 'golf')
await page.press('#site-search', 'Enter')
await page.waitForFunction(() => document.querySelectorAll('[data-testid=lean-work]').length === 1)
ok(/Silver Golf/.test(await page.textContent('[data-testid=lean-work]')), 'search finds the work')
await openSiteWork(page, 'Silver Golf')
await page.locator('.source-chapter-open').first().waitFor()
ok(await page.locator('.source-chapter-open').count() === 4, 'every chapter is listed')
await page.locator('.source-follow').click()
await page.waitForFunction(() => document.querySelector('.source-follow')?.textContent?.includes('Following'))
await page.locator('[data-testid=source-download]').first().click()
await page.locator('.source-chapter-open').first().click()
await page.waitForFunction(() => document.querySelector('.source-reader-image')?.naturalWidth === 1100)
ok(/of 6/.test(await page.textContent('#counter')), `the reader shows the chapter: ${await page.textContent('#counter')}`)
// The same works on a second site: one search finds each once, with both places.
await goHome(page)
await openSites(page)
// A check takes a minute or more on a real site. Closing the dialog does not stop it, and opening it again shows it.
const dialog = () => page.evaluate(() => ({ address: document.querySelector('[data-testid=site-address]')?.value ?? null, steps: [...document.querySelectorAll('.site-step')].map((step) => step.dataset.state), button: document.querySelector('[data-testid=site-check]')?.textContent ?? null, ready: !!document.querySelector('[data-testid=site-ready]') }))
slow = 250
await openAddSite(page)
await page.fill('[data-testid=site-address]', 'second-fake-site.com')
await page.click('[data-testid=site-check]')
await page.waitForSelector('.site-step.is-ok')
await close(page)
await openAddSite(page)
await page.waitForTimeout(150)
const again = await dialog()
ok(again.address === 'second-fake-site.com' && again.steps[0] === 'ok' && again.button === 'Checking…', `opened again during a check, the dialog shows it: ${JSON.stringify(again)}`)
await shot(page, 'add-site-checking')
await page.click('[data-testid=site-stop]')
await page.waitForTimeout(700)
const stopped = await dialog()
ok(stopped.address === 'second-fake-site.com' && stopped.steps.length === 0 && stopped.button === 'Check site', `stopped, it says nothing more: ${JSON.stringify(stopped)}`)
await page.click('[data-testid=site-check]')
await page.waitForSelector('.site-step.is-ok')
await close(page)
slow = 0
await page.waitForTimeout(2500)
await openAddSite(page)
await page.waitForSelector('[data-testid=site-ready]', { timeout: 15000 }).catch(() => {})
ok((await dialog()).ready, `and what came of it, when it ended behind a closed dialog: ${JSON.stringify(await dialog())}`)
await close(page)
await openAddSite(page)
const fresh = await dialog()
ok(fresh.address === '' && fresh.steps.length === 0 && !fresh.ready, `a result that was seen and not taken is gone the next time: ${JSON.stringify(fresh)}`)
await close(page)
await check(page, 'second-fake-site.com')
await page.fill('[data-testid=site-name]', 'Second')
await page.click('[data-testid=site-accept]')
await sitesShown(page, 'Second')
await page.click('[data-testid=sites-reset]')
await page.fill('#site-search', 'silver golf')
await page.press('#site-search', 'Enter')
await page.waitForSelector('[data-testid=found-status][data-done]', { timeout: 30000 })
const once = async () => await page.locator('[data-testid=found-best]').count() === 1 && !(await page.locator('[data-testid=lean-work]').count())
ok(await once(), 'searching all sites shows a work once')
await page.waitForFunction(() => document.querySelectorAll('[data-testid=found-place].is-here').length === 2, null, { timeout: 10000 }).catch(() => {})
const places = await page.locator('[data-testid=found-place] b > bdi').allTextContents()
ok(places.sort().join() === 'My Site,Second', `and names both sites that have it: ${places}`)
ok(await page.locator('[data-testid=found-place]:has-text("My Site") .found-line-home').count() === 1 && /, you read it here,/.test(await page.getAttribute('[data-testid=found-place]:has-text("My Site")', 'aria-label')), 'the site it is being read on is marked')
ok(/did not$/.test((await page.textContent('[data-testid=found-status]')).trim()), 'sites that did not answer are named')
await shot(page, 'all-sites')
await page.click('[data-testid=found-place]:has-text("Second")')
await page.click('[data-testid=other-sites]')
await page.waitForSelector('.other-site')
ok(/My Site.*4 chapters/.test((await page.textContent('.other-site')).replace(/\s+/g, ' ')), `the work page finds it elsewhere: ${await page.textContent('.other-site')}`)
await page.click('[data-back]')
ok(await once() && await page.evaluate(() => /Second/.test(document.activeElement?.textContent ?? '')), 'going back keeps the results, and the place')
await goHome(page)
await page.waitForSelector('.series-card', { timeout: 30000 })
ok(/Silver Golf/.test(await page.textContent('.card-name')), 'the downloaded chapter joined the library')
await app.close()

;({ app, page } = await launchApp({ userData: USER_DATA, env }))
await page.waitForSelector('.following-card')
await page.waitForFunction(() => document.querySelector('.following-cover img')?.naturalWidth === 200, null, { timeout: 10000 }).catch(() => {})
ok(await page.evaluate(() => document.querySelector('.following-cover img')?.naturalWidth === 200), 'after a restart the followed work shows its cover')
ok(/My Site/.test(await page.textContent('.following-source')), 'and names its site')
await openSites(page)
await chooseSite(page, 'My Site')
await page.locator('[data-testid=lean-work]').first().waitFor()
ok(true, 'the added site is still there after a restart')
await openSheet(page)
await page.click('[data-testid=site-menu]')
await page.click('[data-testid=site-remove]')
await page.click('[data-testid=site-remove-confirm]')
await openSheet(page)
await page.waitForFunction(() => { const all = [...document.querySelectorAll('[data-testid=site-slice]')]; return all.length > 4 && !all.some((slice) => /My Site/.test(slice.textContent)) })
ok(/^\d+ sites$/.test(await page.textContent('[data-testid=sites-plate] b')), `removing it brings all others back (${await page.textContent('[data-testid=sites-plate] b')})`)
ok(existsSync(resolve(USER_DATA, 'sites.json')) && JSON.parse(readFileSync(resolve(USER_DATA, 'sites.json'), 'utf8')).sites.map((site) => site.name).join() === 'Second', 'the site list is saved')
await goHome(page)
await page.waitForSelector('.following-card')
ok(/fake-site\.com \(not added\)/.test(await page.textContent('.following-source')), 'a followed work of a removed site says so')
// The work was read there, so its chapters are known; its page says what is missing and leads to it.
await page.evaluate(() => document.querySelector('.following-card button, .following-card')?.click())
await page.waitForSelector('.source-state', { timeout: 15000 }).catch(() => {})
const missing = ((await page.textContent('.source-state').catch(() => '')) ?? '').replace(/\s+/g, ' ')
ok(/not among your sites/.test(missing) && /Open Sites/.test(missing) && !/did not answer|any more/.test(missing), `and so does its page: ${missing}`)
await shot(page, 'removed-site')
await page.click('.source-state button')
ok(await page.locator('[data-testid=sites-plate]').count() === 1, 'with a way to the sites')
await app.close()
server.close()
