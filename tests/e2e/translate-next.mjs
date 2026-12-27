// "Translate the next chapter too": the chapter after the one that is read is translated by a stand-in for the translator, one ahead and never two.
// The works are made up. Every part has an app of its own: `node tests/e2e/translate-next.mjs chain site` runs only those.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { drawPng, makeZip } from './fixtures.mjs'
import { makePdf } from '../fixtures/scans.mjs'
import { chooseSite, goHome, launchApp, openSiteWork, ROOT, shot } from './harness.mjs'
import { LOCKED, PAGES, startSite } from './keep-ahead-site.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const nap = (ms) => new Promise((done) => setTimeout(done, ms))
const until = async (check, ms = 20_000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (await check()) return true; await nap(50) } return false }
const BASE = resolve(ROOT, '.tmp/translate-next'), WORK = join(BASE, 'works', 'Paper Moon'), LIMIT = join(BASE, 'limit'), OUT = join(BASE, 'signed-out')
rmSync(BASE, { recursive: true, force: true })

/** Chapter 2 is sent in two parts. Chapter 5 is in Arabic as it is, 8 is an archive and 9 a PDF. The last one is 10. */
const COUNTS = { 1: 6, 2: 30, 3: 4, 4: 4, 5: 4, 6: 4, 7: 4, 8: 30, 9: 20, 10: 4 }
const fileOf = (number) => (number === 5 ? 'Chapter 5 (Arabic)' : number === 8 ? 'Chapter 8.cbz' : number === 9 ? 'Chapter 9.pdf' : `Chapter ${number}`)
/** A page with a few letters where the stand-in puts its line. Blank pages are never sent. */
const drawn = (shade) => drawPng(300, 430, (x, y) => (y > 135 && y < 165 && x > 100 && x < 200 && x % 12 < 5 && y % 20 < 13 ? [10, 10, 10] : x > 50 && x < 250 && y > 100 && y < 210 ? [255, 255, 255] : [215 - shade, 215, 215]))
for (const [number, count] of Object.entries(COUNTS)) {
  const pages = Array.from({ length: count }, (_, at) => ({ name: `${String(at + 1).padStart(2, '0')}.png`, data: drawn(at) })), place = join(WORK, fileOf(Number(number)))
  mkdirSync(/\.(cbz|pdf)$/.test(place) ? WORK : place, { recursive: true })
  if (place.endsWith('.cbz')) writeFileSync(place, makeZip(pages))
  else if (place.endsWith('.pdf')) writeFileSync(place, makePdf(pages.map((_, at) => ({ text: `The page with number ${at + 1}` }))))
  else for (const { name, data } of pages) writeFileSync(join(place, name), data)
}
const kindOf = (number) => (number === 8 ? 'zip' : number === 9 ? 'pdf' : 'images')
const library = (at) => ({
  version: 1, read: {}, bookmarks: {}, followed: [], readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 }, progress: { moon: { page: 1, variant: null, updatedAt: Date.now(), chapterKey: String(at) } },
  series: [{ id: 'moon', title: 'Paper Moon', rootPath: WORK, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: Date.now(),
    chapters: Object.keys(COUNTS).map((number) => ({ key: number, number: Number(number), label: `Chapter ${number}`, file: fileOf(Number(number)), kind: kindOf(Number(number)), variants: [] })) }]
})
const urlOf = (number) => `manga://${{ zip: 'zip', pdf: 'file', images: 'img' }[kindOf(number)]}/${encodeURIComponent(join(WORK, fileOf(number)))}`

