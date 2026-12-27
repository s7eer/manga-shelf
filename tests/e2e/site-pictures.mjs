// Pictures from a site that is slow, silent, broken or far too generous: what the reader sees, and what the site is asked
// for. A made-up site on this computer answers as fake-site.com and notes every request.
import { createServer } from 'node:http'
import { mkdirSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { drawPng } from './fixtures.mjs'
import { chooseSite, launchApp, openSettings, openSiteWork, ROOT, shot, SLOW } from './harness.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const nap = (ms) => new Promise((done) => setTimeout(done, ms))
const USER_DATA = resolve(ROOT, '.tmp/site-pictures-userdata')
const DOWNLOADS = resolve(ROOT, '.tmp/site-pictures-downloads')
for (const folder of [USER_DATA, DOWNLOADS]) { rmSync(folder, { recursive: true, force: true }); mkdirSync(folder, { recursive: true }) }

/* ---------- the site ---------- */
/** Grey noise cannot be packed, so a page is as heavy as a real one: about 700 KB. */
const scan = drawPng(700, 1000, () => { const light = 130 + Math.floor(Math.random() * 110); return [light, light, light] })
const cover = drawPng(480, 720, (x, y) => [40 + y / 6, 60, 120])
/** A page of a strip, as tall as ten windows. */
const tall = drawPng(700, 9000, (x, y) => [200, 90 + y / 90, 160])
const huge = drawPng(3000, 4400, (x, y) => [180, 60 + x / 40, 40])
const PAGES = 12
const works = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golf', 'Hotel'].map((name) => ({ slug: `silver-${name.toLowerCase()}`, title: `Silver ${name}` }))
/** Three works have an enormous original: Bravo beside a copy that fits, Charlie alone, and Delta as WebP, which only the window can open. */
const coverOf = ({ slug }) => slug === 'silver-bravo' ? `src="/covers/blank.gif" data-srcset="https://fake-site.com/covers/${slug}-480.png 480w, https://fake-site.com/covers/${slug}-6400.png 6400w"`
  : slug === 'silver-charlie' ? `src="/covers/${slug}-huge.png"` : slug === 'silver-delta' ? `src="/covers/${slug}-huge.webp"` : `src="/covers/${slug}.png"`
/** Made by the app's own window, once it is there. */
let hugeWebp = Buffer.alloc(0)
/** The site cannot be reached at all. */
let unreachable = false

let asked = []
/** What goes wrong with a picture: 'silent', 'words' (a web page instead), 'gone', 'half' (the line breaks), 'late' (after 2.5 s). Once, unless it stays. */
const trouble = new Map()
/** Bytes sent every 25 ms; 0 = all at once. */
let pace = 0
const pictures = (part) => asked.filter(({ path }) => path.includes(part))
const server = createServer((request, response) => {
  const { pathname: path } = new URL(request.url, 'https://fake-site.com')
  if (unreachable) return request.socket.destroy()
  const html = (body) => { response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); response.end(`<html><head><meta property="og:site_name" content="Fake Site"></head><body>${body}</body></html>`) }
  const [, kind, slug, chapter] = path.split('/')
  if (kind === 'covers' || kind === 'scans') {
    const note = { path, at: Date.now(), end: null, dropped: false, range: request.headers.range ?? null }
    asked.push(note)
    response.on('close', () => { note.dropped = note.end === null; note.end ??= Date.now() })
    const wrong = trouble.get(path)
    if (wrong && !wrong.stays) trouble.delete(path)
    if (wrong?.what === 'silent') return
    if (wrong?.what === 'words') return html('Too many requests')
    if (wrong?.what === 'gone') { response.writeHead(404); return response.end() }
    const whole = kind === 'scans' ? (slug === 'silver-foxtrot' ? tall : scan) : /webp/.test(path) ? hugeWebp : /huge|6400/.test(path) ? huge : cover
    const from = Number(/bytes=(\d+)-/.exec(note.range ?? '')?.[1] ?? 0)
    const bytes = whole.subarray(from)
    response.writeHead(from ? 206 : 200, { 'content-type': /webp/.test(path) ? 'image/webp' : 'image/png', 'content-length': bytes.length, etag: '"same"', ...(from ? { 'content-range': `bytes ${from}-${whole.length - 1}/${whole.length}` } : {}) })
    const until = wrong?.what === 'half' ? bytes.length / 2 : bytes.length
    let at = 0
    const step = () => {
      if (response.destroyed) return
      const end = Math.min(until, at + (pace && kind === 'scans' ? pace : bytes.length))
      response.write(bytes.subarray(at, end))
      at = end
      if (at < until) return setTimeout(step, 25)
      if (until < bytes.length) return setTimeout(() => response.destroy(), 50)
      note.end = Date.now()
      response.end()
    }
    return wrong?.what === 'late' ? setTimeout(step, 2500) : step()
  }
  if (path === '/') return html(works.map((work) => `<div><a href="/comic/${work.slug}/"><img ${coverOf(work)} alt="${work.title}"></a><h3><a href="/comic/${work.slug}/">${work.title}</a></h3></div>`).join(''))
  const work = works.find((entry) => entry.slug === slug)
  if (!work) { response.writeHead(404); return response.end() }
  if (chapter) return html(`<h1>${work.title}</h1><div>${Array.from({ length: PAGES }, (_, index) => `<p><img src="/scans/${slug}/${chapter}/${index + 1}.png"></p>`).join('')}</div>`)
  return html(`<div><img src="/covers/${slug}.png" alt="${work.title}"><h1>${work.title}</h1></div><ul>${[8, 7, 6, 5, 4, 3, 2, 1].map((number) => `<li><a href="/comic/${slug}/chapter-${number}/">Chapter ${number}</a></li>`).join('')}</ul>`)
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const definition = { id: 'custom:fake-site.com', name: 'Fake Site', baseUrl: 'https://fake-site.com', language: 'en', recipe: { render: [], works: 'comic/*', list: '/?page={n}', search: null } }
writeFileSync(resolve(USER_DATA, 'sites.json'), JSON.stringify({ version: 1, sites: [definition] }))
const env = {
  MANGA_SHELF_FAKE_SITE: `http://127.0.0.1:${server.address().port}`, MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0',
  MANGA_SHELF_SOURCES_BACKOFF_MS: '200', MANGA_SHELF_PICK_WEB_DOWNLOAD: DOWNLOADS, MANGA_SHELF_MACHINE: '16 32 card',
  MANGA_SHELF_FAKE_CLAUDE: resolve(ROOT, 'tests/fixtures/fake-claude.mjs'), ANTHROPIC_API_KEY: 'must-not-be-used'
}

/* ---------- the app ---------- */
let { app, page } = await launchApp({ userData: USER_DATA, env })
const errors = []
page.on('pageerror', (error) => errors.push(error.message))
const openSite = async () => {
  await page.click('[data-testid=topbar-browse]')
  await chooseSite(page, 'Fake Site')
  await page.waitForSelector('[data-testid=lean-work]')
}
const openChapter = async (number) => { await page.locator('.source-chapter-open', { hasText: `Chapter ${number}` }).first().click() }
const leave = async () => { await page.keyboard.press('Escape'); await page.waitForSelector('.source-chapter-open') }
const spread = () => page.evaluate(() => document.querySelector('#spread')?.dataset.pages ?? '')
/** Milliseconds until these pages are on screen, whole; null when they do not come. */
const whole = async (pages, timeout = 12000) => {
  const from = Date.now()
  return page.waitForFunction((wanted) => {
    const images = [...document.querySelectorAll('#spread .source-reader-image')]
    return document.querySelector('#spread')?.dataset.pages === wanted && images.length === wanted.split(',').length && images.every((image) => image.complete && image.naturalWidth === 700)
  }, pages, { timeout }).then(() => Date.now() - from, () => null)
}
/** How bright a part of a page is on screen, 0 to 255: a scan is above 130, a page still on its way below 40. */
const light = async (number, part) => {
  const box = await page.locator(`#spread .page-button:has([data-page="${number}"])`).boundingBox()
  if (!box) return null
  const clip = { x: box.x + box.width * 0.3, y: box.y + box.height * part, width: box.width * 0.4, height: 6 }
  const png = await page.screenshot({ clip })
  return app.evaluate(({ nativeImage }, data) => {
    const pixels = nativeImage.createFromBuffer(Buffer.from(data, 'base64')).toBitmap()
    let sum = 0
    for (let at = 0; at < pixels.length; at += 4) sum += pixels[at]
    return Math.round(sum / (pixels.length / 4))
  }, png.toString('base64'))
}

/* ---------- covers ---------- */
hugeWebp = Buffer.from(await page.evaluate(async () => {
  const canvas = new OffscreenCanvas(3000, 4400)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#2b5d74'
  ctx.fillRect(0, 0, 3000, 4400)
  const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/webp', quality: 0.8 })).arrayBuffer())
  return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''))
}), 'base64')
trouble.set('/covers/silver-echo.png', { what: 'gone', stays: true })
await openSite()
/** Every work on the screen has its picture, or it is known that there is none. */
const covers = () => page.waitForFunction(() => { const strips = [...document.querySelectorAll('[data-testid=lean-work]')]; return strips.length > 5 && strips.every((one) => one.querySelector('.lean-blank') || one.querySelector('.lean-art img')?.naturalWidth > 0) }, null, { timeout: 15000 })
const widthOf = (name) => page.locator(`.lean:has-text("Silver ${name}") .lean-art img`).evaluateAll((images) => images[0]?.naturalWidth ?? 0)
await covers()
/** For whoever sees only these lines: each cover as it stands, and what was fetched for it. */
if (!await widthOf('Bravo') || !await widthOf('Charlie') || !await widthOf('Delta')) console.log(`      ${(await page.locator('[data-testid=lean-work]').evaluateAll((all) => all.map((one) => `${one.innerText.replace(/\s+/g, ' ').slice(0, 24)}: ${one.querySelector('.lean-blank') ? 'blank' : ''}${[...one.querySelectorAll('img')].map((image) => `${image.src.slice(-40)} ${image.naturalWidth}`)}`))).join('\n      ')}\n      fetched: ${asked.map(({ path }) => path).join(' ').slice(0, 1500)}`)
ok(pictures('bravo-480').length === 1 && !pictures('6400').length, 'of several sizes of a cover the fitting one is fetched, not the original')
ok(pictures('charlie-huge').length === 1 && await widthOf('Charlie') <= 720, `a cover that only comes enormous is shown as a small copy (${await widthOf('Charlie')} wide, the original has 3000)`)
const delta = [await widthOf('Delta'), pictures('delta-huge').length]
ok(delta[0] === 240 && delta[1] === 1, `one of a kind that only the window can open is shown small from the first time on, and is fetched once (${delta.join(', ')})`)
ok(await widthOf('Echo') === 0, 'a cover that is not there leaves its place to the title')
trouble.clear()
await page.evaluate(() => window.dispatchEvent(new Event('online')))
ok(await page.waitForFunction(() => [...document.querySelectorAll('.lean')].find((card) => /Echo/.test(card.textContent))?.querySelector('img')?.naturalWidth > 0, null, { timeout: 5000 }).then(() => true, () => false), 'and comes by itself when the network returns')
await shot(page, 'site-pictures-covers')
await openSiteWork(page, 'Silver Alpha')
await page.waitForSelector('.source-chapter-open')

