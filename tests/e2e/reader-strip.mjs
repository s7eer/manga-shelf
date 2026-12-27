// Reading downwards: a manhwa opens as one strip by itself, from a folder and from a site; the place is kept to the
// pixel in a picture of 1080 x 52,000; the next chapter follows below and earlier ones are let go of. And what came to
// the reader with it: a view for each work, a wide spread that opens on its first page, the wheel, the list of
// chapters and the menu of a page. Pictures are made here; a site on this computer answers as fake-site.com.
import { createServer } from 'node:http'
import { crc32, deflateSync } from 'node:zlib'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { addSite, goHome, launchApp, openSites, openSiteWork, ROOT, shot } from './harness.mjs'

const ok = (cond, label) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); if (!cond) process.exitCode = 1 }
const near = (a, b, by = 2) => Math.abs(a - b) <= by
const nap = (ms) => new Promise((done) => setTimeout(done, ms))
const BASE = resolve(ROOT, '.tmp/reader-strip')
const LIBRARY = join(BASE, 'library')
const OUT = join(BASE, 'pictures')
rmSync(BASE, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })

/* ---------- pictures ---------- */
const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]); const out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4); return out }
/** A grey picture whose rows get slowly lighter and darker and are never dark: a dark row on the screen is a gap. */
function piece(width, height, from = 0) {
  const rows = Buffer.alloc((width + 1) * height)
  for (let y = 0; y < height; y++) rows.fill(Math.round(170 + 60 * Math.sin((from + y) / 500)), y * (width + 1) + 1, (y + 1) * (width + 1))
  const head = Buffer.alloc(13); head.writeUInt32BE(width); head.writeUInt32BE(height, 4); head[8] = 8
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows, { level: 1 })), chunk('IEND', Buffer.alloc(0))])
}
function chapter(work, name, pieces) {
  const folder = join(LIBRARY, work, name)
  mkdirSync(folder, { recursive: true })
  let from = 0
  pieces.forEach(([width, height], index) => { writeFileSync(join(folder, `${String(index + 1).padStart(3, '0')}.png`), piece(width, height, from)); from += height })
}
chapter('Tower Test', 'Chapter 1', [[800, 3000], [800, 1400], [800, 2500], [800, 600], [447, 900], [800, 1700]])
chapter('Tower Test', 'Chapter 2', [[1080, 52_000], [1080, 1500]])
chapter('Tower Test', 'Chapter 3', [[720, 4000], [720, 3000], [720, 2500]])
for (const name of ['Chapter 1', 'Chapter 2']) chapter('Book Test', name, Array.from({ length: 9 }, () => [700, 1000]))
const listing = () => readdirSync(LIBRARY, { recursive: true }).map((name) => { const stat = statSync(join(LIBRARY, name)); return `${name}|${stat.size}|${stat.mtimeMs}` }).join()
const before = listing()

