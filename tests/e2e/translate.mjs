// Chapter translation end to end with a FAKE Claude Code and a FAKE Codex: the setup note while signed out, translating
// a chapter, the lettering over the pages (also after a page turn), switching to the original, the
// saved translation after a restart, stopping, a reached limit keeping finished pages, and choosing
// ChatGPT in the settings, with the names of the work sent along and no switch that was not asked for.
// Then pages that are shown while the rest is still being written (MANGA_SHELF_EARLY_PAGES), beside the way without that.
// The test library lives in .tmp and is only read.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { launchApp, ROOT, shot, goHome, pageView, openSettings } from './harness.mjs'
import { deflateSync } from 'node:zlib'
import { makePng } from './fixtures.mjs'

const ok = (cond, label) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); if (!cond) process.exitCode = 1 }
const BASE = resolve(ROOT, '.tmp/translate')
const SERIES = join(BASE, 'library', 'Translate Test')
const USER_DATA = join(BASE, 'userdata')
const OUT = join(BASE, 'signed-out')
const LIMIT = join(BASE, 'limit')
const LOG = join(BASE, 'asked.jsonl')
const CODEX_OUT = join(BASE, 'codex-signed-out')
const CODEX_LIMIT = join(BASE, 'codex-limit')
const CODEX_LOG = join(BASE, 'codex-asked.jsonl')
/** A page with a white panel and rows of dark "lettering" where the fake translation puts its box (blank pages are never sent). */
const drawnPage = (shade) => {
  const width = 600, height = 860
  const rows = Buffer.alloc((width * 3 + 1) * height, 215 - shade)
  for (let y = 0; y < height; y++) {
    rows[y * (width * 3 + 1)] = 0
    for (let x = 100; x < 500; x++) if (y > 200 && y < 420) {
      const ink = y > 270 && y < 330 && x > 200 && x < 400 && x % 12 < 5 && y % 20 < 13
      rows.fill(ink ? 10 : 255, y * (width * 3 + 1) + 1 + x * 3, y * (width * 3 + 1) + 4 + x * 3)
    }
  }
  // Same header and checksums as makePng, with these rows as its data.
  return withRows(makePng(width, height, [0, 0, 0]), deflateSync(rows))
}
const crc = (bytes) => { let c = ~0; for (const b of bytes) { c ^= b; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1 } return ~c >>> 0 }
const withRows = (png, data) => {
  const chunk = Buffer.concat([Buffer.alloc(4), Buffer.from('IDAT'), data, Buffer.alloc(4)])
  chunk.writeUInt32BE(data.length, 0)
  chunk.writeUInt32BE(crc(chunk.subarray(4, -4)), chunk.length - 4)
  return Buffer.concat([png.subarray(0, 33), chunk, png.subarray(-12)])
}
rmSync(BASE, { recursive: true, force: true })
mkdirSync(USER_DATA, { recursive: true })
for (const [chapter, pages] of [['Chapter 1', 6], ['Chapter 2', 30]]) {
  mkdirSync(join(SERIES, chapter), { recursive: true })
  for (let i = 1; i <= pages; i++) writeFileSync(join(SERIES, chapter, `${String(i).padStart(2, '0')}.png`), drawnPage(i))
}
const listing = () => ['Chapter 1', 'Chapter 2'].flatMap((name) => readdirSync(join(SERIES, name)).map((file) => { const s = statSync(join(SERIES, name, file)); return `${file}|${s.size}|${s.mtimeMs}` })).join()
const before = listing()
const asked = (log = LOG) => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : [])
const PICTURES = join(BASE, 'pictures')
mkdirSync(PICTURES)
const env = {
  MANGA_SHELF_PICTURES_TO: PICTURES,
  MANGA_SHELF_FAKE_CLAUDE: resolve(ROOT, 'tests/fixtures/fake-claude.mjs'),
  FAKE_CLAUDE_SIGNED_OUT: OUT, FAKE_CLAUDE_LIMIT: LIMIT, FAKE_CLAUDE_LOG: LOG, ANTHROPIC_API_KEY: 'must-not-be-used',
  MANGA_SHELF_FAKE_CODEX: resolve(ROOT, 'tests/fixtures/fake-codex.mjs'),
  FAKE_CODEX_SIGNED_OUT: CODEX_OUT, FAKE_CODEX_LIMIT: CODEX_LIMIT, FAKE_CODEX_LOG: CODEX_LOG, OPENAI_API_KEY: 'must-not-be-used'
}
const open = async (page, key) => {
  await goHome(page)
  await page.click('.series-card')
  await page.click(`[data-chapter="${key}"]`)
  await page.waitForFunction(() => document.querySelectorAll('#spread .page-host canvas').length > 0)
}
const lettered = (page) => page.waitForFunction(() => {
  const layers = [...document.querySelectorAll('#spread .page-translate')]
  return layers.length > 0 && layers.every((layer) => layer.dataset.state === 'ready' && layer.querySelector('canvas'))
}, null, { timeout: 15_000 })
const note = (page) => page.evaluate(() => document.querySelector('#translate-note')?.dataset.note ?? null)
const errors = []

