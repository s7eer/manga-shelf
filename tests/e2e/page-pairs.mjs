// Which pages lie side by side: as in the book, told by the double pages of a chapter and by the margins of the others.
// Nothing moves while somebody reads, one press shifts the pairs of a chapter, and what was seen or chosen is kept with it.
// Works are made here; a site on this computer answers as fake-site.com. `node tests/e2e/page-pairs.mjs margins site` runs
// only those parts.
import { createServer } from 'node:http'
import { crc32, deflateSync } from 'node:zlib'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { makeZip } from './fixtures.mjs'
import { chooseSite, launchApp, openSiteWork, pageView, ROOT, shot } from './harness.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const nap = (ms) => new Promise((done) => setTimeout(done, ms))
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => from + index)
const BASE = resolve(ROOT, '.tmp/page-pairs')
const WORKS = join(BASE, 'works')
rmSync(BASE, { recursive: true, force: true })

/* ---------- pages ---------- */
const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]); const out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4); return out }
/**
 * A page of a book in one letter: R lay on the right (white towards the fold on its left, drawn to its right edge), L on the
 * left, "-" has a frame of white and says nothing, W is a double page. r and l are the same on black paper. As many white stripes as its
 * number tell which one it is.
 */
function drawPage(kind, number, width = 700, height = 1000) {
  const across = kind === 'W' ? width * 2 : width
  const from = /[LlW]/.test(kind) ? 0 : Math.round(width * 0.09), to = /[RrW]/.test(kind) ? across : Math.round(width * 0.91), paper = /[rl]/.test(kind) ? 0 : 255
  const rows = Buffer.alloc((across + 1) * height, paper)
  for (let y = 0; y < height; y++) {
    const row = y * (across + 1)
    rows[row] = 0
    if (y < 40 || y > height - 40) continue
    const stripe = y > 100 && y < 100 + number * 40 && (y - 100) % 40 < 18
    for (let x = from; x < to; x++) rows[row + 1 + x] = stripe && x > across * 0.3 && x < across * 0.7 ? 250 : (paper ? 40 : 60 + (y % 90)) + (x * 7 + y * 13) % 60
  }
  const head = Buffer.alloc(13); head.writeUInt32BE(across); head.writeUInt32BE(height, 4); head[8] = 8
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows, { level: 1 })), chunk('IEND', Buffer.alloc(0))])
}
const drawn = new Map()
const pageOf = (kind, number) => { const key = kind + number; if (!drawn.has(key)) drawn.set(key, drawPage(kind, number)); return drawn.get(key) }

/** A work of archives; each chapter is the letters of its pages. */
function work(id, title, chapters, more = {}) {
  const rootPath = join(WORKS, id)
  mkdirSync(rootPath, { recursive: true })
  chapters.forEach((pages, index) => writeFileSync(join(rootPath, `Chapter ${index + 1}.cbz`), makeZip([...pages].map((kind, at) => ({ name: `${String(at + 1).padStart(3, '0')}.png`, data: pageOf(kind, at + 1) })))))
  return {
    id, title, rootPath, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1,
    chapters: chapters.map((_, index) => ({ key: String(index + 1), number: index + 1, label: `Chapter ${index + 1}`, file: `Chapter ${index + 1}.cbz`, kind: 'zip', variants: [] })), ...more
  }
}

