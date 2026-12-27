// Hands in the reader: quick presses, the wheel, two fingers on a touchpad, a pinch, keys that are held, and the bars that
// leave again. What a touchpad sends is played by the app itself, with the numbers Windows has for it.
// `node tests/e2e/reader-input.mjs fingers` runs only that part.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { drawPng } from './fixtures.mjs'
import { launchApp, ROOT, shot, SLOW } from './harness.mjs'
import { HAZELWOOD } from './made-up-sites.mjs'
import { KNIGHT, startSites } from './together-sites.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const nap = (ms) => new Promise((done) => setTimeout(done, ms))
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => from + index)
const BASE = resolve(ROOT, '.tmp/reader-input')
const [WIDE, HIGH] = [1300, 800]
rmSync(BASE, { recursive: true, force: true })

/* ---------- works ---------- */
/** A page: light, with a dark block that tells its number. */
const drawn = (number) => drawPng(600, 900, (x, y) => (y > 200 && y < 700 && x > 60 && x < 60 + number * 14 ? [30, 40, 60] : [244, 243, 238]))
function book(id, title, chapters, pages, more = {}) {
  const rootPath = join(BASE, 'works', id)
  const pictures = range(1, pages).map(drawn)
  for (const chapter of range(1, chapters)) {
    mkdirSync(join(rootPath, `Chapter ${chapter}`), { recursive: true })
    pictures.forEach((picture, index) => writeFileSync(join(rootPath, `Chapter ${chapter}`, `${String(index + 1).padStart(3, '0')}.png`), picture))
  }
  return { id, title, rootPath, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: Date.now(), chapters: range(1, chapters).map((number) => ({ key: String(number), number, label: `Chapter ${number}`, file: `Chapter ${number}`, kind: 'images', variants: [] })), ...more }
}

/* ---------- the app ---------- */
const errors = []
let running = null
async function open(series, { chapterKey = '1', env = {}, motion = 'no-preference' } = {}) {
  const userData = join(BASE, `userdata-${Math.random().toString(36).slice(2, 8)}`)
  mkdirSync(userData, { recursive: true })
  writeFileSync(join(userData, 'library.json'), JSON.stringify({ version: 1, series: [series], progress: { [series.id]: { chapterKey, page: 1, variant: null, updatedAt: Date.now() } }, read: {}, bookmarks: {}, followed: [], readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 } }))
  writeFileSync(join(userData, 'settings.json'), JSON.stringify({ autoLookupOnline: false, autoUpdate: false }))
  const { app, page } = await launchApp({ userData, sites: [HAZELWOOD], env: { MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_CALENDAR_OFF: '1', MANGA_SHELF_WATCH: 'off', ...env } })
  running = app
  page.on('pageerror', (error) => errors.push(error.message))
  await page.emulateMedia({ reducedMotion: motion })
  await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(...size), [WIDE, HIGH])
  await page.click('#resume')
  await rested(page)
  return { app, page, kept: () => JSON.parse(readFileSync(join(userData, 'library.json'), 'utf8')) }
}
/** Pages are on screen, none turns and none waits. */
const rested = async (page) => {
  await page.waitForFunction(() => {
    const boxes = [...document.querySelectorAll('#spread .page-button:not(.end-card), .vertical-pages .vpage:has(.vpage-sheet)')]
    return boxes.length > 0 && boxes.every((box) => box.querySelector('canvas') || box.querySelector('img')?.naturalWidth) && !document.querySelector('.flip-leaf') && !/loading/i.test(document.querySelector('.reader-counter')?.textContent ?? '')
  }, null, { timeout: 15000 })
  await nap(250)
}
/** Which spread is open, counted from the first of its chapter. */
const spread = (page) => page.evaluate(() => (Number(document.querySelector('#spread').dataset.pages.split(',')[0]) - 1) / 2)
/** To the first pages again, and how many spreads `act` goes on from there. */
async function turnsOf(page, act) {
  await page.keyboard.press('Home')
  await rested(page)
  await nap(300)
  await act()
  await nap(700)
  await rested(page)
  return spread(page)
}

