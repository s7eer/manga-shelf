// Finding one's way in a chapter and back out. A look into another chapter leaves the place where it is and one press leads
// back; a minute of reading there moves it, and the one that was left stays known: in spreads, strips, novels and on a site.
// The slider shows the pages it would go to, G shows all of them, and neither asks a site for more than somebody wants to see.
// Every page is made here in a colour of its own, so a small picture can be told by it. `node ... look slider` runs only those parts.
import { createServer } from 'node:http'
import { crc32, deflateSync } from 'node:zlib'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { launchApp, ROOT, shot, openSitePage } from './harness.mjs'
import { makeZip } from './fixtures.mjs'
import { novelSeries, storyChapter, writeChapters } from './novel-fixtures.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const nap = (ms) => new Promise((done) => setTimeout(done, ms))
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => from + index)
const until = async (check, ms = 8000) => { for (const from = Date.now(); Date.now() - from < ms; await nap(60)) if (await check()) return true; return false }
const BASE = resolve(ROOT, '.tmp/finding-ones-way')
const WORKS = join(BASE, 'works')
rmSync(BASE, { recursive: true, force: true })
mkdirSync(WORKS, { recursive: true })

/* ---------- pages in colours ---------- */
const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]); const out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4); return out }
/** The colour of a page, or of a stretch of a strip: no two of a chapter are alike. */
const colour = (n) => [30 + (n * 67) % 211, 30 + (n * 137) % 197, 30 + (n * 29) % 223]
/** A picture whose rows have the colours `at` gives them. */
function sheet(width, height, at) {
  const lines = new Map()
  const rows = Array.from({ length: height }, (_, y) => {
    const [r, g, b] = at(y)
    const key = `${r},${g},${b}`
    if (!lines.has(key)) lines.set(key, Buffer.from([0, ...Array.from({ length: width }, () => [r, g, b]).flat()]))
    return lines.get(key)
  })
  const head = Buffer.alloc(13); head.writeUInt32BE(width); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 2
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(rows), { level: 1 })), chunk('IEND', Buffer.alloc(0))])
}
const page = (n, width = 420, height = 600) => sheet(width, height, () => colour(n))
/** The number whose colour is nearest, among so many. */
const told = (rgb, count) => range(1, count).map((n) => [n, colour(n).reduce((sum, value, index) => sum + Math.abs(value - rgb[index]), 0)]).sort((a, b) => a[1] - b[1])[0]

