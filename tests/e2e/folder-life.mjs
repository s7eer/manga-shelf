// What lies on the disk does not stand still: pages arrive while they are counted, files are replaced by others of the
// same name, chapters come while the app is closed or into a folder inside, folders move. Works are made here, under
// .tmp/folder-life. `node tests/e2e/folder-life.mjs pages growing` runs only those parts.
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { launchApp, ROOT, shot, openSeriesSettings } from './harness.mjs'
import { drawPng, makeZip } from './fixtures.mjs'
import { epubFiles, story } from '../fixtures/books.ts'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const nap = (ms) => new Promise((done) => setTimeout(done, ms))
const range = (from, to) => Array.from({ length: Math.max(0, to - from + 1) }, (_, index) => from + index)
const BASE = resolve(ROOT, '.tmp/folder-life')
const WORKS = join(BASE, 'works')
rmSync(BASE, { recursive: true, force: true })
mkdirSync(WORKS, { recursive: true })

/* ---------- files ---------- */
const HUES = { red: [200, 60, 40], green: [40, 140, 70], blue: [30, 80, 200], gold: [220, 160, 20] }
const pictures = new Map()
/** A page of one colour. */
const picture = (hue, [width, height] = [300, 450]) => {
  const key = `${hue} ${width} ${height}`
  if (!pictures.has(key)) pictures.set(key, drawPng(width, height, () => HUES[hue]))
  return pictures.get(key)
}
const nameOf = (page) => `${String(page).padStart(3, '0')}.png`
const cbz = (pages, hue = 'red', shape) => makeZip(range(1, pages).map((page) => ({ name: nameOf(page), data: picture(hue, shape) })))
/** A PDF of empty pages. */
function pdf(pages) {
  const parts = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${range(1, pages).map((page) => `${page + 2} 0 R`).join(' ')}] /Count ${pages} >>`, ...range(1, pages).map(() => '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 450] >>')]
  let text = '%PDF-1.4\n'
  const at = parts.map((part, index) => { const from = text.length; text += `${index + 1} 0 obj\n${part}\nendobj\n`; return from })
  const table = text.length
  return Buffer.from(`${text}xref\n0 ${parts.length + 1}\n0000000000 65535 f \n${at.map((from) => `${String(from).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${parts.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF`, 'latin1')
}
/** A work with `count` chapters, each an archive of `pages` pages that are counted already. */
function work(id, title, count, { pages = 6, hue = 'red', shape, folder, ...more } = {}) {
  const rootPath = folder ?? join(WORKS, id)
  mkdirSync(rootPath, { recursive: true })
  for (const n of range(1, count)) writeFileSync(join(rootPath, `Chapter ${n}.cbz`), cbz(pages, hue, shape))
  const chapters = range(1, count).map((n) => ({ key: String(n), number: n, label: `Chapter ${n}`, file: `Chapter ${n}.cbz`, kind: 'zip', pageCount: pages, widePages: [], sides: '-'.repeat(pages), variants: [] }))
  return { id, title, rootPath, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', chapters, addedAt: Date.now() - 30 * 86_400_000, ...more }
}
const place = (chapterKey, page, hoursAgo = 1, more = {}) => ({ chapterKey: String(chapterKey), page, variant: null, updatedAt: Date.now() - hoursAgo * 3_600_000, ...more })

/* ---------- the app ---------- */
const errors = []
let running = null
/** The app with these works, or (`again`) once more with what it kept. */
async function open(name, works, { again = false, env = {}, preload = [], size = [1366, 768], ...library } = {}) {
  const userData = join(BASE, `userdata-${name}`)
  mkdirSync(userData, { recursive: true })
  if (!again) {
    if (works.length) writeFileSync(join(userData, 'library.json'), JSON.stringify({ version: 1, series: works, progress: {}, read: {}, bookmarks: {}, followed: [], news: [], readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 }, ...library }))
    writeFileSync(join(userData, 'settings.json'), JSON.stringify({ autoLookupOnline: false, autoUpdate: false, enhanceWhileReading: false }))
  }
  const { app, page } = await launchApp({ userData, preload, env: { MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_LOOK_AGAIN_MS: '600', ...env } })
  running = app
  page.on('pageerror', (error) => errors.push(error.message))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await app.evaluate(({ BrowserWindow }, box) => BrowserWindow.getAllWindows()[0].setContentSize(...box), size)
  await page.waitForSelector('#home')
  const file = () => JSON.parse(readFileSync(join(userData, 'library.json'), 'utf8'))
  return { app, page, userData, file, close: async () => { running = null; await app.close() } }
}
/** Waits until something holds, and says whether it ever did. */
async function until(check, patience = 8000) {
  const end = Date.now() + patience
  for (;;) {
    try { if (await check()) return true } catch { /* not yet */ }
    if (Date.now() > end) return false
    await nap(100)
  }
}
const words = async (page, selector) => (await page.locator(selector).first().textContent({ timeout: 1500 }).catch(() => '')).replace(/\s+/g, ' ').trim()
const counter = (page) => words(page, '#counter')
const openWork = async (page, id) => {
  for (let step = 0; step < 4 && await page.locator('#reader').count(); step++) { await page.keyboard.press('Escape'); await nap(200) }
  await page.click('#home')
  await page.locator(`[data-focus-key="series-${id}"]`).first().click()
  await page.waitForSelector('#shelf-title')
}
const openChapter = async (page, id, chapter) => {
  await openWork(page, id)
  await page.locator(`.chapter-button[data-chapter="${chapter}"]`).first().click()
  await page.waitForSelector('#reader')
  await until(async () => /\d of \d|%/.test(await counter(page)))
}
/** The colour in the middle of the first page of the spread. */
const colour = (page) => page.evaluate(() => {
  const shown = document.querySelector('#spread .page-host canvas')
  return shown ? [...shown.getContext('2d').getImageData(shown.width >> 1, shown.height >> 1, 1, 1).data].slice(0, 3).join() : ''
})
/** How high the first picture of the strip is, and how high the box it stands in (for a width of 100). */
const pieces = (page) => page.evaluate(() => {
  const picture = document.querySelector('.vpage img'), box = document.querySelector('.vpage')?.getBoundingClientRect()
  return { count: document.querySelectorAll('.strip-chapter .vpage').length, picture: picture?.complete && picture.naturalWidth ? Math.round(picture.naturalHeight / picture.naturalWidth * 100) : 0, box: box ? Math.round(box.height / box.width * 100) : 0 }
})
const parts = []
const part = (name, run) => parts.push([name, run])