writeFileSync(OUT, '')
writeFileSync(CODEX_OUT, '')
let { app, page } = await launchApp({ fresh: true, userData: USER_DATA, pick: SERIES, env })
page.on('pageerror', (error) => errors.push(error.message))
try {
  await page.click('#add')
  await page.click('[data-testid=choose-folder]')
  await page.waitForSelector('[data-testid=scan-summary]')
  await page.uncheck('[data-testid=find-online]')
  await page.click('#add-dialog button[type=submit]')
  await page.waitForSelector('.series-card')

  await open(page, '1')
  await page.click('#translate')
  await page.waitForSelector('[data-testid=translate-setup][data-state=signed-out]')
  ok((await page.textContent('#translate-note')).includes('claude auth login'), 'signed out: the note says how to sign in')
  ok(asked().length === 0, 'nothing is sent while signed out')
  await shot(page, 'translate-setup')

  // The controls are there only while the mouse is at the lower edge. The note keeps them, or nobody could press anything in it.
  const noteShows = () => page.evaluate(() => { const note = document.querySelector('#translate-note'); return !!note && getComputedStyle(note.closest('.reader-bottom')).opacity === '1' })
  const { width, height } = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
  await page.keyboard.press('Escape')
  await page.mouse.move(width / 2, height / 2)
  await page.keyboard.press('ArrowLeft')
  await page.waitForSelector('.reader.is-quiet')
  await page.mouse.move(width / 2, height - 40, { steps: 4 })
  await page.waitForSelector('.reader:not(.is-quiet)')
  await page.click('#translate')
  await page.waitForSelector('[data-testid=translate-setup]')
  const step = await page.locator('#translate-note [data-testid=translator-claude]').boundingBox()
  await page.mouse.move(step.x + 20, step.y + 10, { steps: 12 })
  await page.waitForTimeout(500)
  ok(await noteShows(), 'the note stays while the mouse goes up to it')
  await page.keyboard.press('Escape')
  ok(!(await page.locator('#translate-note').count()), 'Esc closes it')
  await page.mouse.move(width / 2, height - 40, { steps: 4 })
  await page.click('#reader-view')
  await page.click('#translate')
  await page.waitForTimeout(500)
  ok(await noteShows() && !(await page.isVisible('.reader-tools')), 'pressed while the options are open, Translate shows its note in their place')
  await page.click('#translate-note [data-testid=translator-chatgpt]')
  await page.waitForSelector('[data-testid=translate-setup][data-translator=chatgpt]')
  ok((await page.textContent('#translate-note')).includes('codex login'), 'the note can set ChatGPT up instead')
  await page.waitForTimeout(400)
  await shot(page, 'translate-setup-chatgpt')
  await page.click('#translate-note [data-testid=translator-claude]')
  await page.waitForSelector('[data-testid=translate-setup][data-translator=claude]')

  rmSync(OUT)
  await page.click('#translate-recheck')
  await page.waitForFunction(() => document.querySelector('#translate-note')?.dataset.note === 'working')
  await page.waitForSelector('#translate.is-working')
  ok(true, 'the button shows that a translation is under way')
  await lettered(page)
  ok(true, 'both pages on screen get their lettering')
  await page.waitForFunction(() => !document.querySelector('#translate-note'))
  ok(asked().length === 1 && asked()[0].images === 6, 'a short chapter is one request')
  ok(asked()[0].key === null, 'an API key in the environment is never passed on')
  ok(await page.getAttribute('#translate', 'aria-pressed') === 'true', 'the button is on')
  await shot(page, 'translate-page')

  // Copying a page takes the lettering along while it shows, and leaves it out when the original does.
  const copy = async () => {
    rmSync(join(PICTURES, 'copied.png'), { force: true })
    await page.locator('#spread .page-button').last().click({ button: 'right' })
    await page.click('[data-testid=page-copy]')
    for (let i = 0; i < 100 && !existsSync(join(PICTURES, 'copied.png')); i++) await page.waitForTimeout(100)
    await page.waitForTimeout(200)
    /** The share of dark dots where the fake translation puts its line, and where the drawing has its own. */
    return app.evaluate(({ nativeImage }, path) => {
      const image = nativeImage.createFromPath(path)
      const { width, height } = image.getSize()
      const pixels = image.toBitmap()
      let dark = 0, all = 0
      for (let y = Math.round(height * 0.3); y < height * 0.4; y++) for (let x = Math.round(width * 0.3); x < width * 0.7; x++) { all++; if (pixels[(y * width + x) * 4] < 90) dark++ }
      return { size: `${width}x${height}`, shape: width / height, dark: dark / all }
    }, join(PICTURES, 'copied.png'))
  }
  const withLetters = await copy()
  await page.keyboard.press('t')
  const original = await copy()
  await page.keyboard.press('t')
  await lettered(page)
  ok(Math.abs(withLetters.shape - 600 / 860) < 0.01 && Math.abs(withLetters.dark - original.dark) > 0.02, `a copied page has the translation on it while it shows (${JSON.stringify([withLetters, original])})`)

  // The next pages are lettered before they are turned to: no frame shows them untranslated.
  await page.waitForTimeout(1500)
  await page.evaluate(() => {
    window.__late = 0
    const tick = () => { if ([...document.querySelectorAll('#spread .page-translate')].some((layer) => layer.dataset.state === 'waiting')) window.__late++; window.__watch = requestAnimationFrame(tick) }
    tick()
  })
  await page.keyboard.press('ArrowLeft')
  await page.waitForTimeout(900)
  await lettered(page)
  const late = await page.evaluate(() => { cancelAnimationFrame(window.__watch); return window.__late })
  ok(late === 0, `the next pages are lettered from the first frame of a page turn (${late} frames without)`)
  await page.keyboard.press('t')
  ok(await page.locator('#spread .page-translate canvas').count() === 0, 'T shows the original')
  await page.keyboard.press('t')
  await lettered(page)
  ok(asked().length === 1, 'and back, without asking again')
  await page.click('button[title="Vertical scroll"]')
  await page.waitForSelector('.vpage .page-translate canvas')
  ok(true, 'vertical scroll shows the translation too')
  await page.click('button[title="Double page"]')

  // A long chapter: the limit is reached after the first request.
  await open(page, '2')
  await page.click('#translate')
  await page.waitForFunction(() => document.querySelector('#translate-note')?.dataset.note === 'working')
  for (let i = 0; i < 200 && asked().length < 3; i++) await page.waitForTimeout(50)
  writeFileSync(LIMIT, '')
  await page.waitForFunction(() => document.querySelector('#translate-note')?.dataset.note !== 'working', null, { timeout: 15_000 })
  ok(asked().slice(1).map((entry) => entry.images).join() === '24,6', 'a long chapter is sent in parts')
  ok((await page.textContent('#translate-note')).includes('limit'), 'a reached limit is explained')
  await lettered(page)
  ok(true, 'pages finished before the limit stay translated')
  rmSync(LIMIT)
  await page.click('#translate-note button:has-text("Try again")')
  await page.waitForFunction(() => !document.querySelector('#translate-note'), null, { timeout: 15_000 })
  ok(asked().at(-1).images === 6, 'trying again asks only for the pages that are missing')
  ok(asked().at(-1).last.includes('مرحبا'), 'with the lines before them, for the same names')

  // Making it again, and stopping.
  await pageView(page, '#translate-again')
  await page.waitForSelector('#translate.is-working')
  await page.click('#translate-stop')
  await page.waitForFunction(() => !document.querySelector('#translate.is-working'))
  ok(await note(page) === null, 'Stop ends it quietly')
  await lettered(page)
  ok(true, 'and the translation from before is back')
} finally {
  await app.close()
}