const chaptersOf = (count, folders, kind = 'images') => range(1, count).map((n) => ({ key: String(n), number: n, label: `Chapter ${n}`, file: folders(n), kind, variants: [] }))
const workOf = (id, title, rootPath, chapters, more = {}) => ({ id, title, rootPath, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', chapters, addedAt: Date.now(), askedEarlier: true, ...more })
/** A book of `count` chapters with 20 pages each. There are four folders of pages, used in turn. */
function book(id, title, count, more = {}) {
  const rootPath = join(WORKS, 'book')
  for (const n of range(1, 4)) {
    mkdirSync(join(rootPath, `Chapter ${n}`), { recursive: true })
    for (const p of range(1, 20)) writeFileSync(join(rootPath, `Chapter ${n}`, `${String(p).padStart(3, '0')}.png`), page(p))
  }
  return workOf(id, title, rootPath, chaptersOf(count, (n) => `Chapter ${(n - 1) % 4 + 1}`), more)
}
/** Its colour changes every 500 rows, whatever the pieces it is cut into. */
const BAND = 500
const PIECES = [2300, 4100, 900, 3700, 2000]
function tower(id, title, count, more = {}) {
  const rootPath = join(WORKS, 'tower')
  for (const n of range(1, 3)) {
    mkdirSync(join(rootPath, `Chapter ${n}`), { recursive: true })
    let from = 0
    PIECES.forEach((height, index) => { const top = from; writeFileSync(join(rootPath, `Chapter ${n}`, `${index + 1}.png`), sheet(800, height, (y) => colour(1 + Math.floor((top + y) / BAND)))); from += height })
  }
  return workOf(id, title, rootPath, chaptersOf(count, (n) => `Chapter ${(n - 1) % 3 + 1}`), more)
}

/* ---------- the app ---------- */
const errors = []
let running = null
async function open(works, { progress = {}, read = {}, bookmarks = {}, prefs = { mode: 'spread', fit: 'height', zoom: 1 }, size = [1500, 940], env = {}, sites = [], clock = false } = {}) {
  const userData = join(BASE, `userdata-${Math.random().toString(36).slice(2, 8)}`)
  mkdirSync(userData, { recursive: true })
  const places = Object.fromEntries(Object.entries(progress).map(([id, place], index) => [id, { page: 1, variant: null, updatedAt: Date.now() - 60_000 * (index + 1), ...place }]))
  writeFileSync(join(userData, 'library.json'), JSON.stringify({ version: 1, series: works, progress: places, read, bookmarks, followed: [], readerPrefs: prefs }))
  if (sites.length) writeFileSync(join(userData, 'sites.json'), JSON.stringify({ version: 1, sites }))
  const { app, page } = await launchApp({ userData, env: { MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_WATCH: 'off', ...env } })
  running = app
  page.on('pageerror', (error) => errors.push(error.message))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await app.evaluate(({ BrowserWindow }, box) => { const win = BrowserWindow.getAllWindows()[0]; win.unmaximize(); win.setContentSize(...box) }, size)
  await page.waitForSelector('#resume')
  if (clock) await page.clock.install()
  const file = () => JSON.parse(readFileSync(join(userData, 'library.json'), 'utf8'))
  /** "48/4", and the other place beside it, as the library has it after a moment. */
  const place = async (id = works[0].id) => { await nap(700); const { chapterKey, page: at, other } = file().progress[id]; return `${chapterKey}/${at}${other ? `, other ${other.chapterKey}/${other.page}` : ''}` }
  return { app, page, file, place }
}
const title = (page) => page.textContent('#reader-title, #source-reader-title, #novel-title')
/** These pages of this chapter lie open. */
const on = async (page, chapter, pages) => {
  await page.waitForFunction(([name, wanted]) => document.querySelector('#reader-title, #source-reader-title')?.textContent === name && document.querySelector('#spread')?.dataset.pages === wanted
    && [...document.querySelectorAll('#spread .page-button:not(.end-card)')].every((box) => box.querySelector('canvas, img')), [`Chapter ${chapter}`, pages], { timeout: 12000 })
  await nap(120)
}
const button = async (page) => (await page.locator('#way-back').count() ? (await page.textContent('#way-back')).trim() : null)
const fromList = async (page, chapter) => {
  await page.keyboard.press('c')
  await page.waitForSelector('.chapter-panel')
  await page.click(`[data-chapter-id="${chapter}"]`)
}
/** Reads on: a page every ten seconds, by a clock that is put forward. */
const readOn = async (page, count, key = 'ArrowLeft') => { for (let i = 0; i < count; i++) { await page.clock.fastForward(10_000); await page.keyboard.press(key); await nap(260) } }
const parts = []
const part = (name, run) => parts.push([name, run])

/* ---------- a look, in spreads ---------- */
part('look', async () => {
  const { page, file, place } = await open([book('long', 'Long Book', 60)], { progress: { long: { chapterKey: '48', page: 4 } }, read: { long: range(1, 47).map(String) }, bookmarks: { long: [{ id: 'b', chapterKey: '9', page: 12, variant: null, createdAt: 1 }] } })
  await page.click('#resume')
  await on(page, 48, '3,4')
  ok(await button(page) === null, 'where reading stopped nothing leads back')
  await nap(700)
  await until(async () => { const now = JSON.stringify(file().progress); await nap(300); return JSON.stringify(file().progress) === now }, 4000)
  const before = JSON.stringify(file().progress)
  await fromList(page, 3)
  await on(page, 3, '1,2')
  ok(await button(page) === 'Back to chapter 48, page 4', `a look into chapter 3 says how to get back: ${await button(page)}`)
  await page.keyboard.press('ArrowLeft')
  await on(page, 3, '3,4')
  await nap(900)
  ok(JSON.stringify(file().progress) === before, `and changes nothing in the library, not even when it was read last (${await place()})`)
  await page.keyboard.press('c')
  await page.waitForSelector('.chapter-panel')
  const row = (await page.textContent('[data-chapter-id="48"]')).trim()
  ok(/Page 4$/.test(row), `the list says where in chapter 48 it was: ${row}`)
  await shot(page, 'way-back-list')
  await page.click('[data-chapter-id="48"]')
  await on(page, 48, '3,4')
  ok(await button(page) === null, 'chosen there, it opens on that page and not at its beginning')
  // The other ways into another chapter.
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await on(page, 48, '7,8')
  await page.keyboard.press('p')
  await on(page, 47, '1,2')
  ok(await place() === '48/8', `P by mistake leaves the place alone (${await place()})`)
  await page.keyboard.press('n')
  await on(page, 48, '7,8')
  ok(await button(page) === null, 'and N after it is as if nothing had happened')
  await page.keyboard.press('n')
  await on(page, 49, '1,2')
  ok(await button(page) === 'Back to chapter 48, page 8' && await place() === '48/8', `N over the rest of a chapter is a look as well: ${await button(page)}`)
  await page.keyboard.press('Backspace')
  await on(page, 48, '7,8')
  ok(await place() === '48/8', 'Backspace goes back')
  // Back over the first page: turned page by page, then with a jump to it.
  for (const pages of ['5,6', '3,4', '1,2']) { await page.keyboard.press('ArrowRight'); await on(page, 48, pages) }
  await page.keyboard.press('ArrowRight')
  await on(page, 47, '19,20')
  ok(await button(page) === null && await place() === '48/2', `the last page of the chapter before, one turn away: no button, and the place stays (${await place()})`)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await on(page, 47, '15,16')
  ok(await button(page) === 'Back to chapter 48, page 2' && await place() === '48/2', `further back there is one: ${await button(page)}`)
  await page.keyboard.press('Backspace')
  await on(page, 48, '1,2')
  for (const pages of ['3,4', '5,6', '7,8']) { await page.keyboard.press('ArrowLeft'); await on(page, 48, pages) }
  await page.keyboard.press('Home')
  await on(page, 48, '1,2')
  // Leaving in the middle of a look, and after a jump to the first page.
  const home = async () => { await page.keyboard.press('Escape'); await page.waitForSelector('#hero-details'); return `${await page.textContent('#hero-details')}, ${await page.textContent('#hero-page')}` }
  await fromList(page, 9)
  await on(page, 9, '1,2')
  let hero = await home()
  ok(hero.startsWith('Chapter 48, page 8'), `Home still knows where reading stopped: ${hero}`)
  await page.click('#resume')
  await on(page, 48, '7,8')
  await page.keyboard.press('Home')
  await on(page, 48, '1,2')
  hero = await home()
  ok(hero.startsWith('Chapter 48, page 2'), `inside a chapter the place goes along: ${hero}`)
  await page.click('.series-card')
  await page.waitForSelector('#read')
  ok(/^Resume/.test(await page.textContent('#read')) && await button(page) === 'Back to chapter 48, page 8', `the page that was left is known on the page of the work as well (${await button(page)})`)
  // From the page of the work: a chapter, then the button there.
  await page.click('#way-back')
  await on(page, 48, '7,8')
  ok(await place() === '48/8', `its button opens the chapter there (${await place()})`)
  // A look from another volume, and back to that volume.
  await page.keyboard.press('Escape')
  await page.waitForSelector('#read')
  ok(await button(page) === null, 'where reading goes on the white button leads there, and there is no other')
  await page.click('.book:nth-child(1)')
  await page.click('[data-chapter="3"]')
  await on(page, 3, '1,2')
  await page.keyboard.press('Escape')
  await page.waitForSelector('[data-chapter="3"]')
  ok(await button(page) === null && /^Resume chapter 48/.test((await page.textContent('#read')).trim()), `beside another volume the white button still leads to where reading stopped: ${(await page.textContent('#read')).trim()}`)
  await page.click('#read')
  await on(page, 48, '7,8')
  ok(await place() === '48/8', `and it opens there (${await place()})`)
})

/* ---------- reading somewhere else ---------- */
part('reading', async () => {
  const { page, place, file } = await open([book('long', 'Long Book', 60)], { progress: { long: { chapterKey: '48', page: 4 } }, read: { long: range(1, 47).map(String) }, clock: true })
  await page.click('#resume')
  await on(page, 48, '3,4')
  await fromList(page, 3)
  await on(page, 3, '1,2')
  await readOn(page, 5)
  ok(await place() === '48/4', `after fifty seconds in chapter 3 the place is where it was (${await place()})`)
  await readOn(page, 1)
  await on(page, 3, '13,14')
  ok(await place() === '3/14, other 48/4', `after a minute it has come along, and the one that was left is kept (${await place()})`)
  ok(await button(page) === 'Back to chapter 48, page 4', 'the button is still there')
  await readOn(page, 5)
  await on(page, 4, '1,2')
  ok(await place() === '4/2, other 48/4', `also in the next chapter (${await place()})`)
  await page.keyboard.press('Escape')
  await page.click('#home')
  ok((await page.textContent('#hero-details')).startsWith('Chapter 4'), 'Home goes on there')
  await page.click('.series-card')
  await page.waitForSelector('#way-back')
  await shot(page, 'way-back-work')
  ok(await button(page) === 'Back to chapter 48, page 4', `and the page of the work leads to both: ${await button(page)}`)
  await page.click('#way-back')
  await on(page, 48, '3,4')
  ok(await place() === '48/4, other 4/2', `one press, and it goes on there; what was read again is not lost either (${await place()})`)
  await readOn(page, 8)
  await on(page, 48, '19,20')
  ok(await button(page) === 'Back to chapter 4, page 2', `it is offered to the end of this chapter: ${await button(page)}`)
  await readOn(page, 2)
  await on(page, 49, '1,2')
  ok(await button(page) === null && await place() === '49/2', `and whoever goes on into the next one is done with it (${await place()})`)
  // Looked into for more than a minute, and back.
  await fromList(page, 30)
  await on(page, 30, '1,2')
  await readOn(page, 7)
  ok(await place() === '30/16, other 49/2', `more than a minute in chapter 30 (${await place()})`)
  await page.keyboard.press('Backspace')
  await on(page, 49, '1,2')
  ok(await button(page) === 'Back to chapter 30, page 16' && await place() === '49/2', `a press by mistake can be taken back, and it is nothing for tomorrow: ${await button(page)} (${await place()})`)
  await readOn(page, 6)
  ok(await button(page) === null, 'nor after a minute of reading here')
  // Leafing through is no reading.
  await fromList(page, 20)
  await on(page, 20, '1,2')
  for (let i = 0; i < 9; i++) { await page.keyboard.press('ArrowLeft'); await nap(90) }
  await on(page, 20, '19,20')
  ok(await place() === '49/14' && file().read.long.includes('20'), `chapter 20 leafed through to its end: the place stays (${await place()})`)
  // Further on for more than a minute, and closed there: the real place is not lost.
  await fromList(page, 55)
  await on(page, 55, '1,2')
  await readOn(page, 7)
  await page.keyboard.press('Escape')
  await page.waitForSelector('#way-back')
  ok(await button(page) === 'Back to chapter 49, page 14' && await place() === '55/16, other 49/14', `a long look ahead does not lose it either: ${await button(page)} (${await place()})`)
  ok(/^Resume/.test(await page.textContent('#read')), `and the page shows the volume where reading goes on, not the one the reader was opened from (${(await page.textContent('#read')).trim()})`)
  await page.click('#read')
  await on(page, 55, '15,16')
  await readOn(page, 4)
  await on(page, 56, '1,2')
  ok(await button(page) === null && await place() === '56/2', `whoever reads on there has skipped the rest (${await place()})`)
})

/* ---------- on with N ---------- */
part('next', async () => {
  const work = book('long', 'Long Book', 60)
  work.chapters[54].file = 'Nowhere'
  const { page, place } = await open([work], { progress: { long: { chapterKey: '48', page: 16 } }, read: { long: range(1, 47).map(String) }, clock: true })
  await page.click('#resume')
  await on(page, 48, '15,16')
  await page.keyboard.press('n')
  await on(page, 49, '1,2')
  ok(await place() === '49/2' && await button(page) === 'Back to chapter 48, page 16', `N over the last pages goes on, and there is a way back: ${await button(page)} (${await place()})`)
  await page.keyboard.press('p')
  await on(page, 48, '15,16')
  ok(await place() === '48/16' && await button(page) === null, `by mistake, and P is as if nothing had happened (${await place()})`)
  // Forty seconds for a chapter, and N before its last pages.
  for (const chapter of range(49, 53)) {
    await page.keyboard.press('n')
    await on(page, chapter, '1,2')
    for (let i = 0; i < 7; i++) { await page.clock.fastForward(5_500); await page.keyboard.press('ArrowLeft'); await nap(260) }
  }
  await on(page, 53, '15,16')
  ok(await place() === '53/16', `a quick reader who leaves out the last pages each time: the place keeps up (${await place()})`)
  // A chapter that does not open.
  await page.keyboard.press('n')
  await on(page, 54, '1,2')
  for (const pages of ['3,4', '5,6', '7,8']) { await page.clock.fastForward(10_000); await page.keyboard.press('ArrowLeft'); await on(page, 54, pages) }
  for (const [key, name] of [['p', 'P'], ['ArrowRight', 'the arrow back'], ['Backspace', 'Backspace']]) {
    await page.keyboard.press('n')
    await page.waitForSelector('#reader-retry')
    await page.keyboard.press(key)
    await on(page, 54, '7,8')
    ok(await place() === '54/8', `from a chapter that does not open ${name} leads back to the page (${await place()})`)
  }
  await page.keyboard.press('End')
  await on(page, 54, '19,20')
  for (let i = 0; i < 2; i++) { await page.keyboard.press('ArrowLeft'); await nap(500) }
  await page.waitForSelector('#reader-retry')
  ok(await button(page) === 'Back to chapter 54, page 8', `turned on into it, the way back names the chapter as well: ${await button(page)}`)
})

/* ---------- the bar in a small window ---------- */
part('bar', async () => {
  const work = book('long', 'The Lighthouse Keeper and the Very Long Winter of the Northern Islands', 12)
  work.chapters[2].label = 'الفصل 3: الرسالة التي لم تصل إلى صاحبها في ليلة الشتاء'
  const { page } = await open([work], { progress: { long: { chapterKey: '5', page: 8 } }, read: { long: ['1', '2', '3', '4'] }, size: [720, 560] })
  await page.click('#resume')
  await on(page, 5, '7,8')
  await fromList(page, 3)
  await until(async () => (await title(page)).startsWith('الفصل 3') && await button(page) !== null)
  const { name, box, whole } = await page.evaluate(() => {
    const edges = (element) => { const { left, right } = element.getBoundingClientRect(); return [Math.round(left), Math.round(right)] }
    const [heading, way] = ['.reader-heading', '#way-back span'].map((selector) => document.querySelector(selector))
    return { name: edges(heading.querySelector('h1')), box: edges(heading), whole: way.scrollWidth <= way.clientWidth }
  })
  await shot(page, 'way-back-bar')
  ok(name[0] >= box[0] && name[1] <= box[1], `a long name stays in its box (${name} in ${box})`)
  ok(whole, `and the way back is there to its last letter (${await button(page)})`)
})

/* ---------- a new work ---------- */
part('new', async () => {
  const { page, file, place } = await open([book('fresh', 'Fresh Book', 60), book('other', 'Other Book', 3)], { progress: { other: { chapterKey: '1' } }, clock: true })
  await page.click('.series-card:has-text("Fresh Book")')
  await page.click('#read')
  await on(page, 1, '1,2')
  await nap(600)
  for (const chapter of [57, 55]) { await fromList(page, chapter); await on(page, chapter, '1,2'); ok(await button(page) === null && await place() === `${chapter}/2`, `looking for one's chapter in a new work leaves nothing behind (${await place()})`) }
  await readOn(page, 6)
  ok(await until(() => file().progress.fresh.glance === undefined), 'once it was read there, that is the place')
  await fromList(page, 3)
  await on(page, 3, '1,2')
  ok(await place() === '55/14' && await button(page) === 'Back to chapter 55, page 14', `and it is kept from then on (${await button(page)})`)
})

/* ---------- jumps inside a chapter ---------- */
const slideTo = async (page, value) => {
  await page.mouse.move(750, 930)
  await page.waitForFunction(() => !document.querySelector('.reader').classList.contains('is-quiet'))
  await nap(250)
  const { x, y } = await page.evaluate((to) => {
    const slider = document.querySelector('.page-scrubber-input')
    const { left, top, width, height } = slider.getBoundingClientRect()
    const part = (to - Number(slider.min)) / (Number(slider.max) - Number(slider.min))
    return { x: left + 6 + (slider.dir === 'rtl' ? 1 - part : part) * (width - 12), y: top + height / 2 }
  }, value)
  await page.mouse.move(x, y, { steps: 3 })
  return { x, y }
}
part('inside', async () => {
  const { page, place } = await open([book('long', 'Long Book', 12)], { progress: { long: { chapterKey: '5', page: 4 } }, read: { long: ['1', '2', '3', '4'] } })
  await page.click('#resume')
  await on(page, 5, '3,4')
  await slideTo(page, 16)
  await page.mouse.down(); await page.mouse.up()
  await on(page, 5, '15,16')
  ok(await button(page) === 'Back to page 4' && await place() === '5/16', `the slider takes the place along, and there is a way back: ${await button(page)} (${await place()})`)
  await page.click('#way-back')
  await on(page, 5, '3,4')
  ok(await button(page) === null, 'one press, and it is gone')
  await page.keyboard.press('End')
  await on(page, 5, '19,20')
  ok(await button(page) === 'Back to page 4', 'End by mistake can be taken back')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await on(page, 6, '1,2')
  ok(await button(page) === null && await place() === '6/2', `and going on from there is going on (${await place()})`)
})

/* ---------- the slider ---------- */
/** What the card over the slider shows: its words, and the pages its pictures are of, from left to right. */
const card = async (page, count = 20) => {
  const found = await page.evaluate(async () => {
    const card = document.querySelector('[data-testid=slider-card]')
    if (!card) return null
    const pictures = [...card.querySelectorAll('.mini img')].sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left).map((image) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 1, height: 1 })
      const context = canvas.getContext('2d', { willReadFrequently: true })
      context.drawImage(image, image.naturalWidth / 2, image.naturalHeight / 2, 1, 1, 0, 0, 1, 1)
      return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3)
    })
    return { words: card.textContent, pictures, sheets: card.querySelectorAll('.mini').length }
  })
  return found && { ...found, pages: found.pictures.map((rgb) => told(rgb, count)[0]) }
}
part('slider', async () => {
  const { page } = await open([book('long', 'Long Book', 12)], { progress: { long: { chapterKey: '5', page: 4 } }, read: { long: ['1', '2', '3', '4'] } })
  await page.click('#resume')
  await on(page, 5, '3,4')
  await slideTo(page, 11)
  await until(async () => (await card(page))?.pages.length === 2)
  let shown = await card(page)
  await shot(page, 'slider-card')
  ok(shown.words === 'Pages 11–12' && shown.pages.join() === '12,11', `over the slider stand the two pages that would open, the first one at the right: ${shown.words} (${shown.pages})`)
  for (const [value, words, pages] of [[1, 'Pages 1–2', '2,1'], [20, 'Pages 19–20', '20,19'], [14, 'Pages 13–14', '14,13']]) {
    await slideTo(page, value)
    await until(async () => { const now = await card(page); return now?.words === words && now.pages.length === 2 })
    shown = await card(page)
    ok(shown.words === words && shown.pages.join() === pages, `and at ${value} ${shown.words} (${shown.pages})`)
  }
  await page.mouse.down(); await page.mouse.up()
  await on(page, 5, '13,14')
  ok(await card(page) === null, 'a press goes there, and the card is gone')
  // Dragged, also with the mouse far above the bar.
  const from = await slideTo(page, 14)
  const to = await page.evaluate(() => { const { left, width } = document.querySelector('.page-scrubber-input').getBoundingClientRect(); return left + width - 6 })
  await page.mouse.down()
  await page.mouse.move((from.x + to) / 2, from.y - 200, { steps: 5 })
  await page.mouse.move(to, from.y - 260, { steps: 5 })
  await until(async () => (await card(page))?.words === 'Pages 1–2' && (await card(page)).pages.length === 2)
  shown = await card(page)
  ok(shown?.words === 'Pages 1–2' && shown.pages.join() === '2,1' && await page.getAttribute('#spread', 'data-pages') === '13,14', `dragged to the first page it shows it, and the page behind waits (${shown?.words})`)
  await page.mouse.up()
  await on(page, 5, '1,2')
  ok(await card(page) === null, 'let go of, it goes there')
  // A mouse that only passes, and one that leaves.
  await page.mouse.move(750, 500)
  await nap(100)
  ok(await card(page) === null, 'without the mouse over it there is none')
  await page.click('button[title="Single page"]')
  await slideTo(page, 7)
  await until(async () => (await card(page))?.pages.length === 1)
  shown = await card(page)
  ok(shown.words === 'Page 7' && shown.pages.join() === '7', `where pages lie alone it shows one (${shown.words})`)
  await page.focus('.page-scrubber-input')
  await page.mouse.move(750, 500)
  for (let i = 0; i < 3; i++) { await page.keyboard.press('ArrowLeft'); await nap(80) }
  ok(await card(page) === null && await page.getAttribute('#spread', 'data-pages') === '4', `with the keys it turns, without a card (page ${await page.getAttribute('#spread', 'data-pages')})`)
})

