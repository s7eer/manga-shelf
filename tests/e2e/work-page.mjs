// The page of a work in the library: its name as large as the window allows, whole covers on a shelf with the red line at the reader's
// place, the ruler under it, and the chapters of one volume as plates. By mouse and by keys, from 720 to 2560, for works of every kind.
import { createServer } from 'node:http'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { drawPng, makePng, makeZip } from './fixtures.mjs'
import { launchApp, openSeriesSettings, openSitePage, ROOT, shot } from './harness.mjs'
import { HAZELWOOD } from './made-up-sites.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const until = async (check, ms = 12_000) => { for (const end = Date.now() + ms; Date.now() < end;) { try { if (await check()) return true } catch { /* not there yet */ } await new Promise((done) => setTimeout(done, 80)) } return false }
const BASE = resolve(ROOT, '.tmp/work-page'), DATA = join(BASE, 'userdata'), BOOKS = join(BASE, 'books')
rmSync(BASE, { recursive: true, force: true }); mkdirSync(join(DATA, 'covers'), { recursive: true })
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i)
const now = Date.now(), HOUR = 3600_000

/* ---------- the works ---------- */
/** A cover in its own colour, with a frame that shows whether all of it is seen. */
const cover = (n, wide = 280, high = 400) => drawPng(wide, high, (x, y) => (x < 6 || y < 6 || x >= wide - 6 || y >= high - 6 ? [250, 250, 250] : [(n * 47) % 200 + 30, (n * 89) % 180 + 30, (n * 131) % 200 + 40]))
const pages = makeZip(range(1, 6).map((n) => ({ name: `${n}.png`, data: makePng(280, 400, [40 * n, 90, 120]) })))
const zip = (n, more = {}) => ({ key: String(n), number: n, label: `Chapter ${n}`, file: `Chapter ${n}.cbz`, kind: 'zip', variants: [], pageCount: 6, ...more })
const work = (id, title, chapters, more = {}) => ({ id, title, rootPath: join(BOOKS, id), volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: now - 90 * 24 * HOUR, chapters, ...more })
const info = (id, title, more = {}) => ({ id, title, romaji: title, english: title, native: null, synonyms: [], description: `${'A lamp is lit every night in a harbour nobody sails to. '.repeat(9)}The last word.`, genres: ['Drama', 'Mystery'], tags: [], staff: [{ name: 'Aoi Mori', role: 'Story & Art' }], startYear: 1998, status: 'RELEASING', chapters: null, volumes: null, averageScore: 80, siteUrl: `https://anilist.co/manga/${id}`, coverUrl: null, updatedAt: now, confidence: 100, ...more })
const site = (id, name, chapters, more = {}) => work(id, name, chapters, { rootPath: `https://hazelwood.example/manga/${id}`, web: { sourceId: 'hazelwood', url: `https://hazelwood.example/manga/${id}`, thumbnail: `https://hazelwood.example/covers/${id}.png`, shelved: true, checkedAt: now }, ...more })
const online = (id) => (n, more = {}) => ({ key: String(n), number: n, label: `Chapter ${n}`, file: `https://hazelwood.example/manga/${id}/${n}`, variants: [], ...more })
const LONG = 'The Lighthouse Keeper Who Was Asked to Look After Every Ship in the World and Only Wanted to Go to Sleep'