/* ---------- what is on the screen ---------- */
/** Where everything lies, and which row of the chapter's drawing is on the reading line. */
const look = (page) => page.evaluate(() => {
  const root = document.querySelector('.reader-viewport')
  const zero = root.getBoundingClientRect().top - root.scrollTop
  const line = root.scrollTop + root.clientHeight * 0.35
  let on = null
  const chapters = [...document.querySelectorAll('.strip-chapter')].map((chapter) => {
    let row = 0
    const pages = [...chapter.querySelectorAll('.vpage')].map((box) => {
      const { top, width, height } = box.getBoundingClientRect()
      const natural = box.querySelector('img')?.naturalWidth || 0
      if (line >= top - zero && line < top - zero + height) on = { chapter: chapter.getAttribute('aria-label'), row: row + (line - top + zero) / height, natural }
      row += 1
      return { top: top - zero, width, height, drawn: !!box.firstChild }
    })
    return { name: chapter.getAttribute('aria-label'), pages }
  })
  return {
    chapters, on, top: root.scrollTop, height: root.clientHeight, width: root.clientWidth, strip: !!document.querySelector('.vertical-pages.is-strip'),
    title: document.querySelector('#reader-title, #source-reader-title')?.textContent, counter: document.querySelector('#counter')?.textContent, quiet: document.querySelector('.reader').classList.contains('is-quiet')
  }
})
const to = (page, top) => page.evaluate((value) => { document.querySelector('.reader-viewport').scrollTop = value }, top)
const settled = async (page, wait = 450) => { let last = -1; for (let i = 0; i < 60; i++) { await nap(60); const { top } = await look(page); if (top === last) break; last = top } await nap(wait) }
const drawn = (page) => page.waitForFunction(() => { const pictures = [...document.querySelectorAll('.vpage img')]; return pictures.length > 0 && pictures.every((image) => image.complete && image.naturalWidth) }, null, { timeout: 20000 })
const ready = (page) => page.waitForFunction(() => { const boxes = [...document.querySelectorAll('#spread .page-button:not(.end-card)')]; return boxes.length > 0 && boxes.every((box) => box.querySelector('canvas')) && !document.querySelector('.flip-leaf') }, null, { timeout: 20000 })
/** The darkest row of the strip, away from its edges. */
const darkest = async (app, page) => {
  const png = await page.screenshot()
  const at = await page.evaluate(() => { const box = document.querySelector('.vpage').getBoundingClientRect(); return box.left + box.width * 0.6 })
  return app.evaluate(({ nativeImage }, { data, x }) => {
    const image = nativeImage.createFromBuffer(Buffer.from(data, 'base64'))
    const { width, height } = image.getSize()
    const pixels = image.toBitmap()
    let least = 255
    for (let y = 0; y < height; y++) least = Math.min(least, pixels[(y * width + Math.round(x)) * 4 + 1])
    return least
  }, { data: png.toString('base64'), x: at })
}
const USER_DATA = join(BASE, 'userdata')
const file = (userData = USER_DATA) => JSON.parse(readFileSync(join(userData, 'library.json'), 'utf8'))
const kept = async (title, userData) => { await nap(1500); const library = file(userData); const series = library.series.find((entry) => entry.title === title); return { series, progress: library.progress[series.id], read: library.read[series.id] ?? [], prefs: library.readerPrefs } }
const open = async (page, title, key) => {
  await goHome(page)
  await page.click(`.series-card:has-text("${title}")`)
  await page.click(`[data-chapter="${key}"]`)
  await page.waitForSelector('#reader')
}
const errors = []
const start = async (options) => {
  const running = await launchApp({ userData: USER_DATA, ...options, env: { MANGA_SHELF_PICTURES_TO: OUT, ...options?.env } })
  running.page.on('pageerror', (error) => errors.push(error.message))
  await running.page.emulateMedia({ reducedMotion: 'no-preference' })
  await size(running.app, 1500, 940)
  return running
}
const size = (app, width, height) => app.evaluate(({ BrowserWindow }, box) => BrowserWindow.getAllWindows()[0].setContentSize(...box), [width, height])

/* ---------- 1) from a folder ---------- */
let { app, page } = await start({ fresh: true, pick: join(LIBRARY, 'Tower Test') })
const add = async () => {
  await page.click('#add')
  await page.click('[data-testid=choose-folder]')
  await page.waitForSelector('[data-testid=scan-summary]')
  await page.uncheck('[data-testid=find-online]')
  await page.click('#add-dialog button[type=submit]')
}
await add()
await page.waitForSelector('.series-card:has-text("Tower Test")')
await open(page, 'Tower Test', '1')
await page.waitForSelector('.vertical-pages.is-strip')
await drawn(page)
let now = await look(page)
ok(now.strip && now.counter.startsWith('0'), 'a work of long pictures opens as one strip by itself')
const first = now.chapters[0].pages
ok(first.length === 6 && first.every((at) => at.width === 800), `in one width, also the narrow picture: ${first.map((at) => at.width).join()}`)
ok(first.every((at, index) => index === 0 ? at.top === 0 : near(at.top, first[index - 1].top + first[index - 1].height, 0.01)), 'without gaps')
await page.mouse.move(750, 420)
await to(page, 2600)
await settled(page)
await page.waitForFunction(() => document.querySelector('.reader')?.classList.contains('is-quiet'))
await nap(300)
ok(await darkest(app, page) > 90, `and without a black line between two pictures (darkest row ${await darkest(app, page)})`)
await shot(page, 'reader-strip')

