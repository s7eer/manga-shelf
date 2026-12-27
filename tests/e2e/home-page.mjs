// Home, the front page of the day: the book in front of its key art, the others with their chapter cut out of it, what
// came out by day, and the library whose covers open at the reader's page. AniList's pictures are played by a server here.
import { createServer } from 'node:http'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { drawPng, makePng, makeZip } from './fixtures.mjs'
import { launchApp, ROOT, shot } from './harness.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const until = async (check, ms = 12_000) => { for (const end = Date.now() + ms; Date.now() < end;) { try { if (await check()) return true } catch { /* not there yet */ } await new Promise((done) => setTimeout(done, 80)) } return false }

const BASE = resolve(ROOT, '.tmp/home-page'), DATA = join(BASE, 'userdata')
rmSync(BASE, { recursive: true, force: true }); mkdirSync(DATA, { recursive: true })
/** A wide picture, calm but for one place with fine lines. */
const banner = (from) => drawPng(950, 200, (x, y) => (x > from && x < from + 120 && y > 30 && y < 170 ? ((x + y) % 3 ? [236, 190, 160] : [30, 20, 20]) : [180, 40, 60]))
const asked = []
const server = createServer((request, response) => {
  asked.push(request.url)
  const from = Number(/banner\/(\d+)-/.exec(request.url)?.[1] ?? NaN)
  if (Number.isNaN(from)) { response.statusCode = 404; response.end(); return }
  response.setHeader('Content-Type', 'image/png'); response.end(banner(from))
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))

const now = Date.now(), HOUR = 3600_000
const midnight = new Date().setHours(0, 0, 0, 0)
const page9 = (chapter) => makeZip(Array.from({ length: 9 }, (_, n) => ({ name: `${n + 1}.png`, data: makePng(300, 450, [40 + n * 20, 60 + chapter * 30, 200 - n * 15]) })))
const make = (id, title, count, more = {}) => {
  const rootPath = join(BASE, 'books', id); mkdirSync(rootPath, { recursive: true })
  for (let n = 1; n <= count; n++) writeFileSync(join(rootPath, `Chapter ${n}.cbz`), page9(n % 5))
  return { id, title, rootPath, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: now - 90 * 24 * HOUR, chapters: Array.from({ length: count }, (_, n) => ({ key: String(n + 1), number: n + 1, label: `Chapter ${n + 1}`, file: `Chapter ${n + 1}.cbz`, kind: 'zip', pageCount: 9, widePages: [], variants: [] })), ...more }
}
const art = (id, from) => ({ anilist: { id, title: 'x', romaji: null, english: null, native: null, synonyms: [], description: null, genres: [], tags: [], staff: [], startYear: null, status: null, chapters: null, volumes: null, averageScore: null, siteUrl: `https://anilist.co/manga/${id}`, coverUrl: null, updatedAt: now, confidence: 100, more: { country: 'JP', bannerUrl: `https://s4.anilist.co/file/anilistcdn/media/manga/banner/${from}-test.png`, color: null, strip: false, alike: [] } } })
const series = [
  make('lead', 'Silver Road', 3, art(1, 510)),
  make('one', "Tower Story - Part 8 - Lanterns", 12, art(2, 100)),
  make('two', 'Copper Gate', 7),
  make('three', 'رسالة إلى الميناء', 5),
  make('fresh', 'Paper Moon', 4, { newChapters: ['3', '4'], chaptersAt: midnight + 1000 }),
  make('ready', 'Iron Tower', 6, { newChapters: ['6'], chaptersAt: midnight - 2 * HOUR })
]
const at = (chapterKey, page, hours) => ({ chapterKey: String(chapterKey), page, variant: null, updatedAt: now - hours * HOUR })
writeFileSync(join(DATA, 'library.json'), JSON.stringify({
  version: 1, series,
  progress: { lead: at(2, 4, 40), one: at(7, 3, 50), two: at(5, 9, 60), three: at(4, 2, 70), fresh: at(1, 5, 24 * 20), ready: at(5, 9, 24 * 40) },
  read: { two: ['1', '2', '3', '4', '5'], ready: ['1', '2', '3', '4', '5'] }, bookmarks: {}, readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 }, followed: [], generation: 1, seriesCount: series.length
}))
writeFileSync(join(DATA, 'settings.json'), JSON.stringify({ autoLookupOnline: false, autoUpdate: false, enhanceWhileReading: false }))

