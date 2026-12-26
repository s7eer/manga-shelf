// A site that moves is found again through the list of sites, without a new version of the app: in the middle of a chapter, on the
// page of a work, and while the app was closed. What is followed, read and saved there goes along. Without an address for the list
// the list knows how to read, and the place of the list.
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { drawPng } from './fixtures.mjs'
import { allChapters, chooseSite, goHome, launchApp, openSheet, openSiteWork, ROOT, shot, siteWork } from './harness.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const nap = (ms) => new Promise((done) => setTimeout(done, ms))
const USER_DATA = resolve(ROOT, '.tmp/site-list-userdata')
const DOWNLOADS = resolve(ROOT, '.tmp/site-list-downloads')
rmSync(DOWNLOADS, { recursive: true, force: true })
mkdirSync(DOWNLOADS, { recursive: true })
const LIST_FILE = join(USER_DATA, 'site-list.json')

/* ---------- two sites, and where they are ---------- */
const scan = drawPng(700, 1000, (x, y) => [225, 222 - y / 20, 210])
const cover = drawPng(300, 450, (x, y) => [40 + y / 5, 70, 110])
const named = (words) => words.map((title) => ({ title, slug: title.toLowerCase().replace(/ /g, '-') }))
const KNIGHTS = named(['Silver Knight', 'Silver Road', 'Silver Lamp', 'Silver Gate', 'Silver Boat', 'Silver Well', 'Silver Bird'])
const TOWERS = named(['Copper Tower', 'Copper Moon', 'Copper Fox', 'Copper Hill', 'Copper Door', 'Copper Wind', 'Copper Rain'])
const LAVA = ['https://novel-fake-site.com', 'https://lava-fake-site.com']
/** A site of novels. In this version it has manga, so only the list says how it is read. */
const TALES = ['https://tales-fake-site.com', 'https://moved-fake-site.com']
const HARBOURS = named(['Quiet Harbour', 'Quiet Valley', 'Quiet Forest', 'Quiet Meadow', 'Quiet Island', 'Quiet Garden'])
/** Where each of them answers now. Nobody is at their other addresses. */
const now = { asq: ASQ[0], lava: LAVA[0], tales: TALES[0] }
let list = {}
const asked = []