const parts = []
const part = (name, run) => parts.push([name, run])
const BOOK = () => book('ink', 'Ink', 3, 40)

/* ---------- quick presses ---------- */
part('quick', async () => {
  const { page } = await open(BOOK())
  const times = async (count, gap, act) => { for (let index = 0; index < count; index++) { await act(); await nap(gap) } }
  for (const gap of [60, 120, 250]) {
    const turns = await turnsOf(page, () => times(10, gap, () => page.keyboard.press('ArrowLeft')))
    ok(turns === 10, `10 presses of a key, one every ${gap} ms, turn 10 spreads (${turns})`)
  }
  await page.mouse.move(WIDE / 2, HIGH / 2)
  for (const gap of [40, 90, 180, 300]) {
    const turns = await turnsOf(page, () => times(8, gap, () => page.mouse.wheel(0, 120)))
    ok(turns === 8, `8 notches of the wheel, one every ${gap} ms, turn 8 (${turns})`)
  }
  // Windows counts the clicks of a hand that stays where it is.
  const clicks = (count, x, y) => async () => { await page.mouse.move(x, y); for (let index = 1; index <= count; index++) { await page.mouse.down({ clickCount: index }); await page.mouse.up({ clickCount: index }); await nap(150) } }
  const { x, y } = await page.evaluate(() => { const { left, top } = document.querySelector('#next').getBoundingClientRect(); return { x: left + 20, y: top + 20 } })
  const [twice, often, arrow] = [await turnsOf(page, clicks(2, 120, HIGH / 2)), await turnsOf(page, clicks(8, 120, HIGH / 2)), await turnsOf(page, clicks(2, x, y))]
  ok(twice === 1 && arrow === 1, `a double click turns one page, on it and on the arrow (${twice}, ${arrow})`)
  ok(often === 7, `and quick clicks go on after it: 8 turn 7 (${often})`)
  const place = () => page.evaluate(() => `${document.querySelector('#reader-title').textContent}: ${document.querySelector('#spread').dataset.pages}`)
  /** Keys so quickly that no page can be drawn in between. */
  const press = (...keys) => page.evaluate((all) => { for (const key of all) document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })) }, keys)
  const after = async (...keys) => { await page.keyboard.press('Home'); await rested(page); await press(...keys); await nap(1300); await rested(page); return place() }
  const ended = await after('ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'End'), other = await after('ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'n')
  ok(ended === 'Chapter 1: 39,40' && other === 'Chapter 2: 1,2', `whoever goes to the end or to the next chapter in the middle of quick presses stays there (${ended}, ${other})`)
  await times(4, 60, () => page.keyboard.press('ArrowRight'))
  await nap(900)
  await rested(page)
  ok(await place() === 'Chapter 1: 33,34', `4 presses back go over the start of a chapter (${await place()})`)
  // Home in the very moment a turn is made: the next press still turns.
  for (const wait of range(0, 24)) { await press('ArrowLeft'); await nap(wait * 4); await press('Home'); await nap(30) }
  await nap(900)
  ok(await turnsOf(page, () => page.keyboard.press('ArrowLeft')) === 1, 'after many turns that were called off the keys still turn')
  // Leaning on the key is not the same as pressing it often.
  const held = await turnsOf(page, async () => { const end = Date.now() + 1500; while (Date.now() < end) { await page.keyboard.down('ArrowLeft'); await nap(30) } await page.keyboard.up('ArrowLeft') })
  ok(held >= 4 && held <= 6, `held for a second and a half, it goes on step by step (${held})`)
  // On a slow PC a turn takes longer than a step. Whoever lets go of the key does not want the ones that are missing.
  const cdp = await page.context().newCDPSession(page)
  await page.keyboard.press('Home')
  await rested(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 30 })
  await page.keyboard.down('ArrowLeft')
  for (let index = 0; index < 60; index++) { await nap(30); await page.keyboard.down('ArrowLeft') }
  await page.keyboard.up('ArrowLeft')
  const letGo = await spread(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
  await nap(1800)
  await rested(page)
  ok(letGo > 0 && await spread(page) - letGo <= 1, `on a slow PC no more pages turn after the key was let go of (${letGo}, then ${await spread(page)})`)
})