const errors = []
let app, page
const start = async (env = {}) => {
  ;({ app, page } = await launchApp({ userData: DATA, env: { MANGA_SHELF_FAKE_SITE: `http://127.0.0.1:${server.address().port}`, MANGA_SHELF_WATCH: 'off', ...env } }))
  page.setDefaultTimeout(12_000)
  page.on('pageerror', (error) => errors.push(error.message))
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.waitForSelector('.lead')
}
const size = async (width, height) => { await app.evaluate(({ BrowserWindow }, box) => { const window = BrowserWindow.getAllWindows()[0]; window.unmaximize(); window.setContentSize(...box) }, [width, height]); await page.waitForTimeout(350) }
const text = async (selector) => (await page.locator(selector).first().textContent()).replace(/\s+/g, ' ').trim()
const tile = (title) => page.locator('.tile', { hasText: title })
const home = async () => { for (let turn = 0; turn < 3 && await page.locator('#reader').count(); turn++) { await page.click('[data-back]'); await page.waitForTimeout(200) } await page.click('#home') }

await start(); await size(1600, 1000)
const weekday = new Date().toLocaleDateString('en-GB', { weekday: 'long' })
ok(await text('.lead-day b') === weekday && await text('#hero-title') === 'Silver Road', `the page is of today and has the work that was read last in front (${await text('.lead-day')})`)
ok(await text('#hero-details') === 'Chapter 2' && await text('#hero-page') === 'page 4 of 9' && /^You closed it (yesterday|on \w+) at \d\d:\d\d$/.test(await text('#hero-when')), `with the place, and when it was closed: ${await text('#hero-when')}`)
ok(await page.locator('.page-ticks i').count() === 9 && await page.locator('.page-ticks .is-read').count() === 3, 'one stroke for each page')
ok(await until(async () => await page.evaluate(() => document.querySelector('.lead-art img')?.naturalWidth === 950 && !!document.querySelector('.hero-book-board') && document.querySelectorAll('.lead-name span').length > 0)), 'behind it is the key art AniList has of it')
await page.waitForFunction(() => !!document.querySelector('.lead-art img')?.naturalWidth, null, { timeout: 10000 }).catch(() => {})
ok(asked.length > 0 && asked.every((url) => url.startsWith('/@s4.anilist.co/')), 'asked for at AniList itself')
const fit = await page.evaluate(() => {
  const box = (selector) => document.querySelector(selector).getBoundingClientRect()
  const image = box('.lead-art img'), book = box('.hero-book-board'), words = Math.max(...[...document.querySelectorAll('.lead-name span')].map((line) => { const range = document.createRange(); range.selectNodeContents(line); return range.getBoundingClientRect().right }))
  return { face: image.left + image.width * (570 / 950), words, book: book.left }
})
ok(fit.face > fit.words && fit.face < fit.book, `its busy place shows between the name and the book (${Math.round(fit.words)} < ${Math.round(fit.face)} < ${Math.round(fit.book)})`)
ok(await until(async () => await page.locator('#hero-book .is-turning img').count() === 1), 'and the book lies open at the page')

