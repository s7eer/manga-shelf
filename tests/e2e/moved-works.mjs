// Files of the library that were moved, renamed or left behind, and are added again: the work is read from where they are
// now, with its place and its marks, and never stands on the shelf twice. Works are made here, under .tmp/moved-works.
// `node tests/e2e/moved-works.mjs shelf import` runs only those parts.
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { launchApp, ROOT, shot } from './harness.mjs'
import { drawPng, makeZip } from './fixtures.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const nap = (ms) => new Promise((done) => setTimeout(done, ms))
const range = (from, to) => Array.from({ length: Math.max(0, to - from + 1) }, (_, index) => from + index)
const BASE = resolve(ROOT, '.tmp/moved-works')
rmSync(BASE, { recursive: true, force: true })
mkdirSync(BASE, { recursive: true })

/* ---------- files ---------- */
const page1 = drawPng(300, 450, (x, y) => ((x >> 5) + (y >> 5)) % 2 ? [200, 60, 40] : [245, 245, 245])
const cbz = makeZip([1, 2, 3].map((n) => ({ name: `00${n}.png`, data: page1 })))
/** Chapters `from` to `to` in a folder; its path. */
function lay(folder, from, to, name = (n) => `Chapter ${n}.cbz`) {
  for (const n of range(from, to)) { const path = join(folder, name(n)); mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, cbz) }
  return folder
}
const chapters = (from, to, name = (n) => `Chapter ${n}.cbz`) => range(from, to).map((n) => ({ key: String(n), number: n, label: `Chapter ${n}`, file: name(n), kind: 'zip', pageCount: 3, widePages: [], variants: [] }))
const work = (title, rootPath, list, more = {}) => ({ id: title.toLowerCase().replace(/\W+/g, '-'), title, rootPath, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', chapters: list, addedAt: Date.now() - 30 * 86_400_000, ...more })
/** The library of somebody who has read eight chapters of every work and stands in the ninth. */
const begun = (works, at = 9) => ({
  version: 1, series: works, bookmarks: {}, followed: [], news: [], readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 }, generation: 1, seriesCount: works.length,
  progress: Object.fromEntries(works.map(({ id }, index) => [id, { chapterKey: String(at), page: 2, variant: null, updatedAt: Date.now() - (index + 1) * 3_600_000 }])),
  read: Object.fromEntries(works.map(({ id }) => [id, range(1, at - 1).map(String)]))
})

/* ---------- the app ---------- */
const errors = []
let running = null
async function open(name, { library, settings = {}, env = {}, again = false } = {}) {
  const userData = join(BASE, `userdata-${name}`)
  mkdirSync(userData, { recursive: true })
  if (library) writeFileSync(join(userData, 'library.json'), JSON.stringify(library))
  if (!again) writeFileSync(join(userData, 'settings.json'), JSON.stringify({ autoLookupOnline: false, autoUpdate: false, enhanceWhileReading: false, ...settings }))
  const { app, page } = await launchApp({ userData, env: { MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_CALENDAR_OFF: '1', MANGA_SHELF_LOOK_AGAIN_MS: '600', MANGA_SHELF_FIRST_ROUND_MS: '300', MANGA_SHELF_AUTO_IMPORT_DEBOUNCE: '400', ...env } })
  running = app
  page.on('pageerror', (error) => errors.push(error.message))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await app.evaluate(({ BrowserWindow }, box) => BrowserWindow.getAllWindows()[0].setContentSize(...box), [1366, 768])
  await page.waitForSelector('#home')
  const file = () => { try { return JSON.parse(readFileSync(join(userData, 'library.json'), 'utf8')) } catch { return { series: [], progress: {}, read: {} } } }
  /** What the person chooses next in a dialog of Windows. */
  const pick = (value, which = 'PICK') => app.evaluate((_, [key, path]) => { if (path === null) delete process.env[key]; else process.env[key] = path }, [`MANGA_SHELF_${which}`, value])
  return { app, page, file, pick, close: async () => { running = null; await app.close() } }
}
async function until(check, patience = 8000) {
  const end = Date.now() + patience
  for (;;) {
    try { if (await check()) return true } catch { /* not yet */ }
    if (Date.now() > end) return false
    await nap(100)
  }
}
const notices = (page) => page.evaluate(() => [...document.querySelectorAll('.notice')].map((entry) => entry.innerText.replace(/\s+/g, ' ').trim()))
const said = (page, words) => until(async () => (await notices(page)).some((text) => words.test(text)))
const press = async (page, notice, label) => page.locator('.notice', { hasText: notice }).locator('button', { hasText: label }).click()
async function home(page) {
  for (let step = 0; step < 4 && await page.locator('#reader').count(); step++) { await page.click('[data-back]'); await nap(250) }
  await page.click('#home')
  await page.waitForSelector('#library-title')
}
async function openWork(page, title) {
  await home(page)
  await page.locator('.series-card').filter({ hasText: title }).first().click()
  await page.waitForSelector('#shelf-title')
}
/** Opens the dialog and lets it look at a folder, or at files. */
async function add(t, path) {
  const files = Array.isArray(path)
  await t.pick(files ? null : path)
  if (files) await t.pick(path.join('|'), 'PICK_FILES')
  await home(t.page)
  await t.page.click('#add')
  await t.page.click(files ? '[data-testid=choose-files]' : '[data-testid=choose-folder]')
  await until(async () => (await t.page.locator('#add-dialog [data-testid=scan-summary], #add-dialog [data-testid=works-found], #add-dialog .dialog-error').count()) > 0)
}
const button = (page) => page.locator('#add-dialog button[type=submit]')
const closed = (page) => until(async () => (await page.locator('#add-dialog[open]').count()) === 0)
/** Does this chapter of the work show its pages? */
async function opens(page, title, chapter) {
  await openWork(page, title)
  const row = page.locator(`[data-chapter="${chapter}"]`).first()
  // Every ten chapters are a volume.
  if (!(await row.count())) await page.locator('#shelf-scroll .book, .shelf-scroll .book').nth(Math.ceil(chapter / 10) - 1).click()
  await row.click()
  await page.waitForSelector('#reader')
  const shows = await until(async () => (await page.locator('#spread canvas, #spread img').count()) > 0, 6000)
  await home(page)
  return shows
}
/** Renames a folder. Windows refuses while a file in it is still open, as somebody finds who has just read in it; then they try again. */
async function rename(from, to) {
  const start = Date.now()
  await until(() => { renameSync(from, to); return true }, 15_000)
  if (Date.now() - start > 500) console.log(`      (Windows let go of it after ${Date.now() - start} ms)`)
}
const missing = (page) => page.locator('#collection .card-missing').count()

/* ---------- what is tried ---------- */
const PARTS = {
  /** Files that were chosen one by one, then sorted into a folder and given other names. */
  async files() {
    const at = lay(join(BASE, 'files', 'Downloads'), 1, 12, (n) => `One Piece ${n}.cbz`)
    const list = chapters(1, 12, (n) => `One Piece ${n}.cbz`).map((chapter) => ({ ...chapter, absolutePath: join(at, chapter.file) }))
    const loose = work('One Piece', at, list, { downloadSource: { folder: at, layout: 'flat', name: 'One Piece' } })
    const to = join(BASE, 'files', 'Manga', 'One Piece')
    mkdirSync(to, { recursive: true })
    for (const n of range(1, 12)) renameSync(join(at, `One Piece ${n}.cbz`), join(to, `Chapter ${n}.cbz`))
    const t = await open('files', { library: begun([loose]) })
    await add(t, to)
    ok(/You have One Piece already\. Its files are gone from .*files\\Downloads\./.test(await t.page.locator('[data-testid=add-twin]').innerText()), 'chosen files that were moved and renamed: the dialog knows the work and says that its files are gone')
    ok(await button(t.page).innerText() === 'Read it from here', 'and offers to read it from here')
    ok(await t.page.evaluate(() => { const box = document.querySelector('#add-dialog'); return box.scrollWidth <= box.clientWidth }), 'a long path does not push the dialog wider than its box')
    await shot(t.page, 'moved-files')
    await button(t.page).click()
    await closed(t.page)
    ok(await until(() => t.file().series[0].rootPath === to), 'it lies in the folder now')
    const [now] = t.file().series
    ok(t.file().series.length === 1 && now.chapters.length === 12 && now.chapters.every((chapter) => !chapter.variants.length && !chapter.absolutePath) && !now.downloadSource, 'as one work of twelve chapters, without extra versions of files that are gone')
    ok(t.file().progress['one-piece'].chapterKey === '9' && t.file().read['one-piece'].length === 8, 'with its place and its marks')
    ok(await opens(t.page, 'One Piece', 3), 'and its chapters open')
    // The folder is the work now, so what comes into it is a chapter.
    lay(to, 13, 13)
    ok(await until(() => t.file().series[0].chapters.length === 13), 'a new chapter in that folder is noticed')
    // Undo, for somebody who meant another one.
    await press(t.page, 'is read from', 'Undo').catch(() => undefined)
    await t.close()
  },

  /** The whole shelf was moved to a larger drive; the folder of one work is shown. */
  async shelf() {
    const TITLES = ['Silver Road', 'Copper Gate', 'Paper Moon', 'Iron Garden', 'Winter Clock']
    const [old, now] = [join(BASE, 'shelf', 'Old drive'), join(BASE, 'shelf', 'New drive')]
    const works = TITLES.map((title) => work(title, lay(join(old, 'Manga', title), 1, 12), chapters(1, 12)))
    // One was deleted for good: another work of that length lies there under another name.
    const gone = work('Lost Harbor', join(old, 'Manga', 'Lost Harbor'), chapters(1, 12))
    lay(join(old, 'Manga', 'Quiet River'), 1, 12)
    mkdirSync(now, { recursive: true })
    renameSync(join(old, 'Manga'), join(now, 'Manga'))
    const t = await open('shelf', { library: begun([...works, gone]) })
    ok(await until(async () => (await missing(t.page)) === 6), 'a shelf that was moved: every work says that its folder is not found')
    await t.pick(join(now, 'Manga', 'Silver Road'))
    await openWork(t.page, 'Silver Road')
    await t.page.click('[data-testid=missing-folder-choose]')
    ok(await said(t.page, /4 more works are read from .*New drive\\Manga now/), 'one is shown its folder, and the others come along')
    ok(await until(() => t.file().series.filter((series) => series.rootPath.startsWith(now)).length === 5), 'all five are read from the new drive')
    ok(t.file().series.find((series) => series.title === 'Lost Harbor').rootPath.startsWith(old), 'the one that is not there is not taken for another')
    ok(TITLES.every((title) => t.file().progress[title.toLowerCase().replace(' ', '-')].chapterKey === '9'), 'every place is where it was')
    await home(t.page)
    ok(await missing(t.page) === 1, 'only that one is still missed')
    await shot(t.page, 'moved-shelf')
    ok(await opens(t.page, 'Paper Moon', 9), 'their chapters open')
    await t.close()
    // The same, and this time with an Undo.
    const u = await open('shelf-undo', { library: begun(works) })
    await until(async () => (await missing(u.page)) === 5)
    await openWork(u.page, 'Silver Road')
    await u.pick(join(now, 'Manga', 'Quiet River'))
    await u.page.click('[data-testid=missing-folder-choose]')
    ok(await until(async () => /called “Quiet River”/.test(await u.page.locator('[data-testid=move-question]').innerText())), 'the folder of another work is asked about')
    mkdirSync(join(BASE, 'shelf', 'Letters'))
    await u.pick(join(BASE, 'shelf', 'Letters'))
    await u.page.click('[data-testid=move-again]')
    ok(await until(async () => /Nothing of “Silver Road” was found in that folder/.test(await u.page.locator('[data-testid=missing-folder]').innerText())), 'one in which nothing of it lies is refused')
    await u.pick(join(now, 'Manga'))
    await u.page.click('[data-testid=missing-folder-choose]')
    ok(await said(u.page, /4 more works/), 'the folder around all works is shown, and not the one of this work: it is found in there, and the others too')
    await press(u.page, '4 more works', 'Undo')
    ok(await until(() => u.file().series.filter((series) => series.rootPath.startsWith(old)).length === 4), 'Undo puts the others back, and only them')
    await home(u.page)
    ok(await until(async () => (await missing(u.page)) === 4), 'and they are missed again')
    await u.close()
  },

  /** The same shelf, and the person adds the new folder as they did the first time. */
  async add() {
    const TITLES = ['Silver Road', 'Copper Gate', 'Paper Moon']
    const [old, now] = [join(BASE, 'add', 'Old drive', 'Manga'), join(BASE, 'add', 'New drive', 'Manga')]
    const works = TITLES.map((title) => work(title, join(old, title), chapters(1, 12)))
    for (const title of TITLES) lay(join(now, title), 1, 12)
    lay(join(now, 'Quiet River'), 1, 4)
    const t = await open('add', { library: begun(works) })
    await add(t, now)
    ok(/^3 are in your library\. Their files were moved here\.$/.test((await t.page.locator('[data-testid=works-moved]').innerText()).trim()), 'the new folder is added: the dialog says that three of the four are there already, and were moved')
    ok(await button(t.page).innerText() === 'Add 1 work, read 3 from here', 'and what its button will do')
    await shot(t.page, 'moved-add')
    await button(t.page).click()
    await closed(t.page)
    ok(await until(() => t.file().series.length === 4), 'one work is new')
    ok(t.file().series.slice(0, 3).every((series) => series.rootPath.startsWith(now)) && Object.keys(t.file().progress).length === 3, 'the others are read from there, with their places, and none stands there twice')
    ok(await said(t.page, /3 works are read from .*New drive\\Manga now/), 'a notice says so')
    await t.close()
  },

  /** A folder is renamed in the folder for auto-import; then that whole folder is moved and chosen anew. */
  async import() {
    const inbox = join(BASE, 'import', 'Inbox')
    lay(join(inbox, 'Solo Leveling'), 1, 12)
    lay(join(inbox, 'Vagabond'), 1, 4)
    const t = await open('import', { settings: { autoImportFolder: inbox } })
    ok(await until(() => t.file().series.length === 2, 15_000), 'auto-import brings two works')
    await openWork(t.page, 'Solo Leveling')
    await t.page.locator('[data-chapter="9"]').first().click()
    await t.page.waitForSelector('#reader')
    await until(async () => (await t.page.locator('#spread canvas, #spread img').count()) > 0)
    await home(t.page)
    await until(() => Object.keys(t.file().progress).length === 1)
    await rename(join(inbox, 'Solo Leveling'), join(inbox, 'Solo Leveling (Arabic)'))
    ok(await until(() => t.file().series.some((series) => series.rootPath.endsWith('(Arabic)')), 15_000), 'one of the folders is renamed: the work is read from there')
    ok(await said(t.page, /“Solo Leveling” is read from .*Solo Leveling \(Arabic\) now/), 'a notice says so')
    ok(t.file().series.length === 2 && Object.values(t.file().progress)[0].chapterKey === '9', 'it is no third work, and its place is where it was')
    // Something else that is called alike beside it, while the work is there.
    lay(join(inbox, 'Solo Leveling Ragnarok'), 1, 12)
    ok(await until(() => t.file().series.length === 3, 15_000), 'a work of a name that is only alike is a work of its own')
    await t.close()
    const moved = join(BASE, 'import', 'New drive', 'Inbox')
    mkdirSync(dirname(moved), { recursive: true })
    renameSync(inbox, moved)
    const u = await open('import', { again: true })
    await u.pick(moved, 'PICK_AUTO_IMPORT')
    await u.page.click('[data-testid=topbar-settings]')
    await u.page.click('[data-testid=settings-library]')
    await u.page.click('[data-testid=choose-auto-import]')
    ok(await until(() => u.file().series.every((series) => series.rootPath.startsWith(moved)), 15_000), 'the whole folder is moved and chosen anew: all works are read from there')
    ok(u.file().series.length === 3 && Object.values(u.file().progress)[0].chapterKey === '9', 'and none of them stands there twice')
    await u.close()
  },

  /** A download folder on another drive; and chapters in it that got other names. */
  async downloads() {
    const [old, now] = [join(BASE, 'downloads', 'Old drive', 'HakuNeko'), join(BASE, 'downloads', 'New drive', 'HakuNeko')]
    const source = (name) => ({ folder: old, layout: 'series', name })
    const works = ['Silver Road', 'Copper Gate'].map((title) => work(title, join(old, title), chapters(1, 12), { downloadSource: source(title), aliases: [title] }))
    for (const { title } of works) lay(join(now, title), 1, 12)
    const t = await open('downloads', { library: begun(works), settings: { downloadFolders: [{ path: now, layout: 'series' }] } })
    ok(await until(() => t.file().series.every((series) => series.rootPath.startsWith(now)), 20_000), 'a download folder that was moved and linked anew: its works are read from there')
    const { series, progress } = t.file()
    ok(series.length === 2 && series.every((entry) => entry.chapters.length === 12 && entry.chapters.every((chapter) => !chapter.variants.length)) && progress['silver-road'].chapterKey === '9', 'without a second copy of every chapter, and with their places')
    ok(series.every((entry) => entry.downloadSource?.folder === now), 'and they belong to that folder now')
    ok(await opens(t.page, 'Copper Gate', 5), 'their chapters open')
    for (const n of range(1, 12)) renameSync(join(now, 'Silver Road', `Chapter ${n}.cbz`), join(now, 'Silver Road', `Silver Road - c${String(n).padStart(3, '0')}.cbz`))
    ok(await until(() => t.file().series[0].chapters.every((chapter) => /c0\d\d\.cbz$/.test(chapter.file)), 20_000), 'files that are renamed in it are the chapters, and no extra versions of names that are gone')
    ok(t.file().series[0].chapters.every((chapter) => !chapter.variants.length) && await opens(t.page, 'Silver Road', 3), 'and they open')
    // One of its works is taken out of it, to a place the app does not know.
    const rescan = async (title) => { await openWork(t.page, title); await t.page.click('[data-focus-key=series-settings]'); await t.page.click('[data-testid=rescan-series]'); await nap(1200); const words = await t.page.locator('#settings-dialog').innerText(); await t.page.keyboard.press('Escape'); return words }
    await rename(join(now, 'Copper Gate'), join(BASE, 'downloads', 'Copper Gate'))
    ok(await until(async () => (await missing(t.page)) === 1, 15_000), 'one of its works is moved out of it: its card says that its folder is not there')
    lay(join(now, 'Silver Road'), 13, 13)
    await until(() => t.file().series[0].chapters.length === 13, 15_000)
    await nap(1500)
    ok(await missing(t.page) === 1, 'and goes on saying so when another one gets a chapter')
    ok(/can’t be found/.test(await rescan('Copper Gate')), '“Rescan folder” says that it is not there')
    for (const n of range(1, 12)) renameSync(join(now, 'Silver Road', `Silver Road - c${String(n).padStart(3, '0')}.cbz`), join(now, 'Silver Road', `Silver Road ${n}.cbz`))
    ok(/12 new files\./.test(await rescan('Silver Road')), 'and of files that got other names that they are new')
    await t.close()
  },

  /** The drive is only unplugged, and some chapters come from elsewhere. */
  async unplugged() {
    const naruto = work('Naruto', 'Q:\\Manga\\Naruto', chapters(1, 30))
    const trip = lay(join(BASE, 'unplugged', 'Trip', 'Naruto'), 21, 35)
    const t = await open('unplugged', { library: begun([naruto]) })
    await add(t, trip)
    ok(/with 30 chapters\. Its drive is not connected\./.test(await t.page.locator('[data-testid=add-twin]').innerText()) && await button(t.page).innerText() === 'Add chapters', 'the drive of a work is unplugged, and some of its chapters lie elsewhere: they can be added to it')
    await button(t.page).click()
    await closed(t.page)
    ok(await until(() => t.file().series[0].chapters.length === 35), 'it has the new ones too')
    const now = t.file().series[0]
    ok(now.rootPath === 'Q:\\Manga\\Naruto' && now.chapters.filter((chapter) => chapter.absolutePath).length === 15 && now.chapters.every((chapter) => !chapter.variants.length), 'those that are here are read from here, the others wait for the drive')
    ok(await said(t.page, /5 chapters added to Naruto\. 10 chapters of Naruto are read from here now/), 'a notice says how many')
    ok(await opens(t.page, 'Naruto', 25) && await opens(t.page, 'Naruto', 33), 'both open')
    ok(await missing(t.page) === 1, 'the card still says that its folder is not there')
    await t.close()
  },

  /** A folder is renamed while the app is open, and nobody presses "Rescan folder". */
  async open() {
    const at = lay(join(BASE, 'open', 'Naruto'), 1, 12)
    const loose = lay(join(BASE, 'open', 'Downloads'), 1, 12, (n) => `One Piece ${n}.cbz`)
    const list = chapters(1, 12, (n) => `One Piece ${n}.cbz`).map((chapter) => ({ ...chapter, absolutePath: join(loose, chapter.file) }))
    const t = await open('open', { library: begun([work('Naruto', at, chapters(1, 12)), work('One Piece', loose, list, { downloadSource: { folder: loose, layout: 'flat', name: 'One Piece' } })]) })
    await nap(1500)
    ok(await missing(t.page) === 0, 'two works whose files are there')
    await rename(at, `${at} (new name)`)
    ok(await until(async () => (await missing(t.page)) === 1, 5000), 'the folder of one is renamed while the app is open: its card says so by itself')
    await openWork(t.page, 'Naruto')
    ok(await t.page.locator('[data-testid=missing-folder-choose]').count() === 1, 'and its page, with the way to show where it is')
    await rename(`${at} (new name)`, at)
    ok(await until(async () => !(await t.page.locator('[data-testid=missing-folder]').count()), 5000), 'it gets its name back, and all is well')
    // Files that were chosen one by one: their folder is still there, only they are not.
    mkdirSync(join(BASE, 'open', 'Sorted'))
    for (const n of range(1, 12)) renameSync(join(loose, `One Piece ${n}.cbz`), join(BASE, 'open', 'Sorted', `OP ${n}.cbz`))
    await openWork(t.page, 'One Piece')
    ok(await until(async () => (await t.page.locator('[data-testid=missing-folder-choose]').count()) === 1), 'chosen files that were moved: the page of the work says so when it is opened')
    await t.pick(join(BASE, 'open', 'Sorted'))
    await t.page.click('[data-testid=missing-folder-choose]')
    if (await until(async () => (await t.page.locator('[data-testid=move-accept]').count()) > 0, 2500)) await t.page.click('[data-testid=move-accept]')
    ok(await until(() => t.file().series[1].chapters.every((chapter) => (chapter.absolutePath ?? join(t.file().series[1].rootPath, chapter.file)).includes('Sorted'))), 'and they are found in the folder that is shown, though they are called otherwise now')
    ok(await opens(t.page, 'One Piece', 3), 'and open')
    await t.close()
  },

  /** Windows renames, moves and ejects nothing in which something is held open. */
  async held() {
    const drive = join(BASE, 'held', 'Drive')
    const works = ['Silver Road', 'Copper Gate'].map((title) => work(title, lay(join(drive, 'Manga', title), 1, 12), chapters(1, 12)))
    const inbox = join(drive, 'Inbox')
    const downloads = join(drive, 'Downloads')
    lay(join(inbox, 'Vagabond'), 1, 2)
    lay(join(downloads, 'Berserk'), 1, 2)
    const t = await open('held', { library: begun(works), settings: { autoImportFolder: inbox, downloadFolders: [{ path: downloads, layout: 'series' }] } })
    await until(() => t.file().series.length === 4, 20_000)
    await opens(t.page, 'Silver Road', 3)
    const window = (event) => t.app.evaluate(({ BrowserWindow }, name) => { BrowserWindow.getAllWindows()[0].emit(name) }, event)
    const tryIt = (path) => { try { renameSync(path, `${path} 2`); renameSync(`${path} 2`, path); return true } catch { return false } }
    await nap(800)
    ok(!tryIt(drive), 'while the window is in front the folders are watched, and Windows refuses to rename what is around them')
    await window('blur')
    ok(await until(() => tryIt(drive) && tryIt(join(drive, 'Manga')) && tryIt(inbox) && tryIt(downloads), 4000), 'the person goes to Explorer: the folders around the works, for auto-import and for downloads can be renamed at once')
    await nap(1500)
    ok(tryIt(drive), 'and stay so')
    // Something happens in the folders meanwhile. One chapter is replaced by a longer one of the same name.
    const longer = makeZip([1, 2, 3, 4, 5].map((n) => ({ name: `00${n}.png`, data: page1 })))
    writeFileSync(join(drive, 'Manga', 'Silver Road', 'Chapter 4.cbz'), longer)
    lay(join(drive, 'Manga', 'Copper Gate'), 13, 14)
    lay(join(inbox, 'Paper Moon'), 1, 3)
    await window('focus')
    ok(await until(() => t.file().series.find((series) => series.title === 'Copper Gate').chapters.length === 14, 6000), 'back in the app: chapters that came meanwhile are there')
    ok(await until(() => t.file().series.some((series) => series.title === 'Paper Moon'), 8000), 'and a new folder for auto-import too')
    await openWork(t.page, 'Silver Road')
    ok(await until(() => t.file().series.find((series) => series.title === 'Silver Road').chapters.find((chapter) => chapter.key === '4').pageCount === 5), 'a chapter that was replaced under its name has the pages of the new file')
    lay(join(drive, 'Manga', 'Silver Road'), 13, 13)
    ok(await until(() => t.file().series.find((series) => series.title === 'Silver Road').chapters.length === 13, 6000), 'and what comes now is noticed as before')
    await t.close()
  },

  /** The first disk was full: the work goes on in a second folder. */
  async second() {
    const [first, more] = [lay(join(BASE, 'second', 'Disk C', 'Naruto'), 1, 12), lay(join(BASE, 'second', 'Disk D', 'Naruto'), 13, 20)]
    const t = await open('second', { library: begun([work('Naruto', first, chapters(1, 12))]) })
    await add(t, more)
    await button(t.page).click()
    await closed(t.page)
    const now = () => t.file().series[0]
    ok(await until(() => now().chapters.length === 20 && now().folders?.[0] === more), 'a second folder is added to a work, and stays known to it')
    lay(more, 21, 22)
    lay(first, 1, 1, () => 'Chapter 12.5.cbz')
    ok(await until(() => now().chapters.length === 23), 'new chapters in either folder are noticed')
    rmSync(join(more, 'Chapter 15.cbz'))
    ok(await until(() => now().chapters.length === 22 && !now().chapters.some((chapter) => chapter.key === '15')), 'and one that is deleted from the second leaves the list')
    await t.close()
    lay(more, 23, 23)
    const u = await open('second', { again: true })
    const later = () => u.file().series[0]
    ok(await until(() => later().chapters.some((chapter) => chapter.key === '23')), 'also one that came while the app was closed')
    await openWork(u.page, 'Naruto')
    await u.page.click('[data-focus-key=series-settings]')
    lay(more, 24, 24)
    await u.page.click('[data-testid=rescan-series]')
    ok(await until(() => later().chapters.some((chapter) => chapter.key === '24')), '“Rescan folder” looks at both')
    ok((await u.page.locator('[data-testid=more-folder]').innerText()).includes(more), 'the settings name the second folder')
    await u.page.locator('[data-testid=more-folder]').scrollIntoViewIfNeeded()
    ok(await u.page.evaluate(() => { const box = document.querySelector('#settings-dialog'); return box.scrollWidth <= box.clientWidth }), 'and a long path does not push them wider than their box')
    await shot(u.page, 'moved-second')
    await u.page.click('[data-testid=take-out-folder]')
    ok(await until(() => later().chapters.length === 13 && !later().folders), 'and take it out again: its chapters leave the work')
    await u.page.keyboard.press('Escape')
    await press(u.page, 'is no longer part of', 'Undo')
    ok(await until(() => later().chapters.length === 24 && later().folders?.[0] === more), 'with an Undo')
    // The first disk dies, and everything lies in the second folder.
    lay(more, 1, 12)
    lay(more, 1, 1, () => 'Chapter 12.5.cbz')
    await until(() => later().chapters.filter((chapter) => chapter.variants.length).length === 13)
    rmSync(first, { recursive: true })
    ok(await until(() => later().rootPath === more && !later().folders, 10_000), 'the first folder is gone, and the second has all of it: the work is read from there')
    ok(u.file().progress.naruto.chapterKey === '9' && await opens(u.page, 'Naruto', 5), 'with its place, and it opens')
    await u.close()
  },

  /** Of a work in two folders the first is empty all of a sudden: a drive in trouble, a copy that is not done. */
  async empty() {
    const [first, more, aside] = [lay(join(BASE, 'empty', 'A', 'Naruto'), 1, 12), lay(join(BASE, 'empty', 'B', 'Naruto'), 13, 20), join(BASE, 'empty', 'aside')]
    const list = [...chapters(1, 12), ...chapters(13, 20).map((chapter) => ({ ...chapter, absolutePath: join(more, chapter.file) }))]
    const t = await open('empty', { library: begun([work('Naruto', first, list, { folders: [more] })]) })
    await nap(1000)
    mkdirSync(aside)
    for (const n of range(1, 12)) renameSync(join(first, `Chapter ${n}.cbz`), join(aside, `Chapter ${n}.cbz`))
    ok(await until(async () => (await missing(t.page)) === 1, 6000) && t.file().series[0].chapters.length === 20, 'the first of two folders is empty all of a sudden: the work keeps its chapters, and its card says that they are not there')
    lay(more, 21, 21)
    ok(await until(() => t.file().series[0].chapters.length === 21, 6000) && await missing(t.page) === 1, 'what comes into the second is noticed meanwhile')
    for (const n of range(1, 12)) renameSync(join(aside, `Chapter ${n}.cbz`), join(first, `Chapter ${n}.cbz`))
    ok(await until(async () => (await missing(t.page)) === 0, 15_000) && t.file().series[0].chapters.length === 21, 'and when the files are back all is as it was')
    // The second one is renamed, and the person adds it again.
    const renamed = join(BASE, 'empty', 'B', 'Naruto (new)')
    await rename(more, renamed)
    await openWork(t.page, 'Naruto')
    await t.page.click('[data-focus-key=series-settings]')
    ok(await until(async () => /Folder not found/.test(await t.page.locator('[data-testid=more-folder]').innerText())), 'the second folder is renamed: the settings say that it is not there')
    await t.page.keyboard.press('Escape')
    await add(t, renamed)
    await t.page.fill('#add-dialog input[name=title]', 'Naruto')
    await until(async () => await button(t.page).innerText() === 'Add chapters')
    await nap(400)
    await button(t.page).click()
    await closed(t.page)
    ok(await until(() => { const [now] = t.file().series; return now.folders?.[0] === renamed && now.folders.length === 1 && now.chapters.length === 21 && now.chapters.every((chapter) => !chapter.variants.length) }), 'it is added again under its new name: its chapters are read from there, without extra versions of files that are gone')
    ok(await opens(t.page, 'Naruto', 15), 'and they open')
    await t.close()
  },

  /** Somebody moves a work into the folder for auto-import on another drive: it is there chapter by chapter, and gone from the old place at the end. */
  async moving() {
    const from = lay(join(BASE, 'moving', 'Old', 'Naruto'), 1, 12)
    const inbox = join(BASE, 'moving', 'Inbox')
    mkdirSync(inbox, { recursive: true })
    const t = await open('moving', { library: begun([work('Naruto', from, chapters(1, 12))]), settings: { autoImportFolder: inbox } })
    for (const n of range(1, 12)) { lay(join(inbox, 'Naruto'), n, n); await nap(n < 4 ? 700 : 60) }
    await until(() => t.file().series.length === 2, 8000)
    rmSync(from, { recursive: true })
    ok(await until(() => t.file().series.length === 1 && t.file().series[0].rootPath === join(inbox, 'Naruto'), 12_000), 'a work that is moved there piece by piece is one work at the end')
    ok(await until(() => t.file().progress.naruto?.chapterKey === '9' && t.file().series[0].chapters.length === 12), 'with its place and all of its chapters')
    // Large files take minutes: they come one after the other, and the old folder is still there, empty, when all of them have gone.
    const bleach = lay(join(BASE, 'moving', 'Old', 'Bleach'), 1, 12)
    await add(t, bleach)
    await t.page.locator('[data-testid=find-online]').uncheck()
    await button(t.page).click()
    await until(() => t.file().series.length === 2)
    const to = join(inbox, 'Bleach')
    mkdirSync(to)
    for (const n of range(1, 12)) { renameSync(join(bleach, `Chapter ${n}.cbz`), join(to, `Chapter ${n}.cbz`)); await nap(700) }
    const now = () => t.file().series.find((series) => series.title === 'Bleach')
    ok(await until(() => t.file().series.length === 2 && now().rootPath === to && !now().folders && now().chapters.length === 12, 12_000), 'one whose files come slowly, one after the other, is read from there as well')
    rmSync(bleach, { recursive: true })
    lay(to, 13, 13)
    ok(await until(() => now().chapters.length === 13, 8000) && await missing(t.page) === 0, 'nobody misses the old folder when it is deleted, and new chapters are noticed in the new one')
    await t.close()
  },

  /** Whoever has two copies on purpose still can. */
  async apart() {
    const at = lay(join(BASE, 'apart', 'A', 'Naruto'), 1, 12)
    const copy = lay(join(BASE, 'apart', 'B', 'Naruto'), 1, 12)
    const t = await open('apart', { library: begun([work('Naruto', at, chapters(1, 12))]) })
    await add(t, copy)
    ok(/You have Naruto already, with 12 chapters\.$/.test((await t.page.locator('[data-testid=add-twin] p').innerText()).trim()), 'while the files are there, the same chapters elsewhere are extra versions, as before')
    await button(t.page).click()
    await closed(t.page)
    ok(await until(() => t.file().series[0].chapters.every((chapter) => chapter.variants.length === 1)), 'each chapter has one')
    await t.close()
    const u = await open('apart-moved', { library: begun([work('Naruto', join(BASE, 'apart', 'gone', 'Naruto'), chapters(1, 12))]) })
    await add(u, copy)
    await u.page.click('[data-testid=add-twin] button:nth-child(2)')
    await u.page.locator('[data-testid=find-online]').uncheck()
    await button(u.page).click()
    await closed(u.page)
    ok(await until(() => u.file().series.length === 2), '“Keep apart” makes a work of its own, also when the files of the other one are gone')
    await u.close()
  }
}

const chosen = process.argv.slice(2)
for (const [name, run] of Object.entries(PARTS)) {
  if (chosen.length && !chosen.includes(name)) continue
  console.log(`--- ${name}`)
  try { await run() } catch (error) { ok(false, `${name} stopped: ${String(error?.stack ?? error).split('\n').slice(0, 3).join(' ')}`); await running?.close().catch(() => undefined); running = null }
}
ok(!errors.length, `no errors in the window${errors.length ? `: ${errors.slice(0, 3).join(' | ')}` : ''}`)