/* ---------- two fingers on a touchpad ---------- */
/**
 * One stroke, `ms` long with what runs on after the fingers were lifted: sampled whenever the timer comes, as Windows does.
 * Answers with the longest pause in it: on a busy PC the timer itself can be late, and then it is not one stroke any more.
 */
const stroke = (app, ms, px, sideways = false) => app.evaluate(async ({ BrowserWindow }, [ms, px, sideways, x, y]) => {
  const contents = BrowserWindow.getAllWindows()[0].webContents, up = ms * 0.12, runs = ms / 5
  const run = (t) => runs * (1 - Math.exp(-(t - up) / runs)), whole = up / 2 + run(ms)
  const way = (t) => px / whole * (t < up ? t * t / up / 2 : up / 2 + run(t))
  const start = performance.now()
  let pause = 0
  for (let gone = 0, t = 0; t < ms;) {
    await new Promise((done) => setTimeout(done, 8))
    pause = Math.max(pause, performance.now() - start - t)
    t = Math.min(ms, performance.now() - start)
    const by = Math.round(way(t) - gone)
    if (!by) continue
    gone += by
    contents.sendInputEvent({ type: 'mouseWheel', x, y, deltaX: sideways ? by : 0, deltaY: sideways ? 0 : -by, wheelTicksX: sideways ? by / 120 : 0, wheelTicksY: sideways ? 0 : -by / 120, hasPreciseScrollingDeltas: true, canScroll: true })
  }
  return pause
}, [ms, px, sideways, WIDE / 2, HIGH / 2])
part('fingers', async () => {
  const { app, page } = await open(BOOK())
  for (const sideways of [false, true]) {
    const turns = []
    for (const [ms, px] of [[300, 300], [700, 700], [1000, 2000], [1500, 3000], [2500, 6000]]) {
      let count = 0
      for (let pause = Infinity, tries = 0; pause > 120 && tries < 6; tries++) count = await turnsOf(page, async () => { pause = await stroke(app, ms, px, sideways) })
      turns.push(count)
    }
    ok(turns.every((count) => count === 1), `one stroke ${sideways ? 'to the side' : 'downwards'} turns one page, short or long (${turns.join()})`)
  }
  for (const pause of [450, 900]) {
    let turns = 0
    // Once more when the PC was too busy to send a stroke without a gap: two of them would look like others.
    for (let gap = Infinity, tries = 0; gap > 120 && tries < 6; tries++) {
      turns = await turnsOf(page, async () => {
        const strokes = []
        for (let index = 0; index < 4; index++) { strokes.push(stroke(app, 900, 1000)); await nap(pause) }
        gap = Math.max(...await Promise.all(strokes))
        await nap(500)
      })
    }
    // A machine that is slow by nature hands on several of these events as one, and a stroke can go under in the one before it.
    ok(turns === 4 || (SLOW > 1 && turns === 3), `4 strokes, one every ${pause} ms, each while the last one still runs on, turn 4 (${turns})`)
  }
})