/* ---------- all pages ---------- */
const cells = (page) => page.evaluate(() => {
  const panel = document.querySelector('.all-pages').getBoundingClientRect()
  return [...document.querySelectorAll('.all-pages-cell')].map((cell) => {
    const { left, top, width, height } = cell.getBoundingClientRect()
    return { label: cell.querySelector('.all-pages-label').textContent, said: cell.getAttribute('aria-label'), here: cell.hasAttribute('aria-current'), marked: !!cell.querySelector('.ribbon'), pictures: cell.querySelectorAll('img').length, focused: cell === document.activeElement, left, top, width, height, seen: top + height > panel.top && top < panel.bottom }
  })
})
part('all', async () => {
  const { page, place } = await open([book('long', 'Long Book', 12)], { progress: { long: { chapterKey: '5', page: 12 } }, read: { long: ['1', '2', '3', '4'] }, bookmarks: { long: [{ id: 'b', chapterKey: '5', page: 7, variant: null, createdAt: 1 }] } })
  await page.click('#resume')
  await on(page, 5, '11,12')
  ok((await page.textContent('#counter')).trim() === 'Pages 11–12 of 20' && /All pages/.test(await page.getAttribute('#reader-pages', 'title')), `the counter is the way to all pages: ${await page.getAttribute('#reader-pages', 'title')}`)
  await page.keyboard.press('g')
  await page.waitForSelector('.all-pages')
  ok(await until(async () => (await cells(page)).every(({ pictures }) => pictures === 2)), 'G shows all pages, each with its picture')
  await shot(page, 'all-pages')
  let all = await cells(page)
  ok(all.map(({ label }) => label).join() === '1–2,3–4,5–6,7–8,9–10,11–12,13–14,15–16,17–18,19–20', `as they lie open: ${all.map(({ label }) => label).join(' ')}`)
  ok(all[1].left < all[0].left && all[1].top === all[0].top, 'from right to left, as they are read')
  ok(all.filter(({ here }) => here).map(({ label }) => label).join() === '11–12' && all[5].focused, 'the open ones are marked, and the arrows begin there')
  ok(all.filter(({ marked }) => marked).map(({ said }) => said).join() === 'Pages 7–8, bookmarked', 'a bookmark has its ribbon')
  // The keys belong to it: the page behind does not turn.
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  all = await cells(page)
  ok(all.find(({ focused }) => focused)?.label === '15–16' && await page.getAttribute('#spread', 'data-pages') === '11,12', 'the arrows go from page to page in it')
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowDown')
  all = await cells(page)
  const down = all.find(({ focused }) => focused)
  ok(down.top > all[0].top && Math.abs(down.left - all[0].left) < 5, `and down to the row below (${down.label})`)
  await page.keyboard.press('Home')
  await page.keyboard.press('Enter')
  await on(page, 5, '1,2')
  ok(await page.locator('.all-pages').count() === 0 && await button(page) === 'Back to page 12', `Enter goes there: ${await button(page)}`)
  await page.keyboard.press('Backspace')
  await on(page, 5, '11,12')
  await page.mouse.move(750, 930)
  await nap(300)
  await page.click('#reader-pages')
  await page.waitForSelector('.all-pages')
  await page.click('.all-pages-cell:nth-child(9)')
  await on(page, 5, '17,18')
  ok(await place() === '5/18' && await page.locator('.all-pages').count() === 0, 'so does the mouse')
  await page.keyboard.press('g')
  await page.waitForSelector('.all-pages')
  await page.mouse.move(750, 700)
  await page.mouse.wheel(0, 240)
  await nap(500)
  ok(await page.getAttribute('#spread', 'data-pages') === '17,18' && await page.locator('.all-pages').count() === 1, 'the wheel over it turns nothing')
  await page.keyboard.press('Escape')
  await nap(200)
  ok(await page.locator('.all-pages').count() === 0 && await page.locator('#reader').count() === 1, 'Escape closes it, and not the reader')
  await page.keyboard.press('g')
  await page.waitForSelector('.all-pages')
  await page.keyboard.press('g')
  await nap(200)
  ok(await page.locator('.all-pages').count() === 0, 'and so does G')
  // Whoever has closed it, or the list of chapters, reads on without the bars.
  for (const [key, open, turn, pages] of [['g', '.all-pages', 'ArrowRight', '15,16'], ['c', '.chapter-panel', 'ArrowRight', '13,14']]) {
    await page.keyboard.press(key)
    await page.waitForSelector(open)
    await page.keyboard.press('Escape')
    await page.keyboard.press(turn)
    await on(page, 5, pages)
    await nap(300)
    ok(await page.evaluate(() => getComputedStyle(document.querySelector('.reader-bottom')).opacity) === '0', `after ${key.toUpperCase()} and Escape the next page has no bars over it`)
  }
  await page.keyboard.press('End')
  await on(page, 5, '19,20')
  await page.keyboard.press('ArrowLeft')
  await page.waitForFunction(() => /End of chapter/.test(document.querySelector('#counter').textContent))
  await page.keyboard.press('g')
  await page.waitForSelector('.all-pages')
  all = await cells(page)
  ok(all.filter(({ here }) => here).map(({ label }) => label).join() === '19–20' && all[9].focused, `on the card behind the last page the last ones are the open ones (${all.filter(({ here }) => here).map(({ label }) => label).join()})`)
})