const sent = asked().length
;({ app, page } = await launchApp({ userData: USER_DATA, env }))
page.on('pageerror', (error) => errors.push(error.message))
try {
  await page.waitForSelector('.series-card')
  await open(page, '1')
  await page.keyboard.press('Home')
  await lettered(page)
  ok(asked().length === sent, 'after a restart the saved translation shows without asking')
  await goHome(page)
  await openSettings(page, 'translation')
  await page.waitForFunction(() => document.querySelector('[data-testid=translator-state]')?.textContent.startsWith('Ready'))
  ok(true, 'Settings says translation is ready')

  // The lettering: shown on a page the reader translated, and changed without asking again.
  await page.waitForSelector('[data-testid=lettering-preview][data-drawn=baloo-medium]')
  ok((await page.textContent('.set-preview')).includes('from a chapter you translated'), 'the lettering is shown on a page of a translated chapter')
  const preview = () => page.evaluate(() => document.querySelector('[data-testid=lettering-preview]').toDataURL().length)
  const before = await preview()
  await page.click('[data-testid=font-plex]')
  await page.click('[data-testid=size-large]')
  await page.waitForSelector('[data-testid=lettering-preview][data-drawn=plex-large]')
  ok(await preview() !== before, 'another font and size show on it right away')
  await page.click('[data-testid=style-saudi]')
  await page.fill('[data-testid=translate-notes]', 'خلّ أسماء الهجمات باليابانية')
  await page.click('.set-wish:has-text("Soften swearing")')
  await page.waitForTimeout(900)
  const kept = JSON.parse(readFileSync(join(USER_DATA, 'settings.json'), 'utf8')).translate
  ok(kept.font === 'plex' && kept.size === 'large' && kept.style === 'saudi' && kept.notes === 'خلّ أسماء الهجمات باليابانية Soften swearing.', `the choices are saved (${JSON.stringify(kept)})`)
  await shot(page, 'settings-translation')
  await page.keyboard.press('Escape')
  await open(page, '1')
  await page.keyboard.press('Home')
  await lettered(page)
  await shot(page, 'translate-page-plex')
  ok(asked().length === sent, 'a translated chapter shows the new lettering without asking')
  await goHome(page)
  await openSettings(page, 'translation')
  await page.waitForSelector('[data-testid=font-plex][aria-pressed=true]')
  ok(await page.inputValue('[data-testid=translate-notes]') === kept.notes, 'and the settings show them again')

  // The other translator, chosen in the settings.
  await page.click('[data-testid=translator-chatgpt]')
  await page.waitForSelector('[data-testid=translate-settings] [data-translator=chatgpt][data-state=signed-out]')
  ok(true, 'ChatGPT can be chosen, and its sign-in is explained')
  rmSync(CODEX_OUT)
  await page.click('[data-testid=translate-settings] button:has-text("Check again")')
  await page.waitForSelector('[data-testid=translator-chatgpt][data-state=ready][aria-pressed=true]')
  ok(true, 'after signing in it is ready')
  await page.locator('[data-testid=translate-settings]').scrollIntoViewIfNeeded()
  await page.waitForTimeout(400)
  await shot(page, 'translate-settings')
  await page.keyboard.press('Escape')
  await open(page, '2')
  await lettered(page)
  await pageView(page, '#translate-again')
  await page.waitForFunction(() => document.querySelector('#translate-note')?.dataset.note === 'working')
  await page.waitForFunction(() => !document.querySelector('#translate-note'), null, { timeout: 20_000 })
  await lettered(page)
  const codex = asked(CODEX_LOG)
  ok(codex.map((entry) => entry.images).join() === '24,6' && asked().length === sent, 'ChatGPT translates the chapter, and Claude is not asked')
  ok(codex.every((entry) => entry.instructions.includes('Saudi') && entry.instructions.includes('خلّ أسماء الهجمات')), 'the style and own instructions go along')
  ok(codex.every((entry) => entry.longest > 0 && entry.longest <= 1200 && entry.key === null), 'with pages at most 1200 px tall and no API key')
  ok(codex[0].last.includes('"Tokio":"توكيو"'), 'names from the chapter Claude translated are sent along')
  ok(codex.flatMap((entry) => entry.files).every((file) => !existsSync(file)), 'the page files made for it are gone')

  // Its limit: nothing moves to Claude until the reader says so.
  writeFileSync(CODEX_LIMIT, '')
  await pageView(page, '#translate-again')
  await page.waitForFunction(() => document.querySelector('#translate-note')?.dataset.note === 'failed', null, { timeout: 20_000 })
  ok((await page.textContent('#translate-note')).includes('ChatGPT usage limit'), 'its limit is explained')
  await lettered(page)
  ok(true, 'and the translation from before stays on the pages')
  await page.waitForTimeout(1500)
  ok(asked().length === sent, 'and Claude is not used by itself')
  await shot(page, 'translate-limit')
  await page.click('#translate-note [data-testid=translator-claude]')
  await page.waitForFunction(() => document.querySelector('#translate-recheck')?.textContent === 'Translate')
  ok(asked().length === sent, 'choosing Claude sends nothing yet')
  await page.click('#translate-recheck')
  await page.waitForFunction(() => !document.querySelector('#translate-note'), null, { timeout: 20_000 })
  ok(asked().slice(sent).map((entry) => entry.images).join() === '24,6', 'then Claude translates it, although the one from before is there')
} finally {
  await app.close()
}