/* ---------- larger and smaller ---------- */
part('pinch', async () => {
  const { page, kept } = await open(BOOK())
  const cdp = await page.context().newCDPSession(page)
  const size = async () => { await nap(400); return page.evaluate(() => document.querySelector('#spread').offsetHeight / document.querySelector('.reader-viewport').clientHeight) }
  for (const [fingers, words] of [[1.3, 'three tenths further apart'], [1.05, 'a hair apart'], [0.8, 'together']]) {
    await page.keyboard.press('0')
    await nap(300)
    await cdp.send('Input.synthesizePinchGesture', { x: WIDE / 2, y: HIGH / 2, scaleFactor: fingers, relativeSpeed: 300, gestureSourceType: 'mouse' })
    const now = await size()
    ok(Math.abs(now - fingers) < 0.025, `fingers that go ${words} (${fingers}) make the page as much larger or smaller (${now.toFixed(2)})`)
  }
  await nap(1200)
  ok(Math.abs((kept().series[0].view?.zoom ?? 1) - 0.8) < 0.025, `and so it stays for this work (${kept().series[0].view?.zoom})`)
  await page.keyboard.press('0')
  await nap(300)
  await page.keyboard.down('Control')
  await page.mouse.move(WIDE / 2, HIGH / 2)
  const steps = [await size()]
  for (const way of [-120, -120, 120]) { await page.mouse.wheel(0, way); steps.push(await size()) }
  await page.keyboard.up('Control')
  ok(steps.every((value, index) => Math.abs(value - [1, 1.1, 1.21, 1.1][index]) < 0.012), `Ctrl with the wheel goes by a tenth for each notch (${steps.map((value) => value.toFixed(2)).join(', ')})`)
  // Ctrl was pressed while another window had the keyboard: nobody told, but a notch is a notch.
  await page.keyboard.press('0')
  await nap(300)
  await running.evaluate(({ BrowserWindow }, [x, y]) => BrowserWindow.getAllWindows()[0].webContents.sendInputEvent({ type: 'mouseWheel', x, y, deltaX: 0, deltaY: 100, wheelTicksX: 0, wheelTicksY: 1, modifiers: ['control'], hasPreciseScrollingDeltas: false, canScroll: true }), [WIDE / 2, HIGH / 2])
  const alone = await size()
  ok(Math.abs(alone - 1.1) < 0.012, `also when the key went down over another window (${alone.toFixed(2)})`)
})

/* ---------- the bars leave again ---------- */
part('bars', async () => {
  for (const [kind, more, keys] of [['pages', {}, ['ArrowLeft', 'ArrowLeft']], ['a strip', { workKind: { kind: 'manhwa', from: 'anilist' } }, ['Space', 'ArrowDown']]]) {
    const { app, page } = await open(book('ink', 'Ink', 3, 40, more))
    const seen = () => page.evaluate(() => Math.max(...['.reader-chrome', '.reader-bottom'].map((bar) => Number(getComputedStyle(document.querySelector(bar)).opacity))))
    const middle = async () => { await page.mouse.move(WIDE / 2, HIGH / 2); await nap(250) }
    const press = async (y, selector) => { await page.mouse.move(WIDE / 2, y); await nap(250); await page.click(selector); await nap(250) }
    const ways = {
      'the bookmark': () => press(30, '#bookmark'),
      'the arrow in the bar': () => press(HIGH - 30, '#next'),
      'the options, closed with Escape': async () => { await press(HIGH - 30, '#reader-view'); await page.keyboard.press('Escape') },
      'the list of chapters, closed with Escape': async () => { await page.keyboard.press('c'); await nap(250); await page.keyboard.press('Escape') },
      'the list opened with the mouse, closed with C': async () => { await press(30, '#reader-chapters'); await page.keyboard.press('c') },
      'the sheet of keys, closed with Escape': async () => { await page.keyboard.press('?'); await nap(250); await page.keyboard.press('Escape') },
      'full screen by its button': () => press(30, '.reader-chrome [title*="ullscreen"]'),
      ...(kind === 'pages' ? { 'another view': async () => { await press(HIGH - 30, '[title="Single page"]'); await press(HIGH - 30, '[title="Double page"]') } } : {})
    }
    const there = []
    for (const [name, use] of Object.entries(ways)) {
      await middle()
      await use()
      await middle()
      for (const key of keys) { await page.keyboard.down(key); await nap(300); await page.keyboard.up(key); await nap(450) }
      if (await seen() > 0.05) there.push(name)
      // Shown and hidden once more, so that each begins alike.
      await page.mouse.click(WIDE / 2, HIGH / 2)
      await nap(200)
    }
    if (there.length) await shot(page, 'reader-input-bars')
    ok(!there.length, `reading on with the keys in ${kind} sends the bars away${there.length ? `, but not after ${there.join('; ')}` : ''}`)
    await page.keyboard.press(keys[0])
    await nap(500)
    // The pages themselves can be reached as well, and may come first.
    for (let index = 0; index < 8 && await seen() < 0.95; index++) { await page.keyboard.press('Tab'); await nap(300) }
    ok(await seen() > 0.95, 'and Tab brings them back')
    await app.close()
  }
})

