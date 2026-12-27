// Adding a site through the app: a fake manga site on this computer answers as fake-site.com.
import { createServer } from 'node:http'
import { deflateSync, crc32 } from 'node:zlib'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { chooseSite, goHome, launchApp, openAddSite, openSheet, openSites, openSiteWork, renameSite, ROOT, shot, sitesShown } from './harness.mjs'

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
/** What its robots.txt says, and what was asked while it said it. */
let robots = null
const askedThen = []
/** How long the site takes for a page. */
let slow = 0
const server = createServer(async (request, response) => {
  if (slow) await new Promise((done) => setTimeout(done, slow))
  const url = new URL(request.url, 'https://fake-site.com')
  const html = (body) => { response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); response.end(`<html><head><meta property="og:site_name" content="Fake Site"></head><body>${body}</body></html>`) }
  const image = (data) => { response.writeHead(200, { 'content-type': 'image/png' }); response.end(data) }
  if (robots) {
    askedThen.push(url.pathname)
    if (url.pathname === '/robots.txt') { response.writeHead(200, { 'content-type': 'text/plain' }); return response.end(robots) }
  }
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

const remove = async () => {
  await openSheet(page)
  await page.click('[data-testid=site-menu]')
  await page.click('[data-testid=site-remove]')
  await page.click('[data-testid=site-remove-confirm]')
}
const close = async (page) => { await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('#add-site-dialog').open) }

/* ---------- 1. the first site ---------- */
let { app, page } = await launchApp({ userData: USER_DATA, fresh: true, env })
const state = () => page.getAttribute('[data-testid=first-site]', 'data-state')
const heading = async () => (await page.textContent('#sources-title')).replace(/\s+/g, ' ').trim()
const slices = () => page.locator('.drawn').evaluateAll((all) => all.map((one) => /is-(now|done|stop)/.exec(one.className)?.[1] ?? ''))
const type = async (address) => { await page.fill('[data-testid=site-address]', address); await page.keyboard.press('Enter') }
const until = (states) => page.waitForFunction((states) => states.includes(document.querySelector('[data-testid=first-site]')?.dataset.state), states, { timeout: 30_000 })
await openSites(page)
ok(await heading() === 'Your sites go here' && await page.locator('.first-page button').allTextContents().then((all) => all.join()) === 'Add,Open a site list…', `without a site there is one field, and nothing is proposed: ${await heading()}`)
await type('http://192.168.1.1/')
await until(['bad-address'])
ok(await heading() === 'Not an address' && await page.locator('.first-foot a').count() === 0, `an address on the home network is refused: ${await heading()}`)
ok(await page.evaluate(() => document.activeElement?.dataset.testid === 'site-address'), 'and can be corrected at once')
locked = true
await type('fake-site.com')
await until(['human-check'])
ok(await heading() === 'Human check' && (await slices())[0] === 'stop' && await page.getAttribute('.first-foot a', 'href') === 'https://fake-site.com', `a human check is named as the reason, with the way to it in the browser: ${await heading()}`)
locked = false
// The two lines the README gives to whoever does not want the app on their site.
robots = 'User-agent: MangaShelf\nDisallow: /\n'
await type('fake-site.com')
await until(['refused'])
ok(await heading() === 'Apps not allowed' && askedThen.join() === '/robots.txt', `a site that closes itself to the app is left alone, and only its robots.txt was asked: ${await heading()}, ${askedThen}`)
await shot(page, 'add-site-kept-out')
robots = null