/* ---------- pages that were counted once ---------- */
part('pages', async () => {
  // A better copy of the same name has other pages. The library still says six of each.
  const road = work('road', 'Silver Road', 5)
  writeFileSync(join(road.rootPath, 'Chapter 2.cbz'), cbz(9, 'green'))
  writeFileSync(join(road.rootPath, 'Chapter 3.cbz'), cbz(4, 'blue'))
  writeFileSync(join(road.rootPath, 'Chapter 4.cbz'), makeZip(range(1, 6).map((page) => ({ name: nameOf(page), data: picture('gold', page === 1 ? [900, 450] : undefined) }))))
  // The first chapter is counted anew when its cover is drawn, so it is always the second one here.
  const paper = work('paper', 'Paper', 2)
  rmSync(join(paper.rootPath, 'Chapter 2.cbz'))
  writeFileSync(join(paper.rootPath, 'Chapter 2.pdf'), pdf(7))
  paper.chapters[1] = { ...paper.chapters[1], file: 'Chapter 2.pdf', kind: undefined, pageCount: 3 }
  const strip = work('strip', 'Tower', 2, { pages: 3, shape: [400, 1600], workKind: { kind: 'manhwa', from: 'anilist' } })
  writeFileSync(join(strip.rootPath, 'Chapter 2.cbz'), cbz(7, 'green', [400, 1600]))
  const { page, file, close } = await open('pages', [road, paper, strip], { progress: { road: place(3, 6) } })
  // Left on page 6 of a chapter that has only four now.
  await openWork(page, 'road')
  await page.click('#read')
  await page.waitForSelector('#reader')
  ok(await until(async () => await counter(page) === 'Pages 3–4 of 4'), `a place behind the last page opens on the last page: ${await counter(page)}`)
  await nap(400)
  ok(await page.locator('[data-testid=reader-render-error], [data-testid=reader-error]').count() === 0, 'and nothing says that a page does not exist')
  ok(await until(async () => await colour(page) === '30,80,200'), `it shows the new file (${await colour(page)})`)
  await openChapter(page, 'road', 2)
  ok(await until(async () => await counter(page) === 'Pages 1–2 of 9'), `a file with more pages than were counted has all of them: ${await counter(page)}`)
  await page.keyboard.press('End')
  ok(await until(async () => await counter(page) === 'Page 9 of 9'), `and its end is its last page: ${await counter(page)}`)
  ok(await until(() => file().series[0].chapters[1].pageCount === 9 && file().series[0].chapters[1].widePages?.length === 0), 'the new number is kept')
  // Back from the start of chapter 5 to the end of chapter 4, which was not opened yet.
  await openChapter(page, 'road', 5)
  await page.keyboard.press('ArrowRight')
  ok(await until(async () => await words(page, '#reader-title') === 'Chapter 4' && await counter(page) === 'Page 6 of 6'), `as many pages, one of them wide now: the spreads are laid anew (${await words(page, '#reader-title')}, ${await counter(page)})`)
  await openChapter(page, 'paper', 2)
  ok(await until(async () => await counter(page) === 'Pages 1–2 of 7'), `a PDF too: ${await counter(page)}`)
  await openChapter(page, 'strip', 2)
  ok(await until(async () => (await pieces(page)).count === 7), `and a strip has all its pictures: ${(await pieces(page)).count} of 7`)
  // Replaced once more in the same sitting: neither the old number nor the old pictures and shapes are used again.
  await openWork(page, 'strip')
  writeFileSync(join(strip.rootPath, 'Chapter 2.cbz'), cbz(5, 'blue', [400, 900]))
  await nap(300)
  await openChapter(page, 'strip', 2)
  ok(await until(async () => { const { count, picture, box } = await pieces(page); return count === 5 && picture === 225 && box === 225 }), `replaced again while the app is open, it is the third file in its own shape (${JSON.stringify(await pieces(page))})`)
  await close()
})