/* ---------- small things ---------- */
part('small', async () => {
  const name = 'Chapter 101.5: The Day the Whole Harbour Stood Still, Part Two (Uncensored)'
  const work = book('ink', 'The Quiet Harbour', 2, 12)
  work.chapters[0].label = name
  const { app, page, kept } = await open(work)
  // Two pages lie open: whichever of them has the bookmark, the button knows it and takes it away.
  const lit = async () => { await nap(300); return page.getAttribute('#bookmark', 'aria-pressed') }
  await page.click('.page-button[data-page="1"]', { button: 'right' })
  await page.click('[data-testid=page-bookmark]')
  const marked = await lit()
  await page.keyboard.press('b')
  ok(marked === 'true' && await lit() === 'false', `a bookmark on either page of a spread lights the button, and B takes it away (${marked}, ${await lit()})`)
  await nap(1200)
  ok(!(kept().bookmarks.ink ?? []).length, `and none is left (${(kept().bookmarks.ink ?? []).map((mark) => mark.page).join()})`)
  // A long name in a small window.
  const cut = []
  for (const size of [[704, 482], [960, 640]]) {
    await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(...size), size)
    await nap(400)
    cut.push(await page.evaluate(() => {
      const [title, series] = ['#reader-title', '#reader-series'].map((id) => document.querySelector(id)), inside = [...document.querySelectorAll('.reader-chrome > :not(.sr-only)')].map((part) => part.getBoundingClientRect())
      return { fits: inside.every(({ left, right }, index) => right <= innerWidth && left >= (inside[index - 1]?.right ?? 0) - 1), dots: title.scrollWidth > title.clientWidth && getComputedStyle(title).textOverflow === 'ellipsis', series: Math.round(series.parentElement.clientWidth) }
    }))
  }
  await shot(page, 'reader-input-long-name')
  ok(cut.every(({ fits, dots, series }) => fits && dots && series > 20), `a long name of a chapter ends in dots beside the buttons, and leaves room for that of the work (${cut.map((entry) => JSON.stringify(entry)).join(', ')})`)
  // A spread wider than the window, and the window grows: what is read first stays in view.
  const first = () => page.evaluate(() => { const { left, right, width } = document.querySelector('.page-button[data-page="3"]').getBoundingClientRect(); return Math.round((Math.min(right, innerWidth) - Math.max(0, left)) / Math.min(width, innerWidth) * 100) })
  const seen = []
  for (const size of [[960, 962], [1280, 1321], [960, 700], [1080, 1841]]) {
    await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(...size), size)
    if (!seen.length) { await page.keyboard.press('Home'); await nap(200); await page.keyboard.press('ArrowLeft'); await rested(page) }
    await page.mouse.move(300, 300)
    await page.mouse.move(480, 420)
    await nap(500)
    seen.push(await first())
  }
  ok(seen.every((share) => share > 95), `the page that is read first stays in view when the window changes its size (${seen.join(', ')} %)`)
  // The page of the app dies in full screen: it comes back in a window that has a frame.
  await page.keyboard.press('f')
  await nap(500)
  const full = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFullScreen())
  const before = await full()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.forcefullyCrashRenderer())
  await nap(3000)
  ok(before && !(await full()), `after a crash in full screen the window has its frame again (${before}, ${await full()})`)
})