// A check takes a minute or more on a real site. Leaving the page does not stop it, and coming back shows it.
slow = 250
await type('fake-site.com')
await page.waitForSelector('.drawn.is-done')
ok(await state() === 'checking' && await page.isDisabled('[data-testid=site-address]'), `while it is worked out its steps light up: ${await heading()}, ${await slices()}`)
await goHome(page)
await openSites(page)
ok(await state() === 'checking' && (await slices())[0] === 'done' && await page.inputValue('[data-testid=site-address]') === 'fake-site.com', `whoever comes back in the middle of it sees it: ${await heading()}`)
await page.click('[data-testid=site-stop]')
await until(['empty'])
ok(await heading() === 'Your sites go here' && await page.inputValue('[data-testid=site-address]') === 'fake-site.com' && (await slices()).join('') === '', 'stopped, it says nothing more, and the address still stands there')
await type('fake-site.com')
await page.waitForSelector('.drawn.is-done')
await goHome(page)
slow = 0
await page.waitForTimeout(2500)
await openSites(page)
await until(['found'])
ok(await heading() === 'Fake Site', `what came of it is there, also when it ended behind another page: ${await heading()}`)
await goHome(page)
await openSites(page)
ok(await state() === 'empty', 'a site that was seen and not taken is gone the next time')
await type('fake-site.com/some/page')
await until(['found'])
ok(await page.textContent('[data-testid=site-facts]') === 'Sharp pages, English', `the site is understood from its address, and says how sharp it is: ${await page.textContent('[data-testid=site-facts]')}`)
await page.waitForFunction(() => [...document.querySelectorAll('.drawn img')].every((image) => image.naturalWidth === 200), null, { timeout: 5000 }).catch(() => {})
ok(await page.locator('.drawn img').evaluateAll((images) => images.length === 5 && images.every((image) => image.naturalWidth === 200)) && (await page.locator('.drawn-under').allTextContents())[0] === 'Silver Alpha', `its works take the place of the drawings: ${await page.locator('.drawn-under').allTextContents()}`)
await shot(page, 'add-site-first')
await page.click('[data-testid=site-another]')
ok(await state() === 'empty' && await page.evaluate(() => { const field = document.activeElement; return field?.dataset.testid === 'site-address' && field.selectionEnd - field.selectionStart === field.value.length }), 'or another address is typed instead')
await page.keyboard.press('Enter')
await until(['found'])
ok(await page.evaluate(() => document.activeElement?.dataset.testid === 'site-accept'), 'and the keyboard is at the button that adds it')
await page.keyboard.press('Enter')
await sitesShown(page, 'Fake Site')
await renameSite(page, 'My Site')
await sitesShown(page, 'My Site')
await page.waitForFunction((count) => document.querySelectorAll('[data-testid=lean-work]').length === count, works.length, { timeout: 15000 }).catch(() => {})
ok(await page.locator('[data-testid=lean-work]').count() === works.length, 'the new site opens with its works')
await page.waitForFunction(() => document.querySelector('[data-testid=lean-work] img')?.naturalWidth === 200)
ok(true, 'covers load through the app')
await goHome(page)
ok(await page.textContent('[data-testid=welcome-sites]') === 'Open Sites', `Home leads to the works of a site that is there, and not to adding one: ${await page.textContent('[data-testid=welcome-sites]')}`)
await page.click('[data-testid=welcome-sites]')
await sitesShown(page, 'My Site')
// Removed by mistake, the only site comes back with one press: by its own name, and read as before.
const mine = () => JSON.stringify(JSON.parse(readFileSync(resolve(USER_DATA, 'sites.json'), 'utf8')).sites), before = mine(), buttons = () => page.locator('.first-page button').allTextContents().then((all) => all.join())
await remove()
await page.waitForSelector('[data-testid=removed-sites]')
ok(mine() === '[]' && await buttons() === 'Add,Open a site list…,Bring back My Site', `without the only site the page offers it again: ${await buttons()}`)
await shot(page, 'add-site-removed')
await page.click('[data-testid=removed-sites]')
await sitesShown(page, 'My Site')
ok(mine() === before, 'and one press brings it back as it was')