/* ---------- a slow line ---------- */
asked = []
pace = 9000 // 360 KB a second: a page takes two seconds
await openChapter(1)
let top = 0, foot = 255
for (let turn = 0; turn < 60 && !(top > 100 && foot < 60); turn++) { await nap(60); top = await light(1, 0.04).catch(() => 0) ?? 0; foot = await light(1, 0.93).catch(() => 255) ?? 255 }
ok(top > 100 && foot < 60, `the top of a page shows while its foot is still on its way (brightness ${top} and ${foot})`)
await shot(page, 'site-pictures-arriving')
const shape = await page.evaluate(() => { const box = document.querySelector('#spread .page-button').getBoundingClientRect(); return box.width / box.height })
ok(Math.abs(shape - 0.7) < 0.01, `its box has the page's shape already (${shape.toFixed(2)})`)
ok(await whole('1,2') !== null, 'both pages come in')
const [first, second, third] = ['1.png', '2.png', '3.png'].map((name) => asked.find(({ path }) => path.endsWith(`/chapter-1/${name}`)))
await nap(400)
ok(first && second && Math.abs(first.at - second.at) < 300 && (!third || third.at >= Math.min(first.end, second.end) - 100 || third.at - first.at > 1900), 'the two pages on screen have the line for themselves at first')