/* ---------- the same with pages from a site ---------- */
const knightWork = (more = {}) => ({ id: 'knight', title: 'Silver Knight', rootPath: KNIGHT, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: Date.now(), web: { sourceId: 'hazelwood', url: KNIGHT, thumbnail: null, shelved: true, checkedAt: Date.now() }, chapters: range(1, 30).map((number) => ({ key: String(number), number, label: `Chapter ${number}`, file: `${KNIGHT}${number}/`, variants: [] })), ...more })
const onSites = (sites) => ({ MANGA_SHELF_FAKE_SITE: sites.address, MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0' })
part('site', async () => {
  const sites = await startSites()
  const { app, page } = await open(knightWork(), { chapterKey: '3', env: onSites(sites) })
  await nap(1500)
  const place = () => page.evaluate(() => [Number(/\d+/.exec(document.querySelector('#source-reader-title').textContent)[0]), document.querySelector('#spread').dataset.pages])
  for (let index = 0; index < 3; index++) { await page.keyboard.press('ArrowLeft'); await nap(60) }
  await nap(900)
  await rested(page)
  const [chapter, pages] = await place()
  ok(chapter === 4 && pages === '1,2', `3 quick presses go over the last pages into the next chapter (chapter ${chapter}, pages ${pages})`)
  await page.keyboard.press('Home')
  await rested(page)
  await stroke(app, 1500, 3000)
  await nap(700)
  ok((await place()).join() === '4,3,4', `one long stroke of two fingers turns one spread (${(await place()).join()})`)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.synthesizePinchGesture', { x: WIDE / 2, y: HIGH / 2, scaleFactor: 1.3, relativeSpeed: 300, gestureSourceType: 'mouse' })
  await nap(400)
  const large = await page.evaluate(() => document.querySelector('#spread').offsetHeight / document.querySelector('.reader-viewport').clientHeight)
  ok(Math.abs(large - 1.3) < 0.025, `and a pinch goes as far as the fingers (${large.toFixed(2)})`)
  await app.close()
  sites.close()
})

/* ---------- where one presses ---------- */
/** Presses at every place of the open spread that a hand may take, each from the same spread, and says how many pages it went. */
async function pressesAt(page, places) {
  const seen = {}
  const first = () => page.evaluate(() => Number(document.querySelector('#spread')?.dataset.pages.split(',')[0]))
  for (const place of places) {
    await page.keyboard.press('Home')
    await rested(page)
    for (let turn = 0; turn < 2; turn++) { await page.keyboard.press('ArrowLeft'); await nap(60); await rested(page) }
    const from = await first()
    const [x, y] = await page.evaluate((name) => {
      const boxes = [...document.querySelectorAll('#spread .page-button')].map((box) => box.getBoundingClientRect()), [left, right] = [boxes[0], boxes.at(-1)]
      const x = {
        'the middle of the left page': left.left + left.width / 2, 'its inner side': left.right - 14, 'the middle of the screen': innerWidth / 2, 'the black on the left': left.left / 2, 'the left edge': 2,
        'the middle of the right page': right.left + right.width / 2, 'the black on the right': (right.right + innerWidth) / 2, 'the right edge': innerWidth - 20
      }[name]
      return [x, left.top + left.height / 2]
    }, place)
    await page.mouse.click(x, y)
    await nap(120)
    await rested(page)
    seen[place] = Math.sign(await first() - from)
  }
  return seen
}
/** Presses at one place of the window, and says where each press leads: "Chapter 2: 3,4", or "Chapter 2: end". */
async function readOnAt(page, x, presses) {
  const spot = () => page.evaluate(() => { const spread = document.querySelector('#spread'); return spread && `${document.querySelector('#reader-title, #source-reader-title').textContent}: ${spread.dataset.pages || 'end'}` })
  const way = [await spot()]
  for (let press = 0; press < presses; press++) {
    await nap(550)
    await page.mouse.click(x, HIGH / 2)
    for (let wait = 0; wait < 60 && [null, way.at(-1)].includes(await spot()); wait++) await nap(50)
    way.push(await spot())
  }
  return way
}
const ON = ['the middle of the left page', 'its inner side', 'the middle of the screen', 'the black on the left', 'the left edge'], BACK = ['the middle of the right page', 'the black on the right', 'the right edge']
const wrong = (seen) => Object.entries(seen).filter(([place, way]) => way !== (ON.includes(place) ? 1 : -1)).map(([place]) => place).join(', ')

part('press', async () => {
  // Shown at their own size, the pages of one chapter lie large in the window and those of the next one small.
  const work = book('sizes', 'Sizes', 3, 8, { view: { mode: 'spread', fit: 'original', zoom: 1 } })
  for (const [chapter, width] of [[1, 520], [2, 210]]) for (const number of range(1, 8)) {
    writeFileSync(join(work.rootPath, `Chapter ${chapter}`, `${String(number).padStart(3, '0')}.png`), drawPng(width, width * 1.4, (x, y) => (y > 60 && y < 120 && x > 20 && x < 20 + number * 12 ? [30, 40, 60] : [244, 243, 238])))
  }
  rmSync(join(work.rootPath, 'Chapter 3'), { recursive: true })
  const { app, page } = await open(work, { motion: 'reduce' })
  for (const [chapter, words] of [[1, 'large'], [2, 'small']]) {
    if (chapter > 1) { await page.keyboard.press('n'); await nap(500); await rested(page) }
    const seen = await pressesAt(page, [...ON, ...BACK])
    ok(!wrong(seen), `where the pages are ${words}, a press on the left goes on and one on the right goes back, on the page and beside it${wrong(seen) && `, but not at ${wrong(seen)}`}`)
  }
  await shot(page, 'reader-input-press')
  // One hand that stays at one place reads from chapter to chapter.
  await page.keyboard.press('p')
  await nap(300)
  await page.keyboard.press('Home')
  await rested(page)
  const way = await readOnAt(page, WIDE * 0.42, 8)
  ok(way[0] === 'Chapter 1: 1,2' && way.at(-1) === 'Chapter 2: 7,8' && new Set(way).size === way.length, `pressing at one place reads from one chapter into the next, and no press is lost (${way.join('; ')})`)
  // A page that stands alone in the middle.
  await page.keyboard.press('Home')
  await rested(page)
  await page.keyboard.press('s')
  await nap(400)
  await rested(page)
  const pages = () => page.evaluate(() => document.querySelector('#spread').dataset.pages)
  const alone = await pages()
  const box = await page.locator('#spread .page-button').first().boundingBox()
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await nap(500)
  await rested(page)
  ok(alone === '1' && await pages() === '2,3', `a page that stands alone goes on at a press in its middle (${alone}, then ${await pages()})`)
  // What is open over the page is put away first.
  await page.mouse.move(WIDE / 2, HIGH - 30)
  await page.click('#reader-view')
  await nap(400)
  const options = page.locator('#reader-tools'), there = await options.isVisible()
  await page.mouse.click(40, 300)
  await nap(500)
  ok(there && !(await options.isVisible()) && await pages() === '2,3', `a press beside the open page view puts it away and turns nothing (${await pages()})`)
  // A press that missed the button of a message leads nowhere.
  await page.keyboard.press('n')
  await page.waitForSelector('[data-testid=reader-error]')
  const title = () => page.textContent('#reader-title')
  await page.mouse.click(WIDE * 0.45, HIGH - 170)
  await nap(700)
  const stayed = await title()
  await page.mouse.click(WIDE - 30, HIGH / 2)
  await rested(page)
  ok(stayed === 'Chapter 3' && await title() === 'Chapter 2', `under the message of a chapter that does not open a press stays there, at the side it leads away (${stayed}, ${await title()})`)
  await app.close()
})

part('press-site', async () => {
  const sites = await startSites()
  const { page } = await open(knightWork({ view: { mode: 'spread', fit: 'height', zoom: 0.4 } }), { chapterKey: '3', motion: 'reduce', env: onSites(sites) })
  const way = await readOnAt(page, WIDE * 0.42, 6)
  ok(new Set(way).size === way.length && /^Chapter [56]/.test(way.at(-1)), `the same with small pages from a site (${way.join('; ')})`)
  const [from, to] = await readOnAt(page, WIDE * 0.58, 1)
  ok(from !== to && way.includes(to), `and one on the right goes back (${from}, then ${to})`)
  sites.close()
})

const wanted = process.argv.slice(2)
for (const [name, run] of parts) {
  if (wanted.length && !wanted.includes(name)) continue
  try { await run() } catch (error) { ok(false, `${name} stopped: ${String(error.message).split('\n').slice(0, 3).join(' ')}`) }
  await running?.close().catch(() => {})
  running = null
}
ok(errors.length === 0, `no page errors (${errors.join('; ')})`)