const errors = []
let app, page, LOG
/** What was asked for so far: "2x24" is chapter 2 with 24 pages. */
const asked = () => (existsSync(LOG) ? readFileSync(LOG, 'utf8').trim().split('\n').map((entry) => { const { images, last } = JSON.parse(entry); return `${/Chapter (\d+)/.exec(last)?.[1]}x${images}` }) : [])
const askedFor = (...wanted) => until(() => asked().join() === wanted.join())
async function launch(part, { pageMs = 150, sites = [], more = {} } = {}) {
  LOG = join(BASE, `${part}.jsonl`)
  ;({ app, page } = await launchApp({ userData: join(BASE, part), sites, env: {
    MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_CALENDAR_OFF: '1', MANGA_SHELF_FAKE_CLAUDE: resolve(ROOT, 'tests/fixtures/fake-claude.mjs'), MANGA_SHELF_FAKE_CODEX: resolve(ROOT, 'tests/fixtures/fake-codex.mjs'),
    FAKE_CLAUDE_LOG: LOG, FAKE_CLAUDE_LIMIT: LIMIT, FAKE_CLAUDE_SIGNED_OUT: OUT, FAKE_CLAUDE_PAGE_MS: String(pageMs), ...more
  } }))
  page.on('pageerror', (error) => errors.push(error.message))
  // The clock the switch goes by can be put forward.
  await page.evaluate(() => { const now = performance.now.bind(performance); window.__later = 0; performance.now = () => now() + window.__later })
}
/** The app in chapter `at`, with these chapters translated before. */
async function start(part, { at, whole = [], on = true, ...options }) {
  const userData = join(BASE, part)
  if (!existsSync(join(userData, 'settings.json'))) {
    mkdirSync(userData, { recursive: true })
    writeFileSync(join(userData, 'settings.json'), JSON.stringify({ autoLookupOnline: false, autoUpdate: false }))
  }
  writeFileSync(join(userData, 'library.json'), JSON.stringify(library(at)))
  await launch(part, options)
  await page.waitForSelector('#resume')
  for (const number of whole) await keep(urlOf(number), COUNTS[number])
  await page.click('#resume')
  await shown(at)
  if (on) await turn(true)
}
const keep = (sourceUrl, pageCount) => page.evaluate(([sourceUrl, pageCount]) => window.mangaShelf.saveTranslation({ language: 'ar', sourceUrl, pageCount },
  { version: 1, pageCount, pages: Object.fromEntries(Array.from({ length: pageCount }, (_, at) => [at + 1, [{ box: [0.3, 0.3, 0.7, 0.4], text: 'مرحبا' }]])) }), [sourceUrl, pageCount])
const keepIn = (language, sourceUrl, pageCount) => page.evaluate(([language, sourceUrl, pageCount]) => window.mangaShelf.saveTranslation({ language, sourceUrl, pageCount },
  { version: 1, pageCount, pages: Object.fromEntries(Array.from({ length: pageCount }, (_, at) => [at + 1, [{ box: [0.3, 0.3, 0.7, 0.4], text: 'Hello' }]])) }), [language, sourceUrl, pageCount])
/** So many pages of a chapter are kept. */
const kept = (number, language = 'ar') => page.evaluate(([language, sourceUrl, pageCount]) => window.mangaShelf.loadTranslation({ language, sourceUrl, pageCount }).then((doc) => Object.keys(doc?.pages ?? {}).length), [language, urlOf(number), COUNTS[number]])
const shown = (number) => page.waitForFunction((label) => document.querySelector('#reader-title, #source-reader-title')?.textContent.startsWith(label) && document.querySelectorAll('#spread .page-button[data-page]').length > 0, `Chapter ${number}`)
const press = (selector) => page.evaluate((selector) => document.querySelector(selector).click(), selector)
/** The panel, drawn anew: what it says and does goes by what is known now. */
const line = async () => { await press('#reader-view'); await nap(60); const text = await page.textContent('#translate-next-line'); await press('#reader-view'); return text }
const says = (text) => until(async () => (await line()) === text)
const isOn = () => page.getAttribute('#translate-next', 'aria-checked')
const turn = async (on) => { if ((await isOn()) !== String(on)) await press('#translate-next') }
const later = async (ms) => { await page.evaluate((ms) => { window.__later += ms }, ms); for (let time = 0; time < 2; time++) { await press('#reader-view'); await nap(60) } }
const go = async (number, key = 'n') => { await page.keyboard.press(key); await shown(number) }
const pick = async (number) => { await press('#reader-chapters'); await page.locator('.panel-chapter').filter({ has: page.getByText(`Chapter ${number}`, { exact: true }) }).click(); await shown(number) }
const note = () => page.evaluate(() => document.querySelector('#translate-note')?.dataset.note ?? null)
/** What is said over the page. Whether the chapters before were read is asked whenever somebody begins in the middle of a work. */
const notices = () => page.evaluate(() => [...document.querySelectorAll('.notice, dialog[open]')].map((one) => one.textContent).filter((text) => !text.includes('did you read')))
const lettered = () => page.waitForFunction(() => { const layers = [...document.querySelectorAll('#spread .page-translate')]; return layers.length > 0 && layers.every((layer) => layer.dataset.state === 'ready') }, null, { timeout: 15_000 })
const working = () => page.evaluate(() => !!document.querySelector('#translate.is-working'))