const own = Object.fromEntries(range(1, 12).map((n) => { writeFileSync(join(DATA, 'covers', `harbour-${n}.png`), cover(n, n === 9 ? 256 : 280)); return [n, `harbour-${n}.png`] }))
const series = [
  work('harbour', 'Harbour', [...range(1, 118).map((n) => zip(n)), zip(118.5, { label: 'Extra: The Night Boat', file: 'Extra.cbz' }), zip(119, { label: 'Chapter 119: The Lamp' }), zip(120)], { anilist: info(1, 'Harbour'), customCovers: own, workKind: { kind: 'manga', from: 'anilist' } }),
  site('tower', 'Copper Tower', range(1, 47).filter((n) => n !== 16).map((n) => online('tower')(n)), { workKind: { kind: 'manhwa', from: 'site' }, newChapters: ['46', '47'] }),
  work('single', 'Paper Moon', [zip(1, { label: 'Volume 1', file: 'Paper Moon v01.cbz' })]),
  work('long', LONG, range(1, 24).map((n) => zip(n, n < 3 ? { variants: [{ name: 'color', file: `Chapter ${n}.cbz`, kind: 'zip', pageCount: 6 }] } : {}))),
  work('arabic', 'منارة الخليج', range(1, 30).map((n) => zip(n))),
  work('away', 'On the Drive', range(1, 24).map((n) => zip(n)), { rootPath: 'Q:/Manga/On the Drive' }),
  work('many', 'Long Road', range(1, 500).map((n) => zip(n, { file: 'Chapter 1.cbz' })), { workKind: { kind: 'manhua', from: 'you' } }),
  site('novel', 'رسائل الشتاء', range(1, 89).map((n) => ({ ...online('novel')(n), label: `الفصل ${n}: ليلة ${n}`, kind: 'text', pageCount: 50 })), { workKind: { kind: 'novel', from: 'site' }, newChapters: ['89'] })
]
for (const { rootPath, web, chapters } of series) {
  if (web || rootPath.startsWith('Q:')) continue
  mkdirSync(rootPath, { recursive: true })
  for (const { file } of chapters) writeFileSync(join(rootPath, file), pages)
}
const place = (chapterKey, page, hours) => ({ chapterKey: String(chapterKey), page, variant: null, updatedAt: now - hours * HOUR })
writeFileSync(join(DATA, 'library.json'), JSON.stringify({
  version: 1, series, bookmarks: { harbour: [{ id: 'b1', chapterKey: '63', page: 4, variant: null, createdAt: 1 }] },
  progress: { harbour: place(62, 6, 1), tower: place(24, 3, 2), many: place(234, 6, 3), novel: place(86, 50, 4) },
  read: { harbour: range(1, 62).map(String), tower: range(1, 23).map(String), many: range(1, 234).map(String), novel: range(1, 86).map(String) },
  readerPrefs: { mode: 'single', fit: 'height', zoom: 1 }, followed: [], news: [], generation: 1, seriesCount: series.length
}))
writeFileSync(join(DATA, 'settings.json'), JSON.stringify({ autoLookupOnline: false, autoUpdate: false }))