// The wall and the news.
ok(/Iron Tower/.test(await text('.tile.is-large')) && await text('.tile.is-large .pic-no') === '6' && /New yesterday/.test(await text('.tile.is-large')), 'a new chapter that can be read now stands first and large')
ok(await tile('Lanterns').locator('.pic-no').textContent() === '7' && await tile('Copper Gate').locator('.pic-no').textContent() === '6' && /Not started/.test(await tile('Copper Gate').textContent()), 'the others have the number of the chapter that comes next cut out')
ok(await tile('Lanterns').getAttribute('title') === 'Tower Story - Part 8 - Lanterns', 'a part of a long story goes by its own name')
const row = page.locator('[data-testid=home-news]')
ok(await row.count() === 1 && await row.locator('.came-no').textContent() === '4' && /Today/.test(await row.textContent()) && /2 new, you are at 1/.test(await row.textContent()), `what is still ahead is a line in the list: ${(await row.textContent()).replace(/\s+/g, ' ')}`)
ok(/^Three since you closed the book$/.test(await text('.came-top p')), await text('.came-top p'))
const cut = await row.locator('.came-day').evaluate((day) => {
  const [name, clock] = ['b', 'small'].map((tag) => day.querySelector(tag)), words = [name.textContent, clock.textContent]
  name.textContent = 'Yesterday'; clock.textContent = '23:38'
  const over = day.scrollWidth - day.clientWidth
  ;[name.textContent, clock.textContent] = words
  return over
})
ok(cut <= 0, `the longest name of a day leaves room for the time beside it (${cut} px too wide)`)
// Two numbers that stand side by side are read as one.
const numbers = await page.locator('.pair .pic-no').evaluateAll((all) => all.map((one) => {
  const pic = one.closest('.pic').getBoundingClientRect(), range = document.createRange(); range.selectNodeContents(one)
  const wide = range.getBoundingClientRect().width
  return one.closest('.tile').matches('.is-flipped') ? [pic.right - wide, pic.right] : [pic.left, pic.left + wide]
}))
ok(numbers.length === 2 && numbers[1][0] - numbers[0][1] > 60, `between the numbers of two books on one line stands a picture (${Math.round(numbers[1][0] - numbers[0][1])} px)`)
await page.mouse.move(5, 5); await page.waitForTimeout(700); await shot(page, 'home-page')
const dark = () => tile('Lanterns').locator('.pic-dark').evaluate((element) => new DOMMatrix(getComputedStyle(element).transform).m41)
const before = await dark()
await tile('Lanterns').hover(); await page.waitForTimeout(750)
ok(before === 0 && Math.abs(await dark()) > 50, 'pointing at a book draws the black back from its picture')
await tile('Lanterns').click()
await page.waitForSelector('#reader')
ok(/Chapter 7/.test(await text('#reader-title')), 'and a press goes on in it')
await home()
await page.locator('[data-testid=home-news]').click()
await page.waitForSelector('#reader')
ok(/Chapter 1/.test(await text('#reader-title')), 'a line of the list goes on from the reader’s own place, and spoils nothing')
await home()

// The library.
const near = await page.locator('.tome[style*="--near"]').evaluateAll((all) => all.map((one) => Number(one.style.getPropertyValue('--near'))))
ok(near.length === 6 && near[0] === 1 && near.every((one, i) => i === 0 || one <= near[i - 1]), `books stand large to small by when they were read (${near.join(' ')})`)
const book = page.locator('.tome', { hasText: 'Copper Gate' })
await book.scrollIntoViewIfNeeded(); await book.locator('.tome-book').hover()
ok(await until(async () => await book.locator('.tome-page img').evaluate((image) => image.naturalWidth > 0)), 'a cover opens at the page its reader stopped at')
await page.waitForTimeout(700); await shot(page, 'home-page-cover')
ok(await book.locator('.tome-cover').evaluate((element) => getComputedStyle(element).transform) !== 'none', 'and swings aside')
await book.locator('.series-card').click()
ok(await page.waitForSelector('#shelf-title').then(() => true), 'its name leads to all its volumes')
await page.click('[data-back]'); await page.waitForSelector('.tome')
await book.locator('.tome-book').click(); await page.waitForSelector('#reader')
ok(/Chapter 6/.test(await text('#reader-title')), 'and the cover goes on reading')
await home()