// Keys. Space goes on by most of a window, however long the picture is; Down runs while it is held.
await page.keyboard.press('Home')
await settled(page)
await page.keyboard.press('Space')
await settled(page)
now = await look(page)
ok(near(now.top, now.height * 0.85), `Space moves 85 percent of the window (${now.top} of ${now.height})`)
ok(now.quiet, 'going down, the controls leave')
await page.keyboard.press('Space')
await page.keyboard.press('Space')
await settled(page)
ok(near((await look(page)).top, now.height * 0.85 * 3), 'two quick presses move two steps')
await page.keyboard.press('Shift+Space')
await settled(page)
now = await look(page)
ok(near(now.top, now.height * 0.85 * 2) && !now.quiet, 'Shift and Space goes back, and the controls return')
await page.keyboard.down('ArrowDown')
await nap(700)
const running = await look(page)
await nap(200)
const further = await look(page)
await page.keyboard.up('ArrowDown')
await settled(page)
const stopped = await look(page)
await nap(300)
ok(further.top > running.top + 80 && running.top > now.top + 200 && stopped.top === (await look(page)).top, `Down scrolls smoothly while it is held, and stops (${[now.top, running.top, further.top, stopped.top].map(Math.round).join(', ')})`)
// Held, Space goes on step by step. Every "down" after the first is a repeat, as from a real keyboard.
const held = { top: (await look(page)).top, from: Date.now() }
for (let i = 0; i < 20; i++) { await page.keyboard.down('Space'); await nap(30) }
await page.keyboard.up('Space')
const time = Date.now() - held.from
await settled(page)
const went = ((await look(page)).top - held.top) / (now.height * 0.85)
ok(went >= 1.9 && went <= time / 320 + 1.1, `Space held down for ${time} ms goes on ${went.toFixed(1)} steps, not twenty`)
await page.mouse.move(750, 5)
await page.waitForFunction(() => !document.querySelector('.reader')?.classList.contains('is-quiet'))
ok(true, 'the mouse at the edge brings the controls back')
await page.mouse.move(750, 420)

// The width: Ctrl and the wheel, for the whole chapter, and what is under the mouse stays there.
const under = () => page.evaluate(() => { const box = document.elementFromPoint(750, 420).closest('.vpage'); const at = box.getBoundingClientRect(); return [box.dataset.page, (420 - at.top) / at.height] })
const was = await under()
await page.keyboard.down('Control')
for (let i = 0; i < 2; i++) { await page.mouse.wheel(0, -120); await nap(80) }
await page.keyboard.up('Control')
await settled(page)
now = await look(page)
const is = await under()
ok(now.chapters[0].pages.every((at) => at.width === 968), `Ctrl and the wheel change the width of the whole strip (${now.chapters[0].pages[0].width})`)
ok(was[0] === is[0] && Math.abs(was[1] - is[1]) < 0.002, 'and the drawing under the mouse stays under it')