const PAGE_MS = 700
/** Translates chapter 1 anew, and tells after how many milliseconds its first page was lettered and when it was done. */
const timed = async (early, during = async () => {}) => {
  ({ app, page } = await launchApp({ userData: USER_DATA, env: { ...env, FAKE_CLAUDE_PAGE_MS: String(PAGE_MS), ...(early ? { MANGA_SHELF_EARLY_PAGES: '1' } : {}) } }))
  page.on('pageerror', (error) => errors.push(error.message))
  try {
    await page.waitForSelector('.series-card')
    await open(page, '1')
    await page.keyboard.press('Home')
    await lettered(page)
    await pageView(page, '#translate-again')
    await page.waitForSelector('#translate.is-working')
    const began = Date.now()
    await page.waitForFunction(() => document.querySelector('.page-translate[data-page="1"]')?.dataset.state === 'ready', null, { timeout: 20_000 })
    const first = Date.now() - began
    await during()
    await page.waitForFunction(() => !document.querySelector('#translate.is-working'), null, { timeout: 20_000 })
    return { first, end: Date.now() - began, ...asked().at(-1) }
  } finally {
    await app.close()
  }
}
/** The pages of chapter 1 that are kept. */
const keptPages = () => readdirSync(join(USER_DATA, 'translations')).filter((name) => /^[a-f0-9]{40}\.json$/.test(name)).map((name) => JSON.parse(readFileSync(join(USER_DATA, 'translations', name), 'utf8'))).find(({ pageCount }) => pageCount === 6)?.pages ?? {}
const whole = await timed(false)
ok(!whole.isHeard && whole.asks.join() === 'pages,names' && whole.end - whole.first < 2 * PAGE_MS, `without it the answer is read when it is whole: first page after ${whole.first} ms, all after ${whole.end} ms`)
let shownEarly = false
const early = await timed(true, async () => {
  await page.waitForTimeout(PAGE_MS / 2)
  shownEarly = /[1-5] of 6 pages are ready/.test(await page.textContent('#translate-note'))
  await shot(page, 'translate-early')
})
ok(early.isHeard && early.asks.join() === 'pages' && early.first < early.end - 3 * PAGE_MS, `with it the first page is there while the others are still being written: after ${early.first} ms, all after ${early.end} ms`)
ok(shownEarly, 'the note counts the pages that are there')
ok(Object.keys(keptPages()).length === 6, 'all of them are kept in the end')
await timed(true, () => page.click('#translate-stop'))
const there = Object.keys(keptPages()).length
ok(there > 0 && there < 6, `stopped on the way, the pages that were there stay (${there} of 6)`)
;({ app, page } = await launchApp({ userData: USER_DATA, env: { ...env, MANGA_SHELF_EARLY_PAGES: '1' } }))
page.on('pageerror', (error) => errors.push(error.message))
try {
  await page.waitForSelector('.series-card')
  await open(page, '1')
  await page.keyboard.press('Home')
  await page.keyboard.press('t')
  await page.waitForSelector('#translate.is-working')
  await page.waitForFunction(() => !document.querySelector('#translate.is-working'), null, { timeout: 20_000 })
  ok(asked().at(-1).images === 6 - there && Object.keys(keptPages()).length === 6, 'and only the others are asked for when it goes on')
} finally {
  await app.close()
}
/* ---------- English ---------- */
const keptFiles = () => readdirSync(join(USER_DATA, 'translations')).filter((name) => /^[a-f0-9]{40}\.json$/.test(name)).map((name) => ({ name, text: readFileSync(join(USER_DATA, 'translations', name), 'utf8') }))
const linesOf = (text) => Object.values(JSON.parse(text).pages).flat().map((line) => line.text)
const arabicBefore = keptFiles()
;({ app, page } = await launchApp({ userData: USER_DATA, env }))
page.on('pageerror', (error) => errors.push(error.message))
try {
  await page.waitForSelector('.series-card')
  const title = (await page.evaluate(() => window.mangaShelf.loadLibrary())).library.series[0].title
  await page.evaluate(() => window.mangaShelf.setTranslatePrefs({ language: 'en' }))
  await open(page, '1')
  ok(await page.locator('#spread .page-translate canvas').count() === 0, 'in English the chapter has no translation yet')
  await page.evaluate(() => {
    window.__drawn = []
    const fill = CanvasRenderingContext2D.prototype.fillText
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...rest) { window.__drawn.push({ text: String(text), direction: this.direction }); return fill.call(this, text, x, y, ...rest) }
  })
  const beforeEnglish = asked().length
  await page.click('#translate')
  await page.waitForFunction(() => document.querySelector('#translate-note')?.dataset.note === 'working')
  await page.waitForFunction(() => !document.querySelector('#translate-note'), null, { timeout: 20_000 })
  await lettered(page)
  const drawn = await page.evaluate(() => window.__drawn)
  ok(drawn.some((entry) => entry.text === 'HELLO FROM THE PAGE' && entry.direction === 'ltr'), 'an English chapter is lettered left to right, and drawn in capitals')
  const english = keptFiles().filter(({ text }) => linesOf(text).includes('Hello from the page'))
  ok(english.length === 1 && Object.keys(JSON.parse(english[0].text).pages).length === 6 && linesOf(english[0].text).every((line) => line === 'Hello from the page'), 'its text is kept in ordinary letters, every page of it')
  ok(asked().length === beforeEnglish + 1 && asked().at(-1).into === 'english', 'Claude is asked for English')
  ok(await page.evaluate((title) => window.mangaShelf.getWorkNames(title, 'en'), title).then((list) => list.some((entry) => entry.name === 'Tokio' && entry.written === 'Tokio')), 'and the name is kept in the English names book')
  ok(await page.evaluate((title) => window.mangaShelf.getWorkNames(title, 'ar'), title).then((list) => list.some((entry) => entry.name === 'Tokio' && entry.written === 'توكيو')), 'beside the Arabic spelling, which stays')

  await page.evaluate(() => { window.__drawn = []; return window.mangaShelf.setTranslatePrefs({ language: 'ar' }) })
  await page.waitForFunction(() => window.__drawn.some((entry) => entry.direction === 'rtl' && /[\u0600-\u06FF]/.test(entry.text)), null, { timeout: 15_000 })
  await lettered(page)
  ok(asked().length === beforeEnglish + 1, 'back in Arabic, the chapter shows its Arabic translation without asking')
  ok(arabicBefore.every(({ name, text }) => existsSync(join(USER_DATA, 'translations', name)) && readFileSync(join(USER_DATA, 'translations', name), 'utf8') === text), 'and every Arabic translation on disk is untouched')
  ok(await page.evaluate((title) => window.mangaShelf.getWorkNames(title, 'en'), title).then((list) => list.length === 1), 'the English names book is still there')
} finally {
  await app.close()
}
ok(listing() === before, 'nothing in the manga folders changed')
ok(errors.length === 0, `no page errors (${errors.join('; ')})`)