const parts = {
  /** Read 1 in Arabic, 2 is made; open 2, ten seconds later 3 begins; and so on, up to one that is in Arabic already. */
  async chain() {
    await start('chain', { at: 1, on: false })
    await press('#reader-view')
    ok(await until(async () => (await page.textContent('#translate-next-line')) === 'Uses your Claude plan while you read.') && await isOn() === 'false', 'the switch is off, and says whose plan it uses')
    ok(await page.evaluate(() => document.querySelector('.reader-next').nextElementSibling?.id === 'reader-more'), 'it stands just above the foot of the panel')
    await press('#reader-view')
    await page.keyboard.press('t')
    await askedFor('1x6')
    await until(async () => !(await working()) && !(await note()))
    await nap(11_000)
    ok(asked().join() === '1x6', `while it is off nothing but the open chapter is asked for: ${asked()}`)

    await page.keyboard.press('ArrowLeft')
    await nap(900)
    const before = await page.evaluate(() => { const spread = document.querySelector('#spread'); window.__seen = 0; window.__notes = 0; new MutationObserver(() => { window.__seen++ }).observe(spread, { childList: true, subtree: true, attributes: true })
      new MutationObserver(() => { if (document.querySelector('#translate-note, .notice')) window.__notes++ }).observe(document.body, { childList: true, subtree: true }); return JSON.stringify([spread.dataset.pages, spread.getBoundingClientRect()]) })
    await turn(true)
    ok(await askedFor('1x6', '2x24'), 'turned on in a translated chapter, the next one begins with its first pages')
    ok(await says('Chapter 2: 0 of 30 pages are ready.'), `the line says how far it is: ${await line()}`)
    await nap(1500)
    ok(asked().length === 2, 'one request at a time')
    ok(await askedFor('1x6', '2x24', '2x6') && await says('Chapter 2: 24 of 30 pages are ready.'), `then the rest of it: ${await line()}`)
    await shot(page, 'translate-next')
    ok(await says('Chapter 2 is ready.'), 'and it is ready')
    const after = await page.evaluate(() => { const spread = document.querySelector('#spread'); return JSON.stringify([spread.dataset.pages, spread.getBoundingClientRect()]) })
    ok(before === after && !(await page.evaluate(() => window.__seen + window.__notes)), `nothing moved on the page that is read, and no note was shown (${await page.evaluate(() => [window.__seen, window.__notes])})`)

    await go(2)
    const opened = Date.now()
    await lettered()
    await nap(8000)
    ok(asked().length === 3, 'the next one opens in Arabic, and nothing begins in its first seconds')
    ok(await until(() => asked().length === 4) && asked().at(-1) === '3x4' && Date.now() - opened >= 9900, `after ten seconds the one after it begins (${Math.round((Date.now() - opened) / 100) / 10} s)`)
    ok(await says('Chapter 3 is ready.'), 'and is ready')
    await go(3)
    await lettered()
    await later(10_000)
    ok(await askedFor('1x6', '2x24', '2x6', '3x4', '4x4'), `so it goes on, one ahead: ${asked()}`)
    await says('Chapter 4 is ready.')
    await go(4)
    await later(10_000)
    await nap(1200)
    ok(asked().length === 5 && await line() === 'Chapter 5 is ready.', 'a chapter that is in Arabic already is not sent')
    await go(5)
    await later(10_000)
    ok(await page.locator('#translate-next').count() === 0 && asked().length === 5, 'and has no such switch')
  },

  async leafing() {
    await start('leafing', { at: 1, whole: [1, 2, 3, 4, 6, 7] })
    for (const number of [2, 3, 4]) { await go(number); await nap(1200) }
    await pick(6)
    await nap(1200)
    await go(7)
    await nap(5000)
    ok(!asked().length, 'leafing quickly through translated chapters starts nothing')
    await page.keyboard.press('t')
    await later(20_000)
    await nap(800)
    ok(!asked().length && await line() === 'Starts when this chapter is translated.', 'nor does reading the originals')
    await page.keyboard.press('t')
    ok(await askedFor('8x24'), 'back in the translation it begins')
    await page.click('[data-back]')
    await page.waitForSelector('#reader', { state: 'detached' })
    ok(await askedFor('8x24', '8x6') && await until(async () => await kept(8) === 30), 'it goes on to its end after the reader was left')
    await nap(1000)
    ok(asked().length === 2, 'and nothing comes after it')
  },

  async leaving() {
    await start('leaving', { at: 8, whole: [8], pageMs: 50 })
    await page.evaluate(() => { window.__later += 10_000 })
    await press('#reader-view')
    await page.waitForFunction(() => /^Chapter 9: 0/.test(document.querySelector('#translate-next-line').textContent), null, { polling: 5 })
    await press('[data-back]')
    ok(!asked().length, 'the reader is left while the pages of a PDF are being read')
    await askedFor('9x20')
    ok(await until(async () => await kept(9) === 20) && asked().join() === '9x20', `its file is closed with the reader, and still all of it is made: ${asked()}, ${await kept(9)} of 20`)
  },

  async elsewhere() {
    await start('elsewhere', { at: 7, whole: [7], pageMs: 200 })
    await later(10_000)
    ok(await askedFor('8x24', '8x6'), 'the next chapter is being made')
    await pick(3)
    await page.keyboard.press('t')
    ok(await until(() => asked().at(-1) === '3x4', 2500), 'Translate in another chapter does not wait for it')
    ok(await note() === 'working', `and nobody is told to wait (${await note()})`)
    ok(await kept(8) === 24, 'its finished pages stay')
    await until(async () => !(await working()))
    ok(asked().join() === '8x24,8x6,3x4', `each was asked for once: ${asked()}`)
    await turn(false)
    await pick(7)
    await turn(true)
    ok(await line() === 'Chapter 8: 24 of 30 pages are ready.', `back in the chapter before it the line says how far it was: ${await line()}`)
    await later(10_000)
    ok(await until(() => asked().length === 4) && asked().at(-1) === '8x6', 'and it goes on with the pages that are missing')

    await page.locator('#spread .page-button').first().click({ button: 'right' })
    await page.click('[data-testid=page-translate-again]')
    ok(await until(() => asked().at(-1) === '7x1', 2500), `"Translate this page again" comes first, too: ${asked()}`)
    ok(await until(() => asked().length === 6) && asked().at(-1) === '8x6' && await says('Chapter 8 is ready.'), 'and then it goes on by itself')
    ok(!(await notices()).length && !(await note()), 'without a word about it')
  },

  async downwards() {
    const MEND = join(BASE, 'mend.json')
    writeFileSync(MEND, JSON.stringify({ ms: 500, items: [{ box: [0, 0, 1, 1], arabic: 'أهلا' }] }))
    await start('downwards', { at: 7, whole: [7], on: false, pageMs: 150, more: { FAKE_CLAUDE_MEND: MEND } })
    await page.click('button[title="Vertical scroll"]')
    await page.waitForSelector('.vpage .page-translate[data-state="ready"] canvas')
    await nap(800)
    const place = () => page.evaluate(() => [document.querySelector('.reader-viewport').scrollTop, document.querySelector('.vpage[data-page="1"]').getBoundingClientRect().top].join())
    const before = await place()
    await turn(true)
    await later(10_000)
    await askedFor('8x24')
    const { x, y, width, height } = await page.locator('.vpage[data-page="1"] .page-translate').boundingBox()
    await page.mouse.click(x + width / 2, y + height * 0.35, { button: 'right' })
    await page.click('[data-testid=bubble-fix]')
    ok(await until(() => asked().length === 2) && asked().at(-1) === '7x1', 'read downwards, a bubble is mended beside the next chapter')
    ok(await askedFor('8x24', '7x1', '8x6') && await says('Chapter 8 is ready.'), `which goes on meanwhile: ${asked()}`)
    ok(await place() === before, `and the page stays where it was (${before}, ${await place()})`)
  },

  async middle() {
    await start('middle', { at: 7, whole: [7], pageMs: 200 })
    await later(10_000)
    await askedFor('8x24')
    await go(8)
    ok(await working() && await note() === null, 'opened while it is being made, it is a translation like any other')
    await press('#translate')
    await page.waitForSelector('#translate-stop')
    ok(/Translating into Arabic/.test(await page.textContent('#translate-note')), 'with its progress, and Stop')
    await lettered()
    ok(await until(() => asked().length === 2), 'pages appear as they are ready')
    await press('#translate-stop')
    await until(async () => !(await working()))
    ok(await isOn() === 'true' && await kept(8) === 24, 'Stop keeps what is finished, and the switch stays on')
    await later(20_000)
    await nap(1200)
    await go(7, 'p')
    await later(20_000)
    await nap(1200)
    ok(asked().length === 2, 'it is not begun again by itself')
    await go(8)
    await page.keyboard.press('t')
    ok(await until(() => asked().length === 3) && asked().at(-1) === '8x6', 'only when somebody presses Translate')
  },

  async halts() {
    await start('halts', { at: 7, whole: [7, 10], pageMs: 150 })
    await later(10_000)
    await askedFor('8x24', '8x6')
    await turn(false)
    ok(await until(async () => await kept(8) === 24), 'turned off in the middle, it stops, and what is finished stays')
    await later(20_000)
    await nap(1200)
    ok(asked().length === 2, 'and nothing more is asked for')

    writeFileSync(LIMIT, '')
    await turn(true)
    ok(await says('Paused: your Claude usage limit is reached.'), `a limit stands in the line: ${await line()}`)
    ok(asked().length === 3 && await note() === null && !(await notices()).length, 'and nowhere else')
    rmSync(LIMIT)
    await later(3_000_000)
    await nap(1000)
    ok(asked().length === 3, 'nothing is tried again for an hour')
    await later(700_000)
    ok(await until(() => asked().length === 4) && await says('Chapter 8 is ready.'), 'after an hour it goes on')
    await pick(10)
    await later(10_000)
    ok(await line() === 'This is the last chapter.' && asked().length === 4, 'the last chapter has none after it')

    // Without a translator that is ready nothing is sent, and it is tried again when the chapter is opened.
    writeFileSync(OUT, '')
    await keep(urlOf(6), COUNTS[6])
    await page.evaluate(([sourceUrl, pageCount]) => window.mangaShelf.forgetTranslation({ language: 'ar', sourceUrl, pageCount }), [urlOf(7), COUNTS[7]])
    await app.close()
    await start('halts', { at: 6 })
    await later(10_000)
    ok(await says('Chapter 7 could not be translated. It is tried again when you open it.') && asked().length === 4 && await note() === null, `signed out, only the line says so: ${await line()}`)
    rmSync(OUT)
    await later(20_000)
    ok(asked().length === 4, 'it is not tried again and again')
    await go(7)
    await later(2000)
    ok(await until(() => asked().at(-1) === '7x4'), 'opened, it is tried again')
    await lettered()
  },

  /** What ends in the middle was sent for nothing. */
  async presses() {
    await start('presses', { at: 1, whole: [1], pageMs: 150 })
    await later(10_000)
    await askedFor('2x24')
    for (let time = 0; time < 10; time++) { await press('#translate-next'); await nap(500) }
    ok(await isOn() === 'true' && asked().join() === '2x24', `the switch pressed ten times sends nothing again: ${asked()}`)
    await later(10_000)
    ok(await askedFor('2x24', '2x24', '2x6') && await says('Chapter 2 is ready.'), 'ten quiet seconds later it goes on')
  },

  /** Another language chosen in the middle: every chapter has its translation in each of them by itself. */
  async language() {
    const into = () => readFileSync(LOG, 'utf8').trim().split('\n').map((entry) => JSON.parse(entry).into).join()
    const read = (language) => page.evaluate((language) => window.mangaShelf.setTranslatePrefs({ language }), language)
    const layers = () => page.locator('.page-translate canvas').count()
    await start('language', { at: 1, whole: [1], pageMs: 150 })
    await until(async () => await layers() > 0)
    await later(10_000)
    ok(await askedFor('2x24'), 'the next chapter is being made in Arabic')
    await read('en')
    ok(await until(async () => await kept(2) === 24), 'what was asked for is kept in Arabic, although English was chosen meanwhile')
    ok(await until(async () => await layers() === 0) && await kept(2, 'en') === 0 && await kept(1, 'en') === 0, 'and nothing of it shows in English')
    await later(20_000)
    await nap(1200)
    ok(asked().join() === '2x24', `no more of it is asked for, and nothing in English before somebody asks: ${asked()}`)

    await page.keyboard.press('t')
    ok(await until(async () => await kept(1, 'en') === 6), 'T translates the open chapter into English')
    await later(20_000)
    ok(await askedFor('2x24', '1x6', '2x24', '2x6') && await until(async () => await kept(2, 'en') === 30), `then the next one follows in English: ${asked()}`)
    ok(into() === 'arabic,english,english,english', `each in the language it was asked in: ${into()}`)
    ok(await kept(2) === 24, 'the Arabic of it is what it was')

    await read('ar')
    await until(async () => await layers() > 0)
    await later(20_000)
    ok(await askedFor('2x24', '1x6', '2x24', '2x6', '2x6') && await until(async () => await kept(2) === 30), 'back in Arabic only the pages that Arabic lacks are asked for')
    ok(await kept(2, 'en') === 30, 'and the English stays')

    // Chapter 5 is in Arabic as it is. Whoever reads in English has it translated.
    await pick(4)
    await read('en')
    await keepIn('en', urlOf(4), COUNTS[4])
    await pick(3)
    await pick(4)
    await later(20_000)
    ok(await until(() => asked().at(-1) === '5x4') && await until(async () => await kept(5, 'en') === 4), `a chapter that is in Arabic is translated into English: ${asked().at(-1)}`)
  },

  async removed() {
    await start('removed', { at: 1, whole: [1], pageMs: 200 })
    await later(10_000)
    await askedFor('2x24', '2x6')
    await goHome(page)
    await page.locator('.series-card:has-text("Paper Moon")').click()
    await page.locator('[data-chapter="2"]').click({ button: 'right' })
    await page.click('[data-testid=translation-remove]')
    ok(await until(async () => await kept(2) === 0), 'the translation of a chapter that is being made can be removed')
    await page.click('[data-chapter="2"]')
    await shown(2)
    await later(20_000)
    await nap(1200)
    await go(1, 'p')
    await later(20_000)
    await nap(1200)
    ok(asked().length === 2, `and it is not made again by itself: ${asked()}`)
  },

  async unread() {
    writeFileSync(join(WORK, 'Chapter 7', '03.png'), 'This is no picture.')
    await start('unread', { at: 6, whole: [6], pageMs: 50 })
    await later(10_000)
    ok(await askedFor('7x3') && await until(async () => await kept(7) === 3), 'a page that cannot be read is left out')
    await page.evaluate(() => { window.__notes = 0; new MutationObserver(() => { if (document.querySelector('#translate-note')) window.__notes++ }).observe(document.body, { childList: true, subtree: true }) })
    for (let time = 0; time < 2; time++) {
      await go(7)
      await later(2000)
      await nap(6000)
      await go(6, 'p')
    }
    const notes = await page.evaluate(() => window.__notes)
    ok(!notes && asked().length === 1, `opened, nothing is said of it, and nothing sent again (${notes} notes, ${asked()})`)
  },

  async restart() {
    await start('restart', { at: 3, whole: [3], pageMs: 400 })
    await later(10_000)
    await askedFor('4x4')
    await app.close()
    await start('restart', { at: 3, on: false, pageMs: 100 })
    ok(await isOn() === 'true', 'the switch is on after a restart, for every work')
    await later(10_000)
    ok(await askedFor('4x4', '4x4') && await says('Chapter 4 is ready.'), 'and the next chapter is made')
  },

  async site() {
    const site = await startSite()
    site.works[1].chapters = LOCKED
    const sites = [{ id: 'custom:fake-site.com', name: 'Fake Site', baseUrl: 'https://fake-site.com', language: 'en', recipe: { render: [], works: 'comic/*', list: '/?page={n}', search: null } }]
    mkdirSync(join(BASE, 'site'), { recursive: true })
    // Its own way of having chapters ready is off: only what the translator needs is asked for.
    writeFileSync(join(BASE, 'site', 'settings.json'), JSON.stringify({ autoLookupOnline: false, autoUpdate: false, keepAhead: 0 }))
    await launch('site', { sites, pageMs: 100, more: { MANGA_SHELF_FAKE_SITE: site.address, MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0' } })
    const scans = (slug, chapter) => site.asked(`/scans/${slug}/chapter-${chapter}/`)
    const open = async (title, number) => {
      await page.click('[data-testid=topbar-browse]')
      await chooseSite(page, 'Fake Site')
      await openSiteWork(page, title)
      await page.locator('.source-chapter-open', { hasText: new RegExp(`Chapter ${number}$`) }).click()
      await shown(number)
    }
    await open('Silver Alpha', 1)
    await turn(true)
    await later(10_000)
    await until(() => scans('silver-alpha', 1).length >= 6)
    await nap(1000)
    ok(!asked().length && !site.asked('chapter-2').length, 'the next chapter of a site is not asked for before this one is translated')
    await page.keyboard.press('t')
    ok(await askedFor(`1x${PAGES}`, `2x${PAGES}`) && await says('Chapter 2 is ready.'), `then it is: ${asked()}`)
    const pictures = scans('silver-alpha', 2)
    ok(pictures.length === PAGES && pictures.every((one, at) => !at || one.at >= pictures[at - 1].end), `its pages come one after the other, each once (${pictures.length})`)
    await go(2)
    await lettered()
    ok(scans('silver-alpha', 2).length === PAGES && site.seen.filter(({ path }) => /alpha\/chapter-2\/$/.test(path)).length === 1, 'opened, nothing of it is asked for again')
    await later(10_000)
    ok(await until(() => asked().length === 3) && await says('Chapter 3 is ready.'), 'the chain goes on')
    await go(3)
    await later(10_000)
    ok(await says('Chapter 5 is ready.') && !site.asked(`alpha/chapter-${LOCKED}`).length && asked().at(-1) === `5x${PAGES}`, `past a locked chapter, which is never asked for: ${asked()}`)
    await page.click('[data-back]')
    await open('Silver Bravo', 3)
    const from = asked().length
    await page.keyboard.press('t')
    await until(async () => asked().length === from + 1 && !(await working()))
    await later(10_000)
    await nap(1000)
    ok(await line() === 'This is the last chapter.' && asked().length === from + 1 && !site.asked(`bravo/chapter-${LOCKED}`).length, 'before a locked one it stops')

    await page.click('[data-back]')
    await open('Silver Charlie', 1)
    await page.keyboard.press('t')
    await until(async () => asked().length === from + 2 && !(await working()))
    site.gone = true
    await later(10_000)
    ok(await says('Chapter 2 could not be translated. It is tried again when you open it.') && await note() === null, `a site that is gone: ${await line()}`)
    const tries = asked().length
    await later(30_000)
    await nap(1000)
    ok(asked().length === tries && !site.asked('charlie/chapter-2').length, 'and it is left alone')
    site.gone = false
    await go(2)
    await later(2000)
    ok(await until(() => asked().length === tries + 1) && asked().at(-1) === `2x${PAGES}`, 'opened, the chapter is tried again')
    site.close()
  }
}

const wanted = process.argv.slice(2)
for (const [name, run] of Object.entries(parts)) {
  if (wanted.length && !wanted.includes(name)) continue
  console.log(`--- ${name}`)
  try { await run() } catch (error) { console.log(await page.textContent('body').then((text) => text.slice(0, 400), () => '')); ok(false, `${name}: ${error.message}`) } finally { await app?.close().catch(() => {}) }
}
ok(!errors.length, `no errors in the window (${errors.join('; ')})`)
process.exit()