/* ---------- jumping, and leaving ---------- */
await nap(1500)
const before = asked.length
await page.evaluate(() => { const input = document.querySelector('.page-scrubber-input'); input.value = '11'; input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })) })
const jumped = await whole('11,12')
const left = asked.slice(0, before).filter(({ dropped }) => dropped).length
ok(jumped !== null && jumped < 4500 * SLOW, `a page that is jumped to comes first (${jumped} ms on a line of 360 KB a second)`)
ok(left > 0, `the pages in between are let go of (${left} stopped on their way)`)
await leave()
await openChapter(6)
await nap(500)
await leave()
await nap(400)
const after = asked.length
await nap(1500)
ok(asked.length === after && pictures('chapter-6/').every(({ end }) => end !== null), 'a chapter that was left is not fetched any further')
pace = 0

/* ---------- going somewhere else while a turn waits ---------- */
const slideTo = (number) => page.evaluate((to) => { const input = document.querySelector('.page-scrubber-input'); input.value = String(to); input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })) }, number)
await page.keyboard.press('Escape')
for (const chapter of [1, 2]) for (const number of [3, 4]) trouble.set(`/scans/silver-golf/chapter-${chapter}/${number}.png`, { what: 'late', stays: true })
await openSiteWork(page, 'Silver Golf')
await openChapter(1)
await whole('1,2')
await page.keyboard.press('ArrowLeft')
await nap(400)
await slideTo(11)
ok(await whole('11,12') !== null, 'the slider goes to page 11 while a turn waits for its pages')
const onwards = Date.now()
await page.keyboard.press('ArrowRight')
ok(await whole('9,10', 1500 * SLOW) !== null, `and the next turn goes from there at once (${Date.now() - onwards} ms)`)
await nap(4500)
ok(await spread() === '9,10', `the turn that waited does not take the reader back (${await spread()})`)
await leave()
await openChapter(2)
await whole('1,2')
await page.keyboard.press('ArrowLeft')
await nap(400)
await page.keyboard.press('n')
await page.waitForFunction(() => document.querySelector('#source-reader-title')?.textContent === 'Chapter 3')
await whole('1,2')
await nap(4500)
ok(await spread() === '1,2', `nor does it turn pages in the chapter that was opened meanwhile (${await spread()})`)
const place = Object.values(JSON.parse(readFileSync(resolve(USER_DATA, 'library.json'), 'utf8')).progress).sort((a, b) => b.updatedAt - a.updatedAt)[0]
ok(place?.chapterKey === '2' && place.page === 2, `and the place that is kept is the one N left: neither the page of that turn nor the chapter that is only looked into (chapter ${place?.chapterKey}, page ${place?.page})`)
trouble.clear()
await leave()
await page.keyboard.press('Escape')
await openSiteWork(page, 'Silver Alpha')
await page.waitForSelector('.source-chapter-open')
asked = []