/* ---------- 2) the next chapter follows below ---------- */
await page.keyboard.press('End')
await settled(page)
now = await look(page)
ok(now.counter.startsWith('100') && now.title === 'Chapter 1', `End shows the end of the chapter (${now.counter.slice(0, 5)})`)
await page.waitForFunction(() => document.querySelectorAll('.strip-chapter').length === 2)
ok(await page.textContent('.strip-name') === 'Chapter 2', 'below it, a line with the name of the next one')
for (let i = 0; i < 8; i++) { await page.mouse.wheel(0, 120); await nap(50) }
await settled(page)
now = await look(page)
ok(now.title === 'Chapter 2' && now.on.chapter === 'Chapter 2' && now.counter.startsWith('0'), `scrolling on, the reader is in chapter 2: ${now.title}, ${now.counter.slice(0, 3)}`)
await shot(page, 'reader-strip-next')
const untilSaved = async (check, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end;) { try { if (check()) return true } catch { /* not yet */ } await nap(100) } return false }
await untilSaved(() => { const l = file(), s = l.series.find((entry) => entry.title === 'Tower Test'); return l.read[s.id]?.join() === '1' && l.progress[s.id]?.chapterKey === '2' })
let library = await kept('Tower Test')
ok(library.read.join() === '1' && library.progress.chapterKey === '2', 'chapter 1 is marked read, and the place is in chapter 2')
ok(library.series.view.strip === true && library.series.view.stripWidth === 968 && library.prefs.mode === 'spread', `the view is kept with the work and not for all: ${JSON.stringify(library.series.view)}`)

// Deep in the picture of 1080 x 52,000: no jump when chapter 1 is let go of, sharp, and the place is kept to the row.
/** On every frame: the row on the reading line. */
await page.evaluate(() => {
  window.__rows = []
  const tick = () => {
    const root = document.querySelector('.reader-viewport')
    const box = [...document.querySelectorAll('.strip-chapter[aria-label="Chapter 2"] .vpage')][0]?.getBoundingClientRect()
    if (box) window.__rows.push(root.getBoundingClientRect().top + root.clientHeight * 0.35 - box.top)
    if (!window.__still) requestAnimationFrame(tick)
  }
  tick()
})
for (let i = 0; i < 60; i++) { await page.mouse.wheel(0, 240); await nap(25) }
await settled(page, 700)
const rows = await page.evaluate(() => { window.__still = true; return window.__rows })
const steps = rows.slice(1).map((row, index) => row - rows[index])
ok(Math.min(...steps) > -1 && Math.max(...steps) < 420, `nothing jumps while a chapter above is let go of (steps ${Math.round(Math.min(...steps))} to ${Math.round(Math.max(...steps))} px in ${rows.length} frames)`)
now = await look(page)
ok(now.chapters.map((entry) => entry.name).join() === 'Chapter 2', `and it is gone: ${now.chapters.map((entry) => entry.name).join()}`)
ok(now.on.natural === 1080, 'the long picture is shown at its own size')
ok(await darkest(app, page) > 90, 'all of the window is drawn')
const left = now.on.row
library = await kept('Tower Test')
ok(library.progress.page === 1 && Math.abs(library.progress.share - left) < 0.0001, `the place is saved inside the first picture: ${JSON.stringify(library.progress.share)} of page ${library.progress.page}`)
const same = async (label) => { now = await look(page); ok(Math.abs(now.on.row - left) * 46_600 < 2 && now.on.chapter === 'Chapter 2', `${label} (${((now.on.row - left) * 46_600).toFixed(1)} px off)`) }
await goHome(page)
await page.waitForSelector('#resume')
await page.click('#resume')
await drawn(page)
await settled(page)
await same('Resume opens on the same line')
await size(app, 1000, 700)
await settled(page)
now = await look(page)
ok(now.chapters[0].pages[0].width === 968, 'a smaller window keeps the width while it fits')
await same('and the place')
await size(app, 760, 700)
await settled(page)
now = await look(page)
ok(now.chapters[0].pages[0].width === now.width, `in a narrower one the strip is as wide as the window (${now.width})`)
await same('and the place')
await app.close()
;({ app, page } = await start())
await page.waitForSelector('#resume')
await page.click('#resume')
await drawn(page)
await settled(page)
await same('after a restart in another window too')