/* ---------- the app ---------- */
const errors = []
let running = null
let count = 0
/** The app with these works; the first one is opened where it was left. */
async function open(works, { at = { chapterKey: '1' }, userData = join(BASE, `userdata-${++count}`), prefs = { mode: 'spread', fit: 'height', zoom: 1 }, env = {}, sites = [], resume = true, again = false, motion = 'reduce' } = {}) {
  if (!again) {
    mkdirSync(userData, { recursive: true })
    const progress = at && works.length ? { [works[0].id]: { page: 1, variant: null, updatedAt: Date.now(), ...at } } : {}
    if (works.length) writeFileSync(join(userData, 'library.json'), JSON.stringify({ version: 1, series: works, progress, read: {}, bookmarks: {}, followed: [], readerPrefs: prefs }))
    writeFileSync(join(userData, 'settings.json'), JSON.stringify({ autoLookupOnline: false, autoUpdate: false }))
    if (sites.length) writeFileSync(join(userData, 'sites.json'), JSON.stringify({ version: 1, sites, hidden: [] }))
  }
  const { app, page } = await launchApp({ userData, env: { MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_CALENDAR_OFF: '1', ...env } })
  running = app
  page.on('pageerror', (error) => errors.push(error.message))
  await page.emulateMedia({ reducedMotion: motion })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1500, 940))
  await note(page)
  if (resume && works.length) { await page.click('#resume'); await shown(page) }
  const library = () => JSON.parse(readFileSync(join(userData, 'library.json'), 'utf8'))
  /** A chapter as the library has it, once that is so. */
  const chapterWhen = async (index, isSo, wait = 8000) => {
    for (const from = Date.now(); Date.now() - from < wait; await nap(100)) { const chapter = library().series[0]?.chapters[index]; if (chapter && isSo(chapter)) return chapter }
    return library().series[0]?.chapters[index]
  }
  return { app, page, userData, library, chapterWhen }
}
/** Notes every spread that is on the screen, with its chapter, frame by frame. */
const note = (page) => page.evaluate(() => {
  window.__spreads = []
  const look = () => {
    const spread = document.querySelector('#spread')
    if (spread && spread.querySelector('canvas, img')) {
      const now = `${document.querySelector('#reader-title, #source-reader-title')?.textContent}: ${spread.dataset.pages}`
      if (window.__spreads.at(-1) !== now) window.__spreads.push(now)
    }
    window.setTimeout(look, 8)
  }
  look()
})
const seen = (page) => page.evaluate(() => window.__spreads.splice(0))
const shown = (page) => page.waitForFunction(() => {
  const boxes = [...document.querySelectorAll('#spread .page-button:not(.end-card)')]
  return boxes.length > 0 && boxes.every((box) => { const picture = box.querySelector('canvas, img'); return picture && (picture.tagName === 'CANVAS' || (picture.complete && picture.naturalWidth)) }) && !document.querySelector('.flip-leaf')
}, null, { timeout: 20000 })
const spread = (page) => page.evaluate(() => document.querySelector('#spread')?.dataset.pages ?? null)
/** Turns on through the chapter: the spreads one after another, up to the card behind the last page. */
async function through(page, key = 'ArrowLeft', most = 30) {
  const spreads = [await spread(page)]
  for (let turn = 0; turn < most; turn++) {
    if (await page.locator('#spread .end-card').count()) break
    const before = spreads.at(-1)
    await page.keyboard.press(key)
    await page.waitForFunction((old) => document.querySelector('#spread')?.dataset.pages !== old, before, { timeout: 8000 })
    if (await page.locator('#spread .page-button:not(.end-card)').count()) await shown(page)
    spreads.push(await spread(page))
  }
  return spreads.filter(Boolean).join(' ')
}
const parts = []
const part = (name, run) => parts.push([name, run])

/* ---------- files ---------- */
part('double', async () => {
  // Nobody has counted these pages. Before the double page there are five, so the first one stands alone; the page that was put in after the second one stands alone, too.
  const { page, chapterWhen } = await open([work('double', 'Double Pages', ['-----W----W---', '----'])])
  ok(await spread(page) === '1', `a chapter with a double page opens as it lay in the book (${await spread(page)})`)
  await nap(900)
  const all = await through(page)
  ok(all === '1 2,3 4,5 6 7,8 9,10 11 12,13 14', `and all of it lies so (${all})`)
  ok((await seen(page)).join(' | ') === ['1', '2,3', '4,5', '6', '7,8', '9,10', '11', '12,13', '14'].map((pages) => `Chapter 1: ${pages}`).join(' | '), 'nothing moved in between')
  const chapter = await chapterWhen(0, (entry) => entry.widePages)
  ok(chapter.widePages.join() === '6,11', `its double pages are kept (${chapter.widePages})`)
  await page.keyboard.press('Home')
  await shown(page)
  await page.keyboard.press('g')
  await page.waitForSelector('#reader-all-pages .all-pages-label')
  const labels = (await page.locator('#reader-all-pages .all-pages-label').allTextContents()).join(' ')
  ok(labels === '1 2–3 4–5 6 7–8 9–10 11 12–13 14', `"All pages" shows them as they lie (${labels})`)
  await shot(page, 'page-pairs-all-pages')
  await page.keyboard.press('Escape')
})