// A small window, the keyboard, and a PC with little to spare.
for (const [width, height] of [[1280, 720], [1000, 700], [820, 700]]) {
  await size(width, height)
  const over = await page.evaluate(() => {
    const name = document.querySelector('.lead-name').getBoundingClientRect(), go = document.querySelector('.lead-go').getBoundingClientRect(), lead = document.querySelector('.lead').getBoundingClientRect()
    const covered = (selector) => { const box = document.querySelector(selector).getBoundingClientRect(); const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2); return !document.querySelector(selector).contains(top) }
    return { wide: document.documentElement.scrollWidth - document.documentElement.clientWidth, inside: name.bottom <= go.top + 2 && go.bottom <= lead.bottom + 2, resume: covered('#resume') }
  })
  ok(over.wide <= 0 && over.inside && !over.resume, `at ${width} x ${height} nothing runs out of the page or lies on something else (${JSON.stringify(over)})`)
}
// A day of the week can be as long as its place. The hour beside it is whole then, or not there.
const cutHours = []
for (const wide of [1904, 1600, 1280, 1000]) {
  await size(wide, 940)
  for (const word of ['Today', 'Yesterday', 'Wednesday']) {
    const [line, hour] = await page.evaluate((word) => { const day = document.querySelector('.came-day'); day.querySelector('b').textContent = word; return [day, day.querySelector('small')].map((element) => { const { top, bottom, right } = element.getBoundingClientRect(); return { top, bottom, right } }) }, word)
    if (hour.right > line.right + 1 && hour.top < line.bottom - 1) cutHours.push(`${word} at ${wide}`)
  }
}
ok(cutHours.length === 0, `the hour of a new chapter is never cut${cutHours.length ? `, but it is: ${cutHours.join(', ')}` : ''}`)
// The heights follow the width: a scroll bar that comes and goes must not set the page trembling.
await page.evaluate(() => { document.querySelector('.library').style.display = 'none' })
let trembling = []
for (let height = 420; height <= 900; height += 24) {
  await app.evaluate(({ BrowserWindow }, tall) => BrowserWindow.getAllWindows()[0].setContentSize(1300, tall), height)
  const seen = await page.evaluate(async () => { const all = new Set(); for (let turn = 0; turn < 9; turn++) { await new Promise((next) => requestAnimationFrame(next)); if (turn > 3) all.add(`${document.documentElement.clientWidth} ${document.querySelector('.lead').getBoundingClientRect().height}`) } return all.size })
  if (seen > 1) trembling.push(height)
}
ok(trembling.length === 0, `the page stands still at every height of the window${trembling.length ? `, not at ${trembling.join(', ')}` : ''}`)
await page.evaluate(() => { document.querySelector('.library').style.display = '' })
await size(1600, 1000)
await page.focus('#resume'); await page.keyboard.press('Tab'); await page.keyboard.press('Tab')
ok(await page.evaluate(() => document.activeElement.matches('.tile, .hero-book')), 'the keyboard goes from the book to the wall')
await app.close()
await start({ MANGA_SHELF_MACHINE: '4 8 card' }); await size(1600, 1000)
ok(await page.evaluate(() => document.documentElement.hasAttribute('data-light') && document.getAnimations().filter((one) => one.playState === 'running' && one.effect.getTiming().duration > 0).length === 0), 'on a slow PC nothing moves')
await tile('Lanterns').hover(); await page.waitForTimeout(60)
ok(await tile('Lanterns').locator('.pic-dark').evaluate((element) => getComputedStyle(element).visibility) === 'hidden', 'the black is gone at once')
ok(errors.length === 0, `no errors on the page${errors.length ? `: ${errors.join(' | ')}` : ''}`)
await app.close(); server.close()