/** Plays the site. `slow`: how long its pictures take, and `silent`: how long its pages take to say that they are not there. */
let slow = 0, silent = 0
const server = createServer((request, response) => {
  if (!/covers/.test(request.url)) return void setTimeout(() => { response.statusCode = 503; response.end() }, silent)
  setTimeout(() => { response.setHeader('Content-Type', 'image/png'); response.end(cover(3, 300, 420)) }, slow)
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const errors = []
const { app, page } = await launchApp({ userData: DATA, sites: [HAZELWOOD], env: { MANGA_SHELF_FAKE_SITE: `http://127.0.0.1:${server.address().port}`, MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0', MANGA_SHELF_WATCH: 'off', MANGA_SHELF_OPEN_EXTERNAL: 'off' } })
page.setDefaultTimeout(12_000)
page.on('pageerror', (error) => errors.push(error.message))
await page.waitForSelector('#collection .series-card')
await page.emulateMedia({ reducedMotion: 'no-preference' })

const size = async (width, height) => {
  await app.evaluate(({ BrowserWindow }, box) => { const window = BrowserWindow.getAllWindows()[0]; window.unmaximize(); window.setContentSize(...box) }, [width, height])
  await until(() => page.evaluate((wanted) => Math.abs(window.innerWidth - wanted) < 40, width)); await page.waitForTimeout(350)
}
const open = async (id) => {
  if (!(await page.locator('#collection').count())) await page.click('#home')
  await page.locator(`[data-focus-key="series-${id}"]`).click()
  await page.waitForSelector('#shelf-title'); await page.waitForTimeout(500)
}
const text = async (selector) => ((await page.locator(selector).first().textContent()) ?? '').replace(/\s+/g, ' ').trim()
const boxes = (selector) => page.evaluate((wanted) => [...document.querySelectorAll(wanted)].map((element) => { const { left, top, right, bottom, width, height } = element.getBoundingClientRect(); return { left, top, right, bottom, width, height } }), selector)
const box = async (selector) => (await boxes(selector))[0]
const near = (a, b, most = 2) => Math.abs(a - b) <= most
const chosen = () => text('#detail-title')

/* ---------- the page as a whole ---------- */
await size(1600, 1000); await open('harbour')
const title = await box('#shelf-title'), side = await box('.work-side')
ok(title.height > 170 && side.left > title.right && side.bottom <= title.bottom + 40, `a short name stands large, with the rest beside it (${Math.round(title.height)} px high)`)
ok(await text('#read') === 'Read chapter 63 →' && /Aoi Mori, since 1998/.test(await text('.work-facts')) && / · 121 chapters/.test(await text('#shelf-count')), `what comes next, by whom it is, how large it is: ${await text('.work-facts')}`)
const slim = await box('[data-focus-key="volume-9"] .volume-cover'), eight = await box('[data-focus-key="volume-8"] .volume-cover')
ok(near(slim.width / slim.height, 0.64, 0.01) && near(eight.width / eight.height, 0.7, 0.01), 'covers of any shape stand whole, also the first time the page is opened')
const books = await boxes('.volume .volume-cover'), line = await box('.shelf .red-line i'), seven = await box('[data-focus-key="volume-7"] .volume-cover')
ok(near(seven.height, 350, 20) && books.filter(({ height }) => near(height, seven.height)).length === 1, 'the volume its reader is in is the large one')
const six = await box('[data-focus-key="volume-6"] .volume-cover')
ok(line.left > six.right && line.right <= seven.left + 1 && near(line.bottom, seven.bottom, 6), 'the red line stands before it')
ok(books.some(({ left }) => near(left, title.left, 3)) && books.every(({ bottom }) => near(bottom, books[0].bottom, 1)), 'the shelf begins with a whole book, and all stand on one floor')
ok(await until(() => page.evaluate(() => [...document.querySelectorAll('.volume.has-art .cover-art')].filter((image) => { const { left, right } = image.getBoundingClientRect(); return right > 0 && left < innerWidth }).every((image) => image.naturalWidth > 0))), 'covers in sight are there')
ok(await page.locator('.ruler-place').count() === 1 && /You are at 62/.test(await text('.ruler .sr-only')), 'the ruler under it has the same place')
const plates = await page.locator('.is-plates .chapter-row').evaluateAll((rows) => rows.map((row) => `${row.querySelector('.chapter-no')?.textContent} ${row.querySelector('.chapter-pages').textContent.trim()}`))
ok(plates.join() === '61 ✓ Read,62 ✓ Read,63 Next,64 Not read,65 Not read,66 Not read,67 Not read,68 Not read,69 Not read,70 Not read', `the chapters of the volume are plates: ${plates.slice(0, 4).join(', ')}`)
ok(await page.locator('.is-plates .is-active').count() === 1 && /Chapter 63.*Page 4/.test(await text('#bookmarks')), 'the next one is marked, and the bookmarks of the volume follow')
await shot(page, 'work-page')

/* ---------- another volume ---------- */
const head = await box('.work-head')
await page.click('[data-focus-key="volume-9"]'); await page.waitForTimeout(700)
const nine = await box('[data-focus-key="volume-9"] .volume-cover')
ok(await chosen() === 'Volume 9' && nine.height > 300 && await text('.chapter-no') === '81', 'a press on a cover brings its chapters')
ok(near((await box('.work-head')).height, head.height, 0.5) && await text('#read') === 'Read chapter 63 →', 'nothing else moves, and the white button still leads to where reading goes on')
await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight')
const ring = await page.evaluate(() => { const { activeElement: at } = document; return [at.dataset.focusKey, getComputedStyle(at.querySelector('.volume-cover')).outlineStyle] })
ok(ring[0] === 'volume-11' && ring[1] === 'solid' && await chosen() === 'Volume 9', 'the arrow keys go from cover to cover, and one sees where')
await page.keyboard.press('Enter'); await page.waitForTimeout(600)
ok(await chosen() === 'Volume 11' && await page.evaluate(() => document.activeElement.dataset.focusKey) === 'volume-11', 'Enter chooses it')
await page.keyboard.press('Home')
ok(await page.evaluate(() => { const at = document.activeElement.getBoundingClientRect(); return document.activeElement.dataset.focusKey === 'volume-1' }) && await until(async () => (await box('[data-focus-key="volume-1"]')).left > 100), 'Home goes to the first one, which comes into sight')
const bar = await box('.ruler-bar')
await page.mouse.move(bar.left + bar.width * 0.3, bar.top + 10)
const said = await text('.ruler-says')
await page.mouse.click(bar.left + bar.width * 0.3, bar.top + 10); await page.waitForTimeout(600)
ok(/^Volume 4, chapter 3\d$/.test(said) && await chosen() === 'Volume 4', `the ruler says what one points at, "${said}", and a press goes there`)
await page.focus('.ruler-bar'); await page.keyboard.press('End'); await page.keyboard.press('Enter'); await page.waitForTimeout(600)
ok(await chosen() === 'Volume 12', 'it works with the keys too')
ok(/120$/.test(await text('.ruler-marks')), 'its end has the number of the last chapter')
const last = await boxes('.volume .volume-cover')
ok(last.at(-1).right <= 1600 && [...last, await box('.shelf .red-line i')].some(({ left }) => near(left, title.left, 3)), 'at the end of the shelf a whole book or the red line stands at its edge as well')
await page.hover('[data-focus-key="volume-12"]')
await page.click('.shelf-arrow.is-before'); await page.waitForTimeout(700)
ok(await until(async () => (await page.evaluate(() => document.querySelector('.shelf-scroll').scrollLeft)) < 900), 'a plate at the edge turns the shelf back')

/* ---------- names that tell too much ---------- */
const covered = await page.evaluate(() => [...document.querySelectorAll('.is-covered')].map((row) => [getComputedStyle(row.querySelector('.chapter-name')).color, row.querySelector('.chapter-button').getAttribute('aria-label')]))
ok(covered.length === 2 && covered.every(([colour, label]) => /, 0\)$/.test(colour) && /its name is covered/.test(label)), `names of chapters further on are covered: ${covered.map((one) => one.join(' ')).join(' | ')}`)
await page.hover('.is-covered .chapter-button'); await page.waitForTimeout(350)
ok(!/, 0\)$/.test(await page.locator('.is-covered .chapter-name').first().evaluate((name) => getComputedStyle(name).color)), 'until one points at them')

/* ---------- menus ---------- */
await page.click('[data-chapter="112"]', { button: 'right' })
ok((await page.locator('.pop-menu button').allTextContents()).join() === 'Mark as read,Mark as read up to here,Upscale', 'the right button on a plate opens its menu')
await page.keyboard.press('Escape')
await page.hover('[data-chapter="113"]'); await page.click('[data-testid="chapter-more-113"]')
ok(await page.locator('.pop-menu').count() === 1, 'and so does the small button at its corner')
await page.keyboard.press('Escape')
await page.click('#detail-more')
const volumeMenu = await page.locator('.pop-menu button').allTextContents()
ok(volumeMenu[0] === 'Read volume 12' && volumeMenu.includes('Choose cover image…') && volumeMenu.includes('Use page 1') && volumeMenu.includes('Mark volume 12 as read'), `what can be done with a volume: ${volumeMenu.join(', ')}`)
await page.click('[data-testid=mark-volume]')
ok(await until(async () => await page.locator('.is-plates .is-read').count() === 11) && await page.locator('[data-focus-key="volume-12"].finished').count() === 1, 'a volume that was marked says so on the shelf')
await page.locator('.notice button', { hasText: 'Undo' }).first().click()
await openSeriesSettings(page)
ok(await page.locator('#settings-dialog[open]').count() === 1, 'the settings are behind the dots')
await page.keyboard.press('Escape')

/* ---------- the story ---------- */
const short = await box('[data-testid=anilist-synopsis]'), name = await box('#shelf-title')
await page.click('[data-testid=anilist-more]')
ok(near((await box('#shelf-title')).top, name.top, 3), 'the name stays where it is when the story opens')
ok((await box('[data-testid=anilist-synopsis]')).height > short.height * 1.5 && /Drama/.test(await text('[data-testid=anilist-genres]')) && await page.locator('[data-testid=anilist-link]').count() === 1, '"More" opens the whole story, with its genres and the way to AniList')
await page.click('[data-testid=anilist-more]')

/* ---------- into the reader and back ---------- */
await page.click('[data-focus-key="volume-8"]'); await page.waitForTimeout(500)
await page.evaluate(() => scrollTo(0, 400)); const left = await page.evaluate(() => scrollY)
await page.click('[data-chapter="74"]')
await page.waitForSelector('#reader'); await page.waitForTimeout(400)
await page.keyboard.press('Escape'); await page.waitForSelector('#shelf-title'); await page.waitForTimeout(600)
ok(await chosen() === 'Volume 8' && near(await page.evaluate(() => scrollY), left, 3) && await page.evaluate(() => document.activeElement.dataset.chapter) === '74', 'coming back from a chapter one is where one was')

/* ---------- a cover of one's own ---------- */
writeFileSync(join(BASE, 'square.png'), cover(5, 340, 400))
await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }) }, join(BASE, 'square.png'))
const was = await box('[data-focus-key="volume-8"] .volume-cover')
await page.click('#detail-more'); await page.locator('.pop-menu button', { hasText: 'Choose cover image' }).click()
ok(await until(async () => (await box('[data-focus-key="volume-8"] .volume-cover')).width > was.width * 1.1), 'a cover that is set by hand stands in its own shape at once')