part('margins', async () => {
  const { page, chapterWhen } = await open([work('margins', 'Margins', ['LRLRLRLR', '--RLRL-L', '-R-RLRLR-', '--------'])])
  ok(await spread(page) === '1', `the first two pages tell before they are shown (${await spread(page)})`)
  const first = await chapterWhen(0, (entry) => entry.sides)
  ok(first.sides === 'LRLRLRLR', `what was seen is kept with the chapter (${first.sides})`)
  ok(await through(page) === '1 2,3 4,5 6,7 8', 'and the pages lie as in the book')
  // The chapters behind it are looked at before anybody opens them.
  const others = [await chapterWhen(1, (entry) => entry.sides), await chapterWhen(2, (entry) => entry.sides), await chapterWhen(3, (entry) => entry.sides)]
  ok(others.map(({ sides }) => sides).join(' ') === '--RLRL-L -R-RLRLR- --------', `the next chapters are looked at ahead (${others.map(({ sides }) => sides).join(' ')})`)
  await seen(page)
  const next = async (chapter) => { await page.keyboard.press('n'); await page.waitForFunction((title) => document.querySelector('#reader-title')?.textContent === title, `Chapter ${chapter}`); await shown(page); return through(page) }
  const lies = [await next(2), await next(3), await next(4)]
  ok(lies.join(' | ') === '1,2 3,4 5,6 7,8 | 1 2,3 4,5 6,7 8,9 | 1,2 3,4 5,6 7,8', `each chapter for itself, and as they come where nothing tells (${lies.join(' | ')})`)
  const moved = (await seen(page)).filter((entry, index, all) => all.indexOf(entry) !== index)
  ok(moved.length === 0, `nothing moved in between (${moved.join()})`)
})

part('astray', async () => {
  // Black paper; a double page in two files among pages that say nothing; a picture of a group at the end of a chapter that begins with a pair.
  const { page, chapterWhen } = await open([work('astray', 'Astray', ['lrlrlrlr', '--LR-----', 'RLRLRLRLRW'])])
  ok(await through(page) === '1 2,3 4,5 6,7 8', `margins of black paper tell as well (${await spread(page)})`)
  const next = async (chapter) => { await page.keyboard.press('n'); await page.waitForFunction((title) => document.querySelector('#reader-title')?.textContent === title, `Chapter ${chapter}`); await shown(page); return through(page) }
  const lies = [await next(2)]
  await chapterWhen(2, (entry) => entry.sides === 'RLRLRLRLR?')
  lies.push(await next(3))
  ok(lies.join(' | ') === '1,2 3,4 5,6 7,8 9 | 1,2 3,4 5,6 7,8 9 10', `a double page in two files stays whole, and a wide picture at the end does not count against the margins (${lies.join(' | ')})`)
})

part('cut', async () => {
  // Scans that have lost the paper towards the fold: only the outer margin is white.
  const { page, chapterWhen } = await open([work('cut', 'Cut Scans', ['LRLRWLRLR', 'LRLRLR'])])
  const first = await through(page)
  ok(first === '1,2 3,4 5 6,7 8,9', `the double page is believed, and not margins that all say the opposite (${first})`)
  await chapterWhen(0, (entry) => entry.sides === 'LRLR?LRLR')
  await page.keyboard.press('n')
  await page.waitForFunction(() => document.querySelector('#reader-title')?.textContent === 'Chapter 2')
  await shown(page)
  const second = await through(page)
  ok(second === '1,2 3,4 5,6', `nor in the next chapter, which has no double page (${second})`)
})