// Left in the middle of a movement: the place is where the strip was at that moment.
await page.keyboard.down('ArrowDown')
await nap(1500)
const last = await page.evaluate(() => {
  const root = document.querySelector('.reader-viewport')
  const box = document.querySelector('.vpage').getBoundingClientRect()
  const row = (root.getBoundingClientRect().top + root.clientHeight * 0.35 - box.top) / box.height
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  return row
})
await page.keyboard.up('ArrowDown')
await goHome(page)
await page.click('#resume')
await drawn(page)
await settled(page)
now = await look(page)
ok(last - left > 0.01 && Math.abs(now.on.row - last) * 46_600 < 40, `leaving while it moves keeps the place too (${((now.on.row - last) * 46_600).toFixed(1)} px off)`)

// Up again: the chapter that was let go of comes back above.
await page.keyboard.press('Home')
await settled(page)
await page.mouse.move(750, 420)
for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, 120); await nap(60) }
await settled(page)
for (let i = 0; i < 10; i++) { await page.mouse.wheel(0, -120); await nap(70) }
await page.waitForFunction(() => document.querySelector('.strip-chapter')?.getAttribute('aria-label') === 'Chapter 1', null, { timeout: 8000 })
await settled(page)
for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, -120); await nap(70) }
await settled(page)
now = await look(page)
ok(now.title === 'Chapter 1' && now.top > 0, `scrolling up from the top of a chapter goes on into the one before (${now.title}, ${now.counter.slice(0, 4)})`)

// The slider goes by how much has gone by.
await page.evaluate(() => { const input = document.querySelector('.page-scrubber-input'); input.value = '500'; input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })) })
await settled(page)
now = await look(page)
ok(now.counter.startsWith('50') && now.title === 'Chapter 1', `the slider goes to the middle of the chapter (${now.counter.slice(0, 4)})`)

/* ---------- 3) the list of chapters ---------- */
await page.keyboard.press('c')
await page.waitForSelector('.chapter-panel')
ok(await page.locator('.panel-chapter').count() === 3 && /^Chapter 1.*read$/.test(await page.textContent('.panel-chapter[aria-current]')), 'C opens the list of chapters, with the open one and what was read marked')
await shot(page, 'reader-strip-chapters')
await page.keyboard.press('ArrowDown')
await page.keyboard.press('ArrowDown')
await page.keyboard.press('Enter')
await page.waitForFunction(() => document.querySelector('#reader-title')?.textContent === 'Chapter 3')
await drawn(page)
now = await look(page)
ok(now.top === 0 && now.on.natural === 720 && await page.locator('.chapter-panel').count() === 0, 'a chapter chosen there opens at its start')
ok((await page.textContent('body')).includes('You reached the end of the series.'), 'under the last chapter the strip says so')
await page.keyboard.press('p')
await page.waitForFunction(() => document.querySelector('#reader-title')?.textContent === 'Chapter 2')
await page.keyboard.press('n')
await page.waitForFunction(() => document.querySelector('#reader-title')?.textContent === 'Chapter 3')
ok(true, 'N and P go to the next chapter and the one before')

/* ---------- 4) the menu of a page, in a strip: what the window shows ---------- */
await settled(page)
await to(page, 3600)
await settled(page)
await page.mouse.click(750, 420, { button: 'right' })
await page.waitForSelector('.pop-menu')
ok((await page.locator('.pop-menu button').allTextContents()).join(', ') === 'Copy this part, Save this part…, Use as cover of chapters 1–3, Rotate page, Bookmark this page', 'a right click opens the menu of the page')
await page.mouse.click(500, 300, { button: 'right' })
await nap(300)
const menuAt = await page.locator('.pop-menu').boundingBox()
ok(await page.locator('.pop-menu').count() === 1 && near(menuAt?.x, 500, 2) && near(menuAt?.y, 300, 2), 'a second one opens it where the mouse is then')
await page.mouse.move(750, 420)
await page.mouse.wheel(0, 100)
await page.waitForFunction(() => !document.querySelector('.pop-menu'))
await settled(page)
ok(true, 'the wheel closes it and moves the strip')
await to(page, 3600)
await settled(page)
await page.mouse.click(750, 420, { button: 'right' })
await page.waitForSelector('.pop-menu')
await page.click('[data-testid=page-copy]')
await page.waitForSelector('[data-testid=notice]:has-text("Copied.")')
const measure = (name) => app.evaluate(({ nativeImage }, path) => nativeImage.createFromPath(path).getSize(), join(OUT, name))
let picture = await measure('copied.png')
now = await look(page)
ok(near(picture.width, 720) && near(picture.height, now.height * 720 / now.chapters.at(-1).pages[0].width, 3), `copying takes what the window shows, across two pictures (${picture.width} x ${picture.height})`)