/* ---------- a chapter that is still arriving ---------- */
part('growing', async () => {
  const road = work('grow', 'Silver Road', 3)
  const strip = work('growstrip', 'Tower', 1, { shape: [400, 1600], workKind: { kind: 'manhwa', from: 'anilist' } })
  const { page, file, close } = await open('growing', [road, strip], { progress: { grow: place(2, 2) } })
  const put = (root, name, from, to, shape) => { mkdirSync(join(root, name), { recursive: true }); for (const n of range(from, to)) writeFileSync(join(root, name, nameOf(n)), picture(n % 2 ? 'green' : 'blue', shape)) }
  await openWork(page, 'grow')
  put(road.rootPath, 'Chapter 4', 1, 4)
  ok(await until(async () => await page.locator('.chapter-button[data-chapter="4"]').count() === 1), 'a chapter of four pages arrives while its work is open')
  await until(() => file().series[0].chapters[3]?.pageCount === 4)
  put(road.rootPath, 'Chapter 4', 5, 12)
  await nap(300)
  await openChapter(page, 'grow', 4)
  ok(await until(async () => await counter(page) === 'Pages 1–2 of 12'), `eight more pages came after they were counted: ${await counter(page)}`)
  // The person reads faster than the downloader writes.
  await page.keyboard.press('End')
  await until(async () => await counter(page) === 'Pages 11–12 of 12')
  await nap(500)
  const early = file().read.grow ?? []
  ok(early.join() === '4', `the last page that is there makes it read (${early.join() || 'nothing'})`)
  await openWork(page, 'grow')
  put(road.rootPath, 'Chapter 5', 1, 4)
  await until(async () => await page.locator('.chapter-button[data-chapter="5"]').count() === 1)
  await openChapter(page, 'grow', 5)
  put(road.rootPath, 'Chapter 5', 5, 9)
  await page.keyboard.press('ArrowLeft')
  ok(await until(async () => await counter(page) === 'Pages 3–4 of 9'), `at its last page more have come: it goes on (${await counter(page)})`)
  await nap(700)
  ok(!(file().read.grow ?? []).includes('5'), 'and it does not count as read')
  await page.keyboard.press('ArrowLeft')
  ok(await until(async () => await counter(page) === 'Pages 5–6 of 9'), `the next turn shows them: ${await counter(page)}`)
  await page.keyboard.press('End')
  ok(await until(() => (file().read.grow ?? []).includes('5')), 'at the real end it is read')
  // The same in a strip.
  await openWork(page, 'growstrip')
  put(strip.rootPath, 'Chapter 2', 1, 2, [400, 1600])
  await until(async () => await page.locator('.chapter-button[data-chapter="2"]').count() === 1)
  await openChapter(page, 'growstrip', 2)
  put(strip.rootPath, 'Chapter 2', 3, 6, [400, 1600])
  await until(async () => await page.locator('.strip-chapter .vpage').count() > 0)
  await page.mouse.move(600, 400)
  for (let i = 0; i < 40 && await page.locator('.strip-chapter .vpage').count() === 2; i++) { await page.mouse.wheel(0, 240); await nap(40) }
  ok(await until(async () => await page.locator('.strip-chapter .vpage').count() === 6), `a strip grows at its end as well (${await page.locator('.strip-chapter .vpage').count()} of 6 pictures)`)
  await nap(700)
  ok(!(file().read.growstrip ?? []).includes('2'), 'and is not read yet')
  await page.keyboard.press('End')
  ok(await until(() => (file().read.growstrip ?? []).includes('2')), 'its real end makes it read')
  await close()
})

/* ---------- chapters that nobody watched ---------- */
part('closed', async () => {
  const road = work('later', 'Silver Road', 3)
  const gate = work('latergate', 'Copper Gate', 4)
  const moon = work('latermoon', 'Paper Moon', 4)
  const state = { progress: { later: place(3, 6, 3), latergate: place(2, 2) }, read: { later: ['1', '2', '3'] } }
  const first = await open('closed', [road, gate, moon], state)
  await nap(700)
  await first.close()
  for (const n of [4, 5]) writeFileSync(join(road.rootPath, `Chapter ${n}.cbz`), cbz(6))
  mkdirSync(join(gate.rootPath, 'Volume 2'))
  writeFileSync(join(gate.rootPath, 'Volume 2', 'Chapter 5.cbz'), cbz(6))
  rmSync(join(moon.rootPath, 'Chapter 4.cbz'))
  const { page, file, close } = await open('closed', [], { again: true })
  const keysOf = (at) => file().series[at].chapters.map(({ key }) => key).join()
  ok(await until(() => keysOf(0) === '1,2,3,4,5', 15000), `two chapters came while the app was closed, and are there after its start (${keysOf(0)})`)
  ok(file().series[0].newChapters?.join() === '4,5', `as new ones (${file().series[0].newChapters?.join()})`)
  ok(await until(() => keysOf(1) === '1,2,3,4,5'), `one in a folder inside the work too (${keysOf(1)})`)
  ok(await until(() => keysOf(2) === '1,2,3'), `and one that was deleted is gone from the list (${keysOf(2)})`)
  ok(await until(async () => await page.locator('.recent-entry', { hasText: 'Silver Road' }).count() === 1 && /New today/.test(await words(page, '.recent-entry .cap'))), `Home puts it first: "${await words(page, '.recent-entry .cap')}"`)
  await shot(page, 'folder-life-closed')
  // Nothing new: nothing is written any more.
  await nap(1500)
  const { mtimeMs } = statSync(join(BASE, 'userdata-closed', 'library.json'))
  await openWork(page, 'latermoon')
  await nap(1500)
  ok(statSync(join(BASE, 'userdata-closed', 'library.json')).mtimeMs === mtimeMs, 'a look that finds nothing new saves nothing')
  await close()
})

