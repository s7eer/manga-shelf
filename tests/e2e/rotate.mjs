// Turning pages that were scanned the wrong way round: one page, the whole chapter, and back. The pages of corner-pages.mjs show how they are turned,
// whoever shows them: folders, archives, PDFs and sites, in every view, small, enlarged, enhanced, copied, on Home, with their translation, after a
// restart and out of a backup. `node tests/e2e/rotate.mjs keys site` runs only those parts.
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { CORNERS, H, W, WORDS, cornersIn, hidden, scan, scannedPdf, turnOf, turned } from './corner-pages.mjs'
import { makeZip } from './fixtures.mjs'
import { chooseSite, goHome, launchApp, openSettings, openSiteWork, pageView, ROOT, shot } from './harness.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const nap = (ms) => new Promise((done) => setTimeout(done, ms))
const until = async (test, ms = 12_000) => { for (const end = Date.now() + ms; Date.now() < end; await nap(80)) { const value = await Promise.resolve().then(test).catch(() => null); if (value) return value } return null }
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => from + index)
const BASE = resolve(ROOT, '.tmp/rotate-suite')
const WORKS = join(BASE, 'works'), PICTURES = join(BASE, 'pictures'), SENT = join(BASE, 'sent')
rmSync(BASE, { recursive: true, force: true })
for (const folder of [WORKS, PICTURES, SENT]) mkdirSync(folder, { recursive: true })

/** A work; each chapter is its kind and the turns its pages were scanned with. */
function work(id, title, chapters, more = {}) {
  const rootPath = join(WORKS, id)
  mkdirSync(rootPath, { recursive: true })
  const entries = chapters.map(([kind, turns, extra = {}], index) => {
    const number = index + 1, file = `Chapter ${number}${{ images: '', zip: '.cbz', pdf: '.pdf' }[kind]}`
    const pages = kind === 'pdf' ? [] : [...turns].map((turn, at) => ({ name: `${String(at + 1).padStart(3, '0')}.png`, data: scan(Number(turn)) }))
    if (kind === 'images') { mkdirSync(join(rootPath, file), { recursive: true }); for (const { name, data } of pages) writeFileSync(join(rootPath, file, name), data) }
    else writeFileSync(join(rootPath, file), kind === 'zip' ? makeZip(pages) : scannedPdf(turns.length, turns[0] === '2'))
    return { key: String(number), number, label: `Chapter ${number}`, file, ...(kind === 'pdf' ? {} : { kind }), variants: [], ...extra }
  })
  return { id, title, rootPath, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, chapters: entries, ...more }
}