/* ---------- a volume in one file ---------- */
part('volume', async () => {
  const rootPath = join(WORKS, 'volumes')
  mkdirSync(rootPath, { recursive: true })
  for (const n of [1, 2]) writeFileSync(join(rootPath, `Volume ${n}.cbz`), makeZip(range(1, 180).map((p) => ({ name: `${String(p).padStart(3, '0')}.png`, data: page_(p) }))))
  const { page, place } = await open([workOf('vol', 'Whole Volumes', rootPath, chaptersOf(2, (n) => `Volume ${n}.cbz`, 'zip'))], { progress: { vol: { chapterKey: '2', page: 150 } }, read: { vol: ['1'] } })
  await page.click('#resume')
  await on(page, 2, '149,150')
  await page.keyboard.press('g')
  await page.waitForSelector('.all-pages')
  await until(async () => (await cells(page)).filter(({ seen }) => seen).every(({ pictures }) => pictures === 2))
  await nap(500)
  let all = await cells(page)
  const made = all.filter(({ pictures }) => pictures).length
  ok(all.length === 90 && all.find(({ here }) => here).seen, `180 pages in one file: it opens at the ones that are read (${all.filter(({ seen }) => seen).map(({ label }) => label).join(' ')})`)
  ok(all.filter(({ seen }) => seen).every(({ pictures }) => pictures === 2) && made < 60, `and only what is in view, and a little around it, is made (${made} of 90)`)
  await page.keyboard.press('Home')
  ok(await until(async () => { const [first] = await cells(page); return first.seen && first.pictures === 2 }), 'the first ones when they are gone to')
  await page.keyboard.press('Enter')
  await on(page, 2, '1,2')
  ok(await place() === '2/150' && await button(page) === 'Back to page 150', `so far away in one file is a look like any other: the place stays (${await place()}, ${await button(page)})`)
  await page.keyboard.press('Backspace')
  await on(page, 2, '149,150')
  // Swept over from end to end: what the mouse has left behind is not made any more.
  const { y } = await slideTo(page, 1)
  const track = await page.locator('.page-scrubber-input').boundingBox()
  await page.keyboard.press('n')
  await nap(300)
  for (let i = 0; i <= 60; i++) await page.mouse.move(track.x + 6 + (track.width - 12) * i / 60, y)
  await nap(700)
  const last = await card(page, 180)
  ok(last?.words === 'Pages 1–2' && last.pages.length === 2, `swept over in one go, the slider shows where the mouse has come to rest (${last?.words}, ${last?.pages.length} pictures)`)
})
/** Smaller, for there are hundreds of them. */
function page_(n) { return page(n, 140, 200) }