/** The watch does not reach into some drives. Here it is held back, so only opening the work can find it. */
part('opened', async () => {
  const road = work('opened', 'Silver Road', 3)
  const { page, file, close } = await open('opened', [road], { env: { MANGA_SHELF_FIRST_ROUND_MS: '1000000' } })
  await close()
  writeFileSync(join(road.rootPath, 'Chapter 4.cbz'), cbz(6))
  void page; void file
  const again = await open('opened', [], { again: true, env: { MANGA_SHELF_FIRST_ROUND_MS: '1000000' } })
  await nap(1200)
  ok(again.file().series[0].chapters.length === 3, 'nobody has looked yet')
  await openWork(again.page, 'opened')
  ok(await until(async () => await again.page.locator('.chapter-button[data-chapter="4"]').count() === 1), 'the page of a work looks into its folder when it is opened')
  await again.close()
})

part('inside', async () => {
  const rootPath = join(WORKS, 'inside')
  for (const [volume, n] of [[1, 1], [1, 2], [2, 3]]) { mkdirSync(join(rootPath, `Volume ${volume}`), { recursive: true }); writeFileSync(join(rootPath, `Volume ${volume}`, `Chapter ${n}.cbz`), cbz(6)) }
  const road = { ...work('inside', 'Silver Road', 0), chapters: [[1, 1], [1, 2], [2, 3]].map(([volume, n]) => ({ key: String(n), number: n, label: `Chapter ${n}`, file: `Volume ${volume}\\Chapter ${n}.cbz`, kind: 'zip', pageCount: 6, widePages: [], variants: [] })) }
  const { page, file, close } = await open('inside', [road], { progress: { inside: place(3, 2) } })
  await nap(1200)
  await openWork(page, 'inside')
  const list = () => file().series[0].chapters.map(({ key, pageCount }) => `${key}(${pageCount ?? '?'})`).join(' ')
  writeFileSync(join(rootPath, 'Volume 2', 'Chapter 4.cbz'), cbz(6))
  ok(await until(async () => await page.locator('.chapter-button[data-chapter="4"]').count() === 1), `a chapter put into "Volume 2" is noticed while the app is open: ${list()}`)
  // A chapter as a folder that is filled while the page is open, and a file that is replaced: the numbers on the page follow.
  mkdirSync(join(rootPath, 'Volume 2', 'Chapter 5'))
  for (const n of range(1, 4)) writeFileSync(join(rootPath, 'Volume 2', 'Chapter 5', nameOf(n)), picture('green'))
  const pagesOf = async (key) => page.getAttribute(`.chapter-button[data-chapter="${key}"]`, 'title')
  ok(await until(async () => await pagesOf('5') === '4 pages', 12000), `a folder with four pages: "${await pagesOf('5')}"`)
  for (const n of range(5, 12)) writeFileSync(join(rootPath, 'Volume 2', 'Chapter 5', nameOf(n)), picture('blue'))
  ok(await until(async () => await pagesOf('5') === '12 pages', 12000), `eight more come: "${await pagesOf('5')}"`)
  writeFileSync(join(rootPath, 'Volume 1', 'Chapter 2.cbz'), cbz(9))
  ok(await until(async () => await pagesOf('2') === '9 pages', 12000), `a file is replaced by one with nine: "${await pagesOf('2')}"`)
  // Reading does not count as a change.
  await openChapter(page, 'inside', 5)
  await page.keyboard.press('End')
  await nap(2500)
  ok(await counter(page) === 'Pages 11–12 of 12', `it opens with all of them: ${await counter(page)}`)
  await close()
})