/* ---------- the app ---------- */
const errors = []
let running = null, count = 0
async function open(works, { at = {}, userData = join(BASE, `data-${++count}`), prefs = { mode: 'spread', fit: 'height', zoom: 1 }, env = {}, sites = [], settings = {}, again = false, resume = true, motion = 'reduce' } = {}) {
  if (!again) {
    mkdirSync(userData, { recursive: true })
    const progress = works.length ? { [works[0].id]: { page: 1, variant: null, updatedAt: Date.now(), chapterKey: '1', ...at } } : {}
    if (works.length) writeFileSync(join(userData, 'library.json'), JSON.stringify({ version: 1, series: works, progress, read: {}, bookmarks: {}, followed: [], readerPrefs: prefs }))
    writeFileSync(join(userData, 'settings.json'), JSON.stringify({ autoLookupOnline: false, autoUpdate: false, ...settings }))
    if (sites.length) writeFileSync(join(userData, 'sites.json'), JSON.stringify({ version: 1, sites }))
  }
  const { app, page } = await launchApp({ userData, env: { MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_CALENDAR_OFF: '1', MANGA_SHELF_PICTURES_TO: PICTURES, ...env } })
  running = app
  page.on('pageerror', (error) => errors.push(error.message))
  await page.emulateMedia({ reducedMotion: motion })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1500, 940))
  await nap(300)
  if (resume && works.length) { await page.click('#resume'); await shown(page) }
  const library = () => JSON.parse(readFileSync(join(userData, 'library.json'), 'utf8'))
  /** How the pages of the first chapter are turned in the library, once it says so. */
  const keptAs = async (wanted) => { const read = () => library().series[0]?.chapters[0]?.turned; await until(() => read() === wanted, 4000); return read() }
  return { app, page, userData, library, keptAs }
}
const shown = (page) => page.waitForFunction(() => {
  const boxes = [...document.querySelectorAll('#spread .page-button:not(.end-card)')]
  return boxes.length > 0 && boxes.every((box) => { const picture = box.querySelector('canvas, img'); return picture && (picture.tagName === 'CANVAS' ? picture.width > 0 : picture.complete && picture.naturalWidth) }) && !document.querySelector('.flip-leaf')
}, null, { timeout: 20_000 })
const spread = (page) => page.evaluate(() => document.querySelector('#spread')?.dataset.pages ?? null)
const chapterIs = (page, number) => page.waitForFunction((number) => document.querySelector('#reader-title')?.textContent.includes(`Chapter ${number}`), number).then(() => shown(page))
/** The mouse on no page. */
const aside = (page) => page.mouse.move(4, 470)
/** The bars and notices of the reader may lie over the corners. */
const BARS = '.reader-chrome, .reader-bottom, .notices, .folio'
/** The page lies there so, in its own shape. Asked again until it does: it is drawn anew a moment after it is turned. */
async function lies(app, page, number, wanted, { inset, without = '' } = {}) {
  const target = page.locator(`.page-button[data-page="${number}"]`).first()
  await hidden(page, `${BARS}${without}`)
  let now = null
  await until(async () => { now = await turnOf(app, target, inset); return now.turn === wanted }, 5000)
  await hidden(page, '', false)
  return { ok: now?.turn === wanted && Math.abs(now.shape / (wanted % 2 ? H / W : W / H) - 1) < 0.02, said: `${now?.corners} ${now?.shape.toFixed(2)}` }
}
const said = (...states) => `(${states.map((state) => state.said).join(', ')})`
const notices = (page) => page.evaluate(() => [...document.querySelectorAll('[data-testid=notice]')].map((one) => `${one.querySelector('.notice-text').textContent} ${[...one.querySelectorAll('button')].map((button) => button.textContent).join('/')}`))
const press = async (page, words) => { await page.locator('[data-testid=notice-action]', { hasText: words }).last().click(); await nap(150); await aside(page) }
const menuOn = async (page, number, choose) => {
  await page.locator(`.page-button[data-page="${number}"]`).first().click({ button: 'right' })
  await page.waitForSelector('[data-testid=pop-menu]')
  const labels = await page.locator('[data-testid=pop-menu] button').allTextContents()
  if (choose) await page.click(`[data-testid=${choose}]`)
  else await page.keyboard.press('Escape')
  await aside(page)
  return labels
}
/** To a page by turning. */
const goTo = async (page, number) => {
  await page.keyboard.press('Home')
  await shown(page)
  for (let turn = 0; turn < 12 && !(await spread(page)).split(',').includes(String(number)); turn++) { const before = await spread(page); await page.keyboard.press('ArrowLeft'); await until(async () => await spread(page) !== before); await shown(page) }
}
const wholeChapter = async (page) => { await aside(page); await page.keyboard.press('r'); await page.keyboard.press('r'); await press(page, 'Whole chapter') }
/** A leaf that turns, stopped as it lifts and as it lands: how the four pages on it and beside it are turned, from left to right. */
async function leaf(app, page, key) {
  await page.evaluate(() => {
    window.__leaf = null
    const seen = new MutationObserver(() => {
      if (!document.querySelector('.flip-leaf canvas')?.width) return
      seen.disconnect()
      window.__leaf = document.getAnimations().filter((animation) => animation.effect.target.closest('.reader-stage'))
      for (const animation of window.__leaf) { animation.pause(); animation.currentTime = 0 }
    })
    seen.observe(document.querySelector('.reader-viewport'), { childList: true, subtree: true })
  })
  await page.keyboard.press(key)
  await until(() => page.evaluate(() => window.__leaf?.length))
  const { x, y, width, height } = await page.locator('#spread').boundingBox(), turns = []
  await hidden(page, BARS)
  for (const at of [0, 0.999]) {
    await page.evaluate((at) => { for (const animation of window.__leaf) animation.currentTime = animation.effect.getComputedTiming().duration * at }, at)
    await nap(200)
    for (const left of [x, x + width / 2]) turns.push(CORNERS[(await cornersIn(app, (await page.screenshot({ clip: { x: left, y, width: width / 2, height } })).toString('base64'))).corners] ?? null)
  }
  await hidden(page, '', false)
  await page.evaluate(() => { for (const animation of window.__leaf.splice(0)) animation.finish() })
  await shown(page)
  return turns.join()
}

const parts = []
const part = (name, run) => parts.push([name, run])

/* ---------- one page, and back ---------- */
part('keys', async () => {
  const { app, page, keptAs } = await open([work('keys', 'Right Way Up', [['images', '00000000'], ['images', '0000']])])
  await aside(page)
  let now = await lies(app, page, 1, 0)
  ok(now.ok && await spread(page) === '1,2', `a page that nobody turned lies as it came ${said(now)}`)
  await page.keyboard.press('r')
  now = await lies(app, page, 1, 1)
  ok(now.ok && await spread(page) === '1', `R turns the first of two pages to the right, and wide as it is now it stands alone ${said(now)}`)
  ok((await notices(page)).join('|') === 'Page rotated. Whole chapter/Undo', `a notice says so (${await notices(page)})`)
  await shot(page, 'rotate-one')
  await page.keyboard.press('r')
  now = await lies(app, page, 1, 2)
  ok(now.ok && await spread(page) === '1,2' && (await notices(page)).length === 1, `once more, and it is upside down beside its neighbour, under the same notice ${said(now)}`)
  ok(await keptAs('20000000') === '20000000', 'the library keeps it')
  await page.keyboard.press('Shift+R')
  now = await lies(app, page, 1, 1)
  ok(now.ok, `Shift and R turn it to the left ${said(now)}`)
  await press(page, 'Undo')
  now = await lies(app, page, 1, 0)
  ok(now.ok && await spread(page) === '1,2' && await keptAs(undefined) === undefined && (await notices(page)).length === 0, `Undo takes all of these presses back, and nothing is kept ${said(now)}`)

  await page.locator('.page-button[data-page="2"]').hover()
  await page.keyboard.press('r')
  now = await lies(app, page, 2, 1)
  ok(now.ok && await spread(page) === '2', `with the mouse on the second page that one is meant, and it stays on the screen (${await spread(page)}) ${said(now)}`)
  await aside(page)
  await page.keyboard.press('ArrowLeft')
  await until(async () => await spread(page) === '3,4')
  ok(await spread(page) === '3,4', `the pairs behind it are right (${await spread(page)})`)
  await page.keyboard.press('ArrowRight')
  await until(async () => await spread(page) === '2')
  await shown(page)
  for (let round = 0; round < 3; round++) await page.keyboard.press('r')
  now = await lies(app, page, 2, 0)
  ok(now.ok && await spread(page) === '1,2' && (await notices(page)).length === 0 && await keptAs(undefined) === undefined, `all the way round it is as it came, and nothing is said or kept (${await notices(page)})`)

  let labels = await menuOn(page, 2, 'page-rotate')
  now = await lies(app, page, 2, 1)
  ok(labels.includes('Rotate page') && !labels.includes('Put it back') && now.ok, `"Rotate page" in the menu means the page it was opened on (${labels.join(', ')})`)
  labels = await menuOn(page, 2, 'page-put-back')
  now = await lies(app, page, 2, 0)
  ok(labels.includes('Put it back') && now.ok && await keptAs(undefined) === undefined, `and "Put it back" stands there where a page is turned ${said(now)}`)

  await wholeChapter(page)
  ok(await keptAs('22222222') === '22222222' && (await notices(page)).join('|') === 'All pages rotated. Undo', `"Whole chapter" turns every page (${await notices(page)})`)
  await goTo(page, 5)
  now = await lies(app, page, 5, 2)
  ok(now.ok && await spread(page) === '5,6', `also those further on ${said(now)}`)
  await page.keyboard.press('Shift+R')
  ok(await keptAs('22221222') === '22221222', 'one page of it turns alone')
  await press(page, 'Undo')
  ok(await keptAs('22222222') === '22222222', 'and back')
  await page.keyboard.press('n')
  await chapterIs(page, 2)
  now = await lies(app, page, 1, 0)
  ok(now.ok, `the next chapter is not touched ${said(now)}`)
  await page.keyboard.press('p')
  await chapterIs(page, 1)
  await aside(page)
  await page.keyboard.press('r')
  await page.keyboard.press('n')
  await chapterIs(page, 2)
  await press(page, 'Undo')
  await shown(page)
  now = await lies(app, page, 1, 0)
  ok(await keptAs('22222222') === '22222222' && now.ok && (await page.textContent('#reader-title')).includes('Chapter 2'), `Undo still means its chapter when another one is open, and nobody is sent back to it ${said(now)}`)
  await page.keyboard.press('Shift+?')
  ok(await page.evaluate(() => [...document.querySelectorAll('#reader-help .shortcut-row')].some((row) => /^R.*[Rr]otate/.test(row.textContent))), 'the sheet of shortcuts names R')
  await app.close()
})

