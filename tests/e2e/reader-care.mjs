// What a careful look at the reader found: a chapter that was only passed counts as read, the list of chapters moves the
// page, the wheel turns pages under what lies over them, a place is lost when the window closes, the keys rest after the
// slider was used, pictures lose their shape on the way up. Works are made here; a site on this computer answers as
// fake-site.com. `node tests/e2e/reader-care.mjs marks list` runs only those parts.
import { createServer } from 'node:http'
import { crc32, deflateSync } from 'node:zlib'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chooseSite, launchApp, openSiteWork, ROOT, shot } from './harness.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const nap = (ms) => new Promise((done) => setTimeout(done, ms))
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => from + index)
const BASE = resolve(ROOT, '.tmp/reader-care')
const WORKS = join(BASE, 'works')
const OUT = join(BASE, 'pictures')
rmSync(BASE, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })

/* ---------- pictures and works ---------- */
const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]); const out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4); return out }
/** A light grey picture with a dark line every 100 rows. */
function grey(width, height) {
  const rows = Buffer.alloc((width + 1) * height)
  for (let y = 0; y < height; y++) rows.fill(y % 100 < 2 ? 90 : 225, y * (width + 1) + 1, (y + 1) * (width + 1))
  const head = Buffer.alloc(13); head.writeUInt32BE(width); head.writeUInt32BE(height, 4); head[8] = 8
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows, { level: 1 })), chunk('IEND', Buffer.alloc(0))])
}
const STRIP = [[800, 2600], [800, 3100], [800, 1900], [800, 2800]]
const BOOK = range(1, 9).map(() => [700, 1000])
/** A PDF with one long page: a line every 100 points. */
function longPdf(width, height) {
  const draw = range(0, Math.floor(height / 100)).map((line) => `0 ${height - line * 100} ${width} 3 re f`).join('\n')
  const parts = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Contents 4 0 R /Resources << >> >>`, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`]
  let text = '%PDF-1.4\n'
  const at = parts.map((part, index) => { const from = text.length; text += `${index + 1} 0 obj\n${part}\nendobj\n`; return from })
  const table = text.length
  text += `xref\n0 ${parts.length + 1}\n0000000000 65535 f \n${at.map((from) => `${String(from).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${parts.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`
  return Buffer.from(text, 'latin1')
}
/** A series of the library; `sizes` are the pictures of each chapter. */
function work(id, title, count, sizes, more = {}) {
  const rootPath = join(WORKS, id)
  for (const n of range(1, Math.min(count, 12))) {
    mkdirSync(join(rootPath, `Chapter ${n}`), { recursive: true })
    sizes.forEach(([width, height], index) => writeFileSync(join(rootPath, `Chapter ${n}`, `${String(index + 1).padStart(3, '0')}.png`), grey(width, height)))
  }
  const chapters = range(1, count).map((n) => ({ key: String(n), number: n, label: `Chapter ${n}`, file: `Chapter ${(n - 1) % 12 + 1}`, kind: 'images', variants: [] }))
  return { id, title, rootPath, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', chapters, addedAt: Date.now(), ...more }
}

/* ---------- the app ---------- */
const errors = []
let running = null
/** The app with these works; `at` is where the first one was left, and it is opened there. */
async function open(works, { at, read = {}, prefs = { mode: 'spread', fit: 'height', zoom: 1 }, size = [1500, 940], env = {}, sites = [] } = {}) {
  const userData = join(BASE, `userdata-${Math.random().toString(36).slice(2, 8)}`)
  mkdirSync(userData, { recursive: true })
  const progress = at ? { [works[0].id]: { page: 1, variant: null, updatedAt: Date.now(), ...at } } : {}
  if (works.length) writeFileSync(join(userData, 'library.json'), JSON.stringify({ version: 1, series: works, progress, read, bookmarks: {}, followed: [], readerPrefs: prefs }))
  if (sites.length) writeFileSync(join(userData, 'sites.json'), JSON.stringify({ version: 1, sites }))
  const { app, page } = await launchApp({ userData, env: { MANGA_SHELF_PICTURES_TO: OUT, MANGA_SHELF_SOURCES_OFF: '1', ...env } })
  running = app
  page.on('pageerror', (error) => errors.push(error.message))
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await app.evaluate(({ BrowserWindow }, box) => BrowserWindow.getAllWindows()[0].setContentSize(...box), size)
  if (at) { await page.click('#resume'); await shown(page) }
  const file = () => JSON.parse(readFileSync(join(userData, 'library.json'), 'utf8'))
  /** What the library says about a work, once it had time to be written. */
  const kept = async (id = works[0].id, wait = 1500) => { await nap(wait); const library = file(); return { progress: library.progress[id], read: library.read[id] ?? [], bookmarks: library.bookmarks[id] ?? [], series: library.series.find((entry) => entry.id === id) } }
  return { app, page, kept, file }
}
/** Pages are on screen, of a strip or of a spread, and nothing turns. */
const shown = (page) => page.waitForFunction(() => {
  const strip = [...document.querySelectorAll('.vpage img, .vpage canvas')], spread = [...document.querySelectorAll('#spread .page-button:not(.end-card)')]
  return (strip.length ? strip.every((picture) => picture.tagName === 'CANVAS' || (picture.complete && picture.naturalWidth)) : spread.length > 0 && spread.every((box) => box.querySelector('canvas, img'))) && !document.querySelector('.flip-leaf')
}, null, { timeout: 20000 })
const look = (page) => page.evaluate(() => {
  const root = document.querySelector('.reader-viewport')
  const line = root.getBoundingClientRect().top + root.clientHeight * 0.35
  let on = null
  for (const box of document.querySelectorAll('.vpage')) { const { top, height } = box.getBoundingClientRect(); if (line >= top && line < top + height) on = { chapter: box.closest('[data-chapter]').getAttribute('aria-label').replace(/^Chapter /, ''), page: Number(box.dataset.page), share: (line - top) / height, row: line - top, top } }
  return { top: root.scrollTop, height: root.clientHeight, whole: root.scrollHeight, on, title: document.querySelector('#reader-title, #source-reader-title')?.textContent, spread: document.querySelector('#spread')?.dataset.pages, quiet: document.querySelector('.reader').classList.contains('is-quiet') }
})
const settled = async (page, wait = 450) => { let last = -1; for (let i = 0; i < 80; i++) { await nap(60); const { top } = await look(page); if (top === last) break; last = top } await nap(wait) }
/** Notches of the wheel, downwards or (less than nothing) upwards. */
const wheel = async (page, notches, pause = 80) => { for (let i = 0; i < Math.abs(notches); i++) { await page.mouse.wheel(0, 120 * Math.sign(notches)); await nap(pause) } }
const parts = []
const part = (name, run) => parts.push([name, run])

/* ---------- what counts as read ---------- */
part('marks', async () => {
  const { page, kept } = await open([work('peek', 'Peek', 12, STRIP)], { at: { chapterKey: '10' } })
  await page.mouse.move(750, 420)
  await wheel(page, 3)
  await settled(page)
  await wheel(page, -1)
  await settled(page)
  let library = await kept()
  ok(library.read.length === 0, `looking into chapter 10 and scrolling up a little marks nothing as read (${library.read.join()})`)
  await wheel(page, -9)
  await settled(page)
  ok((await look(page)).title === 'Chapter 9', 'scrolling further up shows the end of chapter 9')
  await wheel(page, 12)
  await settled(page)
  library = await kept()
  ok(library.progress.chapterKey === '10' && library.read.length === 0, `and a look at its last lines does not make it read (${library.read.join()})`)
  // Up to its start, and down through it.
  await wheel(page, -12)
  await page.keyboard.press('Home')
  await settled(page)
  ok((await look(page)).title === 'Chapter 9' && (await kept()).read.length === 0, 'Home goes to the start of chapter 9')
  await wheel(page, 90, 30)
  await settled(page)
  library = await kept()
  ok(library.read.join() === '9', `read from its start to its end it is marked (${library.read.join()})`)
  // Left with N close to its end, when the next one hangs below already.
  const before = await look(page)
  await page.evaluate(() => { const [box] = [...document.querySelectorAll('.strip-chapter[aria-label="Chapter 10"] .vpage')].slice(-1); const root = document.querySelector('.reader-viewport'); root.scrollTop += box.getBoundingClientRect().top - 60 })
  await settled(page)
  await page.waitForFunction(() => document.querySelector('.strip-chapter[aria-label="Chapter 11"] .vpage'), null, { timeout: 8000 })
  await page.keyboard.press('n')
  await page.waitForFunction(() => document.querySelector('#reader-title')?.textContent === 'Chapter 11')
  library = await kept()
  ok(before.title === 'Chapter 10' && library.read.join() === '9', `a chapter left with N before its end is not read (${library.read.join()})`)
})

part('back', async () => {
  const { page, kept } = await open([work('book', 'Real Book', 3, BOOK), work('peek', 'Peek', 3, STRIP)], { at: { chapterKey: '2' } })
  const on = async (chapter, pages) => { await page.waitForFunction(([title, wanted]) => document.querySelector('#reader-title')?.textContent === title && document.querySelector('#spread')?.dataset.pages === wanted && !document.querySelector('.flip-leaf'), [`Chapter ${chapter}`, pages], { timeout: 8000 }); await nap(250) }
  await on(2, '1,2')
  await page.mouse.move(750, 420)
  await wheel(page, -1)
  await on(1, '9')
  let library = await kept()
  ok(library.progress.chapterKey === '2' && library.read.length === 0, `one notch back from the first pages shows the end of the chapter before; that is not reading it, and the place stays (chapter ${library.progress.chapterKey}, read: ${library.read.join()})`)
  await page.keyboard.press('ArrowLeft')
  await on(2, '1,2')
  ok((await kept()).read.length === 0, 'nor is going on from there')
  await page.keyboard.press('p')
  await on(1, '1,2')
  for (const pages of ['3,4', '5,6', '7,8', '9']) { await wheel(page, 1); await on(1, pages) }
  library = await kept()
  ok(library.read.join() === '1', `turned from its first pages to its last it is read (${library.read.join()})`)
  // Begun in the strip and finished in pages.
  await page.keyboard.press('Escape')
  await page.click('#home')
  await page.click('.series-card:has-text("Peek")')
  await page.click('[data-chapter="1"]')
  await page.waitForSelector('.vertical-pages.is-strip')
  await shown(page)
  await page.keyboard.press('End')
  await settled(page)
  await wheel(page, 14)
  await settled(page)
  ok((await look(page)).title === 'Chapter 2', 'a strip goes on into chapter 2')
  await page.click('button[title="Double page"]')
  await page.waitForSelector('#spread')
  await shown(page)
  await page.keyboard.press('End')
  await nap(500)
  library = await kept('peek')
  ok(library.read.join() === '1,2', `begun in the strip and ended in pages, chapter 2 is read as well (${library.read.join()})`)
})

/* ---------- going somewhere else while a turn waits for its pages ---------- */
part('jump', async () => {
  const { page, kept } = await open([work('jump', 'Jump', 3, BOOK)], { at: { chapterKey: '1' } })
  /** Keys pressed so quickly that the pages of the turn cannot be drawn in between. */
  const press = (...keys) => page.evaluate((all) => { for (const key of all) document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })) }, keys)
  await press('ArrowLeft', 'End')
  await nap(1200)
  ok((await look(page)).spread === '9', `End pressed while a turn waits goes to the end and stays there (${(await look(page)).spread})`)
  await press('ArrowRight', 'Home')
  await nap(1200)
  ok((await look(page)).spread === '1,2', `and Home to the start (${(await look(page)).spread})`)
  await press('ArrowLeft', 'n')
  await nap(1200)
  const now = await look(page)
  ok(now.title === 'Chapter 2' && now.spread === '1,2', `N opens the next chapter on its first pages (${now.title}, ${now.spread})`)
  const { progress } = await kept()
  ok(progress.chapterKey === '2' && progress.page === 2, `and that is the place that is kept (chapter ${progress.chapterKey}, page ${progress.page})`)
  await press('ArrowLeft')
  await shown(page)
  await nap(600)
  ok((await look(page)).spread === '3,4', 'a turn on its own turns as always')
})

/* ---------- a chapter of one picture ---------- */
part('one', async () => {
  const { page, kept } = await open([work('one', 'One Picture', 3, [[800, 11_000]]), work('plain', 'Plain Book', 2, BOOK)], { at: { chapterKey: '2' } })
  await page.keyboard.press('Space')
  await settled(page, 100)
  await page.keyboard.press('Space')
  await settled(page)
  await page.keyboard.press('Home')
  await settled(page)
  let now = await look(page)
  ok(now.on.chapter === '2' && now.on.top === 0, `in a chapter of one picture Home goes to its start (${Math.round(now.on.row)} px down it)`)
  const library = await kept()
  ok(library.read.length === 0 && !library.progress.share, 'and nothing is marked as read')
  await page.keyboard.press('End')
  await settled(page)
  now = await look(page)
  ok(now.on.chapter === '2' && now.on.row > 10_000, `End goes to its end (${Math.round(now.on.row)} px down it)`)
  await page.keyboard.press('Escape')
  await page.waitForSelector('#shelf-title, #home')
  // Ordinary pages read downwards: the last mark of the slider is the last page, not its foot.
  await page.click('#home')
  await page.click('.series-card:has-text("Plain Book")')
  await page.click('[data-chapter="1"]')
  await page.waitForSelector('#spread')
  await page.click('button[title="Vertical scroll"]')
  await page.waitForSelector('.vertical-pages')
  await page.click('#reader-view')
  await page.click('.reader-tools button:has-text("Fit width")')
  await page.click('#reader-view')
  await settled(page)
  await page.evaluate(() => { const input = document.querySelector('.page-scrubber-input'); input.value = '9'; input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })) })
  await settled(page)
  const last = await page.evaluate(() => document.querySelector('.strip-chapter .vpage:last-of-type').getBoundingClientRect().top)
  ok(Math.abs(last - 8) < 2, `the slider at the last page brings its top into the window (${Math.round(last)} px)`)
})

/* ---------- the list of chapters ---------- */
part('list', async () => {
  const many = work('many', 'Read Before', 180, STRIP)
  const { page } = await open([many], { at: { chapterKey: '40', page: 2 }, read: { many: range(1, 180).map(String) } })
  const where = () => page.evaluate(() => { const reader = document.querySelector('.reader'); const top = (selector) => Math.round(document.querySelector(selector).getBoundingClientRect().top); return { moves: reader.scrollHeight - reader.clientHeight, at: [reader.scrollTop, top('.reader-chrome'), top('.reader-viewport'), top('.reader-bottom')].join() } })
  const before = await where()
  await page.keyboard.press('c')
  await page.waitForSelector('.chapter-panel')
  await nap(400)
  const during = await where()
  await shot(page, 'reader-care-list')
  ok(during.at === before.at && during.moves === 0, `the page and the bars stay where they are when the list of chapters opens (${before.at} and ${during.at}, ${during.moves} px to scroll)`)
  ok(await page.evaluate(() => { const list = document.querySelector('.chapter-panel ol').getBoundingClientRect(), row = document.querySelector('.panel-chapter[aria-current]').getBoundingClientRect(); return row.top >= list.top && row.bottom <= list.bottom && document.activeElement.matches('.panel-chapter[aria-current]') }), 'the open chapter is in view in it')
})

/* ---------- the wheel and what lies over the page ---------- */
part('wheel', async () => {
  const { page } = await open([work('book', 'Real Book', 3, BOOK), work('peek', 'Peek', 3, STRIP)], { at: { chapterKey: '1' }, size: [1100, 700] })
  const sheet = () => page.evaluate(() => { const list = document.querySelector('#reader-help'); return { top: list.scrollTop, most: list.scrollHeight - list.clientHeight } })
  await page.keyboard.press('?')
  await page.waitForSelector('#reader-help[open]')
  await page.mouse.move(550, 400)
  await wheel(page, 3, 500)
  let now = await look(page), at = await sheet()
  ok(now.spread === '1,2', `the wheel over the sheet of keys leaves the pages behind it alone (${now.spread})`)
  ok(at.most < 2 || at.top > at.most - 2, `and scrolls the sheet (${Math.round(at.top)} of ${at.most})`)
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.querySelector('#reader-help[open]'))
  await wheel(page, 1)
  await page.waitForFunction(() => document.querySelector('#spread')?.dataset.pages === '3,4' && !document.querySelector('.flip-leaf'), null, { timeout: 5000 })
  ok(true, 'once it is closed the wheel turns pages again')
  await page.mouse.click(550, 350, { button: 'right' })
  await page.waitForSelector('[role=menu]')
  const menu = await page.locator('[role=menu]').boundingBox()
  await page.mouse.move(menu.x + 30, menu.y + 20)
  await wheel(page, 2, 500)
  now = await look(page)
  ok(now.spread === '3,4', `over the open menu of a page it turns nothing (${now.spread})`)
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.querySelector('[role=menu]'))
  await page.keyboard.press('Escape')
  await page.click('#home')
  await page.click('.series-card:has-text("Peek")')
  await page.click('[data-chapter="2"]')
  await page.waitForSelector('.vertical-pages')
  await shown(page)
  await settled(page)
  await page.keyboard.press('?')
  await page.waitForSelector('#reader-help[open]')
  await wheel(page, 3, 400)
  now = await look(page)
  ok(now.top === 0, `a strip behind the sheet of keys stays too (${now.top})`)
})

/* ---------- closing the window ---------- */
part('close', async () => {
  const { app, page, file } = await open([work('peek', 'Peek', 12, STRIP)], { at: { chapterKey: '3' } })
  await page.mouse.move(750, 420)
  // Never a pause of a second.
  for (let i = 0; i < 26; i++) { await page.mouse.wheel(0, 240); await nap(500); if (i === 24) ok((file().progress.peek.page ?? 1) > 1, `the place is kept now and then while somebody reads on without a pause (page ${file().progress.peek.page})`) }
  const now = await look(page)
  const closed = app.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].close() })
  await closed
  await nap(300)
  const left = file().progress.peek
  ok(left.chapterKey === now.on.chapter && left.page === now.on.page && Math.abs((left.share ?? 0) - now.on.share) < 0.02, `closing the window in the middle of it keeps the place: chapter ${left.chapterKey}, page ${left.page}, ${left.share} (it was at ${now.on.chapter}, ${now.on.page}, ${now.on.share.toFixed(3)})`)
})

/* ---------- the menu of a page at the border of two chapters ---------- */
part('menu', async () => {
  const { page, kept } = await open([work('peek', 'Peek', 3, STRIP)], { at: { chapterKey: '1' } })
  await page.keyboard.press('End')
  await settled(page)
  await page.waitForFunction(() => document.querySelector('.strip-chapter[aria-label="Chapter 2"] .vpage img')?.naturalWidth, null, { timeout: 8000 })
  await page.mouse.move(750, 420)
  await wheel(page, 5)
  await settled(page)
  const second = () => page.evaluate(() => { const { top } = document.querySelector('.strip-chapter[aria-label="Chapter 2"] .vpage').getBoundingClientRect(); return top })
  ok((await look(page)).title === 'Chapter 1' && await second() < 900, 'the end of chapter 1 and the start of chapter 2 are on screen')
  const under = Math.round(await second()) + 40
  await page.mouse.click(750, under, { button: 'right' })
  await page.click('[data-testid=page-bookmark]')
  let library = await kept()
  ok(library.bookmarks.length === 1 && library.bookmarks[0].chapterKey === '2' && library.bookmarks[0].page === 1, `a bookmark goes to the page under the mouse, also when it is of the next chapter (chapter ${library.bookmarks[0]?.chapterKey}, page ${library.bookmarks[0]?.page})`)
  await page.mouse.click(750, under, { button: 'right' })
  ok(await page.textContent('[data-testid=page-bookmark]') === 'Remove bookmark', 'and the menu knows it there')
  await page.keyboard.press('Escape')
  await page.mouse.click(750, 100, { button: 'right' })
  ok(await page.textContent('[data-testid=page-bookmark]') === 'Bookmark this page', 'the page above has none')
  await page.keyboard.press('Escape')
})

/** From the reader to the page of its work, wherever it was opened from. */
const workPage = async (page, id) => {
  await page.keyboard.press('Escape')
  await page.waitForSelector('#home')
  await page.click('#home')
  await page.locator(`[data-focus-key="series-${id}"]`).first().click()
  await page.waitForSelector('#shelf-title')
}

/* ---------- bookmarks inside a long picture ---------- */
part('bookmarks', async () => {
  const LONG = [[400, 6000], [400, 6000], [400, 6000]]
  const { page, kept } = await open([work('long', 'Long', 3, LONG)], { at: { chapterKey: '1' } })
  await page.mouse.move(750, 420)
  const pressed = () => page.getAttribute('#bookmark', 'aria-pressed')
  await wheel(page, 14)
  await settled(page)
  const first = await look(page)
  await page.keyboard.press('b')
  ok(await page.waitForFunction(() => document.querySelector('#bookmark')?.getAttribute('aria-pressed') === 'true', null, { timeout: 3000 }).then(() => true, () => false), `B marks the place, ${Math.round(first.on.share * 100)} % down the first picture`)
  await wheel(page, 25)
  await settled(page)
  ok(await pressed() === 'false' && (await look(page)).on.page === 1, 'further down the same picture there is none')
  const second = await look(page)
  await page.keyboard.press('b')
  let library = await kept()
  ok(library.bookmarks.length === 2 && library.bookmarks.every((mark) => mark.page === 1), `so a second one can stand there (${library.bookmarks.map((mark) => `${mark.page}: ${mark.share}`).join(', ')})`)
  await page.keyboard.press('End')
  await settled(page)
  await workPage(page, 'long')
  await page.waitForSelector('#bookmarks')
  const listed = (await page.locator('#bookmarks .chapter-label').allTextContents()).map((text) => text.trim())
  ok(listed.length === 2 && listed.every((text) => /^Chapter 1 · \d+%$/.test(text)), `they are listed by how far into the chapter they are: ${listed.join(', ')}`)
  for (const [index, place] of [[1, second], [0, first]]) {
    await page.locator('#bookmarks .chapter-button').nth(index).click()
    await shown(page)
    await settled(page)
    const now = await look(page)
    ok(now.on.page === place.on.page && Math.abs(now.on.row - place.on.row) < 3, `and opens where it was made: ${place.on.row.toFixed(0)} and ${now.on.row.toFixed(0)} px down the picture`)
    ok(await page.waitForFunction(() => document.querySelector('#bookmark')?.getAttribute('aria-pressed') === 'true', null, { timeout: 3000 }).then(() => true, () => false), 'with its bookmark set')
    if (index) { await page.keyboard.press('Escape'); await page.waitForSelector('#bookmarks') }
  }
  await page.keyboard.press('b')
  library = await kept()
  ok(library.bookmarks.length === 1 && Math.abs(library.bookmarks[0].share - second.on.share) < 0.001, 'B there takes away only this one')
})

/* ---------- a chapter that cannot be opened ---------- */
part('broken', async () => {
  const tower = work('tower', 'Tower', 4, STRIP)
  rmSync(join(tower.rootPath, 'Chapter 2'), { recursive: true })
  writeFileSync(join(tower.rootPath, 'Chapter 2.cbz'), 'no archive')
  tower.chapters[1] = { ...tower.chapters[1], file: 'Chapter 2.cbz', kind: 'zip' }
  const { page, kept } = await open([tower], { at: { chapterKey: '1' } })
  await page.mouse.move(750, 420)
  let seen = false
  for (let press = 0; press < 40 && (await look(page)).title !== 'Chapter 3'; press++) {
    await page.keyboard.press('Space')
    await settled(page, 120)
    // Its words in the middle of the window, once: this is what a person meets.
    const at = seen ? null : await page.evaluate(() => document.querySelector('.strip-waiting[role=alert]')?.getBoundingClientRect().top ?? null)
    if (at !== null && at > 0 && at < 500) { seen = true; await shot(page, 'reader-care-broken') }
  }
  ok((await look(page)).title === 'Chapter 3', 'Space goes on behind a chapter that did not open')
  const between = await page.locator('.strip-chapter[aria-label="Chapter 2"] .strip-waiting').textContent()
  ok(/Chapter 2 did not open/.test(between), `which says so in its place: "${between}"`)
  await settled(page, 1200)
  let library = await kept()
  for (let i = 0; i < 80 && !(library.progress?.chapterKey === '3' && library.read.join() === '1'); i++) { await nap(100); library = await kept('tower', 0) }
  ok(library.progress.chapterKey === '3' && library.read.join() === '1', `the place goes along, and only what was read is marked (chapter ${library.progress.chapterKey}, read ${library.read.join()})`)
  await wheel(page, -60, 30)
  await settled(page)
  ok((await look(page)).title === 'Chapter 1', 'and the way back leads past it too')
  await workPage(page, 'tower')
  await page.locator('.chapter-button[data-chapter="1"]').click()
  await shown(page)
  await page.keyboard.press('n')
  await page.waitForSelector('[data-testid=reader-error]')
  await page.keyboard.press('n')
  ok(await page.waitForFunction(() => document.querySelector('#reader-title')?.textContent === 'Chapter 3', null, { timeout: 5000 }).then(() => true, () => false), 'N leads past it as well')
})

/* ---------- keys ---------- */
part('keys', async () => {
  const { page } = await open([work('peek', 'Peek', 12, STRIP), work('book', 'Real Book', 3, BOOK)], { at: { chapterKey: '5' } })
  // At the very top, up goes on into the chapter before.
  await page.mouse.move(750, 420)
  await wheel(page, -1)
  await page.waitForFunction(() => document.querySelector('.strip-chapter')?.getAttribute('aria-label') === 'Chapter 4', null, { timeout: 5000 }).catch(() => {})
  await wheel(page, -8)
  await settled(page)
  ok((await look(page)).title === 'Chapter 4', `the wheel goes up into the chapter before, also from the very top of one just opened (${(await look(page)).title})`)
  await page.keyboard.press('n')
  await page.waitForFunction(() => document.querySelector('#reader-title')?.textContent === 'Chapter 5')
  await page.keyboard.press('n')
  await page.waitForFunction(() => document.querySelector('#reader-title')?.textContent === 'Chapter 6')
  await settled(page)
  await page.keyboard.down('ArrowUp')
  await nap(1500)
  await page.keyboard.up('ArrowUp')
  await settled(page)
  ok((await look(page)).title === 'Chapter 5', `and so does the Up key (${(await look(page)).title})`)
  // The slider, used with the mouse: afterwards the keys belong to the page again.
  await page.keyboard.press('Home')
  await settled(page)
  const slide = async (to) => {
    await page.mouse.move(750, 930)
    await page.waitForFunction(() => !document.querySelector('.reader').classList.contains('is-quiet'))
    await nap(300)
    const track = await page.locator('.page-scrubber-input').boundingBox()
    const y = track.y + track.height / 2
    await page.mouse.move(track.x + track.width * 0.9, y)
    await page.mouse.down()
    await page.mouse.move(track.x + track.width * to, y, { steps: 6 })
    await page.mouse.up()
    await settled(page)
    await page.mouse.move(750, 420)
  }
  await slide(0.5)
  const middle = await look(page)
  await page.keyboard.press('Space')
  await settled(page)
  const further = await look(page)
  ok(middle.top > 2000 && further.top > middle.top + 500, `after the slider was used Space goes on (${Math.round(middle.top)} to ${Math.round(further.top)})`)
  await page.keyboard.down('ArrowDown')
  await nap(600)
  await page.keyboard.up('ArrowDown')
  await settled(page)
  const down = await look(page)
  ok(down.top > further.top + 200, `and Down goes down (${Math.round(further.top)} to ${Math.round(down.top)})`)
  await page.keyboard.press('n')
  await page.waitForFunction(() => document.querySelector('#reader-title')?.textContent === 'Chapter 6', null, { timeout: 3000 }).catch(() => {})
  ok((await look(page)).title === 'Chapter 6', 'and N to the next chapter')
  // From the keyboard the slider still moves by its own keys.
  await page.keyboard.press('Home')
  await settled(page)
  await page.focus('.page-scrubber-input')
  const start = (await look(page)).top
  for (let i = 0; i < 4; i++) { await page.keyboard.press('ArrowRight'); await nap(80) }
  await settled(page)
  ok((await look(page)).top > start + 100 && await page.evaluate(() => document.activeElement.matches('.page-scrubber-input')), 'reached with the keyboard, the slider keeps its own keys')
  // The arrows of the dock keep the dock.
  await page.mouse.move(750, 420)
  await page.keyboard.press('Home')
  await settled(page)
  await page.mouse.move(750, 930)
  await nap(300)
  const next = await page.locator('#next').boundingBox()
  await page.mouse.move(next.x + 20, next.y + 20)
  // Counted from the start of the chapter: the ones above it are let go of on the way.
  const gone = () => page.evaluate(() => Math.round(-document.querySelector('.strip-chapter[aria-label="Chapter 6"] .vpage').getBoundingClientRect().top))
  const seen = []
  for (let i = 0; i < 3; i++) { await page.mouse.down(); await page.mouse.up(); await nap(700); seen.push(`${(await look(page)).quiet ? 'hidden' : 'there'} ${await gone()}`) }
  ok(!seen.join().includes('hidden') && await gone() > 2300, `the dock stays under the mouse while its arrows are pressed (${seen.join(', ')})`)
  // Letters with the Arabic layout: Windows sends the Arabic letter, the key is the same.
  await page.keyboard.press('Escape')
  await page.waitForSelector('#shelf-title, #home')
  await page.click('#home')
  await page.click('.series-card:has-text("Real Book")')
  await page.click('[data-chapter="1"]')
  await page.waitForSelector('#spread')
  await shown(page)
  const press = (key, code, shiftKey = false) => page.evaluate((init) => (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true })), { key, code, shiftKey })
  await press('ى', 'KeyN')
  await page.waitForFunction(() => document.querySelector('#reader-title')?.textContent === 'Chapter 2', null, { timeout: 3000 }).catch(() => {})
  ok((await look(page)).title === 'Chapter 2', 'N works while the Arabic keyboard is on')
  await press('لا', 'KeyB')
  await nap(200)
  ok(await page.getAttribute('#bookmark', 'aria-pressed') === 'true', 'and B')
  await press('ؤ', 'KeyC')
  await nap(300)
  const listed = await page.locator('.chapter-panel').count()
  await press('ؤ', 'KeyC')
  await nap(300)
  ok(listed === 1 && await page.locator('.chapter-panel').count() === 0, 'and C, which opens the list of chapters and closes it')
  await press('؟', 'Slash', true)
  await nap(300)
  ok(await page.locator('#reader-help[open]').count() === 1, 'and the question mark')
})

/* ---------- a long page of a PDF ---------- */
part('pdf', async () => {
  const rootPath = join(WORKS, 'scroll')
  mkdirSync(rootPath, { recursive: true })
  writeFileSync(join(rootPath, 'Chapter 1.pdf'), longPdf(800, 14_000))
  const scroll = { id: 'scroll', title: 'Pdf Scroll', rootPath, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: Date.now(), chapters: [{ key: '1', number: 1, label: 'Chapter 1', file: 'Chapter 1.pdf', variants: [] }] }
  const { app, page } = await open([scroll], { at: { chapterKey: '1' } })
  await page.waitForSelector('.vertical-pages.is-strip')
  await page.mouse.move(750, 420)
  await wheel(page, 30, 40)
  await settled(page, 900)
  await page.mouse.click(750, 420, { button: 'right' })
  await page.click('[data-testid=page-copy]')
  await page.waitForSelector('[data-testid=notice]:has-text("Copied.")', { timeout: 20000 })
  const { height } = await look(page)
  const copied = await app.evaluate(({ nativeImage }, path) => { const image = nativeImage.createFromPath(path); const { width, height } = image.getSize(); const pixels = image.toBitmap(); const lines = []; for (let y = 1; y < height; y++) if (pixels[(y * width + width / 2) * 4] < 128 && pixels[((y - 1) * width + width / 2) * 4] >= 128) lines.push(y); return { width, height, lines } }, join(OUT, 'copied.png'))
  const apart = copied.lines.slice(1).map((line, index) => (line - copied.lines[index]) * 800 / copied.width)
  ok(copied.width >= 800 && Math.abs(copied.height / copied.width - height / 800) < 0.01, `a part copied from a long page of a PDF is as sharp as on screen (${copied.width} x ${copied.height})`)
  ok(apart.length > 5 && apart.every((way) => Math.abs(way - 100) < 1.5), `and in its shape, also across the pieces it is drawn in (${apart.map(Math.round).join()})`)
})

/* ---------- from a site ---------- */
const NAMES = { 1: 'فالكونيا', 2: 'خيال', 3: 'المحارب الذي لا يموت أبداً مهما طال الطريق وابتعدت النهاية عنه', 4: 'Rain', 5: '' }
const scans = {
  ...Object.fromEntries(['river-b', 'river-e'].map((slug) => [slug, Object.fromEntries(range(1, 6).map((n) => [n, [...STRIP, ...STRIP]]))])),
  'paper-c': Object.fromEntries(range(1, 9).map((n) => [n, BOOK])),
  'notice-d': { 1: [[800, 2392], ...range(1, 9).map(() => [800, 1160])], 2: BOOK },
  'tower-f': Object.fromEntries(range(1, 4).map((n) => [n, [[400, 6000], [400, 6000]]]))
}
const server = createServer((request, response) => {
  if (server.down) return request.socket.destroy()
  const { pathname } = new URL(request.url, 'https://fake-site.com')
  const html = (body) => { response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); response.end(`<html><head><meta property="og:site_name" content="Fake Site"></head><body>${body}</body></html>`) }
  const png = (picture) => { response.writeHead(200, { 'content-type': 'image/png' }); response.end(picture) }
  if (pathname.startsWith('/covers/')) return png(grey(200, 300))
  const scan = /^\/scans\/([\w-]+)\/(\d+)\/(\d+)\.png$/.exec(pathname)
  if (scan) return void setTimeout(() => png(grey(...scans[scan[1]][scan[2]][scan[3] - 1])), scan[1].startsWith('river') ? 400 : 60)
  const [, , slug, chapter] = pathname.split('/')
  if (pathname === '/') return html([...Object.keys(scans), ...range(1, 9).map((n) => `other-${n}`)].map((work) => `<div><a href="/comic/${work}/"><img src="/covers/${work}.png" alt="${work}"></a><h3><a href="/comic/${work}/">${work}</a></h3></div>`).join(''))
  if (!scans[slug]) { response.writeHead(404); return response.end() }
  if (!chapter && server.slow) return void setTimeout(() => response.destroy(), server.slow)
  // The second chapter of this one is broken on the site.
  if (slug === 'tower-f' && chapter === 'chapter-2') { response.writeHead(500); return response.end() }
  if (chapter) return html(`<h1>${slug}</h1><div>${scans[slug][chapter.replace('chapter-', '')].map((_, index) => `<p><img src="/scans/${slug}/${chapter.replace('chapter-', '')}/${index + 1}.png"></p>`).join('')}</div>`)
  return html(`<div><img src="/covers/${slug}.png" alt="${slug}"><h1>${slug}</h1></div><ul>${Object.keys(scans[slug]).reverse().map((n) => `<li><a href="/comic/${slug}/chapter-${n}/">Chapter ${n}${slug === 'paper-c' && NAMES[n] ? ` - ${NAMES[n]}` : ''}</a></li>`).join('')}</ul>`)
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const site = {
  sites: [{ id: 'custom:fake-site.com', name: 'Fake Site', baseUrl: 'https://fake-site.com', language: 'ar', recipe: { render: [], works: 'comic/*', list: '/?page={n}', search: null } }],
  env: { MANGA_SHELF_FAKE_SITE: `http://127.0.0.1:${server.address().port}`, MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0' }
}
async function visit(slug, chapter) {
  const opened = await open([], site)
  const { page } = opened
  await page.click('[data-testid=topbar-browse]')
  await chooseSite(page, 'Fake Site')
  await openSiteWork(page, slug)
  await page.locator('.source-chapter-open', { hasText: new RegExp(`Chapter ${chapter}(?!\\d)`) }).first().click()
  await page.waitForSelector('.source-reader')
  return opened
}

/**
 * On every frame: the shape of each picture in the window against its own, and whether a box waits for its real height. What
 * lies on the reading line while the strip rests and one still waits is noted: from outside that moment is easily missed.
 */
const watch = (page) => page.evaluate(() => {
  window.__bent = []
  window.__waited = 0
  window.__before = null
  let last = '', same = 0, wheel = 0
  const root = document.querySelector('.reader-viewport')
  root.addEventListener('wheel', () => { wheel = performance.now(); window.__before = null }, { passive: true })
  const tick = () => {
    const view = root.getBoundingClientRect()
    if (root.querySelector('.vpage-sheet[style*="height"]')) {
      window.__waited++
      const line = window.__onLine(), now = JSON.stringify(line)
      same = now === last ? same + 1 : 0
      last = now
      if (line && same > 2 && performance.now() - wheel > 120) window.__before = line
    }
    for (const image of root.querySelectorAll('.vpage img.source-reader-image')) {
      if (!image.complete || !image.naturalWidth) continue
      const { top, bottom, width, height } = image.getBoundingClientRect()
      if (bottom < view.top + 20 || top > view.bottom - 20) continue
      const own = image.naturalHeight / image.naturalWidth
      const stretch = getComputedStyle(image).objectFit === 'fill' ? height / width / own : 1
      if (Math.abs(stretch - 1) > 0.02) window.__bent.push(`${image.closest('[data-chapter]').getAttribute('aria-label')} page ${image.dataset.page} x${stretch.toFixed(2)}`)
    }
    requestAnimationFrame(tick)
  }
  tick()
})
const bent = async (page, label) => {
  const frames = await page.evaluate(() => window.__bent.splice(0))
  ok(!frames.length, `${label} (${frames.length} frames${frames.length ? `: ${[...new Set(frames)].slice(0, 4).join('; ')}` : ''})`)
}
/** What lies on the reading line: the picture, and how far above its foot the line is, in the picture's own rows. */
const findLine = (page) => page.evaluate(() => {
  window.__onLine = () => {
    const root = document.querySelector('.reader-viewport')
    const y = root.getBoundingClientRect().top + root.clientHeight * 0.35
    for (const image of document.querySelectorAll('.vpage img.source-reader-image')) {
      const box = image.closest('.vpage').getBoundingClientRect(), at = image.getBoundingClientRect()
      if (box.top <= y && box.bottom > y && image.naturalWidth) return { page: `${image.closest('[data-chapter]').getAttribute('aria-label')}, page ${image.dataset.page}`, foot: (at.bottom - y) * image.naturalWidth / at.width }
    }
    return null
  }
})
const strip = async (slug, chapter) => {
  const { page } = await visit(slug, chapter)
  await page.waitForSelector('.vertical-pages.is-strip', { timeout: 15000 })
  await shown(page)
  await settled(page, 900)
  await page.mouse.move(750, 420)
  await wheel(page, 3)
  await settled(page, 600)
  await findLine(page)
  await watch(page)
  return page
}

// Up into chapters whose pictures are still on their way, and nobody knows how high they are.
part('up', async () => {
  let page = await strip('river-b', 5)
  await page.keyboard.down('ArrowUp')
  await nap(6500)
  await shot(page, 'reader-care-up')
  await page.keyboard.up('ArrowUp')
  await settled(page, 900)
  await bent(page, 'pictures keep their shape while Up is held through pages that are still loading')
  ok(['Chapter 3', 'Chapter 4'].includes((await look(page)).title), `it went up into the chapters before (${(await look(page)).title})`)
  await running.close()
  // The wheel's last movement ends by itself. A moment later what waited is laid anew, and what is read stays where it is. On a
  // busy PC nothing may wait any more by then: once more.
  let before = null, rests = null
  for (let turn = 0; turn < 4 && !before; turn++) {
    if (turn) await running.close()
    page = await strip('river-e', 5)
    await wheel(page, -110, 40)
    await shot(page, 'reader-care-up-wheel')
    await settled(page, 900)
    ;[before, rests] = await page.evaluate(() => [window.__before, window.__onLine()])
  }
  ok(await page.evaluate(() => window.__waited) > 20, `pages above wait with their height while the wheel moves (${await page.evaluate(() => window.__waited)} frames)`)
  await bent(page, 'and show their pictures in their own shape')
  ok(before && rests?.page === before.page && Math.abs(before.foot - rests.foot) < 3, `when they get it, what is read stays on its line (${before?.page}, ${before?.foot.toFixed(0)} and ${rests?.foot.toFixed(0)} rows above its foot)`)
  ok(await page.evaluate(() => !document.querySelector('.vpage-sheet[style*="height"]')), 'and none waits any more')
})

part('site', async () => {
  const { page, file } = await visit('paper-c', 2)
  await page.waitForSelector('#spread')
  await shown(page)
  await nap(600)
  await page.click('#reader-chapters')
  await page.waitForSelector('.panel-chapter')
  await nap(300)
  const rows = await page.evaluate(() => [...document.querySelectorAll('.panel-chapter')].map((row) => {
    const name = row.querySelector('small')
    if (!name) return { text: row.textContent }
    // Where the ink of the number ends and the ink of the name begins, whichever way the name is written.
    const ink = (node) => { const area = document.createRange(); area.selectNodeContents(node); return area.getBoundingClientRect() }
    const words = ink(name), label = document.createRange()
    const text = document.createTreeWalker(row, NodeFilter.SHOW_TEXT).nextNode()
    label.setStart(text, 0); label.setEnd(text, text.data.trimEnd().length)
    return { text: row.textContent, gap: Math.max(words.left, name.getBoundingClientRect().left) - label.getBoundingClientRect().right, fits: name.scrollWidth <= name.clientWidth + 1 || getComputedStyle(name).direction === 'rtl' }
  }))
  await shot(page, 'reader-care-names')
  ok(rows.length === 9 && rows.slice(0, 4).every(({ gap }) => gap >= 5), `a name stands apart from its number, Arabic or not (${rows.slice(0, 4).map(({ gap }) => Math.round(gap)).join()} px)`)
  ok(/^Chapter 1\s+فالكونيا/.test(rows[0].text), `and is read apart from it: ${rows[0].text}`)
  ok(rows[2].fits, 'a long Arabic name is cut at its end, not at its beginning')
  await page.keyboard.press('Escape')
  await nap(1200)
  // Offline: the next chapter does not open, and the wheel over the message goes nowhere.
  server.down = true
  await page.keyboard.press('n')
  await page.waitForSelector('.reader-error', { timeout: 40000 })
  const said = await page.textContent('.reader-error')
  await page.mouse.move(750, 600)
  const titles = []
  for (let i = 0; i < 3; i++) { await wheel(page, 1); await nap(600); titles.push((await look(page)).title) }
  ok(titles.every((title) => title.startsWith('Chapter 3')), `the wheel over the message of a chapter that did not open stays there (${titles.join(', ')})`)
  ok(!said.includes('add the manga'), `the message speaks of the chapter, not of adding a manga: ${said.slice(0, 120)}`)
  server.down = false
  await page.click('#reader-retry')
  await page.waitForSelector('#spread')
  await shown(page)
  await nap(1200)
  ok(Object.values(file().progress)[0].chapterKey === '3', 'Try again opens that chapter')
})

part('slow', async () => {
  const address = 'https://fake-site.com/comic/paper-c/'
  const known = {
    id: 'paper', title: 'Paper', rootPath: address, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: Date.now(),
    web: { sourceId: 'custom:fake-site.com', url: address, thumbnail: null, shelved: true, checkedAt: Date.now() },
    chapters: range(1, 9).map((n) => ({ key: String(n), number: n, label: `Chapter ${n}`, file: `${address}chapter-${n}/`, variants: [] }))
  }
  server.slow = 9000
  const { page } = await open([known], { at: { chapterKey: '2' }, ...site })
  ok(await page.locator('#reader-chapters').count() === 1, 'while the site is slow to list its chapters, the list the library has is there')
  await page.keyboard.press('n')
  await page.waitForFunction(() => document.querySelector('#source-reader-title')?.textContent === 'Chapter 3', null, { timeout: 3000 }).catch(() => {})
  ok((await look(page)).title === 'Chapter 3', 'and N goes on by it')
})

part('site-marks', async () => {
  const { page, file } = await visit('tower-f', 1)
  await page.waitForSelector('.vertical-pages.is-strip', { timeout: 15000 })
  await shown(page)
  await settled(page, 900)
  await page.mouse.move(750, 420)
  const pressed = (wanted) => page.waitForFunction((on) => document.querySelector('#bookmark')?.getAttribute('aria-pressed') === on, String(wanted), { timeout: 3000 }).then(() => true, () => false)
  await wheel(page, 14)
  await settled(page, 900)
  const first = await look(page)
  await page.keyboard.press('b')
  ok(await pressed(true), `from a site too, B marks the place, ${Math.round(first.on.share * 100)} % down the first picture`)
  await wheel(page, 25)
  await settled(page, 900)
  ok(await pressed(false), 'and further down the same picture there is none')
  const second = await look(page)
  await page.keyboard.press('b')
  await nap(1500)
  const [marks] = Object.values(file().bookmarks)
  ok(marks?.length === 2 && marks.every((mark) => mark.page === first.on.page), `so a second one stands there (${marks?.map((mark) => `${mark.page}: ${mark.share}`).join(', ')})`)
  for (let press = 0; press < 60 && (await look(page)).title !== 'Chapter 3'; press++) { await page.keyboard.press('Space'); await settled(page, 150) }
  ok((await look(page)).title === 'Chapter 3', 'a chapter the site cannot give does not end the strip')
  await nap(1500)
  let library = file()
  let [work] = library.series
  let keyOf = (label) => work.chapters.find((chapter) => chapter.label === label)?.key
  for (let i = 0; i < 80 && !(library.progress[work.id]?.chapterKey === keyOf('Chapter 3') && library.read[work.id]?.join() === keyOf('Chapter 1')); i++) { await nap(100); library = file() }
  ;[work] = library.series
  keyOf = (label) => work.chapters.find((chapter) => chapter.label === label)?.key
  ok(library.progress[work.id].chapterKey === keyOf('Chapter 3') && library.read[work.id].join() === keyOf('Chapter 1'), `the place goes along, and only what was read is marked (${library.progress[work.id].chapterKey}, ${library.read[work.id].join()})`)
  await page.keyboard.press('Escape')
  await page.click('#source-to-library')
  await page.waitForSelector('#source-to-library[aria-label="Open in library"]')
  await page.click('#source-to-library')
  await page.waitForSelector('#bookmarks')
  await page.locator('#bookmarks .chapter-button').nth(1).click()
  await page.waitForSelector('.source-reader')
  await shown(page)
  await settled(page, 900)
  const now = await look(page)
  ok(now.on.page === second.on.page && Math.abs(now.on.row - second.on.row) < 3 && await pressed(true), `opened from the list it is where it was made: ${second.on.row.toFixed(0)} and ${now.on.row.toFixed(0)} px down the picture`)
})

part('notice', async () => {
  const { page, file } = await visit('notice-d', 1)
  await shown(page)
  await nap(2500)
  const [series] = file().series
  ok(await page.locator('#spread').count() === 1 && series && !series.view?.strip && series.workKind?.kind !== 'manhwa', `an ordinary manga whose chapter begins with one tall notice opens in pages (${JSON.stringify(series?.view ?? null)})`)
})

const wanted = process.argv.slice(2)
for (const [name, run] of parts) {
  if (wanted.length && !wanted.includes(name)) continue
  try { await run() } catch (error) { ok(false, `${name} stopped: ${String(error.message).split('\n').slice(0, 3).join(' ')}`) }
  server.down = false
  server.slow = 0
  await running?.close().catch(() => {})
  running = null
}
server.closeAllConnections()
server.close()
ok(errors.length === 0, `no page errors (${errors.join('; ')})`)