/* ---------- a PDF ---------- */
part('pdf', async () => {
  const rootPath = join(WORKS, 'pdf')
  mkdirSync(rootPath, { recursive: true })
  const count = 12
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${range(0, count - 1).map((n) => `${3 + n * 2} 0 R`).join(' ')}] /Count ${count} >>`]
  for (const n of range(1, count)) {
    const draw = `${colour(n).map((value) => (value / 255).toFixed(3)).join(' ')} rg 0 0 420 600 re f`
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 420 600] /Contents ${2 + n * 2} 0 R /Resources << >> >>`, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`)
  }
  let text = '%PDF-1.4\n'
  const at = objects.map((object, index) => { const from = text.length; text += `${index + 1} 0 obj\n${object}\nendobj\n`; return from })
  const table = text.length
  text += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((from) => `${String(from).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`
  writeFileSync(join(rootPath, 'Chapter 1.pdf'), Buffer.from(text, 'latin1'))
  const { page } = await open([workOf('pdf', 'A Pdf', rootPath, [{ key: '1', number: 1, label: 'Chapter 1', file: 'Chapter 1.pdf', variants: [] }])], { progress: { pdf: { chapterKey: '1', page: 2 } } })
  await page.click('#resume')
  await on(page, 1, '1,2')
  await slideTo(page, 9)
  await until(async () => (await card(page, count))?.pages.length === 2)
  const shown = await card(page, count)
  ok(shown.words === 'Pages 9–10' && shown.pages.join() === '10,9', `the pages of a PDF are there as well (${shown.words}: ${shown.pages})`)
  await page.keyboard.press('g')
  await page.waitForSelector('.all-pages')
  ok(await until(async () => (await cells(page)).every(({ pictures }) => pictures === 2)), 'and all of them at once')
  await page.keyboard.press('Escape')
})

/* ---------- a strip ---------- */
/** Which stretch of 500 rows is on the reading line, and at the top of the window. */
const rows = (page) => page.evaluate(() => {
  const root = document.querySelector('.reader-viewport')
  const chapter = document.querySelector(`.strip-chapter[aria-label="${document.querySelector('#reader-title, #source-reader-title').textContent}"]`)
  const first = chapter.querySelector('.vpage').getBoundingClientRect().top
  return { top: root.getBoundingClientRect().top - first, line: root.getBoundingClientRect().top + root.clientHeight * 0.35 - first }
})
const rest = async (page) => { let last = null; for (let i = 0; i < 60; i++) { await nap(60); const { top } = await rows(page); if (top === last) break; last = top } await nap(350) }
/** The colour at the top of what a small part of the strip shows. */
const topOf = (page, selector) => page.evaluate((from) => {
  const box = document.querySelector(from)
  const { top, left, width } = box.getBoundingClientRect()
  for (const image of box.querySelectorAll('img')) {
    const at = image.getBoundingClientRect()
    if (at.top > top + 3 || at.bottom <= top + 3) continue
    const canvas = Object.assign(document.createElement('canvas'), { width: 1, height: 1 })
    const context = canvas.getContext('2d', { willReadFrequently: true })
    context.drawImage(image, image.naturalWidth / 2, (top + 3 - at.top) / at.height * image.naturalHeight, 1, 1, 0, 0, 1, 1)
    return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3)
  }
  return left + width ? null : null
}, selector)
part('strip', async () => {
  const { page, place, file } = await open([tower('tower', 'Tower', 40)], { progress: { tower: { chapterKey: '30', page: 2, share: 0.5 } }, read: { tower: range(1, 29).map(String) }, clock: true })
  await page.click('#resume')
  await page.waitForSelector('.vertical-pages.is-strip')
  await page.waitForFunction(() => document.querySelector('.vpage img')?.naturalWidth)
  await rest(page)
  const start = await rows(page)
  const said = Number.parseInt(await page.textContent('#counter'), 10)
  await slideTo(page, 700)
  await until(async () => (await page.locator('[data-testid=slider-card] img').count()) > 0)
  const band = told(await topOf(page, '[data-testid=slider-card] .mini'), 30)[0]
  const height = await page.evaluate(() => document.querySelector('.reader-viewport').clientHeight)
  const wanted = 1 + Math.floor((0.7 * (13_000 - height) + 3 * height / 200) / BAND)
  ok(await page.textContent('[data-testid=slider-card]') === '70%' && Math.abs(band - wanted) <= 1, `over the slider stands what the window would show there (rows ${(band - 1) * BAND} to ${band * BAND}, wanted ${(wanted - 1) * BAND})`)
  await page.mouse.down(); await page.mouse.up()
  await rest(page)
  ok(Math.abs((await rows(page)).top - 0.7 * (13_000 - height)) < 3 && await button(page) === `Back to ${said}%`, `a press goes there, and there is a way back: ${await button(page)}`)
  await page.click('#way-back')
  await rest(page)
  ok(Math.abs((await rows(page)).top - start.top) < 3 && await button(page) === null, `to the pixel (${Math.round((await rows(page)).top)} and ${Math.round(start.top)})`)
  // All of it.
  await page.keyboard.press('g')
  await page.waitForSelector('.all-pages')
  await until(async () => (await cells(page)).every(({ pictures }) => pictures > 0))
  await shot(page, 'whole-strip')
  const all = await cells(page)
  ok(all.length === 11 && all[0].label === '0%' && all.filter(({ here }) => here).length === 1, `G shows the whole strip in parts of one size: ${all.map(({ label, here }) => `${label}${here ? '*' : ''}`).join(' ')}`)
  const sixth = told(await topOf(page, '.all-pages-cell:nth-child(6) .mini'), 30)[0]
  await page.click('.all-pages-cell:nth-child(6)')
  await rest(page)
  ok(Math.abs((await rows(page)).top - 6000) < 3 && Math.abs(sixth - 13) <= 1, `a press brings the top of that part to the top of the window (${Math.round((await rows(page)).top)})`)
  await page.keyboard.press('Backspace')
  await rest(page)
  // Another chapter, and scrolling in it.
  await fromList(page, 5)
  await page.waitForFunction(() => document.querySelector('#reader-title')?.textContent === 'Chapter 5')
  await rest(page)
  await page.mouse.move(750, 420)
  for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 240); await nap(120) }
  await rest(page)
  ok((await place()).startsWith('30/2') && await button(page) === `Back to chapter 30, ${said}%`, `scrolling about in chapter 5 is a look: ${await button(page)} (${await place()})`)
  for (let i = 0; i < 9; i++) { await page.clock.fastForward(8_000); await page.mouse.wheel(0, 360); await nap(200) }
  await rest(page)
  ok(/^5\/\d+, other 30\/2$/.test(await place()), `read on for more than a minute, the place comes along (${await place()})`)
  await page.keyboard.press('Backspace')
  await rest(page)
  ok(await title(page) === 'Chapter 30' && Math.abs((await rows(page)).top - start.top) < 3 && file().progress.tower.share > 0.4, `and the other one is found again to the pixel (${Math.round((await rows(page)).top)})`)
})

/* ---------- a novel ---------- */
part('novel', async () => {
  const folder = join(WORKS, 'novel')
  writeChapters(folder, Object.fromEntries(range(1, 6).map((n) => [`en${n}`, storyChapter({ number: n, count: 90 })])))
  const work = novelSeries({ id: 'novel', title: 'The Lighthouse', folder, chapters: range(1, 6).map((n) => ({ id: `en${n}`, label: `Chapter ${n}` })) })
  const { page, place } = await open([work], { progress: { novel: { chapterKey: '5', page: 40 } }, read: { novel: ['1', '2', '3', '4'] }, clock: true })
  const top = () => page.evaluate(() => {
    const articles = [...document.querySelectorAll('.novel-chapter')]
    const article = articles.filter((entry) => entry.getBoundingClientRect().top <= 88).at(-1) ?? articles[0]
    return `${article.dataset.chapter}/${[...article.querySelectorAll('[data-n]')].find((entry) => Number(entry.dataset.n) > 0 && entry.getBoundingClientRect().bottom > 88)?.dataset.n}`
  })
  const still = async () => { let last = ''; for (let i = 0; i < 40; i++) { await nap(90); const now = await top(); if (now === last) break; last = now } await nap(250) }
  await page.click('#resume')
  await page.waitForSelector('.novel-chunk [data-n]')
  await still()
  ok(await top() === '5/40' && await button(page) === null, `a novel opens where reading stopped (${await top()})`)
  const said = (await page.textContent('[data-testid=novel-percent]')).trim()
  const choose = async (chapter) => { await page.keyboard.press('c'); await page.waitForSelector('#novel-contents-dialog[open]'); await page.click(`#novel-contents-dialog [data-chapter="${chapter}"]`); await still() }
  await choose(2)
  await page.keyboard.press('Space')
  await still()
  ok(await button(page) === `Back to chapter 5, ${said}` && await place() === '5/40', `a look into chapter 2 leaves the place alone: ${await button(page)} (${await place()})`)
  await shot(page, 'way-back-novel')
  await page.keyboard.press('Backspace')
  await still()
  ok(await top() === '5/40' && await button(page) === null, `Backspace leads to the same paragraph (${await top()})`)
  await choose(2)
  await choose(5)
  ok(await top() === '5/40', `and so does its chapter in the contents (${await top()})`)
  await page.keyboard.press('End')
  await still()
  ok(await button(page) === `Back to ${said}`, `inside the chapter it says how far that was: ${await button(page)}`)
  await page.keyboard.press('Backspace')
  await still()
  ok(await top() === '5/40' && await button(page) === null && await place() === '5/40', `End by mistake, and back: nothing is left of it (${await place()})`)
  await choose(2)
  for (let i = 0; i < 4; i++) { await page.clock.fastForward(45_000); await page.keyboard.press('Space'); await still() }
  ok(/^2\/\d+, other 5\/40$/.test(await place()), `read there for two minutes, the place comes along (${await place()})`)
  await page.keyboard.press('Escape')
  await page.click('#home')
  await page.click('[data-focus-key="series-novel"]')
  await page.waitForSelector('[data-testid=novel-work]')
  ok(/^Back to chapter 5, \d+%$/.test(await button(page) ?? ''), `the page of the novel leads to both: ${await button(page)}`)
  await page.click('#way-back')
  await page.waitForSelector('.novel-chunk [data-n]')
  await still()
  ok(await top() === '5/40', `and there (${await top()})`)
})