/* ---------- trouble ---------- */
trouble.set('/scans/silver-alpha/chapter-8/3.png', { what: 'silent' })
await openChapter(8)
await whole('1,2')
await page.keyboard.press('ArrowLeft')
const silent = await whole('3,4')
ok(silent > 1000 && silent < 5000 * SLOW && pictures('chapter-8/3.png').length === 2, `a picture the site never answers for is asked for again by itself (${silent} ms)`)
/** The rest of the chapter comes in while the person looks at the page. */
const cameIn = () => new Set(pictures('chapter-8/').filter(({ end, dropped }) => end && !dropped).map(({ path }) => path)).size
for (let turn = 0; turn < 60 && cameIn() < PAGES; turn++) await nap(100)
ok(cameIn() === PAGES, `and the pages after it come in meanwhile (${cameIn()} of ${PAGES})`)
// The site has sent the last one. It is still on its way to the app, which lets go of what has not come when the chapter is left.
await nap(400)
await leave()

trouble.set('/scans/silver-alpha/chapter-3/1.png', { what: 'half' })
await openChapter(3)
ok(await whole('1,2') !== null && pictures('chapter-3/1.png').length === 2 && /^bytes=\d{5,}-$/.test(pictures('chapter-3/1.png')[1].range ?? ''), `a picture that stops half way goes on from there (${pictures('chapter-3/1.png')[1]?.range})`)
await leave()