/* ---------- a webtoon from a site ---------- */
slow = 1500
await open('tower')
const before = await boxes('.volume .volume-cover')
ok(await text('.volume.is-chosen .volume-label') === '21–30' && await chosen() === 'Chapters 21–30' && /Resume chapter 24/.test(await text('#read')), 'a webtoon has parts and no volumes')
ok(/Page 3/.test(await text('.is-plates .is-active .chapter-pages')) && await page.locator('[data-testid=download-menu]').count() === 1, 'the plate says the page reading stopped at, and what the site has can be downloaded')
ok(await until(() => page.evaluate(() => document.querySelector('.volume.is-chosen .cover-art')?.naturalWidth > 0 && document.querySelectorAll('.volume-part .cut-number.is-open').length >= 3)), 'the cover of the site stands on the chosen part, and one looks through the numbers of the others into it')
ok((await boxes('.volume .volume-cover')).every((one, i) => near(one.left, before[i].left, 0.5) && near(one.width, before[i].width, 0.5)), 'nothing moved when it came')
ok(/16 is missing/.test(await text('.ruler .sr-only')) && await page.locator('.volume.has-new').count() === 1, 'the ruler knows the chapter that is missing, and the shelf the part with new ones')
await shot(page, 'work-page-webtoon')
slow = 0
await openSitePage(page)
await page.waitForSelector('#source-manga'); await page.keyboard.press('Escape')
ok(await until(async () => await page.evaluate(() => document.activeElement?.id) === 'work-more'), 'its page on the site is behind the dots, and Back leads here again')