/* ---------- files of every kind, in every view ---------- */
for (const kind of ['images', 'zip', 'pdf']) part(kind, async () => {
  const { app, page, keptAs } = await open([work(kind, 'Upside Down', [[kind, '22222222']])], { motion: 'no-preference' })
  await aside(page)
  ok((await lies(app, page, 1, 2)).ok, `${kind}: the chapter came upside down`)
  await wholeChapter(page)
  await keptAs('22222222')
  let now = [await lies(app, page, 1, 0), await lies(app, page, 2, 0)]
  ok(now.every((one) => one.ok), `R, R, "Whole chapter", and it is the right way up ${said(...now)}`)
  await nap(900)
  const turns = await leaf(app, page, 'ArrowLeft')
  ok(turns === '0,0,0,0', `the leaf that turns shows its pages so, too (${turns})`)
  now = await lies(app, page, 3, 0)
  ok(now.ok, `and so does the next spread ${said(now)}`)
  await page.keyboard.press('+')
  await page.keyboard.press('+')
  await nap(900)
  const sharp = await page.evaluate(() => [...document.querySelectorAll('#spread .page-button')].map((box) => { const canvas = box.querySelector('canvas'); return Math.abs(canvas.width / Math.min(box.getBoundingClientRect().width * devicePixelRatio, 600) - 1) }))
  ok(await spread(page) === '3,4' && (kind === 'pdf' || sharp.every((off) => off < 0.02)), `enlarged it is drawn anew (${sharp.map((off) => off.toFixed(3))})`)
  await page.keyboard.press('0')
  await page.keyboard.press('g')
  await page.waitForFunction(() => document.querySelectorAll('#reader-all-pages .mini[data-mini] img').length >= 6, null, { timeout: 15_000 })
  const small = []
  for (const number of [1, 3, 6]) small.push((await turnOf(app, page.locator(`#reader-all-pages .mini[data-mini="${number}"] img`).first(), 0.06)).turn)
  ok(small.join() === '0,0,0', `the small pages are the right way up (${small})`)
  await shot(page, `rotate-all-${kind}`)
  await page.keyboard.press('Escape')
  await page.mouse.move(700, 900)
  await nap(500)
  const track = await page.locator('.page-scrubber-input').boundingBox()
  await page.mouse.move(track.x + track.width * 0.4, track.y + track.height / 2)
  await page.waitForSelector('.slider-card .mini[data-mini] img')
  const over = await turnOf(app, page.locator('.slider-card .mini[data-mini] img').first(), 0.06)
  ok(over.turn === 0, `and the one over the slider (${over.corners})`)
  await aside(page)
  await page.keyboard.press('Home')
  await until(async () => await spread(page) === '1,2')
  await page.keyboard.press('r')
  await keptAs('32222222')
  await page.keyboard.press('g')
  await page.waitForSelector('#reader-all-pages .mini[data-mini="1"] img')
  const again = await turnOf(app, page.locator('#reader-all-pages .mini[data-mini="1"] img').first(), 0.06)
  ok(again.turn === 1 && again.shape > 1, `a page that is turned later has another small picture (${again.corners}, ${again.shape.toFixed(2)})`)
  await page.keyboard.press('Escape')
  await press(page, 'Undo')

  await page.click('.reader-bottom [title="Single page"]')
  await until(async () => await spread(page) === '1')
  await shown(page)
  now = await lies(app, page, 1, 0)
  ok(now.ok && await spread(page) === '1', `one page at a time ${said(now)}`)
  await aside(page)
  await page.keyboard.press('r')
  for (const fit of ['Fit width', 'Original', 'Fit height']) {
    await pageView(page, `.reader-tools [aria-label=Fit] button:has-text("${fit}")`)
    await nap(400)
    const box = await page.locator('.page-button[data-page="1"]').first().boundingBox()
    ok(Math.abs(box.width / box.height / (H / W) - 1) < 0.02 && (fit !== 'Original' || kind === 'pdf' || Math.abs(box.width - H) < 2), `${fit}: a page on its side has its own shape (${Math.round(box.width)} x ${Math.round(box.height)})`)
  }
  await press(page, 'Undo')
  await page.click('.reader-bottom [title="Vertical scroll"]')
  await page.waitForSelector('.vpage canvas, .vpage img')
  now = await lies(app, page, 1, 0, { inset: 0.06 })
  ok(now.ok, `read downwards ${said(now)}`)
  await app.close()
})