/* ---------- in the lists of chapters ---------- */
part('lists', async () => {
  const row = async (page, selector) => (await page.textContent(selector)).replace(/\s+/g, ' ').trim()
  let { page, place } = await open([book('long', 'Long Book', 60)], { progress: { long: { chapterKey: '12', page: 6, other: { chapterKey: '48', page: 4, variant: null } } }, read: { long: range(1, 47).map(String) } })
  await page.click('.series-card')
  await page.waitForSelector('#way-back')
  await page.click('.book:nth-child(5)')
  await page.waitForSelector('[data-chapter="48"]')
  await shot(page, 'way-back-volume')
  ok(/^Chapter 48.*Page 4$/.test(await row(page, '[data-chapter="48"]')), `on the page of the work the chapter that was left says where: ${await row(page, '[data-chapter="48"]')}`)
  await page.click('[data-chapter="48"]')
  await on(page, 48, '3,4')
  ok(await until(async () => await place() === '48/4, other 12/6', 12000), `and opens there (${await place()})`)
  await running.close()
  // A novel, on its page and in the contents of its reader.
  const folder = join(WORKS, 'novel-lists')
  writeChapters(folder, Object.fromEntries(range(1, 6).map((n) => [`en${n}`, storyChapter({ number: n, count: 90 })])))
  const work = novelSeries({ id: 'novel', title: 'The Lighthouse', folder, chapters: range(1, 6).map((n) => ({ id: `en${n}`, label: `Chapter ${n}` })) })
  work.chapters.forEach((chapter) => { chapter.pageCount = 90 })
  ;({ page, place } = await open([work], { progress: { novel: { chapterKey: '2', page: 30, other: { chapterKey: '5', page: 40, variant: null } } }, read: { novel: ['1', '2', '3', '4'] } }))
  await page.click('[data-focus-key="series-novel"]')
  await page.waitForSelector('[data-testid=novel-work] [data-chapter="5"]')
  ok(/^5 ?Chapter 5 ?44%$/.test(await row(page, '[data-testid=novel-work] [data-chapter="5"]')), `the same on the page of a novel: ${await row(page, '[data-testid=novel-work] [data-chapter="5"]')}`)
  await page.click('#read')
  await page.waitForSelector('.novel-chunk [data-n]')
  await page.keyboard.press('c')
  await page.waitForSelector('#novel-contents-dialog[open] [data-chapter="5"]')
  ok(/^Chapter 5 ?44%$/.test(await row(page, '#novel-contents-dialog [data-chapter="5"]')), `and in its contents: ${await row(page, '#novel-contents-dialog [data-chapter="5"]')}`)
  await page.click('#novel-contents-dialog [data-chapter="5"]')
  await page.waitForFunction(() => document.querySelector('#novel-title')?.textContent === 'Chapter 5')
  await until(async () => (await place()).startsWith('5/'), 20000)
  ok(/^5\/40/.test(await place()), `which opens it there (${await place()})`)
  await running.close()
  // The page of the site itself.
  ;({ page, place } = await open([fromSite('paper')], { ...site, progress: { paper: { chapterKey: '2', page: 6, other: { chapterKey: '9', page: 4, variant: null } } }, read: { paper: range(1, 8).map(String) } }))
  await page.click('.series-card')
  await openSitePage(page)
  await page.waitForSelector('.source-chapter-open')
  await until(async () => (await page.locator('.source-chapter .place-left').count()) === 1)
  await shot(page, 'way-back-site')
  const left = page.locator('.source-chapter:has(.place-left)')
  const words = (await left.textContent()).trim()
  ok(/^9 ?Chapter 9.*Page 4$/.test(words), `and on the page of a site: ${words}`)
  await left.click()
  await on(page, 9, '3,4')
  ok(await place() === '9/4, other 2/6', `it opens there as well (${await place()})`)
})