/* ---------- 5) a book beside it: a view for each work ---------- */
await app.close()
;({ app, page } = await start({ pick: join(LIBRARY, 'Book Test') }))
await add()
await page.waitForSelector('.series-card:has-text("Book Test")')
await open(page, 'Book Test', '1')
await ready(page)
ok(await page.getAttribute('#spread', 'data-pages') === '1,2', 'an ordinary manga opens in spreads as before')
const shown = (pages) => page.waitForFunction((wanted) => document.querySelector('#spread')?.dataset.pages === wanted && !document.querySelector('.flip-leaf'), pages, { timeout: 8000 })
await page.mouse.move(750, 420)
await page.mouse.wheel(0, 120)
await shown('3,4')
await nap(500)
await page.mouse.wheel(0, 120)
await shown('5,6')
await nap(500)
await page.mouse.wheel(0, -120)
await shown('3,4')
ok(true, 'the wheel turns one spread for each notch, and back')
await nap(400)

// Larger than the window: it opens on the page that is read first.
await page.click('#reader-view')
await page.click('.reader-tools button:has-text("Original")')
for (let i = 0; i < 6; i++) { await page.keyboard.press('+'); await nap(60) }
await page.click('#reader-view')
await page.mouse.move(750, 420)
await page.keyboard.press('Home')
await shown('1,2')
await nap(300)
const view = () => page.evaluate(() => { const root = document.querySelector('.reader-viewport'); return { left: Math.round(root.scrollLeft), top: Math.round(root.scrollTop), right: root.scrollWidth - root.clientWidth, bottom: root.scrollHeight - root.clientHeight, pages: document.querySelector('#spread').dataset.pages } })
let at = await view()
ok(at.right > 100 && at.left === at.right && at.top === 0, `a spread wider than the window opens at the right, on its first page (${at.left} of ${at.right})`)
await page.mouse.wheel(0, 120)
await settled(page)
ok((await view()).pages === '1,2' && (await view()).top > 0, 'zoomed in further than the window, the wheel scrolls and turns nothing')
await page.keyboard.press('Home')
await page.keyboard.press('ArrowLeft')
await shown('3,4')
await nap(300)
at = await view()
ok(at.left === at.right && at.top === 0, 'and so does the next one')
const stops = []
for (let i = 0; i < 12; i++) { await page.keyboard.press('Space'); await settled(page, 150); at = await view(); if (at.pages !== '3,4') break; stops.push(`${at.left === 0 ? 'left' : 'right'} ${at.top}`) }
await shown('5,6')
at = await view()
ok(at.pages === '5,6' && at.left === at.right && stops.some((stop) => stop.startsWith('right')) && stops.at(-1) === `left ${at.bottom}`, `Space shows the rest of the spread, right page first, before it turns (${stops.join('; ')})`)
await page.keyboard.press('Shift+Space')
await shown('3,4')
await settled(page, 200)
at = await view()
ok(at.left === 0 && at.top === at.bottom, 'going back, the spread before opens at its end')