/* ---------- a strip, and the place in it ---------- */
part('strip', async () => {
  const view = { mode: 'vertical', strip: true, stripWidth: 420 }
  for (const kind of ['images', 'pdf']) {
    const { app, page, keptAs } = await open([work(`strip-${kind}`, 'Down The Road', [[kind, '0'.repeat(12)], [kind, '0000']], { view })], { resume: false, at: { page: 5, share: 0.4 } })
    await page.click('#resume')
    await page.waitForSelector('.vpage canvas, .vpage img')
    await nap(900)
    /** The page at the reading line, and how far down it that is. */
    const place = () => page.evaluate(() => {
      const root = document.querySelector('.reader-viewport').getBoundingClientRect(), line = root.top + root.height * 0.35
      const box = [...document.querySelectorAll('[data-chapter="1"] .vpage')].map((one) => ({ page: Number(one.dataset.page), at: one.getBoundingClientRect() })).find(({ at }) => at.top <= line && at.bottom > line)
      return box ? { page: box.page, share: Number(((line - box.at.top) / box.at.height).toFixed(3)) } : null
    })
    const before = await place(), stays = (now) => !!now && now.page === before.page && Math.abs(now.share - before.share) < 0.03
    const box = await page.locator(`.vpage[data-page="${before.page}"]`).first().boundingBox()
    await page.mouse.move(box.x + box.width / 2, 350)
    await page.keyboard.press('r')
    await nap(700)
    const after = await place(), number = before.page
    ok(await keptAs(`${'0'.repeat(number - 1)}1${'0'.repeat(12 - number)}`) && stays(after), `${kind}: a page that is turned in a strip stays at its place (${JSON.stringify([before, after])})`)
    let now = await lies(app, page, number, 1, { inset: 0.06 })
    ok(now.ok, `and lies there turned ${said(now)}`)
    await shot(page, `rotate-strip-${kind}`)
    await page.locator('[data-testid=notice-action]', { hasText: 'Whole chapter' }).click()
    await nap(900)
    const whole = await place()
    ok(await keptAs('1'.repeat(12)) === '1'.repeat(12) && stays(whole), `the whole chapter is another height then, and the place is the same (${JSON.stringify(whole)})`)
    now = await lies(app, page, number, 1, { inset: 0.06 })
    const gaps = await page.evaluate(() => { const boxes = [...document.querySelectorAll('[data-chapter="1"] .vpage')].map((one) => one.getBoundingClientRect()); return Math.max(...boxes.slice(1).map((box, index) => Math.abs(box.top - boxes[index].bottom))) })
    ok(now.ok && gaps < 1, `its pages follow each other without a gap (${gaps.toFixed(2)} px) ${said(now)}`)
    // Up to here all of it is paper, so whatever is darker is a line between two pages.
    const darkest = async () => {
      await hidden(page, BARS)
      const { x, width } = await page.locator('.vpage').first().boundingBox(), data = (await page.screenshot({ clip: { x: x + width * 0.3, y: 0, width: 4, height: 900 } })).toString('base64')
      await hidden(page, '', false)
      return app.evaluate(({ nativeImage }, data) => { const image = nativeImage.createFromBuffer(Buffer.from(data, 'base64')), { width, height } = image.getSize(), pixels = image.toBitmap(), rows = Array.from({ length: height }, (_, y) => pixels[(y * width + 1) * 4 + 1]); return rows.filter((value, y) => y > 1 && y < height - 2 && value < 215 && rows[y - 2] > 220 && rows[y + 2] > 220).length }, data)
    }
    const lines = []
    for (const by of [0.3, 0.4, 0.7]) { await page.evaluate((by) => document.querySelector('.reader-viewport').scrollBy(0, by), by); await nap(200); lines.push(await darkest()) }
    ok(lines.every((count) => count === 0), `and no line shows between them, wherever the strip stands (${lines})`)
    await press(page, 'Undo')
    await nap(700)
    ok(stays(await place()), `and Undo leaves the place as well (${JSON.stringify(await place())})`)
    await app.close()
  }
})