part('stay', async () => {
  // The first pages say nothing, those behind them do. The first spread is on the screen before anybody knows.
  const { page, chapterWhen } = await open([work('stay', 'Stays', ['---RLRLRLRL--'])], { motion: 'no-preference' })
  const start = await spread(page)
  await nap(2500)
  ok(start === '1,2' && (await seen(page)).join() === 'Chapter 1: 1,2', `what is on the screen stays, also when more is known by then (${start})`)
  const kept = await chapterWhen(0, (entry) => entry.sides)
  ok(!!kept.sides, `the margins of the pages behind it were looked at meanwhile (${kept.sides})`)
  await page.keyboard.press('ArrowLeft')
  await page.waitForFunction(() => document.querySelector('#spread')?.dataset.pages !== '1,2')
  await shown(page)
  ok(await spread(page) === '3', `the next page leads into the pairs of the book (${await spread(page)})`)
  const rest = await through(page)
  ok(rest === '3 4,5 6,7 8,9 10,11 12,13', `and from there on they lie as in the book (${rest})`)
  await page.keyboard.press('Home')
  await shown(page)
  ok(await spread(page) === '1', `gone back to, the first page stands alone (${await spread(page)})`)
})

part('shift', async () => {
  const works = [work('shift', 'Shifted', ['--------', '-----W-----', '--------'])]
  const { page, app, userData, library, chapterWhen } = await open(works, { at: { chapterKey: '1', page: 6 } })
  ok(await spread(page) === '5,6', `it opens where it was left (${await spread(page)})`)
  await page.keyboard.press('b')
  await page.keyboard.press('s')
  await shown(page)
  ok(await spread(page) === '4,5', `S shifts the pairs, and the page that is read next stays (${await spread(page)})`)
  await page.keyboard.press('s')
  await shown(page)
  const before = await spread(page)
  await page.keyboard.press('s')
  await shown(page)
  ok(before === '5,6' && await spread(page) === '4,5', `pressed again it goes back, and to and fro in the same place (${before}, ${await spread(page)})`)
  const chapter = await chapterWhen(0, (entry) => entry.pairedFrom)
  ok(chapter.pairedFrom?.length === 1, `it is kept with the chapter (${JSON.stringify(chapter.pairedFrom)})`)
  await page.keyboard.press('Home')
  await shown(page)
  ok(await through(page) === '1 2,3 4,5 6,7 8', 'in all of it')
  ok(library().bookmarks.shift?.[0]?.page === 6, 'the bookmark stays on its page')
  await page.keyboard.press('n')
  await page.waitForFunction(() => document.querySelector('#reader-title')?.textContent === 'Chapter 2')
  await shown(page)
  ok(await spread(page) === '1', `the next chapter goes by its own double page (${await spread(page)})`)
  // Behind the double page only the pages behind it are shifted, by the button this time.
  await page.keyboard.press('End')
  await shown(page)
  const behind = await spread(page)
  await pageView(page, '#shift-pairs')
  await shown(page)
  ok(behind === '11' && await spread(page) === '10,11', `the button in the page view does the same (${behind} -> ${await spread(page)})`)
  await page.click('#reader-view')
  await shot(page, 'page-pairs-page-view')
  await page.click('#reader-view')
  await page.keyboard.press('Home')
  await shown(page)
  const second = await through(page)
  ok(second === '1 2,3 4,5 6 7 8,9 10,11', `up to the double page nothing changed (${second})`)
  await nap(900)
  await app.close()

  const again = await open(works, { again: true, userData })
  // The second chapter was read to its end, so the third one opens.
  const back = async (chapter) => { await again.page.keyboard.press('p'); await again.page.waitForFunction((title) => document.querySelector('#reader-title')?.textContent === title, `Chapter ${chapter}`, { timeout: 8000 }); await shown(again.page) }
  await back(2)
  await again.page.keyboard.press('Home')
  await shown(again.page)
  const lies = await through(again.page)
  ok(lies === '1 2,3 4,5 6 7 8,9 10,11', `it lies so when the app is started again (${lies})`)
  await back(1)
  await again.page.keyboard.press('Home')
  await shown(again.page)
  ok(await spread(again.page) === '1', `the first chapter too (${await spread(again.page)})`)
  await again.page.keyboard.press('s')
  await shown(again.page)
  ok(await spread(again.page) === '1,2', `a second press shifts them back (${await spread(again.page)})`)
  await nap(900)
  ok(!('pairedFrom' in again.library().series[0].chapters[0]), 'and nothing is left of it in the library')
  // What is chosen for the whole work counts where nobody shifted a chapter.
  await pageView(again.page, '.reader-tools [role=switch]:has-text("Offset")')
  await shown(again.page)
  ok(await spread(again.page) === '1', `the offset of the whole work still counts (${await spread(again.page)})`)
  await again.page.keyboard.press('s')
  await shown(again.page)
  ok(await spread(again.page) === '1,2', `and a chapter can go its own way (${await spread(again.page)})`)
  await again.page.keyboard.press('?')
  await again.page.waitForSelector('#reader-help[open]')
  ok(await again.page.locator('#reader-help .shortcut-row', { hasText: 'Shift the pairs' }).count() === 1, 'the list of keys names it')
})

