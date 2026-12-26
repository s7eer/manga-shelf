// Bells of works that are read on a site: found by the name of the work, told when the chapter is there and once, seen after
// the chapter that was open or the minimised window, by the day again when the page is gone, and at the site again when the work
// comes back by its downloaded chapters. The site is played here.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { startFakeCalendar } from './fake-calendar.mjs'
import { makePng, makeZip } from './fixtures.mjs'
import { launchApp, ROOT, shot } from './harness.mjs'
import { HAZELWOOD } from './made-up-sites.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const nap = (ms) => new Promise((done) => setTimeout(done, ms))
const until = async (check, ms = 20_000) => { for (const end = Date.now() + ms; Date.now() < end;) { try { const value = await check(); if (value) return value } catch { /* not there yet */ } await nap(100) } return false }

const BASE = resolve(ROOT, '.tmp/bells-suite'), DATA = join(BASE, 'userdata')
rmSync(BASE, { recursive: true, force: true }); mkdirSync(DATA, { recursive: true })
const now = Date.now(), HOUR = 3_600_000, DAY = 24 * HOUR

/* ---------- Hazelwood with one work ---------- */
const SITE = 'https://hazelwood.example/manga/sword-bee/'
/** How many chapters it has. 0 = its page is gone. The names tell how the story ends. */
let chapters = 3
let looks = 0
const site = (url, method) => {
  if (url.host !== 'hazelwood.example') return undefined
  const [, , slug, chapter] = url.pathname.split('/')
  if (/^\/manga\/(?:page\/1\/)?$/.test(url.pathname)) return `<div class="post-title"><h3><a href="${SITE}">Sword Bee</a></h3></div>`
  if (slug !== 'sword-bee' || !chapters) return null
  if (chapter === 'ajax') return method === 'POST' && url.searchParams.get('t') === '1' ? Array.from({ length: chapters }, (_, index) => `<li class="wp-manga-chapter"><a href="${SITE}${chapters - index}/">${chapters - index} - The Hero Dies</a></li>`).join('') : 'x'
  if (!chapter) { looks++; return '<h1>Sword Bee</h1>' }
  return '<img class="wp-manga-chapter-img" src="https://hazelwood.example/scans/1.png">'
}
const fake = await startFakeCalendar(site)

/* ---------- a library: a book from files that is being read, and the work on the site, which nobody has linked to AniList ---------- */
const rootPath = join(BASE, 'books', 'voyage'); mkdirSync(rootPath, { recursive: true })
writeFileSync(join(rootPath, 'Chapter 1.cbz'), makeZip([1, 2, 3].map((n) => ({ name: `${n}.png`, data: makePng(300, 450, [40 * n, 90, 160]) }))))
const plain = { volumeMap: null, spreadOffset: false, readingDirection: 'rtl' }
const voyage = { id: 'voyage', title: 'Quiet Voyage', rootPath, ...plain, addedAt: now - 90 * DAY, chapters: [{ key: '1', number: 1, label: 'Chapter 1', file: 'Chapter 1.cbz', kind: 'zip', pageCount: 3, widePages: [], variants: [] }] }
const bee = { id: 'bee', title: 'Sword Bee', rootPath: SITE, ...plain, addedAt: now - 9 * DAY, web: { sourceId: 'hazelwood', url: SITE, thumbnail: null, shelved: true, checkedAt: now - 20 * 60_000 }, chapters: [1, 2, 3].map((n) => ({ key: String(n), number: n, label: `Chapter ${n}`, file: `${SITE}${n}/`, variants: [] })) }
const file = (name) => join(DATA, name)
const read = (name) => JSON.parse(readFileSync(file(name), 'utf8'))
const library = (series) => writeFileSync(file('library.json'), JSON.stringify({ version: 1, series, progress: { voyage: { chapterKey: '1', page: 2, variant: null, updatedAt: now - HOUR } }, read: {}, bookmarks: {}, readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 }, followed: [], news: [], generation: 1, seriesCount: series.length }))
writeFileSync(file('settings.json'), JSON.stringify({ autoLookupOnline: true, autoUpdate: false }))
library([voyage])
/** The app was closed for a while: its last look at the site is some time ago, but not the six hours that are usual. */
const later = (hours = 0.4) => { const known = read('library.json'); for (const { web } of known.series) if (web) web.checkedAt = Date.now() - hours * HOUR; writeFileSync(file('library.json'), JSON.stringify(known)) }