/* ---------- one volume, no shelf ---------- */
await open('single')
ok(await page.locator('.shelf, .ruler, .is-plates, #detail-title').count() === 0 && (await box('.work-whole')).height > 500 && /Read volume 1/.test(await text('#read')), 'a work of one file is its name and its cover, and says nothing twice')
ok(await until(() => page.evaluate(() => document.querySelector('.work-whole .cover-art')?.naturalWidth > 0)), 'which is its first page')
ok(/1 volume · 6 pages$/.test(await text('.work-facts')), `it says how long it is: ${await text('.work-facts')}`)
await page.click('#work-more')
const alone = await page.locator('.pop-menu button').allTextContents()
ok(['Choose cover image…', 'Mark as read', 'Upscale (slow)', 'Find on sites', 'Series settings'].every((entry) => alone.includes(entry)), `what can be done with its volume is behind the dots: ${alone.join(', ')}`)
await page.click('[data-testid=mark-volume]')
ok(await until(async () => /again/.test(await text('#read'))), `and once it is read the button says so: ${await text('#read')}`)
await page.click('#work-more'); await page.click('[data-testid=mark-volume]')
ok(await until(async () => await text('#read') === 'Read volume 1 →'), 'until that is taken back')

/* ---------- a folder that is not there ---------- */
await open('away')
ok(await page.locator('[data-testid=missing-folder]').count() === 1 && (await page.locator('.volume-part').allTextContents()).join() === '11 to 10,211 to 20,321 to 24' && (await box('.shelf')).top > (await box('[data-testid=missing-folder]')).bottom, 'a folder that is missing is said over the shelf, whose books stand there without a picture')