part('left', async () => {
  // Read from the left: a page that lay on the right is the second of its pair.
  const { page } = await open([work('left', 'From The Left', ['RLRLRLRL'], { readingDirection: 'ltr' })])
  ok(await spread(page) === '1', `a book that is read from the left goes by the other side (${await spread(page)})`)
  ok(await through(page, 'ArrowRight') === '1 2,3 4,5 6,7 8', 'and lies as in the book')
  await pageView(page, '.reader-tools button:has-text("Right to left")')
  await page.keyboard.press('Home')
  await shown(page)
  ok(await through(page) === '1,2 3,4 5,6 7,8', 'turned round, the same margins say the opposite')
})

part('alone', async () => {
  const { page } = await open([work('alone', 'One By One', ['LRLRLRLR'])], { prefs: { mode: 'single', fit: 'height', zoom: 1 } })
  ok(await through(page) === '1 2 3 4 5 6 7 8', 'single pages come one after another')
  await page.keyboard.press('s')
  await nap(300)
  ok(await page.locator('#shift-pairs').count() === 0 && await page.locator('#reader-error, .reader-error').count() === 0, 'there is nothing to shift there')
})

/* ---------- from a site ---------- */
const scans = { 'river-a': { 1: '-----W----', 2: '-RLRLRL-', 3: '---RLRLRL-', 4: '----' } }
const asked = []
const server = createServer((request, response) => {
  const { pathname } = new URL(request.url, 'https://fake-site.com')
  asked.push(pathname)
  const html = (body) => { response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); response.end(`<html><head><meta property="og:site_name" content="Fake Site"></head><body>${body}</body></html>`) }
  const png = (picture) => { response.writeHead(200, { 'content-type': 'image/png' }); response.end(picture) }
  if (pathname.startsWith('/covers/')) return png(pageOf('-', 1))
  const scan = /^\/scans\/([\w-]+)\/(\d+)\/(\d+)\.png$/.exec(pathname)
  if (scan) return void setTimeout(() => png(pageOf(scans[scan[1]][scan[2]][scan[3] - 1], Number(scan[3]))), 60)
  const [, , slug, chapter] = pathname.split('/')
  if (pathname === '/') return html([...Object.keys(scans), ...range(1, 9).map((n) => `other-${n}`)].map((name) => `<div><a href="/comic/${name}/"><img src="/covers/${name}.png" alt="${name}"></a><h3><a href="/comic/${name}/">${name}</a></h3></div>`).join(''))
  if (!scans[slug]) { response.writeHead(404); return response.end() }
  if (chapter) return html(`<h1>${slug}</h1><div>${[...scans[slug][chapter.replace('chapter-', '')]].map((_, index) => `<p><img src="/scans/${slug}/${chapter.replace('chapter-', '')}/${index + 1}.png"></p>`).join('')}</div>`)
  return html(`<div><img src="/covers/${slug}.png" alt="${slug}"><h1>${slug}</h1></div><ul>${Object.keys(scans[slug]).reverse().map((n) => `<li><a href="/comic/${slug}/chapter-${n}/">Chapter ${n}</a></li>`).join('')}</ul>`)
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))