/* ---------- wide scans that lie on their side ---------- */
part('scans', async () => {
  const { app, page, library, keptAs } = await open([work('scans', 'On Its Side', [['zip', '00330000']])])
  await aside(page)
  const lay = async () => {
    const seen = []
    await page.keyboard.press('Home')
    await until(async () => (await spread(page)).startsWith('1'))
    for (let turn = 0; turn < 9 && !(await page.locator('#spread .end-card').count()); turn++) { const before = await spread(page); seen.push(before); await page.keyboard.press('ArrowLeft'); await until(async () => await spread(page) !== before) }
    return seen.join(' ')
  }
  const before = await lay()
  ok(before === '1,2 3 4 5,6 7,8', `two wide scans stand alone (${before})`)
  await goTo(page, 3)
  await page.keyboard.press('r')
  let now = await lies(app, page, 3, 0)
  ok(now.ok, `one that is turned is a page as the others ${said(now)}`)
  await goTo(page, 4)
  await page.keyboard.press('r')
  now = await lies(app, page, 4, 0)
  ok(now.ok && await keptAs('00110000') === '00110000', `and so is the other ${said(now)}`)
  await shot(page, 'rotate-scans')
  const after = await lay()
  ok(after === '1,2 3,4 5,6 7,8', `so they lie side by side, and the pairs are right (${after})`)
  const chapter = await until(() => { const [entry] = library().series[0].chapters; return entry.widePages && entry })
  ok(chapter?.widePages.join() === '3,4', `what was counted in the file stays about the file (${chapter?.widePages})`)
  await app.close()
})

/* ---------- copied and saved ---------- */
const emptied = () => { for (const name of readdirSync(PICTURES)) rmSync(join(PICTURES, name)) }
part('copy', async () => {
  const { app, page } = await open([work('copy', 'Taken Along', [['images', '2222']])])
  await aside(page)
  const taken = async (choice, ending) => {
    emptied()
    await menuOn(page, 1, choice)
    const name = await until(() => readdirSync(PICTURES).find((one) => one.endsWith(ending)))
    await nap(300)
    return { bytes: readFileSync(join(PICTURES, name)), ...await cornersIn(app, readFileSync(join(PICTURES, name)).toString('base64')) }
  }
  const plain = await taken('page-save', '.png')
  ok(CORNERS[plain.corners] === 2 && plain.bytes.equals(scan(2)), 'a page that nobody turned is saved byte for byte')
  await page.keyboard.press('r')
  await lies(app, page, 1, 3)
  const saved = await taken('page-save', '.jpg'), copied = await taken('page-copy', '.png')
  ok(CORNERS[saved.corners] === 3 && saved.width === H && saved.height === W, `a turned one is saved as it is seen (${saved.corners}, ${saved.width} x ${saved.height})`)
  ok(CORNERS[copied.corners] === 3 && copied.width === H, `and copied so (${copied.corners}, ${copied.width} x ${copied.height})`)
  await app.close()
})

/* ---------- the enhanced copy ---------- */
part('enhance', async () => {
  const models = join(BASE, 'models')
  mkdirSync(models, { recursive: true })
  for (const ending of ['param', 'bin']) writeFileSync(join(models, `realesr-animevideov3-x2.${ending}`), '')
  const { app, page, keptAs } = await open([work('enhance', 'Sharper', [['images', '222222']])], {
    settings: { enhanceWhileReading: true }, motion: 'no-preference',
    env: { MANGA_SHELF_FAKE_UPSCALER: resolve(ROOT, 'tests/fixtures/fake-upscaler.mjs'), MANGA_SHELF_FAKE_UPSCALER_MODELS: models, MANGA_SHELF_FAKE_UPSCALER_DELAY_MS: '100' }
  })
  await aside(page)
  // Enlarged, so that its own pixels are not enough.
  await page.keyboard.press('+')
  await page.keyboard.press('+')
  await page.keyboard.press('+')
  const enhanced = (number) => page.waitForFunction((number) => document.querySelector(`#spread .page-enhance[data-page="${number}"][data-state=ready] img`)?.naturalWidth > 0, number, { timeout: 20_000 })
  await enhanced(1)
  await enhanced(2)
  await page.keyboard.press('0')
  // The page under it is hidden, so that only the copy can be seen.
  const only = { without: ', #spread .page-host' }
  ok((await lies(app, page, 1, 2, only)).ok, 'the enhanced copy lies over the page')
  await page.keyboard.press('r')
  await enhanced(1)
  let now = await lies(app, page, 1, 3, only)
  ok(now.ok, `it is turned with the page ${said(now)}`)
  await page.keyboard.press('r')
  await press(page, 'Whole chapter')
  await keptAs('222222')
  await enhanced(1)
  await enhanced(2)
  now = [await lies(app, page, 1, 0, only), await lies(app, page, 2, 0, only)]
  ok(now.every((one) => one.ok), `and with the chapter ${said(...now)}`)
  await nap(800)
  const turns = await leaf(app, page, 'ArrowLeft')
  ok(turns === '0,0,0,0', `the leaf shows it so (${turns})`)
  await app.close()
})