/* ---------- a novel ---------- */
part('novel', async () => {
  const rootPath = join(WORKS, 'Overland')
  mkdirSync(rootPath, { recursive: true })
  const book = (volume) => writeFileSync(join(rootPath, `Overland v0${volume}.epub`), makeZip(epubFiles({
    title: `Overland ${volume}`, pages: [1, 2, 3].map((n) => ({ file: `c${n}.xhtml`, html: `<h1>Chapter ${n}</h1>${story(n)}` })), contents: [1, 2, 3].map((n) => [`Chapter ${n}`, `c${n}.xhtml`])
  })))
  book(1); book(2)
  writeFileSync(join(rootPath, 'read me.txt'), 'made with love')
  const first = await open('novel', [], { env: { MANGA_SHELF_PICK: rootPath } })
  await first.page.click('#add')
  await first.page.click('[data-testid=choose-folder]')
  await first.page.waitForSelector('[data-testid=scan-summary]')
  await first.page.click('#add-dialog button[type=submit]')
  ok(await until(() => first.file().series[0]?.chapters.length === 6), 'a novel of two books is added')
  const { id } = first.file().series[0]
  await openWork(first.page, id)
  await first.page.click('#read')
  await first.page.waitForSelector('#novel')
  ok(await until(() => !!first.file().progress[id], 30000), `and a chapter of it opened (${first.file().progress[id]?.chapterKey})`)
  const reading = first.file().progress[id]?.chapterKey
  await first.close()
  book(3)
  const { page, file, close } = await open('novel', [], { again: true })
  ok(await until(() => file().series[0].chapters.length === 9, 15000), `a third book that came while the app was closed is there after its start (${file().series[0].chapters.length} chapters)`)
  // A comic is put beside the books: that does not make a comic of the novel.
  writeFileSync(join(rootPath, 'Chapter 1.cbz'), cbz(4))
  await nap(4000)
  const { chapters } = file().series[0]
  ok(chapters.length === 9 && chapters.every(({ kind }) => kind === 'text') && file().progress[id].chapterKey === reading, `a comic beside the books does not take their place (${chapters.length} chapters, ${chapters.map(({ kind }) => kind).join()})`)
  await openWork(page, id)
  ok(await page.locator('[data-testid=novel-work]').count() === 1, 'and its page is still that of a novel')
  await close()
})

/* ---------- a novel whose text comes after the moment its place would be kept ---------- */
part('novel-slow', async () => {
  const rootPath = join(WORKS, 'Late Open')
  mkdirSync(rootPath, { recursive: true })
  writeFileSync(join(rootPath, 'Late Open v01.epub'), makeZip(epubFiles({
    title: 'Late Open 1', pages: [1, 2, 3, 4].map((n) => ({ file: `c${n}.xhtml`, html: `<h1>Chapter ${n}</h1>${story(n)}` })), contents: [1, 2, 3, 4].map((n) => [`Chapter ${n}`, `c${n}.xhtml`])
  })))
  const { page, file, close } = await open('novel-slow', [], {
    env: { MANGA_SHELF_PICK: rootPath, MANGA_SHELF_HOLD_HANDLE: 'novel:chapter', MANGA_SHELF_HOLD_MS: '1200' },
    preload: [resolve(import.meta.dirname, 'hold-answer.cjs')]
  })
  await page.click('#add')
  await page.click('[data-testid=choose-folder]')
  await page.waitForSelector('[data-testid=scan-summary]')
  await page.click('#add-dialog button[type=submit]')
  ok(await until(() => file().series[0]?.chapters.length === 4), 'a novel is added')
  const { id } = file().series[0]
  await openWork(page, id)
  // The page has been open for more than the 8 seconds of the first look, so the first keep is due at once.
  await page.evaluate(() => { const now = performance.now.bind(performance); performance.now = () => now() + 20_000 })
  await page.click('#read')
  await page.waitForSelector('#novel')
  ok(await until(() => !!file().progress[id], 4000), 'a chapter whose text comes late still keeps the place once it opened')
  // Read on, then go on to a chapter that is not here yet, and close the app before it is.
  const { chapters } = file().series[0], before = file().progress[id]
  await page.keyboard.press('PageDown')
  await nap(300)
  for (let step = 0; step < 3; step++) { await page.keyboard.press('n'); await nap(60) }
  await close()
  const last = file().progress[id], at = (place) => chapters.findIndex(({ key }) => key === place.chapterKey)
  ok(at(last) < 3 && (at(last) > at(before) || last.page > before.page), `the last place that was read is kept when the app closes while another chapter is on its way (chapter ${at(before) + 1} paragraph ${before.page}, then chapter ${at(last) + 1} paragraph ${last.page})`)
})