trouble.set('/scans/silver-alpha/chapter-4/1.png', { what: 'words', stays: true })
await openChapter(4)
await page.waitForSelector('[data-testid=page-failed]')
ok(/This page did not load/.test(await page.textContent('[data-testid=page-failed]')), 'a web page in place of a picture is not taken for one: the page says that it did not load')
ok(/Page 1 did not load/.test(await page.textContent('[data-testid=reader-render-error]')), 'and so does the notice, for the keyboard and screen readers')
await shot(page, 'site-pictures-failed')
const others = pictures('chapter-4/2.png').length
trouble.clear()
await page.click('#reader-retry-render')
ok(await whole('1,2') !== null && !(await page.locator('[data-testid=page-failed]').count()), '"Try again" brings the page')
ok(pictures('chapter-4/2.png').length === others, 'and leaves the page beside it alone')
await leave()

trouble.set('/scans/silver-alpha/chapter-5/1.png', { what: 'gone', stays: true })
trouble.set('/scans/silver-alpha/chapter-5/2.png', { what: 'gone', stays: true })
await openChapter(5)
await page.waitForFunction(() => document.querySelectorAll('[data-testid=page-failed]').length === 2)
trouble.clear()
await page.evaluate(() => window.dispatchEvent(new Event('online')))
ok(await whole('1,2') !== null, 'pages that failed are tried again by themselves when the network returns')
await leave()

trouble.set('/scans/silver-alpha/chapter-7/1.png', { what: 'gone', stays: true })
await openChapter(7)
await page.waitForSelector('[data-testid=page-failed]')
await page.locator('#spread .page-button[data-page="1"]').click({ button: 'right' })
await page.click('[data-testid=page-copy]')
const notice = await page.waitForSelector('.notice', { timeout: 5000 }).then((element) => element.textContent(), () => null)
ok(notice === 'This page could not be loaded.', `copying a page that is not there says so in plain words: ${notice}`)
await page.click('#translate')
const note = await page.waitForSelector('.translate-note:has-text("Try again")', { timeout: 8000 }).then((element) => element.textContent(), () => null)
ok(/^Page 1 could not be read, so it has no translation\./.test(note ?? ''), `and so does translating it: ${note}`)
await page.click('.translate-note button:has-text("Close")')
trouble.clear()
await page.click('[data-testid=page-failed] .reader-control')
ok(await whole('1,2') !== null && await spread() === '1,2', 'the words on the page itself can be pressed too, without turning it')
await leave()

/* ---------- a strip ---------- */
await page.keyboard.press('Escape')
trouble.set('/scans/silver-foxtrot/chapter-1/1.png', { what: 'gone', stays: true })
await openSiteWork(page, 'Silver Foxtrot')
await openChapter(1)
await page.waitForSelector('.strip-chapter [data-testid=page-failed]')
await nap(400)
/** Of the words on pages that did not load: how many can be read in the window. */
const readable = () => page.locator('.strip-chapter .page-failed').evaluateAll((all) => all.filter((words) => { const { top, bottom } = words.getBoundingClientRect(); return top > 0 && bottom < innerHeight }).length)
ok(await readable() === 1, 'on a page as tall as ten windows the words stand in the window')
await page.mouse.move(600, 400)
for (let turn = 0; turn < 6; turn++) { await page.mouse.wheel(0, 500); await nap(60) }
await nap(300)
ok(await readable() === 1, 'and stay there while the strip moves')
await shot(page, 'site-pictures-strip')
trouble.clear()
await page.locator('.strip-chapter .page-failed .reader-control').first().click()
ok(await page.waitForFunction(() => document.querySelector('.strip-chapter .source-reader-image')?.naturalHeight === 9000, null, { timeout: 6000 }).then(() => true, () => false), 'pressing them brings the page')
await leave()
await page.keyboard.press('Escape')
await openSiteWork(page, 'Silver Alpha')
await page.waitForSelector('.source-chapter-open')

/* ---------- the second visit ---------- */
await nap(500)
asked = []
await openChapter(8)
const again = await whole('1,2')
await page.keyboard.press('ArrowLeft')
await whole('3,4')
ok(again !== null && !pictures('chapter-8/').length, `a chapter that was read opens without asking for its pictures (${[`${again} ms`, ...pictures('chapter-8/').map(({ path }) => path)].join(', ')})`)
await leave()
await page.locator('.source-chapter', { hasText: 'Chapter 8' }).locator('[data-testid=source-download]').click()
await page.waitForFunction(() => [...document.querySelectorAll('[data-testid=source-download]')].some((button) => /Saved|Try again/.test(button.textContent)), null, { timeout: 20000 })
const saved = readdirSync(DOWNLOADS, { recursive: true, encoding: 'utf8' }).filter((name) => /\d+\.png$/.test(name))
ok(saved.length === PAGES && !pictures('chapter-8/').length, `and downloading it takes them from the disk (${saved.length} pages saved, ${pictures('chapter-8/').length} asked for)`)
await app.close()