/* ---------- a novel ---------- */
silent = 1200
await open('novel')
const placesOf = () => boxes('#shelf-title, .work-does, .ruler, .work-list')
const early = await placesOf(), waited = await page.locator('.work-story-waits').count()
ok(waited === 1 && await until(async () => await page.locator('.work-story-waits').count() === 0) && (await placesOf()).every((one, i) => near(one.top, early[i].top, 0.5)), 'a site that has nothing to say of a work moves nothing when that is known')
silent = 0
const row = await box('.is-rows .chapter-row'), whole = await box('.ruler-bar')
ok(row.width < whole.width * 0.62 && row.width > whole.width * 0.5, `a chapter and its name on the other side stand not too far from each other (${Math.round(row.width)} of ${Math.round(whole.width)})`)
ok(!/new/.test(await text('.work-facts')) && await text('#chapters-title') === '1 new for you', 'what is new is said once')
ok(await page.locator('.is-rows .chapter-row').count() === 6 && await text('.red-across') === 'You are at 86' && await text('[data-testid=earlier-chapters]') === 'Show 83 earlier chapters', 'the chapters of a novel begin near the place of its reader, with the red line across them')
ok(await page.locator('.is-rows .is-covered').count() === 2 && await text('.is-rows .is-active .chapter-name') === 'الفصل 87: ليلة 87', 'names further on are covered, the next one is not')
// The mouse still rests where the work was opened, and what it points at is not covered.
const lettersOf = () => page.locator('.is-rows .is-covered .chapter-name').evaluateAll((names) => names.map((name) => `${name.closest('.is-covered').matches(':hover') ? 'pointed at ' : ''}${getComputedStyle(name).forcedColorAdjust} ${getComputedStyle(name).color}`))
await page.mouse.move(3, 400); await page.waitForTimeout(350)
const dark = await lettersOf()
ok(dark.length === 2 && dark.every((said) => /, 0\)$/.test(said)), `and no edge of a letter shows beside its cover: ${dark.join(' | ')}`)
await page.emulateMedia({ forcedColors: 'active' }); await page.waitForTimeout(350)
const strong = await lettersOf()
ok(strong.length === 2 && strong.every((said) => /^none .*, 0\)$/.test(said)), `also with a contrast theme: ${strong.join(' | ')}`)
await page.emulateMedia({ forcedColors: 'none' })
const novelBar = await box('.ruler-bar')
await page.mouse.click(novelBar.left + novelBar.width * 0.2, novelBar.top + 10); await page.waitForTimeout(900)
const asked = await page.evaluate(() => { const { activeElement: at } = document, { top, bottom } = at.getBoundingClientRect(); return { chapter: Number(at.dataset.chapter), inSight: top > 0 && bottom < innerHeight } })
ok(asked.inSight && near(asked.chapter, 18, 2) && await page.locator('.is-rows .is-asked').count() === 1, `a press on its ruler shows that chapter in the list (${asked.chapter})`)
await shot(page, 'work-page-novel')