/* ---------- another folder ---------- */
part('moved', async () => {
  const gate = work('gate', 'Copper Gate', 6)
  // The work lies here now, and the library looks for it on a drive that is gone.
  const right = join(WORKS, 'new place', 'Silver Road')
  const lost = { ...work('lost', 'Silver Road', 30, { folder: right }), rootPath: 'Q:\\Manga\\Silver Road' }
  const { app, page, file, close } = await open('moved', [lost, gate], { progress: { lost: place(21, 3) }, read: { lost: range(1, 20).map(String) }, env: { MANGA_SHELF_PICK: gate.rootPath } })
  const own = () => file().series.find(({ id }) => id === 'lost')
  const pick = (path) => app.evaluate((_electron, to) => { process.env.MANGA_SHELF_PICK = to }, path)
  await openWork(page, 'lost')
  await page.click('[data-testid=missing-folder-choose]')
  await page.waitForSelector('[data-testid=move-question]')
  const question = await words(page, '[data-testid=move-question] p')
  ok(question === 'This is the folder of “Copper Gate”, and it holds 6 of the 30 chapters of “Silver Road”. Read “Silver Road” from there?', `the folder of another work is asked about: "${question}"`)
  await shot(page, 'folder-life-moved')
  await nap(600)
  ok(own().rootPath === lost.rootPath && own().chapters.length === 30, 'and nothing has changed yet')
  // Pressed too fast: taken all the same, and taken back.
  await page.click('[data-testid=move-accept]')
  ok(await until(() => own().chapters.length === 6), 'it can be taken all the same')
  await page.click('[data-testid=notice-action]:has-text("Undo")')
  ok(await until(() => own().rootPath === lost.rootPath && own().chapters.length === 30 && !own().away), 'and Undo brings the work back as it was')
  ok(await until(async () => await page.locator('[data-testid=missing-folder-choose]').count() === 1), 'its folder is still looked for')
  // Taken once more, and nobody pressed Undo: the settings of the work lead to the right one.
  await page.click('[data-testid=missing-folder-choose]')
  await page.click('[data-testid=move-accept]')
  await until(() => own().chapters.length === 6)
  await pick(right)
  await openSeriesSettings(page)
  await page.click('[data-testid=change-folder]')
  ok(await until(() => own().rootPath === right && own().chapters.length === 30), `“Change folder…” in the settings of the work takes the right one without a question (${own().chapters.length} chapters)`)
  ok(/Read from the new folder now: 30 chapters\./.test(await words(page, '#settings-dialog')), 'and says so')
  await shot(page, 'folder-life-moved-settings')
  ok(file().progress.lost.chapterKey === '21' && file().read.lost.length === 20 && !own().away, 'and its place and marks are all there')
  await page.keyboard.press('Escape')
  await page.click('#read')
  ok(await until(async () => await counter(page) === 'Pages 3–4 of 6'), `reading goes on where it stopped: ${await counter(page)}`)
  await close()
})

/* ---------- the file of the open chapter is gone ---------- */
part('gone', async () => {
  const road = work('gone', 'Silver Road', 5)
  const { page, file, close } = await open('gone', [road], { progress: { gone: place(3, 4) }, read: { gone: ['1', '2'] } })
  await page.click('#resume')
  await until(async () => await counter(page) === 'Pages 3–4 of 6')
  const path = join(road.rootPath, 'Chapter 3.cbz')
  const kept = readFileSync(path)
  rmSync(path)
  ok(await until(async () => await page.locator('[data-testid=reader-error]').count() === 1), 'the file of the open chapter is deleted: the reader says so')
  const said = await words(page, '[data-testid=reader-error]')
  ok(/can no longer be found/.test(said) && await page.locator('[data-testid=reader-error] button').count() === 2 && await words(page, '#reader-title') === 'Chapter 3', `with its name and a way out: "${said}"`)
  await shot(page, 'folder-life-gone')
  writeFileSync(path, kept)
  ok(await until(async () => await counter(page) === 'Pages 3–4 of 6'), `the file is back, and so is the page: ${await counter(page)}`)
  rmSync(path)
  await until(async () => await page.locator('[data-testid=reader-error]').count() === 1)
  await page.keyboard.press('ArrowLeft')
  ok(await until(async () => await words(page, '#reader-title') === 'Chapter 4' && /of 6/.test(await counter(page))), `the next turn leads to ${await words(page, '#reader-title')}`)
  await until(() => file().progress.gone.chapterKey === '4')
  ok(file().read.gone.join() === '1,2', 'and nothing was marked as read')
  await close()
})
part('gone-strip', async () => {
  const tower = work('gone-strip', 'Paper Tower', 4, { shape: [400, 1600], pages: 4, workKind: { kind: 'manhwa', from: 'anilist' } })
  const { page, file, close } = await open('gone-strip', [tower], { progress: { 'gone-strip': place(2, 1) } })
  await page.click('#resume')
  await page.waitForSelector('.vpage img')
  await page.mouse.move(700, 400)
  for (let step = 0; step < 12; step++) { await page.mouse.wheel(0, 400); await nap(60) }
  let before = ''
  await until(async () => { const now = await counter(page); const same = now === before; before = now; await nap(500); return same })
  await until(() => file().progress['gone-strip'].page > 1)
  const path = join(tower.rootPath, 'Chapter 2.cbz')
  const kept = readFileSync(path)
  rmSync(path)
  ok(await until(async () => await page.locator('[data-testid=reader-error]').count() === 1), `a strip, ${before}: the file of the open chapter is deleted, and it says so`)
  const saved = file().progress['gone-strip']
  writeFileSync(path, kept)
  await until(async () => await page.locator('.vpage img').count() > 0)
  await nap(2500)
  const now = file().progress['gone-strip']
  ok(await counter(page) === before && now.page === saved.page && Math.abs((now.share ?? 0) - (saved.share ?? 0)) < 0.01, `it is back, and the strip stands where reading stopped: ${await counter(page)} (${saved.page}+${saved.share ?? 0}, ${now.page}+${now.share ?? 0})`)
  rmSync(path)
  await until(async () => await page.locator('[data-testid=reader-error]').count() === 1)
  await page.keyboard.press('Space')
  ok(await until(async () => await words(page, '#reader-title') === 'Chapter 3'), `Space goes on to ${await words(page, '#reader-title')}`)
  await close()
})