asked = []
;({ app, page } = await launchApp({ userData: USER_DATA, env }))
page.on('pageerror', (error) => errors.push(error.message))
await openSite()
await covers()
ok(await widthOf('Delta') === 240 && !pictures('delta-huge').length, `the enormous WebP is shown from the copy made last time (${await widthOf('Delta')} wide)`)
await openSiteWork(page, 'Silver Alpha')
await openChapter(4)
const later = await whole('1,2')
ok(later !== null && !pictures('/covers/').length && !pictures('chapter-4/1.png').length && !pictures('chapter-4/2.png').length, `after a restart covers and pages come from the disk as well (${later} ms)`)
await page.waitForTimeout(700) // The place in the chapter is saved a moment later.
await app.close()

/* ---------- no connection ---------- */
unreachable = true
;({ app, page } = await launchApp({ userData: USER_DATA, env }))
page.on('pageerror', (error) => errors.push(error.message))
await page.click('[data-testid=topbar-browse]')
await page.locator('[data-testid=since-row] .lean:has-text("Silver Alpha") .lean-no').click()
const alone = await whole('1,2')
ok(alone !== null, `a chapter that was opened before can be read while its site cannot be reached (${alone} ms)`)
await page.waitForTimeout(700)
await app.close()
const weeksAgo = Date.now() / 1000 - 21 * 86_400
for (const name of readdirSync(resolve(USER_DATA, 'web-chapters'))) utimesSync(resolve(USER_DATA, 'web-chapters', name), weeksAgo, weeksAgo)
;({ app, page } = await launchApp({ userData: USER_DATA, env }))
page.on('pageerror', (error) => errors.push(error.message))
await page.click('[data-testid=topbar-browse]')
await page.locator('[data-testid=since-row] .lean:has-text("Silver Alpha") .lean-no').click()
const weeksLater = await whole('1,2')
ok(weeksLater !== null, `also three weeks later (${weeksLater} ms)`)
unreachable = false
await page.keyboard.press('Escape')

/* ---------- settings ---------- */
await openSettings(page, 'reading')
await page.waitForFunction(() => /picture/.test(document.querySelector('[data-testid=site-pictures-size]')?.textContent ?? ''))
ok(/MB of 1\.0 GB · \d+ pictures/.test(await page.textContent('[data-testid=site-pictures-size]')), `Settings says how much is kept: ${await page.textContent('[data-testid=site-pictures-size]')}`)
await page.click('[data-testid=clear-site-pictures]')
await page.waitForFunction(() => /^Empty/.test(document.querySelector('[data-testid=site-pictures-size]').textContent))
ok(await page.isDisabled('[data-testid=clear-site-pictures]'), 'and clears it')
ok(await page.textContent('[data-testid=light-now]') === 'Off for this PC', `light mode says what it decided: ${await page.textContent('[data-testid=light-now]')}`)
await shot(page, 'site-pictures-settings')
const isLight = () => page.evaluate(() => document.documentElement.hasAttribute('data-light'))
ok(!(await isLight()), 'and is off here')
await app.close()