part('site', async () => {
  const { page, app, userData, chapterWhen } = await open([], {
    sites: [{ id: 'custom:fake-site.com', name: 'Fake Site', baseUrl: 'https://fake-site.com', language: 'ar', recipe: { render: [], works: 'comic/*', list: '/?page={n}', search: null } }],
    env: { MANGA_SHELF_FAKE_SITE: `http://127.0.0.1:${server.address().port}`, MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0' }
  })
  await page.click('[data-testid=topbar-browse]')
  await chooseSite(page, 'Fake Site')
  await openSiteWork(page, 'river-a')
  const openChapter = async (number) => {
    await page.locator('.source-chapter-open', { hasText: new RegExp(`Chapter ${number}(?!\\d)`) }).first().click()
    await page.waitForSelector('.source-reader')
    await shown(page)
  }
  await openChapter(1)
  await nap(2500)
  const first = (await seen(page)).filter((entry) => entry.startsWith('Chapter 1'))
  ok(first.length === 1, `from a site, too, the first spread stays (${first.join(' | ')})`)
  await page.keyboard.press('End')
  await shown(page)
  await page.keyboard.press('Home')
  await shown(page)
  const all = await through(page)
  ok(all === '1 2,3 4,5 6 7,8 9,10', `and the chapter lies as in the book (${all})`)
  const place = await chapterWhen(0, (entry) => entry.widePages)
  ok(place.widePages?.join() === '6', `its double page is kept once all sizes are known (${place.widePages})`)
  // The next chapter: its first pages were fetched ahead, and told it.
  await nap(1500)
  await seen(page)
  await page.keyboard.press('n')
  await page.waitForFunction(() => document.querySelector('#source-reader-title')?.textContent === 'Chapter 2')
  await shown(page)
  const second = await through(page)
  await nap(400)
  const moved = (await seen(page)).filter((entry, index, list) => list.indexOf(entry) !== index)
  ok(second === '1 2,3 4,5 6,7 8' && moved.length === 0, `the next one goes by its margins from the first page on (${second}; ${moved.join()})`)
  await page.keyboard.press('n')
  await page.waitForFunction(() => document.querySelector('#source-reader-title')?.textContent === 'Chapter 3')
  await shown(page)
  await nap(1500)
  const third = await through(page)
  ok(third === '1,2 3 4,5 6,7 8,9 10', `where they say it later, the pages on the screen stay and those behind them lie as in the book (${third})`)
  await page.keyboard.press('Home')
  await shown(page)
  await page.keyboard.press('s')
  await shown(page)
  ok(await spread(page) === '1,2', `S shifts them here as well (${await spread(page)})`)
  const kept = await chapterWhen(2, (entry) => entry.pairedFrom && entry.sides?.includes('RLRLRL'))
  await nap(900)
  ok(kept.pairedFrom?.join() === '1' && kept.sides?.includes('RLRLRL'), `and it is all kept (${kept.sides}, ${kept.pairedFrom})`)
  await app.close()

  const again = await open([], { again: true, userData, env: { MANGA_SHELF_FAKE_SITE: `http://127.0.0.1:${server.address().port}`, MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0' } })
  const work = again.library().series[0]
  ok(!!work, 'the work is in the library')
  await again.page.evaluate(() => { window.__spreads.length = 0 })
  await again.page.click('#resume').catch(() => again.page.click('.home-resume, [data-testid=resume]'))
  await shown(again.page)
  await nap(1200)
  const [start, ...more] = await seen(again.page)
  ok(more.length === 0, `opened again it lies as it did, from the first frame on (${start} ${more.join()})`)
})

const wanted = process.argv.slice(2)
for (const [name, run] of parts) {
  if (wanted.length && !wanted.includes(name)) continue
  try { await run() } catch (error) { ok(false, `${name} stopped: ${String(error.message).split('\n').slice(0, 3).join(' ')}`) }
  await running?.close().catch(() => {})
  running = null
}
server.closeAllConnections()
server.close()
ok(errors.length === 0, `no page errors (${errors.join('; ')})`)