/* ---------- pages with other endings ---------- */
part('endings', async () => {
  /** A picture without any packing, as Windows Paint used to save it. */
  const bmp = ([red, green, blue], width = 300, height = 450) => {
    const row = Math.ceil(width * 3 / 4) * 4, out = Buffer.alloc(54 + row * height)
    out.write('BM'); out.writeUInt32LE(out.length, 2); out.writeUInt32LE(54, 10); out.writeUInt32LE(40, 14)
    out.writeInt32LE(width, 18); out.writeInt32LE(height, 22); out.writeUInt16LE(1, 26); out.writeUInt16LE(24, 28)
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) out.set([blue, green, red], 54 + y * row + x * 3)
    return out
  }
  const rootPath = join(WORKS, 'endings')
  for (const n of [1, 2]) mkdirSync(join(rootPath, `Chapter ${n}`), { recursive: true })
  writeFileSync(join(rootPath, 'Chapter 1', '1.png'), picture('red'))
  writeFileSync(join(rootPath, 'Chapter 1', '2.jfif'), picture('green'))
  writeFileSync(join(rootPath, 'Chapter 1', '3.bmp'), bmp(HUES.blue))
  writeFileSync(join(rootPath, 'Chapter 1', '4.png'), picture('gold'))
  writeFileSync(join(rootPath, 'Chapter 2', '1.jfif'), picture('green'))
  writeFileSync(join(rootPath, 'Series.zip'), makeZip([{ name: 'Chapter 1.cbz', data: cbz(2) }, { name: 'Chapter 2.cbz', data: cbz(2) }]))
  const { page, close } = await open('endings', [], { env: { MANGA_SHELF_PICK: rootPath } })
  await page.click('#add')
  await page.click('[data-testid=choose-folder]')
  await page.waitForSelector('[data-testid=scan-summary]')
  ok(/^3 chapters found/.test(await words(page, '[data-testid=scan-summary]')), `folders with .jfif pages are chapters (${await words(page, '[data-testid=scan-summary]')})`)
  await page.uncheck('[data-testid=find-online]')
  await page.click('#add-dialog button[type=submit]')
  await page.waitForSelector('.lead')
  await page.locator('[data-focus-key^="series-"]').first().click()
  await page.waitForSelector('#chapters')
  await page.locator('.chapter-button[data-chapter="1"]').click()
  ok(await until(async () => await counter(page) === 'Pages 1–2 of 4'), `every page counts: ${await counter(page)}`)
  const both = () => page.evaluate(() => [...document.querySelectorAll('#spread .page-button:not(.end-card)')].map((box) => { const canvas = box.querySelector('.page-host canvas'); return canvas ? `${box.dataset.page}:${[...canvas.getContext('2d').getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data].slice(0, 3).join()}` : '' }).sort().join(' '))
  ok(await until(async () => await both() === '1:200,60,40 2:40,140,70'), `.jfif is shown (${await both()})`)
  await page.keyboard.press('ArrowLeft')
  ok(await until(async () => await both() === '3:30,80,200 4:220,160,20'), `and .bmp (${await both()})`)
  await page.keyboard.press('Escape')
  await page.waitForSelector('#chapters')
  await page.locator('.chapter-button', { hasText: 'Series' }).click()
  await page.waitForSelector('[data-testid=reader-error]')
  ok(/holds 2 other files with pages.*Unpack it/.test(await words(page, '[data-testid=reader-error]')), `an archive of archives says what to do: "${await words(page, '.reader-error-text')}"`)
  await close()
})