await page.fill('#site-search', 'golf')
await page.press('#site-search', 'Enter')
await page.waitForSelector('[data-testid=found-best]')
await page.waitForSelector('[data-testid=found-place]')
ok(/Silver Golf/.test(await page.textContent('[data-testid=found-best]')) && await page.textContent('#sources-title') === 'On 1 site', `the search finds the work, also with one site: ${await page.textContent('#sources-title')}`)
await page.click('[data-testid=found-place]')
await page.waitForSelector('#source-manga')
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
/* ---------- 2. one more ---------- */
// Closing the dialog does not stop a check, and opening it again shows it.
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
ok(stopped.address === 'second-fake-site.com' && stopped.steps.length === 0 && stopped.button === 'Check', `stopped, it says nothing more: ${JSON.stringify(stopped)}`)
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
await openAddSite(page)
await page.fill('[data-testid=site-address]', 'http://192.168.1.1/')
await page.click('[data-testid=site-check]')
await page.waitForSelector('[data-testid=site-problem]')
ok(/doesn’t look like a site address/.test(await page.textContent('[data-testid=site-problem]')), 'the dialog refuses an address on the home network as well')
await page.fill('[data-testid=site-address]', 'second-fake-site.com')
await page.click('[data-testid=site-check]')
await page.waitForSelector('[data-testid=site-ready]', { timeout: 30_000 })
ok(/Page quality: Sharp/.test((await page.textContent('[data-testid=site-quality]')).replace(/\s+/g, ' ')), `it says how sharp its pages are: ${await page.textContent('[data-testid=site-quality]')}`)
ok(await page.locator('.site-covers img').evaluateAll((images) => images.length === 4 && images.every((image) => image.naturalWidth === 200)), 'and shows covers from the site')
await shot(page, 'add-site-ready')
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
await shot(page, 'all-sites')
await page.click('[data-testid=found-place]:has-text("Second")')
await page.waitForSelector('[data-testid=other-site]')
ok(/My Site.*All 4/.test((await page.textContent('[data-testid=other-site]')).replace(/\s+/g, ' ')), `the work page finds it elsewhere: ${await page.textContent('[data-testid=other-site]')}`)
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
await remove()
await sitesShown(page, 'Second')
ok(await page.textContent('[data-testid=sites-plate] b') === 'Second', `removing it brings the others back (${await page.textContent('[data-testid=sites-plate] b')})`)
ok(existsSync(resolve(USER_DATA, 'sites.json')) && JSON.parse(readFileSync(resolve(USER_DATA, 'sites.json'), 'utf8')).sites.map((site) => site.name).join() === 'Second', 'the site list is saved')
await goHome(page)
await page.waitForSelector('.following-card')
ok(/fake-site\.com \(not added\)/.test(await page.textContent('.following-source')), 'a followed work of a removed site says so')
// The work was read there, so its chapters are known; its page says what is missing and leads to it.
await page.evaluate(() => document.querySelector('.following-card button, .following-card')?.click())
await page.waitForSelector('[data-testid=site-silent]', { timeout: 15000 }).catch(() => {})
const missing = ((await page.textContent('.site-work-head').catch(() => '')) ?? '').replace(/\s+/g, ' ')
ok(/fake-site\.com is not one of your sites\./.test(missing) && /Add fake-site\.com/.test(missing) && !/does not answer|any more/.test(missing), `and so does its page: ${missing}`)
await shot(page, 'removed-site')
await page.click('#source-again')
await page.waitForSelector('#add-site-dialog[open]')
const offered = (await page.textContent('#add-site-dialog')).replace(/\s+/g, ' ')
ok(/The sites of your series/.test(offered) && /fake-site\.com/.test(offered), `with a way to have it again: ${offered}`)
await shot(page, 'add-site-again')
await page.click('[data-testid=listed-take]')
await page.waitForFunction(() => !document.querySelector('#add-site-dialog')?.open, null, { timeout: 30_000 }).catch(() => {})
await goHome(page)
await page.waitForFunction(() => /My Site/.test(document.querySelector('.following-source')?.textContent ?? ''), null, { timeout: 10_000 }).catch(() => {})
ok(/My Site/.test(await page.textContent('.following-source')), `added again it has its name, and its works belong to it as before: ${await page.textContent('.following-source')}`)

/* ---------- 3. the last one is removed ---------- */
await openSites(page)
await remove(); await sitesShown(page, ''); await page.waitForTimeout(300)
await remove()
await page.waitForSelector('[data-testid=first-site]')
await page.waitForSelector('[data-testid=removed-sites]')
ok(await buttons() === 'Add,Open a site list…,Sites you removed…', `without any the page is as in the beginning, and leads to the ones that were there: ${await buttons()}`)
await page.click('[data-testid=removed-sites]')
await page.waitForSelector('#add-site-dialog[open] .site-hidden button')
await page.waitForTimeout(300)
const gone = await page.locator('.site-hidden button').allTextContents()
ok(gone.join() === 'Second,My Site', `all of them, the last one first: ${gone}`)
await shot(page, 'add-site-missing')
await page.click('.site-hidden button:has-text("My Site")')
await sitesShown(page, 'My Site')
await goHome(page)
ok(/My Site/.test(await page.textContent('.following-source')), `and the works from there belong to it again: ${await page.textContent('.following-source')}`)
await app.close()
server.close()