const errors = []
let app, page
const start = async (more = {}) => {
  ;({ app, page } = await launchApp({ userData: DATA, sites: [HAZELWOOD], env: { MANGA_SHELF_ANILIST_OFF: '', MANGA_SHELF_ANILIST_API: `${fake.url}/graphql`, MANGA_SHELF_ANILIST_MIN_INTERVAL_MS: '0', MANGA_SHELF_ANILIST_BACKOFF_MS: '10', MANGA_SHELF_CALENDAR_API: fake.url, MANGA_SHELF_CALENDAR_GAP_MS: '0', MANGA_SHELF_FAKE_SITE: fake.url, MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0', MANGA_SHELF_WATCH: 'off', MANGA_SHELF_OPEN_EXTERNAL: 'off', ...more } }))
  page.setDefaultTimeout(12_000)
  page.on('pageerror', (error) => errors.push(error.message))
  // What would stand in Windows' own corner.
  await app.evaluate(({ Notification }) => { globalThis.told = []; Notification.prototype.show = function () { globalThis.told.push(`${this.title}: ${this.body}`) } })
  await app.evaluate(({ BrowserWindow }) => { const window = BrowserWindow.getAllWindows()[0]; window.unmaximize(); window.setContentSize(1366, 728) })
  await page.waitForSelector('.rail')
}
const told = () => app.evaluate(() => globalThis.told)
const notes = () => page.locator('[data-testid=notice]').allTextContents()
const open = async () => { await page.click('[data-testid=topbar-calendar]'); await page.waitForSelector('#calendar-title') }
const settled = () => until(async () => /^Looked/.test(await page.locator('[data-testid=cal-status]').first().textContent()))
/** What the calendar promises about the bell of this work. */
const promise = async (title) => { await page.fill('#calendar-search', title); await until(async () => (await page.locator('#cal-work-title').textContent()) === title); return page.locator('[data-testid=cal-best] [data-testid=remind]').getAttribute('title') }

/* ---------- the bell first, then the work is followed on a site ---------- */
await start(); await open(); await settled()
ok(/^You are told on the day/.test(await promise('Sword Bee')), 'a work of the calendar is told on its day')
await page.locator('[data-testid=cal-best] [data-testid=remind]').click()
ok(await until(() => read('reminders.json').works[0]?.next?.place === 'Weekly Shonen Jump'), 'its next day is noted at once: the app may be closed the next moment')
await app.close()
library([voyage, bee])
await start(); await open(); await settled()
ok(/^You are told when the chapter is on your site/.test(await promise('Sword Bee')), 'put on the shelf from a site, it is told when the chapter is there')
ok(await until(() => read('reminders.json').works[0].site === SITE && !read('reminders.json').works[0].next), 'and the bell waits for the same')
await app.close()

/* ---------- the chapter comes while the app is closed ---------- */
later(); chapters = 4; looks = 0
await start()
ok(await until(async () => (await told()).length === 1) && (await told())[0] === 'Sword Bee: Chapter 4 is here, on Hazelwood', `opened again before its six hours are over it looks at the site at once, and tells the number and not the name: ${await told()}`)
ok(await until(async () => (await notes()).some((note) => note.startsWith('Sword Bee: Chapter 4 is here'))), 'in the app too')
await nap(1500)
ok((await notes()).length === 1, `and there is no second note about "new chapters on your sites" (${(await notes()).join(' | ')})`)
await app.close()

/* ---------- it comes in the middle of a chapter ---------- */
later(); chapters = 5
await start()
await page.click('#resume'); await page.waitForSelector('#reader')
ok(await until(async () => (await told()).length === 1), `in the middle of a chapter Windows tells it: ${await told()}`)
await nap(1000)
ok((await notes()).length === 0, 'and the app does not disturb')
await page.keyboard.press('Escape'); await page.waitForSelector('#hero-title')
ok(await until(async () => (await notes()).some((note) => note.startsWith('Sword Bee: Chapter 5 is here')), 5000), 'when the chapter is closed the note is there')
await shot(page, 'bells-after-reading')
await app.close()

/* ---------- it comes while the window is minimised ---------- */
later(); chapters = 6
await start()
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].minimize())
ok(await until(async () => (await told()).length === 1), 'while the window is minimised Windows tells it')
// Longer than a note stands.
await nap(14_000)
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].restore())
ok(await until(async () => (await notes()).some((note) => note.startsWith('Sword Bee: Chapter 6 is here')), 5000), 'and the note waits until somebody can see it')
await app.close()

/* ---------- the page of the work is gone from its site ---------- */
later(); chapters = 0
await start()
await until(() => page.evaluate(() => localStorage.getItem('manga-shelf.gone-pages')?.includes('sword-bee')))
await open(); await settled()
ok(/^You are told on the day/.test(await promise('Sword Bee')), 'a work whose site has no such page any more is told on its day again')
ok(await until(() => read('reminders.json').works[0].next?.place === 'Weekly Shonen Jump', 70_000), 'and its bell waits for that')
await app.close()
// Such a page is asked for as seldom as those of other works.
later(7); chapters = 7
await start()
ok(await until(async () => (await told()).some((one) => one.includes('Chapter 7 is here'))), `once the page is back the chapter counts: ${await told()}`)
await app.close()

/* ---------- the library no longer knows the work, and its downloaded chapters bring it back ---------- */
const downloads = join(BASE, 'downloads')
for (const n of [1, 2, 3]) {
  const folder = join(downloads, 'Sword Bee', `Chapter ${n}`); mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, '001.png'), makePng(300, 450, [60 * n, 90, 160]))
  writeFileSync(join(folder, '.manga-shelf.json'), JSON.stringify({ version: 1, sourceId: 'hazelwood', workUrl: SITE, workTitle: 'Sword Bee', chapterUrl: `${SITE}${n}/`, chapterTitle: `${n}`, number: n, pages: ['https://hazelwood.example/scans/1.png'] }))
}
library([voyage]); chapters = 9
const watched = { MANGA_SHELF_WATCH: '', MANGA_SHELF_PICK_WEB_DOWNLOAD: downloads, MANGA_SHELF_DOWNLOAD_POLL: '300', MANGA_SHELF_DOWNLOAD_STABLE_MS: '300' }
const back = () => read('library.json').series.find(({ web }) => web?.url === SITE)?.chapters.length
await start(watched)
await page.evaluate(() => window.mangaShelf.pickWebDownloadFolder())
ok(await until(() => back() === 3), 'a work that comes back by its downloaded chapters is the work of its site')
await app.close()
await start(watched)
ok(await until(() => back() === 9) && await nap(2500).then(told).then((all) => all.length === 0), `its site fills in the rest, and the bell calls none of that new: ${await told()}`)
await app.close()
later(); chapters = 10
await start(watched)
ok(await until(async () => (await told()).length > 0) && (await told()).join() === 'Sword Bee: Chapter 10 is here, on Hazelwood', `the next chapter is told, once: ${await told()}`)
ok(errors.length === 0, `no errors in the window ${errors.join(' | ')}`)
await app.close()
await fake.close()