/* ---------- covers ---------- */
part('covers', async () => {
  const COVER = [300, 450]
  const road = work('silver', 'Silver Road', 20, { customCovers: { 1: 'silver_v1_aaaaaaaaaa.png', 2: 'silver_v2_bbbbbbbbbb.png' } })
  const gate = work('copper', 'Copper Gate', 4, { hue: 'gold', customCovers: { 1: 'copper_v1_cccccccccc.png' } })
  const covers = join(BASE, 'userdata-covers', 'covers')
  mkdirSync(covers, { recursive: true })
  writeFileSync(join(covers, 'silver_v1_aaaaaaaaaa.png'), picture('blue', COVER))
  writeFileSync(join(covers, 'silver_v2_bbbbbbbbbb.png'), picture('gold', COVER))
  // The third one is named by the library, and its file is gone.
  const chosen = join(BASE, 'chosen.png')
  writeFileSync(chosen, picture('green', COVER))
  const { page, file, close } = await open('covers', [road, gate], { progress: { silver: place(3, 2), copper: place(1, 1, 5) }, env: { MANGA_SHELF_PICK_IMAGE: chosen, MANGA_SHELF_CLEAR_COVERS_MS: '300' } })
  /** The colour of a picture on the page, or why there is none. */
  const shown = (selector) => page.locator(selector).first().evaluate(async (image) => {
    if (!image.complete || !image.naturalWidth) return image.src ? 'broken' : 'none'
    const bitmap = await createImageBitmap(await (await fetch(image.src)).blob())
    const canvas = new OffscreenCanvas(1, 1), context = canvas.getContext('2d')
    context.drawImage(bitmap, 0, 0, 1, 1)
    return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3).join()
  }, null, { timeout: 2500 }).catch(() => 'no picture')
  const near = (text, [r, g, b]) => { const [x, y, z] = text.split(',').map(Number); return Math.abs(x - r) + Math.abs(y - g) + Math.abs(z - b) < 24 }
  const card = (id) => `.tome:has([data-focus-key="series-${id}"]) .cover-art`, volume = (n) => `[data-focus-key="volume-${n}"] .cover-art`
  ok(await until(async () => near(await shown(card('copper')), HUES.gold)), `a cover whose file is gone: page 1 stands there (${await shown(card('copper'))})`)
  await openWork(page, 'copper')
  ok(await until(async () => near(await shown(volume(1)), HUES.gold)), `on its shelf too (${await shown(volume(1))})`)
  await openWork(page, 'silver')
  ok(await until(async () => near(await shown(volume(1)), HUES.blue)), 'the other work has its own covers')
  await page.click('[data-focus-key="volume-1"]')
  await page.click('#detail-more')
  await page.getByRole('menuitem', { name: /Choose cover image/ }).click()
  ok(await until(async () => near(await shown(volume(1)), HUES.green)), 'another one is chosen for volume 1')
  await until(() => !file().series[0].customCovers['1'].includes('aaaaaaaaaa'))
  await nap(1200)
  ok(existsSync(join(covers, 'silver_v1_aaaaaaaaaa.png')), 'the old one stays: the copy of today names it')
  writeFileSync(join(road.rootPath, 'Chapter 21.cbz'), cbz(6))
  await until(() => file().series[0].chapters.length === 21)
  await page.click('#home')
  await page.click('[data-testid=topbar-settings]')
  await page.click('[data-testid=settings-library]')
  await page.click('[data-testid=show-library-copies]')
  await page.locator('[data-testid=library-copy-choose]').last().click()
  await page.click('[data-testid=library-copy-confirm]')
  ok(await until(() => file().series[0].customCovers['1'].includes('aaaaaaaaaa')), 'back to the older copy')
  await openWork(page, 'silver')
  ok(await until(async () => near(await shown(volume(1)), HUES.blue)), `its cover is there again (${await shown(volume(1))})`)
  ok(await until(() => file().series[0].chapters.length === 21), `and a chapter that came after that copy comes back by itself (${file().series[0].chapters.length} of 21)`)
  await shot(page, 'folder-life-covers')
  await close()
})

/* ---------- what was read is deleted to make room ---------- */
part('deleted', async () => {
  const road = work('del', 'Silver Road', 8)
  const gate = work('delgate', 'Copper Gate', 40, { addedAt: Date.now() - 1000 })
  const moon = work('delmoon', 'Paper Moon', 9, { addedAt: 5 })
  const { page, file, close } = await open('deleted', [road, gate, moon], { progress: { del: place(5, 6), delmoon: place(3, 2, 2), delgate: place(31, 4, 700) }, read: { del: range(1, 5).map(String) } })
  await page.waitForSelector('.hero-book')
  // Its pages, and a moment later the one that lies under them.
  await nap(1500)
  const before = await page.locator('.hero-book').innerHTML()
  rmSync(join(road.rootPath, 'Chapter 5.cbz'))
  await until(() => file().series[0].chapters.length === 7)
  await nap(500)
  ok(await words(page, '#hero-title') === 'Silver Road' && await words(page, '#resume') === 'Read chapter 6 →', `the chapter that was read last is deleted: its work stays in front (${await words(page, '#hero-title')}, ${await words(page, '#resume')})`)
  ok(/^Up next\. You closed it/.test(await words(page, '#hero-when')), `and says when it was closed: "${await words(page, '#hero-when')}"`)
  ok(await page.locator('.hero-book').innerHTML() === before, 'the book still lies open where reading stopped')
  for (const n of range(1, 4)) rmSync(join(road.rootPath, `Chapter ${n}.cbz`))
  ok(await until(async () => file().series[0].chapters.length === 3 && await words(page, '#resume') === 'Read chapter 6 →'), `everything that was read is deleted: ${await words(page, '#resume')}`)
  await shot(page, 'folder-life-deleted')
  await page.click('#resume')
  await page.waitForSelector('#reader')
  ok(await until(async () => await words(page, '#reader-title') === 'Chapter 6'), `the white button leads to ${await words(page, '#reader-title')}`)
  await until(() => file().progress.del.chapterKey === '6')
  ok(file().progress.delgate.chapterKey === '31' && file().progress.delgate.page === 4, 'and no other work loses its place')
  // The app is started again before anything new was read.
  await close()
  const again = await open('deleted', [], { again: true })
  await again.page.waitForSelector('.lead')
  ok(await words(again.page, '#hero-title') === 'Silver Road', 'after the next start it is still in front')
  await again.close()
})

/* ---------- run ---------- */
const wanted = process.argv.slice(2)
for (const [name, run] of parts) {
  if (wanted.length && !wanted.includes(name)) continue
  console.log(`-- ${name}`)
  try { await run() } catch (error) { ok(false, `${name} stopped: ${error.message.split('\n')[0]}`); console.log(error.stack?.split('\n').slice(1, 4).join('\n')) }
  if (running) { await running.close().catch(() => {}); running = null }
}
ok(errors.length === 0, `no errors in the window${errors.length ? `: ${errors[0]}` : ''}`)
void shot