/* ---------- a PC with little to spare ---------- */
;({ app, page } = await launchApp({ userData: USER_DATA, env: { ...env, MANGA_SHELF_MACHINE: '4 8 none' } }))
page.on('pageerror', (error) => errors.push(error.message))
await page.emulateMedia({ reducedMotion: 'no-preference' })
ok(await isLight(), 'light mode turns itself on for four processors, 8 GB and no graphics card')
await openSite()
await page.click('[data-testid=sites-plate]')
ok(await page.evaluate(() => getComputedStyle(document.querySelector('.site-sheet')).boxShadow) === 'none', 'without shadows')
await page.keyboard.press('Escape')
ok(await page.evaluate(() => {
  const book = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'book' }))
  book.style.setProperty('--turn', '6')
  const { animationDelay } = getComputedStyle(book)
  book.remove()
  return animationDelay
}) === '0s', 'the volumes of a shelf do not come in one after another')
await openSiteWork(page, 'Silver Alpha')
await openChapter(2)
await whole('1,2')
await page.evaluate(() => { window.__leaves = 0; new MutationObserver(() => { window.__leaves += document.querySelectorAll('.flip-leaf').length }).observe(document.body, { childList: true, subtree: true }) })
await page.keyboard.press('ArrowLeft')
await whole('3,4')
ok(await page.evaluate(() => window.__leaves) === 0, 'and pages turn without a leaf')
await leave()
await openSettings(page, 'reading')
/** The PC is looked at first. */
const decided = () => page.waitForFunction(() => !/Looking at this PC/.test(document.querySelector('[data-testid=light-now]')?.textContent ?? 'Looking at this PC'), null, { timeout: 5000 })
await decided()
ok(await page.textContent('[data-testid=light-now]') === 'On for this PC', `it says that it is on: ${await page.textContent('[data-testid=light-now]')}`)
await shot(page, 'site-pictures-light-settings')
await page.click('[data-testid=light-off]')
const off = await page.waitForSelector('[data-testid=light-off][aria-pressed=true]', { timeout: 3000 }).then(() => true, () => false)
ok(off && !(await isLight()), 'it can be turned off')
await app.close()
;({ app, page } = await launchApp({ userData: USER_DATA, env: { ...env, MANGA_SHELF_MACHINE: '4 8 none' } }))
ok(!(await isLight()), 'and stays off after a restart')

/* ---------- what the person chose before ---------- */
// A stand-in for the tool behind Enhance, so that Enhance can be chosen without "npm run fetch-tools".
const MODELS = resolve(ROOT, '.tmp/site-pictures-models')
mkdirSync(MODELS, { recursive: true })
for (const end of ['param', 'bin']) writeFileSync(resolve(MODELS, `realesr-animevideov3-x2.${end}`), '')
const tool = { MANGA_SHELF_FAKE_UPSCALER: resolve(ROOT, 'tests/fixtures/fake-upscaler.mjs'), MANGA_SHELF_FAKE_UPSCALER_MODELS: MODELS }
/** Settings as somebody left them, and the app on a PC where light mode turns itself on. */
const choose = async (change) => {
  await app.close()
  const settings = { ...JSON.parse(readFileSync(resolve(USER_DATA, 'settings.json'), 'utf8')), lightMode: undefined, ...change }
  for (const copy of ['', '.bak', '.bak2', '.bak3']) writeFileSync(resolve(USER_DATA, `settings.json${copy}`), JSON.stringify(settings))
  ;({ app, page } = await launchApp({ userData: USER_DATA, env: { ...env, ...tool, MANGA_SHELF_MACHINE: '8 8 card' } }))
  page.on('pageerror', (error) => errors.push(error.message))
  await page.emulateMedia({ reducedMotion: 'no-preference' })
}
const enhanceIsOn = async () => {
  await openSite()
  await openSiteWork(page, 'Silver Alpha')
  await openChapter(2)
  await whole('1,2')
  await nap(500)
  return page.getAttribute('#web-enhance-toggle', 'aria-pressed')
}
await choose({ enhanceWhileReading: true })
ok(await isLight() && await enhanceIsOn() === 'true', 'light mode that turned itself on leaves Enhance as the person left it')
await choose({ enhanceWhileReading: true, lightMode: 'on' })
ok(await isLight() && await enhanceIsOn() === 'false', 'turned on by hand it waits for the button')
await choose({ enhanceWhileReading: false, gpuAcceleration: true })
ok(!(await isLight()), 'and it does not turn itself on for somebody who wants smooth animations')
await openSettings(page, 'reading')
await decided()
ok(await page.textContent('[data-testid=light-now]') === 'Off for this PC', `it says that it is off: ${await page.textContent('[data-testid=light-now]')}`)
await page.getByRole('switch', { name: /Smooth animations/ }).click()
ok(await page.waitForFunction(() => document.querySelector('[data-testid=light-now]')?.textContent === 'On for this PC', null, { timeout: 3000 }).then(() => true, () => false) && await isLight(), 'and turns itself on when they are turned off again')
await app.close()
server.close()
ok(errors.length === 0, `no errors on the page${errors.length ? `: ${errors.join(' | ')}` : ''}`)