/* ---------- from a site ---------- */
const SCANS = { paper: 30, river: 8 }
const asked = []
const server = createServer((request, response) => {
  const { pathname } = new URL(request.url, 'https://fake-site.com')
  const html = (body) => { response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); response.end(`<html><head><meta property="og:site_name" content="Fake Site"></head><body>${body}</body></html>`) }
  const png = (picture) => { response.writeHead(200, { 'content-type': 'image/png' }); response.end(picture) }
  if (pathname.startsWith('/covers/')) return png(page(3, 60, 90))
  const scan = /^\/scans\/(\w+)\/(\d+)\/(\d+)\.png$/.exec(pathname)
  if (scan) {
    const [, slug, chapter, n] = scan
    asked.push(`${chapter}/${n}`)
    server.busy = (server.busy ?? 0) + 1
    server.most = Math.max(server.most ?? 0, server.busy)
    return void setTimeout(() => { server.busy--; png(slug === 'river' ? sheet(800, 2600, (y) => colour(1 + (n - 1) * 6 + Math.floor(y / BAND))) : page(Number(n))) }, server.slow ?? 40)
  }
  const [, , slug, chapter] = pathname.split('/')
  if (pathname === '/') return html(Object.keys(SCANS).map((work) => `<div><a href="/comic/${work}/"><img src="/covers/${work}.png" alt="${work}"></a><h3><a href="/comic/${work}/">${work}</a></h3></div>`).join(''))
  if (!SCANS[slug] || `${slug}/${chapter}` === 'paper/chapter-12') { response.writeHead(404); return response.end() }
  if (chapter) return html(`<h1>${slug}</h1><div>${range(1, SCANS[slug]).map((n) => `<p><img src="/scans/${slug}/${chapter.replace('chapter-', '')}/${n}.png"></p>`).join('')}</div>`)
  return html(`<div><img src="/covers/${slug}.png" alt="${slug}"><h1>${slug}</h1></div><ul>${range(1, 12).reverse().map((n) => `<li><a href="/comic/${slug}/chapter-${n}/">Chapter ${n}</a></li>`).join('')}</ul>`)
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const site = {
  sites: [{ id: 'custom:fake-site.com', name: 'Fake Site', baseUrl: 'https://fake-site.com', language: 'ar', recipe: { render: [], works: 'comic/*', list: '/?page={n}', search: null } }],
  env: { MANGA_SHELF_FAKE_SITE: `http://127.0.0.1:${server.address().port}`, MANGA_SHELF_SOURCES_OFF: '', MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0' }
}
const fromSite = (id, more = {}) => {
  const address = `https://fake-site.com/comic/${id}/`
  return workOf(id, id, address, chaptersOf(12, (n) => `${address}chapter-${n}/`).map(({ kind: _, ...chapter }) => chapter), { web: { sourceId: 'custom:fake-site.com', url: address, thumbnail: null, shelved: true, checkedAt: Date.now() }, ...more })
}
part('site', async () => {
  asked.length = 0
  const { page, place } = await open([fromSite('paper')], { ...site, progress: { paper: { chapterKey: '9', page: 4 } }, read: { paper: range(1, 8).map(String) } })
  await page.click('#resume')
  await on(page, 9, '3,4')
  await fromList(page, 'https://fake-site.com/comic/paper/chapter-2/')
  await on(page, 2, '1,2')
  ok(await button(page) === 'Back to chapter 9, page 4' && await place() === '9/4', `on a site a look is a look too: ${await button(page)} (${await place()})`)
  await page.keyboard.press('ArrowLeft')
  await on(page, 2, '3,4')
  // Everything that is asked for ahead has come.
  await until(async () => { const before = asked.length; await nap(700); return asked.length === before })
  const known = new Set(asked.filter((entry) => entry.startsWith('2/')).map((entry) => Number(entry.slice(2))))
  const far = range(1, 30).findLast((n) => !known.has(n))
  ok(known.size >= 6 && known.size < 20, `the reader has asked for the pages around the open ones (${known.size} of 30)`)
  const before = asked.length
  await slideTo(page, 5)
  await until(async () => (await card(page, 30))?.pages.length === 2)
  let shown = await card(page, 30)
  ok(shown.words === 'Pages 5–6' && shown.pages.join() === '6,5', `pages that are here show over the slider (${shown.words}: ${shown.pages})`)
  await slideTo(page, far)
  await nap(700)
  shown = await card(page, 30)
  ok(shown.sheets === 0 && /^Pages? /.test(shown.words), `those that are not are only named (${shown.words})`)
  ok(asked.length === before, `and the mouse on the slider asks the site for nothing (${asked.length - before})`)
  // All pages: now somebody wants to see them.
  server.most = 0
  await page.keyboard.press('g')
  await page.waitForSelector('.all-pages')
  ok(await until(async () => (await cells(page)).every(({ pictures }) => pictures === 2), 15000), 'all pages come when somebody wants to see them')
  const order = asked.slice(before).map((entry) => Number(entry.slice(2)))
  ok(server.most <= 3 && new Set(order).size === order.length, `no more than ${server.most} at a time, and none twice (${order.length})`)
  await page.keyboard.press('Escape')
  await page.click('#way-back')
  await on(page, 9, '3,4')
  ok(await place() === '9/4' && await button(page) === null, `and back (${await place()})`)
  // Closed before all have come: the rest is not asked for.
  server.slow = 500
  await page.keyboard.press('g')
  await page.waitForSelector('.all-pages')
  await nap(1200)
  await page.keyboard.press('Escape')
  await nap(900)
  const then = asked.length
  await nap(1500)
  ok(asked.length - then <= 1 && asked.filter((entry) => entry.startsWith('9/')).length < 26, `closed again, the pages nobody waits for are not fetched (${asked.length - then} more, ${asked.filter((entry) => entry.startsWith('9/')).length} of 30)`)
  server.slow = undefined
  // Its last chapter is not there.
  await fromList(page, 'https://fake-site.com/comic/paper/chapter-11/')
  await on(page, 11, '1,2')
  for (const pages of ['3,4', '5,6', '7,8']) { await page.keyboard.press('ArrowLeft'); await on(page, 11, pages) }
  await page.keyboard.press('n')
  await page.waitForSelector('.reader-error')
  await page.keyboard.press('ArrowRight')
  await on(page, 11, '7,8')
  ok(await place() === '9/4' && await button(page) === 'Back to chapter 9, page 4', `from a chapter that does not come the arrow leads back to the page, in a look as well (${await place()}, ${await button(page)})`)
})
part('river', async () => {
  const { page, place } = await open([fromSite('river', { view: { strip: true, mode: 'vertical' } })], { ...site, progress: { river: { chapterKey: '9', page: 2, share: 0.5 } }, read: { river: range(1, 8).map(String) } })
  await page.click('#resume')
  await page.waitForSelector('.vertical-pages.is-strip')
  await page.waitForFunction(() => document.querySelector('.vpage img')?.naturalWidth)
  await rest(page)
  await page.keyboard.press('g')
  await page.waitForSelector('.all-pages')
  ok(await until(async () => { const all = await cells(page); return all.length === 18 && all.every(({ pictures }) => pictures > 0) }, 15000), `a strip of a site shows all of itself (${(await cells(page)).length} parts)`)
  await page.click('.all-pages-cell:nth-child(12)')
  await rest(page)
  ok(Math.abs((await rows(page)).top - 13_200) < 3, `a press goes there (${Math.round((await rows(page)).top)})`)
  await page.keyboard.press('Backspace')
  await rest(page)
  await page.keyboard.press('p')
  await page.waitForFunction(() => document.querySelector('#source-reader-title')?.textContent === 'Chapter 8')
  await rest(page)
  ok(/^Back to chapter 9, \d+%$/.test(await button(page) ?? '') && (await place()).startsWith('9/2'), `and a look into chapter 8 leaves the place (${await button(page)}, ${await place()})`)
  await page.keyboard.press('n')
  await page.waitForFunction(() => document.querySelector('#source-reader-title')?.textContent === 'Chapter 9')
  await rest(page)
  ok(await button(page) === null && (await place()).startsWith('9/2'), `N leads back to it (${await place()})`)
  // From the page of the work.
  await page.keyboard.press('Escape')
  await page.click('.series-card')
  await page.click('#read')
  const opened = async () => { await page.waitForSelector('.vertical-pages.is-strip'); await page.waitForFunction(() => document.querySelector('.vpage img')?.naturalWidth); await rest(page) }
  await opened()
  // To the top of the chapter, out of the reader, and back from the page of the work and from that of the site.
  const { top } = await rows(page)
  for (const way of [['#way-back'], ['#work-more', '[data-testid=site-page]', '.source-chapter-open', '#way-back']]) {
    await page.keyboard.press('Home')
    await rest(page)
    await nap(1000)
    await page.keyboard.press('Escape')
    for (const next of way) { await page.waitForSelector(next); if (next !== '.source-chapter-open') await page.click(next) }
    await opened()
    const back = (await rows(page)).top
    ok(Math.abs(back - top) < 3, `the page of the ${way.length > 1 ? 'site' : 'work'} leads back to the same place in the chapter (${Math.round(back)} and ${Math.round(top)})`)
  }
})

const wanted = process.argv.slice(2)
for (const [name, run] of parts) {
  if (wanted.length && !wanted.includes(name)) continue
  try { await run() } catch (error) {
    // Where it stood then.
    const page = await running?.firstWindow().catch(() => null)
    const at = await page?.evaluate(() => [...document.querySelectorAll('#reader-title, #source-reader-title, #novel-title, #counter, h1')].map((entry) => entry.textContent.trim()).join(' | ')).catch(() => '')
    await page?.screenshot({ path: join(BASE, `stopped-${name}.png`) }).catch(() => {})
    ok(false, `${name} stopped at "${at}": ${String(error.message).split('\n').slice(0, 3).join(' ')}`)
  }
  await running?.close().catch(() => {})
  running = null
}
server.closeAllConnections()
server.close()
ok(errors.length === 0, `no page errors (${errors.join('; ')})`)