/* ---------- every size, every name ---------- */
const wrong = []
for (const [wide, high] of [[720, 560], [1100, 700], [1366, 768], [1600, 1000], [2560, 1400]]) {
  await size(wide, high)
  for (const id of ['harbour', 'tower', 'single', 'long', 'arabic', 'novel']) {
    await open(id)
    const found = await page.evaluate(() => {
      const say = [], edge = document.documentElement.clientWidth, inside = (selector, room = 0) => { for (const element of document.querySelectorAll(selector)) { const range = document.createRange(); range.selectNodeContents(element); const { left, right, width } = range.getBoundingClientRect(); if (width && (right > edge - room + 1 || left < 76)) say.push(`${selector} ${Math.round(left)} to ${Math.round(right)} of ${edge}`) } }
      if (document.documentElement.scrollWidth > edge) say.push(`the page is ${document.documentElement.scrollWidth} wide`)
      inside('#shelf-title span', 15); inside('.work-does button', 10); inside('.volume-head > *', 10); inside('.is-plates .chapter-button', 10); inside('.work-facts')
      const name = document.querySelector('#shelf-title').getBoundingClientRect(), side = document.querySelector('.work-side').getBoundingClientRect()
      if (side.left < name.right && side.top < name.bottom - 30 && side.right > name.left) say.push('the name lies on what belongs to it')
      const rows = new Set([...document.querySelectorAll('.work-does button')].map((button) => { const { top, height } = button.getBoundingClientRect(); return Math.round((top + height / 2) / 8) }))
      if (rows.size > 1) say.push(`the buttons stand in ${rows.size} rows`)
      const plates = [...document.querySelectorAll('.is-plates .chapter-row')], all = plates.map((row) => row.getBoundingClientRect())
      if (plates.length === 10 && edge > 1500 && !document.querySelector('.has-editions') && (all[9].top !== all[0].top || all[9].right < edge * 0.9)) say.push('ten chapters do not fill one row')
      for (const [i, row] of plates.entries()) for (const part of row.querySelectorAll('.chapter-no, .chapter-variant')) { const { left, right } = part.getBoundingClientRect(); if (left < all[i].left || right > all[i].right) say.push(`${part.textContent} leaves its plate`) }
      return say
    })
    for (const what of found) wrong.push(`${wide}x${high} ${id}: ${what}`)
  }
  await shot(page, `work-page-${wide}`)
}
ok(!wrong.length, `from 720 to 2560 every name and every button stays in its place${wrong.slice(0, 6).map((what) => `; ${what}`).join('')}`)
await size(1600, 1000); await open('arabic')
const letters = await page.evaluate(() => { const title = document.querySelector('#shelf-title'); return [title.dir, getComputedStyle(title).letterSpacing, title.textContent] })
ok(letters[0] === 'rtl' && letters[1] === 'normal' && letters[2] === 'منارة الخليج', 'an Arabic name keeps its side and its joined letters')

/* ---------- five hundred chapters, a slower PC, less movement ---------- */
await page.click('#home'); await page.waitForSelector('#collection')
const from = Date.now(); await page.locator('[data-focus-key="series-many"]').click(); await page.waitForSelector('.volume.is-chosen')
ok(await page.locator('.volume').count() === 50 && Date.now() - from < 2500, `five hundred chapters stand there in ${Date.now() - from} ms`)
await page.waitForTimeout(600)
ok(await page.evaluate(() => [...document.querySelectorAll('.volume .cover-art')].length) <= 14, 'pictures are only asked for where one looks')
await page.evaluate(() => document.documentElement.toggleAttribute('data-light', true)); await page.hover('[data-focus-key="volume-26"]'); await page.waitForTimeout(200)
ok(await page.locator('[data-focus-key="volume-26"] .volume-cover').evaluate((node) => getComputedStyle(node).transform === 'none' && getComputedStyle(node).outlineStyle === 'solid'), 'on a slower PC a cover gets a line instead of rising')
await page.evaluate(() => document.documentElement.toggleAttribute('data-light', false)); await page.emulateMedia({ reducedMotion: 'reduce' }); await page.waitForTimeout(100)
await page.click('[data-focus-key="volume-26"]')
ok(near((await box('[data-focus-key="volume-26"] .volume-cover')).height, 350, 20), 'with less movement another volume is large at once')

ok(errors.length === 0, `no error in the window${errors.map((error) => `; ${error}`).join('')}`)
await app.close(); server.close()