/* ---------- from a site ---------- */
let asked = 0
const server = createServer((request, response) => {
  const { pathname } = new URL(request.url, 'https://fake-site.com')
  const html = (body) => { response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); response.end(`<html><head><meta property="og:site_name" content="Fake Site"></head><body>${body}</body></html>`) }
  const png = (picture) => { response.writeHead(200, { 'content-type': 'image/png' }); response.end(picture) }
  if (pathname.startsWith('/covers/')) return png(scan(0))
  if (pathname.startsWith('/scans/')) { asked++; return void setTimeout(() => png(scan(2)), 40) }
  const [, , slug, chapter] = pathname.split('/')
  if (pathname === '/') return html(range(1, 9).map((n) => `<div><a href="/comic/road-${n}/"><img src="/covers/${n}.png" alt="road-${n}"></a><h3><a href="/comic/road-${n}/">road-${n}</a></h3></div>`).join(''))
  if (chapter) return html(`<h1>${slug}</h1><div>${range(1, 8).map((page) => `<p><img src="/scans/${slug}/${chapter}/${page}.png"></p>`).join('')}</div>`)
  return html(`<div><img src="/covers/1.png" alt="${slug}"><h1>${slug}</h1></div><ul>${[3, 2, 1].map((n) => `<li><a href="/comic/${slug}/chapter-${n}/">Chapter ${n}</a></li>`).join('')}</ul>`)
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const online = { MANGA_SHELF_FAKE_SITE: `http://127.0.0.1:${server.address().port}`, MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0' }
/** A page of a strip that can be seen from top to foot. */
const wholeOne = (page) => page.evaluate(() => Number([...document.querySelectorAll('.vpage')].find((one) => { const box = one.getBoundingClientRect(); return box.top >= -20 && box.bottom <= innerHeight + 40 && one.querySelector('img')?.naturalWidth })?.dataset.page))
part('site', async () => {
  const { app, page, userData, keptAs } = await open([], { env: online, motion: 'no-preference', sites: [{ id: 'custom:fake-site.com', name: 'Fake Site', baseUrl: 'https://fake-site.com', language: 'en', recipe: { render: [], works: 'comic/*', list: '/?page={n}', search: null } }] })
  await page.click('[data-testid=topbar-browse]')
  await chooseSite(page, 'Fake Site')
  await openSiteWork(page, 'road-1')
  await page.locator('.source-chapter-open', { hasText: /Chapter 1(?!\d)/ }).first().click()
  await page.waitForSelector('.source-reader')
  await shown(page)
  await aside(page)
  ok((await lies(app, page, 1, 2)).ok, 'a chapter of a site came upside down')
  await nap(1500)
  const before = asked
  await page.keyboard.press('r')
  let now = await lies(app, page, 1, 3)
  ok(now.ok && await spread(page) === '1', `R turns a page of it ${said(now)}`)
  await page.keyboard.press('r')
  await press(page, 'Whole chapter')
  now = [await lies(app, page, 1, 0), await lies(app, page, 2, 0)]
  ok(now.every((one) => one.ok) && await keptAs('22222222') === '22222222', `the whole chapter is the right way up, and the library keeps it ${said(...now)}`)
  await nap(900)
  ok(asked === before, `no picture was asked for again because of it (${asked - before})`)
  const turns = await leaf(app, page, 'ArrowLeft')
  ok(turns === '0,0,0,0', `the leaf that turns, too (${turns})`)
  await page.keyboard.press('g')
  await page.waitForFunction(() => {
    const images = [...document.querySelectorAll('#reader-all-pages .mini[data-mini] img')]
    return images.length >= 3 && images.every((image) => image.complete && image.naturalWidth > 0)
  }, null, { timeout: 15_000 })
  const small = await turnOf(app, page.locator('#reader-all-pages .mini[data-mini="1"] img').first(), 0.06)
  ok(small.turn === 0, `its small pages (${small.corners})`)
  await page.keyboard.press('Escape')
  emptied()
  await menuOn(page, 3, 'page-copy')
  await until(() => existsSync(join(PICTURES, 'copied.png')))
  await nap(300)
  const copied = await cornersIn(app, readFileSync(join(PICTURES, 'copied.png')).toString('base64'))
  ok(CORNERS[copied.corners] === 0, `its copied picture (${copied.corners})`)
  await page.click('.reader-bottom [title="Vertical scroll"]')
  await page.waitForSelector('.vpage img')
  await until(() => wholeOne(page))
  now = await lies(app, page, await wholeOne(page), 0, { inset: 0.06 })
  ok(now.ok, `and read downwards ${said(now)}`)
  await nap(1200)
  await app.close()

  const again = await open([], { again: true, userData, env: online })
  await again.page.click('#resume')
  await again.page.waitForSelector('.source-reader .vpage img', { timeout: 20_000 })
  await until(() => wholeOne(again.page))
  now = await lies(again.app, again.page, await wholeOne(again.page), 0, { inset: 0.06 })
  ok(now.ok, `after a restart it is still turned ${said(now)}`)
  await again.app.close()
})

/* ---------- translation ---------- */
const near = (one, two, by = 0.004) => !!one && one.every((part, at) => Math.abs(part - two[at]) < by)
const inside = (box, [l, t, r, b], by = 0.06) => !!box && box[0] > l - by && box[1] > t - by && box[2] < r + by && box[3] < b + by
const inShares = (box) => box?.map((part) => part.toFixed(2)).join(' ')
part('translate', async () => {
  const STORY = join(BASE, 'story.json'), MEND = join(BASE, 'mend.json')
  const says = (box, arabic) => writeFileSync(STORY, JSON.stringify({ items: range(1, 4).map(() => [{ box, arabic }]), names: [] }))
  const { app, page, userData, keptAs } = await open([work('words', 'Said Upside Down', [['images', '2222'], ['images', '2222']])], {
    env: { MANGA_SHELF_FAKE_CLAUDE: resolve(ROOT, 'tests/fixtures/fake-claude.mjs'), MANGA_SHELF_FAKE_CODEX: resolve(ROOT, 'tests/fixtures/fake-codex.mjs'), FAKE_CLAUDE_STORY: STORY, FAKE_CLAUDE_MEND: MEND, FAKE_CLAUDE_KEEP: SENT, FAKE_CLAUDE_PAGE_MS: '60' }
  })
  const lettered = () => page.waitForFunction(() => { const layers = [...document.querySelectorAll('#spread .page-translate')]; return layers.length > 0 && layers.every((layer) => layer.dataset.state === 'ready' && layer.querySelector('canvas')) }, null, { timeout: 20_000 })
  const isDone = async () => {
    await page.waitForFunction(() => document.querySelector('#translate.is-working'), null, { timeout: 8000 }).catch(() => {})
    await page.waitForFunction(() => !document.querySelector('#translate.is-working') && !document.querySelector('#translate-note'), null, { timeout: 20_000 })
    await lettered()
    await nap(500)
  }
  const sent = async (number) => CORNERS[(await cornersIn(app, readFileSync(join(SENT, `sent-${number}.jpg`)).toString('base64'))).corners]
  const files = () => readdirSync(join(userData, 'translations')).filter((name) => /^[a-f0-9]{40}\.json$/.test(name)).map((name) => JSON.parse(readFileSync(join(userData, 'translations', name), 'utf8')))
  const mends = () => { const folder = join(userData, 'translations', 'mends'); return existsSync(folder) ? readdirSync(folder).flatMap((name) => JSON.parse(readFileSync(join(folder, name), 'utf8')).mends ?? []) : [] }
  /** Where the Arabic of a page stands on it, as shares of it. */
  const wordsOn = (number) => page.evaluate((number) => {
    const page = document.querySelector(`#spread .page-button[data-page="${number}"]`).getBoundingClientRect(), box = document.querySelector(`#spread .page-translate[data-page="${number}"] canvas`)?.getBoundingClientRect()
    return box && [(box.left - page.left) / page.width, (box.top - page.top) / page.height, (box.right - page.left) / page.width, (box.bottom - page.top) / page.height]
  }, number)
  const at = async (number, [l, t, r, b]) => { const box = await page.locator(`#spread .page-button[data-page="${number}"]`).boundingBox(); return [box.x + (l + r) / 2 * box.width, box.y + (t + b) / 2 * box.height] }
  const bubbleMenu = async (number, box) => { await page.mouse.click(...await at(number, box), { button: 'right' }); await page.waitForSelector('[data-testid=pop-menu]'); return page.locator('[data-testid=pop-menu] button').allTextContents() }

  // Put right first, and translated then.
  await wholeChapter(page)
  await keptAs('2222')
  says(WORDS, 'أين القبطان الآن؟')
  await page.keyboard.press('t')
  await isDone()
  ok(await sent(1) === 0 && await sent(3) === 0, `the translator gets the pages the right way up (${await sent(1)}, ${await sent(3)})`)
  let words = await wordsOn(1)
  ok(inside(words, WORDS), `the Arabic stands in the bubble as it is seen (${inShares(words)})`)
  const kept = files()[0]?.pages[1][0].box
  ok(near(kept, turned(WORDS, 2)), `and is kept where the bubble is in the file (${inShares(kept)})`)
  await shot(page, 'rotate-translated')

  ok((await bubbleMenu(1, WORDS))[0] === 'Fix this bubble', 'the menu finds the bubble')
  const mark = await page.evaluate(() => { const box = document.querySelector('.mend-mark')?.getBoundingClientRect(), page = document.querySelector('#spread .page-button[data-page="1"]').getBoundingClientRect(); return box && (box.top + box.height / 2 - page.top) / page.height })
  ok(Math.abs(mark - (WORDS[1] + WORDS[3]) / 2) < 0.05, `the red stroke stands beside it (${mark?.toFixed(2)})`)
  writeFileSync(MEND, JSON.stringify({ ms: 200, items: [{ box: [0, 0, 1, 1], arabic: 'أصلحت هذه الجملة' }] }))
  await page.click('[data-testid=bubble-fix]')
  await until(async () => (await notices(page)).some((words) => words.startsWith('Fixed.')))
  let [mend] = mends()
  ok(mend?.lines[0].text === 'أصلحت هذه الجملة' && near(mend.lines[0].box, turned(WORDS, 2), 0.01) && near(mend.over[0], turned(WORDS, 2)), `a mended bubble is kept there as well (${inShares(mend?.lines[0].box)})`)
  await lettered()
  words = await wordsOn(1)
  ok(inside(words, WORDS), `and shown in its bubble (${inShares(words)})`)
  ok((await bubbleMenu(1, WORDS)).includes('Back to translation'), 'it knows that it was mended')
  await page.keyboard.press('Escape')
  await bubbleMenu(2, WORDS)
  await page.click('[data-testid=bubble-write]')
  await page.waitForSelector('[data-testid=write-own] canvas')
  const own = await page.locator('[data-testid=write-own]').boundingBox(), [, y] = await at(2, WORDS)
  ok(own.y < y && own.y + own.height > y, 'writing by hand opens over the bubble')
  await shot(page, 'rotate-write')
  await page.fill('[data-testid=write-field]', 'كتبت هذا بيدي')
  await page.keyboard.press('Enter')
  mend = await until(() => mends().find((one) => one.page === 2))
  ok(near(mend?.lines[0].box, turned(WORDS, 2)), 'and what was written is kept in the place of the file')

  await aside(page)
  await page.keyboard.press('r')
  await until(async () => await spread(page) === '1')
  await lettered()
  words = await wordsOn(1)
  ok(inside(words, turned(WORDS, 1)), `turned once more, the lines are at the right places (${inShares(words)})`)
  ok(await page.evaluate(() => { for (let at = document.querySelector('#spread .page-translate canvas'); at && at.id !== 'spread'; at = at.parentElement) { const { transform, rotate } = getComputedStyle(at); if (transform !== 'none' || rotate !== 'none') return false } return true }), 'and the letters stand upright')
  await nap(400)
  await shot(page, 'rotate-translated-across')
  await press(page, 'Undo')

  // Translated upside down, and turned afterwards.
  await page.keyboard.press('n')
  await chapterIs(page, 2)
  says(turned(WORDS, 2), 'قيل بالمقلوب')
  await page.keyboard.press('t')
  await isDone()
  ok(await sent(1) === 2, `a chapter that nobody turned is sent as it is (${await sent(1)})`)
  await aside(page)
  await page.keyboard.press('r')
  await page.keyboard.press('r')
  await nap(200)
  await lettered()
  words = await wordsOn(1)
  ok(inside(words, WORDS), `translated upside down and turned then, a page keeps its lines at the right place (${inShares(words)})`)
  says(WORDS, 'قيل معتدلا')
  await menuOn(page, 1, 'page-translate-again')
  await isDone()
  ok(await sent(1) === 0, `"Translate this page again" sends it the right way up (${await sent(1)})`)
  const second = await until(() => files().find((file) => file.pages[1]?.[0]?.text === 'قيل معتدلا'))
  ok(near(second?.pages[1][0].box, turned(WORDS, 2)) && near(second?.pages[2][0].box, turned(WORDS, 2)), 'and its lines are kept like those of the others')
  await app.close()
})

/* ---------- it is remembered ---------- */
part('kept', async () => {
  const known = { pageCount: 4, widePages: [] }
  const first = work('kept', 'Kept', [['images', '2222'], ['zip', '0000', { ...known, turned: '01x0' }], ['images', '0000', { ...known, turned: '111' }]])
  const { app, page, userData, library, keptAs } = await open([first], { prefs: { mode: 'single', fit: 'height', zoom: 1 } })
  await wholeChapter(page)
  await keptAs('2222')
  await page.keyboard.press('ArrowLeft')
  await until(async () => await spread(page) === '2')
  await shown(page)
  await goHome(page)
  const read = page.locator('.hero-leaf.is-turning img').first()
  await until(async () => await read.count() && read.evaluate((one) => one.naturalWidth > 0), 15_000)
  await nap(1500)
  // The page reaches a little under the cover: only the picture itself is looked at.
  const picture = await read.evaluate((image) => { const canvas = document.createElement('canvas'); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight; canvas.getContext('2d').drawImage(image, 0, 0); return canvas.toDataURL('image/png').split(',')[1] }).catch(() => null)
  const home = picture ? await cornersIn(app, picture) : null
  ok(CORNERS[home?.corners] === 0, `the open book on Home shows the page as it was read (${home?.corners})`)
  await shot(page, 'rotate-home')
  ok(library().version === 1, 'the library file stays version 1')
  const cover = page.locator('.series-card-wrap img, .series-card img').first()
  await until(async () => await cover.count() && cover.evaluate((one) => one.naturalWidth > 0), 15_000)
  await nap(600)
  const onShelf = await cover.getAttribute('src').catch(() => null)
  ok(/_2\.webp$/.test(onShelf ?? '') && (await until(() => existsSync(join(userData, 'thumbnails', decodeURIComponent(onShelf.split('/').pop()))))), `and so does the first page on the shelf (${onShelf?.split('/').pop()})`)

  const FILE = join(BASE, 'Everything.mangashelf')
  const answer = (app, path) => app.evaluate(({ dialog }, chosen) => { dialog.showOpenDialog = async () => ({ canceled: !chosen, filePaths: chosen ? [chosen] : [] }); dialog.showSaveDialog = async () => ({ canceled: !chosen, filePath: chosen ?? '' }) }, path)
  await openSettings(page, 'library')
  await answer(app, FILE)
  await page.click('[data-testid=save-backup]')
  await page.waitForSelector('[data-testid=backup-saved]')
  await app.close()

  const again = await open([first], { again: true, userData })
  let now = await lies(again.app, again.page, 2, 0)
  ok(now.ok, `after a restart the chapter is still turned ${said(now)}`)
  for (const chapter of [2, 3]) {
    await again.page.keyboard.press('n')
    await chapterIs(again.page, chapter)
    now = await lies(again.app, again.page, 1, 0)
    ok(now.ok, `a damaged value in the library means "not turned" ${said(now)}`)
  }
  await again.app.close()

  const empty = await open([], { resume: false })
  await empty.page.waitForSelector('[data-testid=welcome-backup]')
  await answer(empty.app, FILE)
  await empty.page.click('[data-testid=welcome-backup]')
  await empty.page.waitForFunction(() => { const button = document.querySelector('[data-testid=backup-bring]'); return !!button && !button.disabled }, null, { timeout: 30_000 })
  await empty.page.evaluate(() => { window.before = true })
  await empty.page.click('[data-testid=backup-bring]')
  await empty.page.waitForFunction(() => !window.before && !!document.querySelector('.app-notice'), null, { timeout: 60_000 })
  await empty.page.click('#resume')
  await shown(empty.page)
  now = await lies(empty.app, empty.page, 2, 0)
  ok(now.ok && empty.library().series[0].chapters[0].turned === '2222', `it comes back with a backup into an empty app ${said(now)}`)
  await empty.app.close()
})

/* ---------- run ---------- */
const wanted = process.argv.slice(2)
for (const [name, run] of parts) {
  if (wanted.length && !wanted.includes(name)) continue
  console.log(`--- ${name}`)
  try {
    await run()
  } catch (error) {
    ok(false, `${name}: ${error.message.split('\n')[0]} ${error.stack?.split('\n').find((line) => line.includes('rotate.mjs')) ?? ''}`)
    await running?.windows()[0]?.screenshot({ path: join(ROOT, '.tmp/shots', `rotate-failed-${name}.png`) }).catch(() => {})
    await running?.close().catch(() => {})
  }
}
server.close()
ok(errors.length === 0, `no errors: ${errors.join(' | ')}`)