const asq = (url, at, method) => {
  const [, kind, slug, chapter] = url.pathname.split('/')
  const work = KNIGHTS.find((entry) => entry.slug === slug)
  if (url.searchParams.get('post_type') === 'wp-manga' || url.pathname === '/manga/') return KNIGHTS.map((entry) => `<img src="${at}/covers/${entry.slug}.png"><div class="post-title"><h3><a href="${at}/manga/${entry.slug}/">${entry.title}</a></h3></div>`).join('')
  if (kind !== 'manga' || !work) return null
  if (chapter === 'ajax') return method === 'POST' && url.searchParams.get('t') === '1' ? Array.from({ length: 12 }, (_, index) => 12 - index).map((number) => `<li class="wp-manga-chapter"><a href="${at}/manga/${slug}/${number}/">${number} - Watch ${number}</a></li>`).join('') : 'x'
  if (chapter) return Array.from({ length: 8 }, (_, index) => `<img class="wp-manga-chapter-img" src="${at}/scans/${slug}/${chapter}/${index + 1}.png">`).join('')
  return `<h1>${work.title}</h1><meta property="og:image" content="${at}/covers/${slug}.png">`
}
const lava = (url, at) => {
  const page = (body) => `<html><head><title>Lava</title></head><body>${body}</body></html>`
  const [, kind, slug, chapter] = url.pathname.split('/')
  if (url.pathname === '/' || url.pathname === '/manga/') return page(`<h2>آخر التحديثات</h2>${TOWERS.map((entry) => `<div><a href="${at}/manga/${entry.slug}/"><img src="${at}/covers/${entry.slug}.png" alt="${entry.title}"></a><h3><a href="${at}/manga/${entry.slug}/">${entry.title}</a></h3></div>`).join('')}`)
  const work = TOWERS.find((entry) => entry.slug === slug)
  if (kind !== 'manga' || !work) return null
  if (chapter) return page(`<h1>${work.title}</h1><div>${Array.from({ length: 8 }, (_, index) => `<p><img src="${at}/scans/${slug}/${chapter}/${index + 1}.png"></p>`).join('')}</div>`)
  return page(`<div><img src="${at}/covers/${slug}.png" alt="${work.title}"><h1>${work.title}</h1></div><ul>${Array.from({ length: 9 }, (_, index) => 9 - index).map((number) => `<li><a href="${at}/manga/${slug}/chapter-${number}/">Chapter ${number}</a></li>`).join('')}</ul>`)
}
const tales = (url, at) => {
  const page = (body) => `<html lang="en"><head><title>Tales</title></head><body>${body}</body></html>`
  const [, , slug, chapter] = url.pathname.split('/')
  if (url.pathname === '/novels') return page(HARBOURS.map((entry) => `<div><a href="${at}/novel/${entry.slug}"><img src="${at}/novels-art/${entry.slug}.png" alt="${entry.title}"></a><h3><a href="${at}/novel/${entry.slug}">${entry.title}</a></h3></div>`).join(''))
  const work = HARBOURS.find((entry) => entry.slug === slug)
  if (!work) return null
  const number = Number(chapter?.replace('chapter-', ''))
  if (chapter) return page(`<h1>Chapter ${number}</h1><div class="text">${Array.from({ length: 30 }, (_, index) => `<p>Line ${index + 1} of chapter ${number}. The boats came in with the evening, one after the other, and nobody on the pier said a word about the weather.</p>`).join('')}</div>`)
  return page(`<div><img src="${at}/novels-art/${slug}.png" alt="${work.title}"><h1>${work.title}</h1></div><ul>${Array.from({ length: 9 }, (_, index) => 9 - index).map((number) => `<li><a href="${at}/novel/${slug}/chapter-${number}">Chapter ${number}</a></li>`).join('')}</ul>`)
}
const server = createServer((request, response) => {
  const [, name, path] = /^(?:\/@([^/]+))?(\/.*)$/.exec(request.url)
  const send = (type, body, status = 200) => { response.writeHead(status, { 'content-type': type }); response.end(body) }
  if (path === '/sites.json') { asked.push('the list'); return send('application/json', JSON.stringify(list)) }
  const site = /^\/novels?\b/.test(path) ? 'tales' : name ? (ASQ.includes(`https://${name}`) ? 'asq' : 'lava') : /silver|post_type=wp-manga/.test(path) ? 'asq' : 'lava'
  const at = name ? `https://${name}` : { asq: ASQ[2], lava: LAVA[1], tales: TALES[0] }[site]
  asked.push(`${at}${path}`)
  if (now[site] !== at) return request.socket.destroy()
  if (/^\/(covers|scans|novels-art)\//.test(path)) return send('image/png', path.startsWith('/scans/') ? scan : cover)
  const url = new URL(path, at)
  const answer = site === 'asq' ? asq(url, at, request.method) : site === 'tales' ? tales(url, at) : lava(url, at)
  return answer === null ? send('text/html', 'gone', 404) : send('text/html; charset=utf-8', answer)
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const listed = (sites, gone = []) => ({ version: 1, made: '2026-12-26', sites, gone })
const env = {
  MANGA_SHELF_FAKE_SITE: `http://127.0.0.1:${server.address().port}`, MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0',
  // Only what somebody opened is here, so that a chapter that is not here can be opened.
  MANGA_SHELF_AHEAD_FIRST_MS: '600000',
  MANGA_SHELF_PICK_WEB_DOWNLOAD: DOWNLOADS
}

/* ---------- the app ---------- */
const errors = [], notices = []
let app, page
const start = async (options = {}) => {
  asked.length = 0
  ;({ app, page } = await launchApp({ userData: USER_DATA, env: { ...env, MANGA_SHELF_SITE_LIST: 'https://list-fake-site.com/sites.json' }, ...options }))
  page.on('pageerror', (error) => errors.push(error.message))
  await page.waitForSelector('#library')
}
/** What was said while the app was open. */
const stop = async () => { notices.push(...await page.locator('[data-testid=notice]').allTextContents()); await app.close() }
const until = async (check, ms = 15000) => { for (const end = Date.now() + ms; Date.now() < end; await nap(60)) { try { if (await check()) return true } catch { /* not yet */ } } return false }
const words = async (selector) => ((await page.locator(selector).first().textContent({ timeout: 5000 }).catch(() => null)) ?? '(nothing)').replace(/\s+/g, ' ').trim()
const library = () => JSON.parse(readFileSync(join(USER_DATA, 'library.json'), 'utf8'))
const inLibrary = (title) => { const { series, progress, followed } = library(); const work = series.find((entry) => entry.title === title); return { ...work, place: work && progress[work.id], follow: followed.find((entry) => entry.title === title) } }
/** Where the library says a work and all its chapters are. */
const placesOf = (title) => { const { web, rootPath, chapters, follow } = inLibrary(title); return [...new Set([web.url, rootPath, follow.url, ...chapters.map((chapter) => chapter.file)].map((url) => new URL(url).origin))].join() }
const askAgain = (hours) => { const kept = JSON.parse(readFileSync(LIST_FILE, 'utf8')); writeFileSync(LIST_FILE, JSON.stringify({ ...kept, askedAt: Date.now() - hours * 3_600_000 })) }
const openSites = async () => { await page.click('[data-testid=topbar-browse]'); await page.waitForSelector('[data-testid=sites-plate]') }
const listShows = (title) => siteWork(page, title).waitFor({ timeout: 15000 }).then(() => true, () => false)
const pageShown = (number) => page.waitForFunction((wanted) => (document.querySelector('#spread')?.dataset.pages ?? '').split(',').includes(String(wanted)) && [...document.querySelectorAll('.source-reader-image')].some((image) => image.naturalWidth === 700), number, { timeout: 15000 })
/** The row of a chapter in the list, whatever its end says. */
const rowOf = (name) => page.locator('.source-chapter', { has: page.locator('.source-chapter-open', { hasText: name }) })
/** Opens a work, follows it, reads into a chapter and saves another. */
const begin = async (title, read, save) => {
  await openSiteWork(page, title)
  await page.waitForSelector('.source-chapter-open')
  await page.click('.source-follow')
  await page.locator('.source-chapter-open', { hasText: read }).first().click()
  await pageShown(1)
  await page.keyboard.press('ArrowLeft')
  await pageShown(3)
  await page.click('[data-back]')
  const row = rowOf(save)
  await row.locator('[data-testid=source-download]').click()
  await row.locator('.source-chapter-dl.is-done').waitFor({ timeout: 20000 })
  await nap(700)
}
const openFollowed = async (title) => { await goHome(page); await page.locator('.following-card', { hasText: title }).first().click() }
/** The page of a followed work: its chapters came, it is followed, and what was saved of it is there. */
const isWhole = async (title, chapters, save) => {
  await page.locator('.source-chapter-open').first().waitFor()
  await allChapters(page)
  const came = await until(async () => await page.locator('.source-chapter-open').count() === chapters && !(await page.locator('[data-testid=site-silent], .source-state').count()))
  const saved = await rowOf(save).locator('.source-chapter-dl.is-done').waitFor({ timeout: 8000 }).then(() => true, () => false)
  const said = `${await page.locator('.source-chapter-open').count()} chapters, ${await words('.source-follow')}, ${saved ? 'saved' : 'not saved'}, ${await words('#source-resume')}`
  return { good: came && saved && /Following/.test(said) && !/\(nothing\)/.test(said), said }
}

/* ---------- as long as there is no place for the list ---------- */
await start({ fresh: true, env })
await openSites()
await listShows('Silver Knight')
await nap(1500)
ok(!asked.includes('the list') && !existsSync(LIST_FILE), 'without an address for the list nobody is asked for it, and nothing is kept')
ok(await page.locator('[data-testid=notice]').count() === 0 && !/list of sites/i.test(await page.textContent('body')), 'and nobody hears of it')
await stop()

/* ---------- the list has something to say: a site this version looks for somewhere else ---------- */
await start()
await openSites()
ok(await listShows('Copper Tower'), 'a site that has moved shows its works as soon as the list has come')
ok(asked.filter((line) => line === 'the list').length === 1, 'the list is asked for once')
await shot(page, 'site-list-1-found')
await begin('Copper Tower', /Chapter 5\b/, /Chapter 2\b/)
await openSites()
await begin('Silver Knight', /Watch 7\b/, /Watch 7\b/)
ok(placesOf('Copper Tower') === LAVA[0] && placesOf('Silver Knight') === ASQ[0], `the works are kept where the sites are: ${placesOf('Copper Tower')}, ${placesOf('Silver Knight')}`)
await goHome(page)
await stop()
const before = { knight: inLibrary('Silver Knight'), tower: inLibrary('Copper Tower') }

/* ---------- both have another host at the second start, and somebody is reading ---------- */
now.asq = ASQ[1]
now.lava = LAVA[1]
askAgain(25)
await start()
await page.click('#resume')
await pageShown(3)
ok(true, 'a saved chapter opens at its place although its site is gone')
ok(await until(() => asked.includes('the list')), 'the silent site makes the app look at the list')
await nap(1500)
ok(await page.locator('#source-reader').count() === 1 && await page.locator('#spread').getAttribute('data-pages') === '3,4', `nobody is disturbed in the middle of a chapter (pages ${await page.locator('#spread').getAttribute('data-pages')})`)
await page.keyboard.press('ArrowLeft')
await pageShown(5)
await nap(500)
await goHome(page)
ok(await until(() => placesOf('Silver Knight') === ASQ[1] && placesOf('Copper Tower') === LAVA[1]), `once the reader is closed the works are where their sites are: ${placesOf('Silver Knight')}, ${placesOf('Copper Tower')}`)
const knight = inLibrary('Silver Knight')
ok(knight.id === before.knight.id && knight.place.chapterKey === before.knight.place.chapterKey && knight.place.page >= 5, `with the place (chapter ${knight.place.chapterKey}, page ${knight.place.page})`)
ok(library().series.length === 2 && library().followed.length === 2, 'and none of them is there twice')
asked.length = 0
await openFollowed('Silver Knight')
let whole = await isWhole('Silver Knight', 12, /Watch 7\b/)
await shot(page, 'site-list-2-moved')
await page.click('#source-resume')
await pageShown(5)
ok(!asked.some((line) => /\/scans\/silver-knight\/7\//.test(line)), 'its saved chapter is read from this computer')
await page.click('[data-back]')
await openFollowed('Copper Tower')
whole = await isWhole('Copper Tower', 9, /Chapter 2\b/)
ok(whole.good, `a ready-made site: the followed work opens at the new address (${whole.said})`)
await page.click('#source-resume')
await pageShown(3)
ok(!asked.some((line) => line.includes('/copper-tower/chapter-5') && !line.startsWith(LAVA[1])) && !asked.some((line) => line.includes('/scans/copper-tower/chapter-5/')), 'and the chapter that was open goes on where reading stopped, with the pages that are here')
await page.click('[data-back]')
await openSites()
await openSiteWork(page, 'Silver Knight')
await page.waitForSelector('.source-chapter-open')
ok(/Following/.test(await words('.source-follow')), 'the same work in the list of the site is known as the one that is followed')
ok(!asked.some((line) => line.startsWith(ASQ[0]) || line.startsWith(LAVA[0])), `nobody is asked at the old addresses any more: ${asked.filter((line) => line.startsWith(ASQ[0]) || line.startsWith(LAVA[0])).join(' ')}`)
await stop()

/* ---------- it moved while the app was closed, and another one has closed ---------- */
now.asq = ASQ[2]
await start()
await openFollowed('Silver Knight')
whole = await isWhole('Silver Knight', 12, /Watch 7\b/)
ok(whole.good && !asked.includes('the list') && asked.every((line) => !line.startsWith(ASQ[1]) && !line.startsWith(ASQ[0])), `from the first moment the work is at the third address, and the list is not asked for once more (${whole.said})`)
ok(await until(() => placesOf('Silver Knight') === ASQ[2]), `and so it is kept: ${placesOf('Silver Knight')}`)
await openSites()
await listShows('Silver Knight')
await openSheet(page)
ok(await until(async () => /^Closed/.test(await words(closedSlice)), 8000) && !/No answer|Try again/.test(await words(closedSlice)), `a site that has closed says so: ${await words(closedSlice)}`)
await shot(page, 'site-list-3-closed')
await page.waitForSelector('[data-testid=site-silent]')
await page.click('[data-testid=sites-reset]')
await stop()

/* ---------- back at an address it had before, with the page of a work open ---------- */
now.lava = LAVA[0]
askAgain(7)
await start()
await openFollowed('Copper Tower')
whole = await isWhole('Copper Tower', 9, /Chapter 2\b/)
ok(whole.good && asked.includes('the list'), `its page fills by itself once the list has come, though the last look was seven hours ago (${whole.said})`)
ok(await until(() => placesOf('Copper Tower') === LAVA[0]) && inLibrary('Copper Tower').place.page === before.tower.place.page, `with its place, back at ${placesOf('Copper Tower')}`)
await stop()

/* ---------- it moves on, and somebody turns to a chapter that is not here ---------- */
now.lava = LAVA[1]
askAgain(7)
await start()
await page.click('#resume')
await pageShown(3)
for (let turn = 0; turn < 4 && !/Chapter 6/.test(await words('#source-reader-title')); turn++) { await page.keyboard.press('ArrowLeft'); await nap(600) }
ok(/Chapter 6/.test(await words('#source-reader-title')), `the next chapter is asked for (${await words('#source-reader-title')})`)
ok(await pageShown(1).then(() => true, () => false) && /Chapter 6/.test(await words('#source-reader-title')), `it opens by itself once the list has come (${await words('#source-reader-title')}, pages ${await page.locator('#spread').getAttribute('data-pages').catch(() => 'none')})`)
ok(asked.some((line) => line.startsWith(`${LAVA[1]}/scans/copper-tower/chapter-6/`)) && await until(() => placesOf('Copper Tower') === LAVA[1]), `from ${placesOf('Copper Tower')}`)
await page.keyboard.press('ArrowLeft')
await pageShown(3)
await page.click('[data-back]')
await stop()

/* ---------- it moves back, and in a strip the chapter before is still on the page ---------- */
now.lava = LAVA[0]
askAgain(7)
await start()
await page.click('#resume')
await pageShown(3)
await page.click('[aria-label=Layout] button:has-text("Vertical scroll")')
await page.waitForSelector('.vertical-pages')
/** The pages of the strip that can be seen now. */
const inSight = () => page.evaluate(() => [...document.querySelectorAll('.vpage')].filter((at) => { const { top, bottom } = at.getBoundingClientRect(); return bottom > 0 && top < window.innerHeight }).map((at) => `${at.closest('.strip-chapter').getAttribute('aria-label')}, ${at.getAttribute('aria-label')}`))
await until(async () => { await page.keyboard.press('End'); await nap(400); return await page.locator('.strip-waiting button').count() > 0 })
await until(() => asked.includes('the list'))
await nap(1000)
ok((await inSight()).includes('Chapter 6, Page 8') && await page.locator('.strip-waiting button').count() > 0, `in a strip nobody is disturbed either (${await inSight()})`)
await page.locator('.strip-waiting button', { hasText: 'Try again' }).click()
ok(await page.waitForFunction(() => [...document.querySelectorAll('.strip-chapter[aria-label="Chapter 7"] img')].some((image) => image.naturalWidth === 700), null, { timeout: 15000 }).then(() => true, () => false) && (await inSight()).includes('Chapter 6, Page 8'), `and "Try again" brings the next chapter, under the page that was read (${await inSight()})`)
await page.click('[aria-label=Layout] button:has-text("Spread")')
await page.click('[data-back]')
await stop()

/* ---------- a novel, on a site that is read as the list says ---------- */
const inNovel = (text) => page.waitForFunction((wanted) => document.querySelector('#novel')?.textContent?.includes(wanted), text, { timeout: 15000 }).then(() => true, () => false)
writeFileSync(LIST_FILE, JSON.stringify({ version: 1, askedAt: Date.now(), list: listed([...others, talesAt(TALES[0])]) }))
await start()
await openSites()
ok(await listShows('Quiet Harbour'), 'a site is read in another way because the list says so')
await openSiteWork(page, 'Quiet Harbour')
await page.locator('.source-chapter-open', { hasText: /Chapter 4\b/ }).first().click()
ok(await inNovel('Line 1 of chapter 4.'), 'its novels open in the reader for novels')
await nap(1200)
await goHome(page)
await openSites()
await page.click('[data-testid=sites-reset]')
await stop()
// What was read is no longer here, and the site is somewhere else.
rmSync(join(USER_DATA, 'novel-texts'), { recursive: true, force: true })
now.tales = TALES[1]
list = listed([...others, talesAt(TALES[1])])
askAgain(7)
await start()
await page.click('#resume')
ok(await inNovel('Line 1 of chapter 4.'), `a chapter that did not come opens by itself there too (${(await words('#novel')).slice(0, 60)})`)
ok(await until(() => new URL(inLibrary('Quiet Harbour').web.url).origin === TALES[1]), `from ${inLibrary('Quiet Harbour').web.url}`)
await goHome(page)
await stop()

/* ---------- it moves back while the chapter before is still on the page ---------- */
now.tales = TALES[0]
list = listed([...others, talesAt(TALES[0])])
askAgain(7)
await start()
await page.click('#resume')
await inNovel('Line 1 of chapter 4.')
await page.evaluate(() => { const box = document.querySelector('.novel-viewport'); box.scrollTop = box.scrollHeight })
await page.waitForSelector('.novel-trouble', { timeout: 15000 })
await until(() => asked.includes('the list'))
await nap(1000)
ok(/Line 30 of chapter 4/.test(await words('#novel')) && await page.locator('.novel-trouble').count() === 1, 'reading on into a chapter that does not come disturbs nobody')
await page.locator('.novel-trouble button', { hasText: 'Try again' }).click()
ok(await inNovel('Line 1 of chapter 5.') && /Line 30 of chapter 4/.test(await words('#novel')), `"Try again" brings it from where the site is now, under the one before (${(await words('.novel-trouble')).slice(0, 80)})`)
await goHome(page)
await stop()

/* ---------- a site with a followed work has closed ---------- */
now.lava = null
await start()
await openFollowed('Copper Tower')
await page.waitForSelector('[data-testid=site-silent]')
await shot(page, 'site-list-4-work-of-a-closed-site')
await page.locator('.source-chapter-open', { hasText: /Chapter 2\b/ }).click()
await pageShown(1)
ok(true, 'and its saved chapter still opens')
await page.click('[data-back]')
await openSites()
await listShows('Silver Bird')
const onPage = await page.locator('[data-testid=lean-work] strong').allTextContents()
ok(onPage.length > 3 && onPage.filter((title) => title.startsWith('Copper')).join() === 'Copper Tower', `of its works only the one that is read stays on the page: ${onPage.join(', ')}`)
await page.click('[data-testid=yours-menu]')
await page.click('[data-testid=check-now]')
await nap(400)
if (!await page.locator('[data-testid=news-status]').count()) await page.click('[data-testid=yours-menu]')
ok(await until(async () => !/Looking/.test(await words('[data-testid=news-status]'))), 'the look for new chapters ends')
ok(!/No answer/.test(await words('[data-testid=news-status]')), `and does not wait for it: ${await words('[data-testid=news-status]')}`)
await stop()

/* ---------- the list is gone: the app is as it was ---------- */
list = 'nothing'
now.asq = ASQ[0]
rmSync(LIST_FILE)
await start({ env })
await openFollowed('Silver Knight')
whole = await isWhole('Silver Knight', 12, /Watch 7\b/)
ok(whole.good && !asked.includes('the list'), `without a list the sites are where this version says, and the works with them (${whole.said})`)
await stop()

server.close()
ok(!notices.some((text) => /\bsites?\b|address|moved|closed/i.test(text)), `no notice speaks of it: ${notices.filter((text) => /\bsites?\b|address|moved|closed/i.test(text)).join('; ')}`)
ok(errors.length === 0, `no page errors (${errors.join('; ')})`)