// Read downwards, pages keep a small gap and come to the top one by one.
await page.click('#reader-view')
await page.click('.reader-tools button:has-text("Fit height")')
await page.click('.reader-tools .zoom-value')
await page.click('#reader-view')
await page.click('button[title="Vertical scroll"]')
await page.waitForSelector('.vertical-pages')
await drawn(page)
await settled(page)
now = await look(page)
const pages = now.chapters[0].pages
ok(!now.strip && pages.slice(1).every((box, index) => near(box.top - pages[index].top - pages[index].height, 12, 0.01)), 'the same manga read downwards keeps a small gap between its pages')
ok(now.counter === 'Page 3 of 9' && near(now.top, pages[2].top - 8, 1), `and stays on its page (${now.counter})`)
await page.keyboard.press('Space')
await settled(page)
now = await look(page)
ok(now.counter === 'Page 4 of 9' && near(now.top, pages[3].top - 8, 1), `Space brings the next page to the top (${now.counter})`)
library = await kept('Book Test')
ok(library.series.view.mode === 'vertical' && library.series.workKind === undefined && library.prefs.mode === 'spread', 'that is kept for this manga only')
ok((await kept('Tower Test')).series.view.stripWidth === 968, 'the strip beside it keeps its own')
await page.click('button[title="Double page"]')
await ready(page)
ok(await page.getAttribute('#spread', 'data-pages') === '3,4', 'back in spreads it is at the same page')

// The menu of a page: the whole page, as it is in its file.
await page.locator('#spread .page-button').first().click({ button: 'right' })
await page.click('[data-testid=page-save]')
await page.waitForSelector('[data-testid=notice]:has-text("Saved.")')
ok(readFileSync(join(OUT, 'Book Test, Chapter 1, page 4.png')).equals(readFileSync(join(LIBRARY, 'Book Test', 'Chapter 1', '004.png'))), 'Save picture writes the page byte for byte')
await page.locator('#spread .page-button').first().click({ button: 'right' })
await page.click('[data-testid=page-cover]')
await page.waitForSelector('[data-testid=notice]:has-text("cover of volume 1")')
library = await kept('Book Test')
ok(existsSync(join(USER_DATA, 'covers', library.series.customCovers['1'])), 'Use as cover makes it the cover of its volume')
await page.keyboard.press('ContextMenu')
await page.waitForSelector('.pop-menu')
await page.keyboard.press('End')
await page.keyboard.press('Enter')
await page.waitForFunction(() => document.querySelector('#bookmark')?.getAttribute('aria-pressed') === 'true')
ok(true, 'the menu key opens it too, and its last entry sets a bookmark')
await page.evaluate(() => window.dispatchEvent(new MouseEvent('mouseup', { button: 3, bubbles: true })))
await page.waitForSelector('#shelf-title')
ok(true, 'the back button of the mouse leaves the reader')
await app.close()

/* ---------- 6) from a site ---------- */
const scans = { 1: [[800, 9000], [800, 7000], [800, 3000], ...Array.from({ length: 17 }, () => [800, 2600])], 2: [[720, 6000], [720, 5000]], 3: [[800, 5000]] }
const asked = []
const pictures = new Map()
const works = Array.from({ length: 12 }, (_, index) => `river-${String.fromCharCode(97 + index)}`)
const server = createServer((request, response) => {
  const url = new URL(request.url, 'https://fake-site.com')
  const html = (body) => { response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); response.end(`<html><head><meta property="og:site_name" content="Fake Site"></head><body>${body}</body></html>`) }
  const png = (key, make) => { if (!pictures.has(key)) pictures.set(key, make()); response.writeHead(200, { 'content-type': 'image/png' }); response.end(pictures.get(key)) }
  if (url.pathname.startsWith('/covers/')) return png('cover', () => piece(200, 300))
  const scan = /^\/scans\/[\w-]+\/(\d+)\/(\d+)\.png$/.exec(url.pathname)
  if (scan) { asked.push(`${scan[1]}/${scan[2]}`); return void setTimeout(() => png(`${scan[1]}/${scan[2]}`, () => piece(...scans[scan[1]][scan[2] - 1])), 120) }
  const [, , slug, part] = url.pathname.split('/')
  if (url.pathname === '/') return html(works.map((work) => `<div><a href="/comic/${work}/"><img src="/covers/${work}.png" alt="${work}"></a><h3><a href="/comic/${work}/">${work}</a></h3></div>`).join(''))
  if (!works.includes(slug)) { response.writeHead(404); return response.end() }
  if (part) return html(`<h1>${slug}</h1><div>${scans[part.replace('chapter-', '')].map((_, index) => `<p><img src="/scans/${slug}/${part.replace('chapter-', '')}/${index + 1}.png"></p>`).join('')}</div>`)
  return html(`<div><img src="/covers/${slug}.png" alt="${slug}"><h1>${slug}</h1></div><ul>${[3, 2, 1].map((number) => `<li><a href="/comic/${slug}/chapter-${number}/">Chapter ${number}</a></li>`).join('')}</ul>`)
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const SITE_DATA = join(BASE, 'site-userdata')
const env = { MANGA_SHELF_FAKE_SITE: `http://127.0.0.1:${server.address().port}`, MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0' }
;({ app, page } = await start({ fresh: true, userData: SITE_DATA, env }))
await openSites(page)
await addSite(page, 'fake-site.com')
await openSiteWork(page, 'river-b')
await page.locator('.source-chapter-open:has-text("Chapter 1")').click()
await page.waitForSelector('.vertical-pages.is-strip', { timeout: 15000 })
await drawn(page)
await settled(page, 900)
now = await look(page)
ok(now.chapters[0].pages.length === 20 && now.chapters[0].pages[0].height === 9000, 'a manhwa on a site opens as one strip by itself, as soon as its first pictures are there')
const ahead = new Set(asked.filter((entry) => entry.startsWith('1/')))
ok(ahead.size >= 3 && ahead.size <= 12, `only the pictures near the window are fetched (${ahead.size} of 20)`)
await page.mouse.move(750, 420)
await to(page, 12_000)
await settled(page, 1200)
await drawn(page)
now = await look(page)
const place = now.on.row
library = await kept('river-b', SITE_DATA)
ok(library.progress.page === 2 && library.progress.share > 0.4 && library.series.view.strip === true, `the place in it is kept: page ${library.progress.page}, ${library.progress.share}`)
await goHome(page)
await page.click('#resume')
await page.waitForSelector('.vertical-pages.is-strip')
await drawn(page)
await settled(page, 900)
now = await look(page)
ok(Math.abs(now.on.row - place) * 7000 < 2, `and found again, although the pictures come one by one (${((now.on.row - place) * 7000).toFixed(1)} px off)`)
await page.keyboard.press('End')
await settled(page, 900)
await page.waitForFunction(() => document.querySelector('.strip-name')?.textContent === 'Chapter 2', null, { timeout: 8000 })
for (let i = 0; i < 9; i++) { await page.mouse.wheel(0, 120); await nap(60) }
await page.waitForFunction(() => document.querySelector('#source-reader-title')?.textContent === 'Chapter 2', null, { timeout: 8000 })
await drawn(page)
await untilSaved(() => { const l = file(SITE_DATA), s = l.series.find((entry) => entry.title === 'river-b'); return l.read?.[s.id]?.join() === '1' && l.progress[s.id]?.chapterKey === '2' })
library = await kept('river-b', SITE_DATA)
ok(library.read.join() === '1' && library.progress.chapterKey === '2', 'its next chapter follows below: chapter 1 is read, the place is in chapter 2')
await shot(page, 'reader-strip-site')
await page.click('#reader-chapters')
ok(await page.locator('.panel-chapter').count() === 3 && await page.textContent('.panel-chapter[aria-current]') === 'Chapter 2', 'the list of chapters is there for a site too, in reading order')
await page.click('#next-chapter')
await page.waitForFunction(() => document.querySelector('#source-reader-title')?.textContent === 'Chapter 3', null, { timeout: 8000 })
await page.waitForSelector('.vertical-end')
ok((await page.textContent('.vertical-end')).includes('newest chapter on the site'), 'and says when there is no more')
await app.close()
server.close()

ok(listing() === before, 'nothing in the manga folders changed')
ok(errors.length === 0, `no page errors (${errors.join('; ')})`)
