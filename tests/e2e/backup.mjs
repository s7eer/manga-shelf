// The backup in the built app: one file on the old PC, everything back on a new one whose manga lies elsewhere, an app
// that is used, files that are damaged, cut off or from another version, a full disk, a hundred megabytes, and the one that
// is made every week. Everything lives in .tmp; the windows of Windows for choosing files are answered here.
// node backup.mjs [number]: only that part.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { makePng, makeZip } from './fixtures.mjs'
import { goHome, launchApp, openSettings, ROOT, shot } from './harness.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
const until = async (test, ms = 15000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) { const value = await Promise.resolve().then(test).catch(() => null); if (value) return value } return null }
const words = (text) => (text ?? '').replace(/\s+/g, ' ').trim()
const only = Number(process.argv[2]) || 0
const TMP = resolve(ROOT, '.tmp/backup-suite')
rmSync(TMP, { recursive: true, force: true })
const OFFLINE = { MANGA_SHELF_SOURCES_OFF: '1' }
/** What lies in a download folder is looked at sooner. */
const QUICK = { MANGA_SHELF_DOWNLOAD_DEBOUNCE: '100', MANGA_SHELF_DOWNLOAD_STABLE_MS: '200', MANGA_SHELF_DOWNLOAD_POLL: '1000' }

/** A folder of small comics. */
function books(folder, chapters, from = 1) {
  mkdirSync(folder, { recursive: true })
  const page = makePng(300, 450)
  for (let number = from; number < from + chapters; number++) writeFileSync(join(folder, `Chapter ${number}.cbz`), makeZip([1, 2, 3, 4, 5, 6].map((name) => ({ name: `${name}.png`, data: page }))))
}
const chapters = (count, extra = () => ({})) => Array.from({ length: count }, (_, index) => ({ key: String(index + 1), number: index + 1, label: `Chapter ${index + 1}`, file: `Chapter ${index + 1}.cbz`, kind: 'zip', pageCount: 6, widePages: [], variants: [], ...extra(index + 1) }))
const work = (id, title, rootPath, count, extra = {}) => ({ id, title, rootPath, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, chapters: chapters(count), ...extra })
const library = (series, extra = {}) => ({ version: 1, series, progress: {}, read: {}, bookmarks: {}, readerPrefs: { mode: 'single', fit: 'height', zoom: 1 }, followed: [], news: [], generation: 3, savedAt: Date.now() - 60_000, seriesCount: series.length, ...extra })
const HASH = 'c'.repeat(40)
const jpeg = (seed, length) => { const bytes = Buffer.alloc(length, seed); for (let at = 0; at < length; at += 7) bytes[at] = (at * seed) & 0xff; bytes.set([0xff, 0xd8, 0xff, 0xe0]); return bytes }

/** The data folder of a PC, with these files in it. */
function userData(name, files = {}) {
  const folder = join(TMP, name)
  for (const [file, content] of Object.entries({ 'settings.json': { gpuAcceleration: false, autoLookupOnline: false, autoUpdate: false }, ...files })) {
    mkdirSync(join(folder, file, '..'), { recursive: true })
    writeFileSync(join(folder, file), typeof content === 'string' || Buffer.isBuffer(content) ? content : JSON.stringify(content))
  }
  return folder
}
const saved = (folder, file = 'library.json') => JSON.parse(readFileSync(join(folder, file), 'utf8'))
const names = (folder, start = '') => readdirSync(folder).filter((name) => name.startsWith(start)).sort()

/** The person's answer in the windows of Windows: a file or folder, or null for "Cancel". */
const answer = (app, path) => app.evaluate(({ dialog }, chosen) => {
  dialog.showOpenDialog = async () => ({ canceled: !chosen, filePaths: chosen ? [chosen] : [] })
  dialog.showSaveDialog = async () => ({ canceled: !chosen, filePath: chosen ?? '' })
}, path)
const dialogText = async (page) => words(await page.textContent('#bring-back-dialog'))
const looked = (page) => page.waitForFunction(() => { const button = document.querySelector('[data-testid=backup-bring]'); return !!button && !button.disabled }, null, { timeout: 30000 })
/** Shows a folder and waits until it was looked through. The window hears of it a moment after the press: until then all stands as before. */
async function showFolder(page) {
  await page.evaluate(() => {
    const dialog = document.querySelector('#bring-back-dialog')
    window.began = false
    new MutationObserver((_, watch) => { if (dialog.querySelector('.review-status')) { window.began = true; watch.disconnect() } }).observe(dialog, { childList: true, subtree: true })
  })
  await page.click('[data-testid=backup-show-folder]')
  // On a slow machine the folder can be looked through before "Looking" was ever drawn.
  await page.waitForFunction(() => window.began, null, { timeout: 4000 }).catch(() => {})
  await looked(page)
}
/** Presses "Restore" and waits for the window that begins anew. */
async function bring(page) {
  await page.evaluate(() => { window.before = true })
  await page.click('[data-testid=backup-bring]')
  await page.waitForFunction(() => !window.before && !!document.querySelector('.app-notice, .home'), null, { timeout: 60000 })
  await page.waitForSelector('.app-notice')
  return words(await page.textContent('.app-notice'))
}
/** Every test of a part stands by itself; the file of the first part serves the others. */
const OLD = join(TMP, 'Old PC')
const FILE = join(OLD, 'Stick', 'Everything.mangashelf')
function oldPc() {
  const manga = join(OLD, 'E', 'My mangas')
  for (const [title, count] of [['Alpha', 5], ['Beta', 4]]) books(join(manga, title), count)
  books(join(OLD, 'F', 'Silver shelf', 'Gamma'), 3)
  mkdirSync(join(OLD, 'Stick'), { recursive: true })
  const downloaded = (title) => ({ downloadSource: { folder: manga, layout: 'series', name: title } })
  const web = 'https://hazelwood.example/manga/delta/'
  // A chapter of the work on a site was downloaded, as this app does it: a folder of pictures, and a note where it is from.
  const chapter = join(manga, 'Delta', 'Chapter 3')
  mkdirSync(chapter, { recursive: true })
  for (const page of [1, 2, 3]) writeFileSync(join(chapter, `${page}.png`), makePng(300, 450, [30, 120, 60]))
  writeFileSync(join(chapter, '.manga-shelf.json'), JSON.stringify({ version: 1, sourceId: 'hazelwood', workUrl: web, workTitle: 'Delta', chapterUrl: `${web}3/`, chapterTitle: 'Chapter 3', pages: [1, 2, 3].map((page) => `https://hazelwood.example/pages/3-${page}.png`) }))
  return userData('Old PC/data', {
    'library.json': library([
      work('alpha-1', 'Alpha', join(manga, 'Alpha'), 5, { ...downloaded('Alpha'), customCovers: { 1: 'alpha-1_v1_0123456789.png' }, chapters: chapters(5, (number) => ({ absolutePath: join(manga, 'Alpha', `Chapter ${number}.cbz`) })) }),
      work('beta-1', 'Beta', join(manga, 'Beta'), 4, downloaded('Beta')), work('gamma-1', 'Gamma', join(OLD, 'F', 'Silver shelf', 'Gamma'), 3),
      work('delta-1', 'Delta', web, 7, { web: { sourceId: 'hazelwood', url: web, thumbnail: null, shelved: true, checkedAt: Date.now() }, chapters: chapters(7, (number) => ({ file: `${web}${number}/`, kind: undefined, pageCount: undefined })) })
    ], {
      progress: { 'alpha-1': { chapterKey: '4', page: 3, variant: null, updatedAt: Date.now() - 5000 }, 'delta-1': { chapterKey: '6', page: 2, variant: null, updatedAt: 5 } }, read: { 'alpha-1': ['1', '2', '3'], 'beta-1': ['1'] },
      bookmarks: { 'alpha-1': [{ id: 'm1', chapterKey: '2', page: 4, variant: null, createdAt: 1 }] },
      followed: [{ sourceId: 'hazelwood', url: 'https://hazelwood.example/manga/epsilon/', title: 'Epsilon', thumbnail: null, followedAt: 3, checkedAt: Date.now() }]
    }),
    'settings.json': { gpuAcceleration: false, autoLookupOnline: false, autoUpdate: false, lightMode: 'on', downloadFolders: [{ path: manga, layout: 'series' }], webDownloadFolder: manga, comicVineKey: 'c2VjcmV0LWtleQ==', anilistToken: 'c2VjcmV0LXRva2Vu', anilistUserName: 'somebody', anilistUserId: 4 },
    'sites.json': { version: 1, sites: [{ id: 'custom:silver-site.com', name: 'Silver Site', baseUrl: 'https://silver-site.com', language: 'ar', recipe: { render: [], works: 'manga/*', list: null, search: null } }] },
    'reminders.json': { version: 1, works: [{ id: 77, title: 'Alpha', cover: null, since: 5, told: [] }] },
    'covers/alpha-1_v1_0123456789.png': makePng(200, 300, [20, 90, 160]),
    [`translations/${HASH}.json`]: { version: 1, pageCount: 6, pages: {} },
    'translations/names/x.json': 'not one'
  })
}
/** What the translation of a chapter of Alpha is asked for by, when the works lie in this folder. */
const translationOf = (folder) => ({ language: 'ar', sourceUrl: `manga://zip/${encodeURIComponent(join(folder, 'Alpha', 'Chapter 4.cbz'))}`, pageCount: 6 })
/** Does it stand inside the window, from its first line to its last? */
const inSight = (page, selector) => page.evaluate((what) => { const box = document.querySelector(what)?.getBoundingClientRect(); return !!box && box.height > 0 && box.top >= 0 && box.bottom <= innerHeight }, selector)
const isVisible = (page, text) => page.locator(`text=${text}`).first().isVisible()

/* 1) One file on the old PC, everything back on a new one. */
if (!only || only === 1 || only === 2 || only === 3) {
  const folder = oldPc()
  const { app, page } = await launchApp({ userData: folder, env: { ...OFFLINE, ...QUICK } })
  await page.waitForSelector('.series-card')
  await until(() => existsSync(join(folder, 'saved-chapters.json')) && saved(folder).series[3].chapters[2].absolutePath)
  await page.evaluate(() => { localStorage.setItem('manga-shelf.novel', JSON.stringify({ paper: 'sepia', size: 26 })); localStorage.setItem('manga-shelf:site-art', '{}') })
  await page.evaluate(() => window.mangaShelf.setWorkName('Alpha', 'Aldo', 'ألدو', 'ar'))
  // A chapter that was translated here. Its file has another path on the new PC, and the date of the day it was copied.
  await page.evaluate((key) => window.mangaShelf.saveTranslation(key, { version: 1, pageCount: 6, pages: { 1: [{ box: [0.1, 0.1, 0.4, 0.2], text: 'مرحبا' }] } }), translationOf(join(OLD, 'E', 'My mangas')))
  await page.evaluate((key) => window.mangaShelf.saveMends(key, [{ page: 1, over: [], lines: [{ box: [0.1, 0.1, 0.4, 0.2], text: 'أهلا', by: 'hand' }] }]), translationOf(join(OLD, 'E', 'My mangas')))
  await openSettings(page, 'library')
  await answer(app, null)
  await page.click('[data-testid=save-backup]')
  await sleep(400)
  ok(await page.locator('[data-testid=backup-saved]').count() === 0 && await page.isEnabled('[data-testid=save-backup]'), 'somebody who changes their mind has no backup and no message')
  await answer(app, FILE)
  await page.click('[data-testid=save-backup]')
  await page.waitForSelector('[data-testid=backup-saved]')
  ok(!!(await until(() => inSight(page, '[data-testid=backup] .micro'))), 'what came of it comes into sight, however low the button stands')
  await shot(page, 'backup-saved')
  ok(words(await page.textContent('[data-testid=backup-saved]')) === FILE && names(join(OLD, 'Stick')).join() === 'Everything.mangashelf', `one file: ${names(join(OLD, 'Stick')).join()}, ${words(await page.textContent('[data-testid=backup] .micro'))}`)
  const text = readFileSync(FILE).toString('latin1')
  ok(!/c2VjcmV0|somebody/.test(text), 'without the sign-ins of the old PC')
  await app.close()
}

if (!only || only === 1) {
  const root = join(TMP, 'New PC')
  // The person copied the manga into another folder, in one go.
  cpSync(join(OLD, 'E', 'My mangas'), join(root, 'Comics', 'My mangas'), { recursive: true })
  cpSync(join(OLD, 'F', 'Silver shelf'), join(root, 'Comics', 'Silver shelf'), { recursive: true })
  const hidden = join(OLD, 'away')
  cpSync(join(OLD, 'E'), join(hidden, 'E'), { recursive: true })
  cpSync(join(OLD, 'F'), join(hidden, 'F'), { recursive: true })
  rmSync(join(OLD, 'E'), { recursive: true })
  rmSync(join(OLD, 'F'), { recursive: true })
  const folder = join(root, 'data')
  const { app, page } = await launchApp({ userData: folder, env: { ...OFFLINE, ...QUICK } })
  await page.waitForSelector('[data-testid=welcome-backup]')
  await shot(page, 'backup-welcome')
  await answer(app, FILE)
  await page.click('[data-testid=welcome-backup]')
  await looked(page)
  const said = await dialogText(page)
  ok(/4 series · 19 chapters · 1 bookmark · 1 followed series · 1 site · 1 reminder · 1 cover/.test(said) && !/It is added/.test(said), `the first page leads to it, and it says what is in the file: "${said.slice(0, 230)}"`)
  ok(await page.locator('[data-testid=backup-folder][data-found=false]').count() === 2 && /Alpha, Beta and DeltaNot found\. Was in \S.*My mangas/.test(said) && /GammaNot found\./.test(said), 'the folders that are not here are named, those of works side by side once')
  await page.waitForTimeout(500)
  await shot(page, 'backup-folders-missing')
  await answer(app, join(TMP, 'New PC', 'data'))
  await showFolder(page)
  ok(/None of them is in that folder/.test(await dialogText(page)), 'a folder without them is answered in words')
  await answer(app, join(root, 'Comics'))
  await showFolder(page)
  const found = await page.locator('[data-testid=backup-folder][data-found=true]').count()
  ok(found === 2 && await page.locator('[data-testid=backup-show-folder]').count() === 0, `one folder is shown, and every work is found in it: "${words(await page.textContent('[data-testid=backup-folders]'))}"`)
  await page.waitForTimeout(300)
  await shot(page, 'backup-folders-found')
  ok(!existsSync(join(folder, 'library.json')), 'until then nothing has been changed')
  const notice = await bring(page)
  ok(/^Your library is back: 4 series\. Sign in to AniList and ComicVine again in Settings, Accounts\./.test(notice), `it says that it is done, and what only the person can do: "${notice}"`)
  await page.waitForSelector('.series-card')
  await page.waitForTimeout(1200)
  await shot(page, 'backup-home')
  ok(await page.locator('.series-card').count() === 4 && !(await isVisible(page, 'Folder not found')), 'all works stand on the shelf, and none has lost its folder')
  const now = saved(folder)
  const was = saved(join(OLD, 'data'))
  ok(JSON.stringify([now.progress['alpha-1'].chapterKey, now.progress['alpha-1'].page, now.read, now.bookmarks, now.followed.length]) === JSON.stringify([was.progress['alpha-1'].chapterKey, was.progress['alpha-1'].page, was.read, was.bookmarks, was.followed.length]), 'places, marks, bookmarks and followed works are as they were')
  ok(now.series[0].chapters.every((chapter) => chapter.absolutePath.startsWith(join(root, 'Comics'))) && now.series[0].downloadSource.folder === join(root, 'Comics', 'My mangas'), 'every path leads to where the files are now')
  const settings = saved(folder, 'settings.json')
  ok(settings.lightMode === 'on' && settings.downloadFolders[0].path === join(root, 'Comics', 'My mangas') && !settings.anilistToken && await page.evaluate(() => 'light' in document.documentElement.dataset), 'so are the settings, and they hold at once')
  ok(saved(folder, 'sites.json').sites[0].name === 'Silver Site' && saved(folder, 'reminders.json').works[0].id === 77 && existsSync(join(folder, 'covers', 'alpha-1_v1_0123456789.png')) && existsSync(join(folder, 'translations', `${HASH}.json`)), 'own sites, reminders, covers and translated chapters are there')
  ok(await page.evaluate(async () => (await window.mangaShelf.getWorkNames('Alpha', 'ar'))[0]?.written === 'ألدو' && (await window.mangaShelf.listSources()).some(({ name }) => name === 'Silver Site')), 'and in use: the names book answers, and the site can be browsed')
  ok(await page.evaluate(async (key) => (await window.mangaShelf.loadTranslation(key))?.pages[1][0].text === 'مرحبا', translationOf(join(root, 'Comics', 'My mangas'))), 'a chapter that was translated there has its Arabic here, although its file lies elsewhere')
  ok(await page.evaluate(async (key) => (await window.mangaShelf.loadMendedTranslation(key))?.pages[1][0].text === 'أهلا', translationOf(join(root, 'Comics', 'My mangas'))), 'with the bubble that was mended in it')
  ok(await page.evaluate(() => JSON.parse(localStorage.getItem('manga-shelf.novel') ?? '{}').size === 26 && localStorage.getItem('manga-shelf:site-art') === null), 'how novels look has come along, what is only loaded again has not')
  // The folder a downloader writes into is watched again: what lies in it is known and not new.
  books(join(root, 'Comics', 'My mangas', 'Beta'), 1, 5)
  ok(!!(await until(() => saved(folder).series[1].chapters.length === 5)), 'a new download arrives in its work')
  await sleep(800)
  const after = saved(folder)
  ok(after.series.length === 4 && after.series[0].chapters.length === 5 && after.series.every(({ chapters: list }) => list.every(({ variants }) => variants.length === 0)), `nothing came twice (${after.series.map(({ title, chapters: list }) => `${title} ${list.length}`).join(', ')})`)
  await page.click('.app-notice .icon-button')
  await page.locator('.series-card').filter({ hasText: 'Alpha' }).first().click()
  await page.waitForSelector('#spread .page-host canvas, [data-chapter]')
  if (await page.locator('#reader').count() === 0) await page.click('[data-chapter="4"]')
  await page.waitForSelector('#spread .page-host canvas')
  ok(true, 'and a chapter opens from its new place')
  // The chapter of the site that was saved: it opens without a connection, from its new folder.
  const delta = after.series[3].chapters[2]
  ok(delta.absolutePath === join(root, 'Comics', 'My mangas', 'Delta', 'Chapter 3') && saved(folder, 'saved-chapters.json').chapters[0].folder === delta.absolutePath, 'a chapter that was downloaded from a site belongs to its work, and is known where it lies now')
  await goHome(page)
  await page.locator('.series-card').filter({ hasText: 'Delta' }).first().click()
  await page.waitForSelector('[data-chapter="3"], .source-chapter-open')
  await page.locator('[data-chapter="3"], .source-chapter-open:has-text("Chapter 3")').first().click()
  ok(!!(await until(() => page.evaluate(() => [...document.querySelectorAll('#spread canvas, .source-reader-image')].some((shown) => (shown.naturalWidth || shown.width) > 0)))), 'and it opens without a connection')
  await goHome(page)
  await openSettings(page, 'library')
  await page.click('[data-testid=show-library-copies]')
  await sleep(500)
  ok(await page.locator('[data-testid=library-copy][data-why=replaced]').count() === 0, 'an app that was empty has no copy of nothing')
  await app.close()
}

/* 2) An app that is used: it adds, removes nothing, and the further place counts. */
if (!only || only === 2) {
  const root = join(TMP, 'Used PC')
  for (const [title, count] of [['Alpha', 6], ['Beta', 4], ['Mine', 2]]) books(join(root, 'Manga', title), count)
  if (!existsSync(join(OLD, 'away'))) for (const drive of ['E', 'F']) rmSync(join(OLD, drive), { recursive: true, force: true })
  const folder = userData('Used PC/data', {
    'library.json': library([work('new-1', 'Alpha', join(root, 'Manga', 'Alpha'), 6, { volumeMap: [6], volumeMapSource: 'known' }), work('mine-1', 'Mine', join(root, 'Manga', 'Mine'), 2)], {
      progress: { 'new-1': { chapterKey: '2', page: 5, variant: null, updatedAt: Date.now() }, 'mine-1': { chapterKey: '2', page: 2, variant: null, updatedAt: 7 } }, read: { 'new-1': ['1'] }
    }),
    'settings.json': { gpuAcceleration: false, autoLookupOnline: false, autoUpdate: false, lightMode: 'off' }
  })
  const { app, page } = await launchApp({ userData: folder, env: OFFLINE })
  await page.waitForSelector('.series-card')
  await openSettings(page, 'library')
  await answer(app, FILE)
  await page.click('[data-testid=bring-backup]')
  await looked(page)
  const said = await dialogText(page)
  ok(/It is added to what you have, and nothing is removed\. In series you already have, the later reading progress is kept\./.test(said), `it says what will happen: "${words(await page.textContent('[data-testid=backup-what]'))}"`)
  ok(await page.locator('[data-testid=backup-folder][data-found=true]').count() === 1 && /BetaNow in/.test(said), 'the neighbour of a work that is here is found without a question')
  await page.waitForTimeout(400)
  await shot(page, 'backup-used-app')
  const notice = await bring(page)
  ok(/^Restored: 3 series were added and 1 series has more progress than before\. What you had before is kept/.test(notice), `it says what came: "${notice.slice(0, 190)}"`)
  const now = saved(folder)
  ok(now.series.map(({ id }) => id).join() === 'new-1,mine-1,beta-1,gamma-1,delta-1' && now.series[0].chapters.length === 6 && now.series[0].volumeMap[0] === 6, `the works that were here are as they were (${now.series.map(({ title }) => title).join(', ')})`)
  ok(now.progress['new-1'].chapterKey === '4' && now.progress['new-1'].page === 3 && now.progress['mine-1'].page === 2 && now.read['new-1'].join() === '1,2,3' && now.bookmarks['new-1'].length === 1, 'the further place counts, and all marks are put together')
  ok(saved(folder, 'settings.json').lightMode === 'off', 'what was chosen here stays')
  await openSettings(page, 'library')
  await page.click('[data-testid=show-library-copies]')
  const copy = page.locator('[data-testid=library-copy][data-why=replaced]')
  await copy.waitFor()
  await copy.locator('[data-testid=library-copy-choose]').click()
  await page.click('[data-testid=library-copy-confirm]')
  ok(!!(await until(() => saved(folder).series.length === 2 && saved(folder).progress['new-1'].chapterKey === '2')), 'and it can be taken back')
  // Once more, and this time the file is dropped on the window.
  await goHome(page)
  await page.waitForSelector('.series-card')
  const cdp = await page.context().newCDPSession(page)
  for (const type of ['dragEnter', 'dragOver', 'drop']) { await cdp.send('Input.dispatchDragEvent', { type, x: 600, y: 400, data: { items: [], files: [FILE], dragOperationsMask: 1 } }); await sleep(200) }
  await looked(page)
  ok(/In series you already have/.test(await dialogText(page)) && await page.locator('#add-dialog[open]').count() === 0, 'a backup that is dropped on the window is opened, and not looked through for comics')
  await page.keyboard.press('Escape')
  await sleep(300)
  ok(saved(folder).series.length === 2, 'and whoever closes the dialog has changed nothing')
  await app.close()
}

/* 3) Files that are not as they should be. Nothing is changed by any of them. */
if (!only || only === 3) {
  const folder = userData('Bad files/data')
  const at = (name) => join(TMP, 'Bad files', name)
  const whole = readFileSync(FILE)
  writeFileSync(at('photo.mangashelf'), makePng(40, 40))
  writeFileSync(at('comic.mangashelf'), makeZip([{ name: '1.png', data: makePng(40, 40) }]))
  const about = (extra) => ({ name: 'backup.json', data: Buffer.from(JSON.stringify({ app: 'Manga Shelf', format: 1, version: '1.9.6', savedAt: Date.now(), ...extra })) })
  const books1 = { name: 'library.json', data: readFileSync(join(OLD, 'data', 'library.json')) }
  writeFileSync(at('tomorrow.mangashelf'), makeZip([about({ format: 2 }), books1]))
  writeFileSync(at('newer.mangashelf'), makeZip([about({ version: '7.1.0' }), books1, { name: 'galaxies.json', data: Buffer.from('{}') }]))
  writeFileSync(at('broken.mangashelf'), makeZip([about(), { name: 'library.json', data: Buffer.from('{"version":1,"series":[') }]))
  writeFileSync(at('cut.mangashelf'), whole)
  truncateSync(at('cut.mangashelf'), whole.indexOf('covers/alpha-1') + 80)
  const { app, page } = await launchApp({ userData: folder, env: OFFLINE })
  await page.waitForSelector('[data-testid=welcome-backup]')
  let before = ''
  /** What is said about this file. The words about the one before stand there until it was looked at, so no two in a row may get the same. */
  const tried = async (name) => {
    await answer(app, at(name))
    await page.click(await page.locator('#bring-back-dialog[open] [data-testid=backup-other]').count() ? '[data-testid=backup-other]' : '[data-testid=welcome-backup]')
    await page.waitForFunction((old) => { const now = document.querySelector('#bring-back-dialog[open] [role=alert]')?.textContent; return !!now && now !== old }, before)
    before = await page.textContent('#bring-back-dialog [role=alert]')
    return words(before)
  }
  for (const [name, says] of [['photo.mangashelf', /^This is not a backup of Manga Shelf\./], ['tomorrow.mangashelf', /^A newer Manga Shelf made this backup.*Updates/], ['comic.mangashelf', /^This is not a backup/], ['broken.mangashelf', /^This backup is damaged.*Try an older one/]]) {
    const said = await tried(name)
    ok(says.test(said), `${name}: "${said}"`)
    if (name === 'broken.mangashelf') await shot(page, 'backup-damaged')
  }
  await page.keyboard.press('Escape')
  await page.waitForSelector('#bring-back-dialog[open]', { state: 'detached' }).catch(() => {})
  const doubt = async (name) => {
    await answer(app, at(name))
    await page.click('[data-testid=welcome-backup]')
    await looked(page)
    return words(await page.textContent('[data-testid=backup-doubt]'))
  }
  const newer = await doubt('newer.mangashelf')
  ok(/Manga Shelf 7\.1\.0, a newer version/.test(newer), `one of a newer version opens as far as it is understood, and says so: "${newer}"`)
  await page.keyboard.press('Escape')
  const cut = await doubt('cut.mangashelf')
  ok(/The end of this file is missing, and with it 1 cover\. The rest can be restored\./.test(cut), `one that was cut off says what is missing: "${cut}"`)
  await page.waitForTimeout(300)
  await shot(page, 'backup-cut-off')
  ok(!existsSync(join(folder, 'library.json')), 'until here nothing was changed')
  const notice = await bring(page)
  ok(/1 cover was missing or damaged in the file\./.test(notice) && saved(folder).series.length === 4, `and gives back everything else: "${notice}"`)
  await app.close()

  // The only library here is damaged, and there is no copy of it: a backup is the way out.
  const ruined = userData('Ruined/data', { 'library.json': '{"version":1,"series":[{"id":"x"' })
  const second = await launchApp({ userData: ruined, env: OFFLINE })
  await second.page.waitForSelector('#recovery-bring-backup')
  await answer(second.app, FILE)
  await second.page.click('#recovery-bring-backup')
  await looked(second.page)
  await second.page.waitForTimeout(300)
  await shot(second.page, 'backup-recovery')
  await bring(second.page)
  await second.page.waitForSelector('.series-card')
  ok(saved(ruined).series.length === 4 && names(ruined, 'library.json.corrupt').length === 1, 'a library that nobody can read is replaced by the backup, and kept beside it')
  await second.app.close()
}

/* 4) The one that is made every week. */
if (!only || only === 4) {
  const copies = join(TMP, 'Cloud', 'Copies')
  mkdirSync(copies, { recursive: true })
  books(join(TMP, 'Cloud', 'Manga', 'Alpha'), 2)
  const folder = userData('Cloud/data', { 'library.json': library([work('alpha-1', 'Alpha', join(TMP, 'Cloud', 'Manga', 'Alpha'), 2)]) })
  let { app, page } = await launchApp({ userData: folder, env: OFFLINE })
  await page.waitForSelector('.series-card')
  await openSettings(page, 'library')
  ok(words(await page.textContent('[data-testid=weekly-backup-path]')) === 'Off', 'nobody gets backups unasked')
  await answer(app, join(TMP, 'Cloud', 'Manga', 'Alpha'))
  await page.click('[data-testid=choose-weekly-backup]')
  await page.waitForSelector('[data-testid=weekly-backup] [role=alert]')
  ok(/outside your series folders/.test(await page.textContent('[data-testid=weekly-backup] [role=alert]')) && names(join(TMP, 'Cloud', 'Manga', 'Alpha')).length === 2, 'nothing is written into a folder of manga')
  await answer(app, copies)
  await page.click('[data-testid=choose-weekly-backup]')
  await page.waitForSelector('[data-testid=weekly-backup-last]')
  ok(!!(await until(() => inSight(page, '[data-testid=weekly-backup-last]'))), 'its day comes into sight')
  await shot(page, 'backup-weekly')
  const [first] = names(copies)
  ok(/^Manga Shelf \d{4}-\d{2}-\d{2}\.mangashelf$/.test(first) && names(copies).length === 1, `the first one is made at once: ${first}, "${words(await page.textContent('[data-testid=weekly-backup-last]'))}"`)
  await app.close()
  // A week later. The app only has to be open for a moment.
  const notes = saved(folder, 'weekly-backup.json')
  const week = 7 * 24 * 60 * 60_000
  writeFileSync(join(folder, 'weekly-backup.json'), JSON.stringify({ ...notes, last: { ...notes.last, at: Date.now() - week }, made: ['Manga Shelf 2026-01-01.mangashelf'] }))
  for (const day of ['2026-01-01', '2025-12-25']) writeFileSync(join(copies, `Manga Shelf ${day}.mangashelf`), 'an older one')
  ;({ app, page } = await launchApp({ userData: folder, env: OFFLINE }))
  await page.waitForSelector('.series-card')
  const start = Date.now()
  ok(!!(await until(() => names(copies).length === 4 && !names(copies, '~').length, 70000)), `the next one is made by itself, ${Math.round((Date.now() - start) / 1000)} s after the start (${names(copies).join(', ')})`)
  await app.close()
  // The drive is not there any more, and that for a month.
  const late = saved(folder, 'weekly-backup.json')
  writeFileSync(join(folder, 'weekly-backup.json'), JSON.stringify({ ...late, last: { ...late.last, at: Date.now() - 5 * week } }))
  rmSync(copies, { recursive: true })
  ;({ app, page } = await launchApp({ userData: folder, env: OFFLINE }))
  await page.waitForSelector('.series-card')
  await page.waitForSelector('[data-testid=notice]:has-text("weekly backup")', { timeout: 70000 }).catch(() => {})
  const told = words(await page.textContent('[data-testid=notice]').catch(() => ''))
  await shot(page, 'backup-weekly-notice')
  ok(/^No weekly backup has been made since \w+ \d+\. The backup folder was not found\. Connect the drive, or choose another folder\./.test(told), `nobody is left to believe in it: "${told}"`)
  await page.click('[data-testid=notice-action]')
  await page.waitForSelector('[data-testid=weekly-backup-last]')
  ok(/The next one could not be made\. The backup folder was not found\. It is tried again every hour\./.test(await page.textContent('[data-testid=weekly-backup-last]')), 'and the way leads to where it is chosen')
  await page.waitForTimeout(700)
  await page.locator('[data-testid=weekly-backup]').scrollIntoViewIfNeeded()
  await shot(page, 'backup-weekly-problem')
  await page.click('[data-testid=weekly-backup] button:has-text("Turn off")')
  ok(!!(await until(async () => words(await page.textContent('[data-testid=weekly-backup-path]')) === 'Off')) && !saved(folder, 'settings.json').weeklyBackupFolder, 'it can be switched off')
  await app.close()
}

/* 5) A hundred megabytes, and a disk that is full. */
if (!only || only === 5) {
  const count = 210
  const covers = Object.fromEntries(Array.from({ length: count }, (_, index) => [`covers/big-1_v${index + 1}_0123456789.jpg`, jpeg(index + 3, 480_000)]))
  const folder = userData('Large/data', {
    'library.json': library([work('big-1', 'Large', join(TMP, 'Large', 'Manga'), 3, { customCovers: Object.fromEntries(Array.from({ length: count }, (_, index) => [String(index + 1), `big-1_v${index + 1}_0123456789.jpg`])) })]), ...covers
  })
  books(join(TMP, 'Large', 'Manga'), 3)
  const file = join(TMP, 'Large', 'large.mangashelf')
  const { app, page } = await launchApp({ userData: folder, env: OFFLINE })
  await page.waitForSelector('.series-card')
  await openSettings(page, 'library')
  await page.waitForSelector('[data-testid=save-backup]')
  await answer(app, file)
  /** How long the app takes at most to answer while something is going on. */
  const pulse = (onPage) => { let worst = 0; let on = true; const run = (async () => { while (on) { const start = Date.now(); await onPage.evaluate(() => window.mangaShelf.getSettings().then(() => true)).catch(() => {}); worst = Math.max(worst, Date.now() - start); await sleep(15) } })(); return async () => { on = false; await run; return worst } }
  const free = (bytes) => app.evaluate((_electron, given) => { const { promises } = process.getBuiltinModule('fs'); promises.real ??= promises.statfs; promises.statfs = given === null ? promises.real : async () => ({ bavail: given, bsize: 1 }) }, bytes)
  await free(12_000_000)
  await page.click('[data-testid=save-backup]')
  await page.waitForSelector('[data-testid=backup] [role=alert]')
  const full = words(await page.textContent('[data-testid=backup] [role=alert]'))
  ok(/^The backup needs 101 MB, and only 12 MB is free there\./.test(full) && !existsSync(file) && !!(await until(() => inSight(page, '[data-testid=backup] [role=alert]'))), `a full disk is told with numbers, before anything is written, and where it is seen: "${full}"`)
  await shot(page, 'backup-no-room')
  await free(null)
  let stop = pulse(page)
  let start = Date.now()
  await page.click('[data-testid=save-backup]')
  await page.waitForSelector('[data-testid=backup-saved]', { timeout: 60000 })
  const took = Date.now() - start
  let worst = await stop()
  ok(statSync(file).size > 100_000_000 && worst < 500, `${Math.round(statSync(file).size / 1e6)} MB are written and read back in ${(took / 1000).toFixed(1)} s, and the app answers all the while (${worst} ms at most)`)
  // Closed in the middle of the next one, on a drive that is slow. The one from before is not touched by it.
  const before = statSync(file).mtimeMs
  await app.evaluate(async () => {
    const handle = await process.getBuiltinModule('fs').promises.open(process.execPath)
    const kind = Object.getPrototypeOf(handle)
    await handle.close()
    const real = kind.appendFile
    kind.appendFile = async function (...given) { await new Promise((done) => setTimeout(done, 25)); return real.apply(this, given) }
  })
  await page.click('[data-testid=save-backup]')
  const half = join(TMP, 'Large', '~large.mangashelf.tmp')
  const began = await until(() => existsSync(half) && statSync(half).size > 1_000_000)
  const share = /Saving… \d+%/.exec(await page.textContent('[data-testid=backup]'))?.[0]
  await shot(page, 'backup-writing')
  await app.close()
  ok(began && share && !existsSync(half) && statSync(file).mtimeMs === before, `the app was closed at "${share}": half a backup does not stay, and the one from before is as it was`)

  const target = join(TMP, 'Large', 'new')
  const next = await launchApp({ userData: target, env: OFFLINE })
  await next.page.waitForSelector('[data-testid=welcome-backup]')
  await answer(next.app, file)
  start = Date.now()
  await next.page.click('[data-testid=welcome-backup]')
  await looked(next.page)
  const opened = Date.now() - start
  // Full in the middle: after thirty covers.
  await next.app.evaluate(async () => {
    const handle = await process.getBuiltinModule('fs').promises.open(process.execPath)
    const kind = Object.getPrototypeOf(handle)
    await handle.close()
    const real = kind.writeFile
    let left = 30
    kind.writeFile = async function (data, ...rest) {
      if (data.length > 400_000 && left-- <= 0) throw Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' })
      return real.call(this, data, ...rest)
    }
    process.restoreWrite = () => { kind.writeFile = real }
  })
  await next.page.click('[data-testid=backup-bring]')
  await next.page.waitForSelector('#bring-back-dialog [role=alert]')
  ok(/The disk is full/.test(await next.page.textContent('#bring-back-dialog [role=alert]')) && readdirSync(join(target, 'covers')).length === 0 && !existsSync(join(target, 'library.json')), 'a disk that is full in the middle leaves nothing behind')
  await next.app.evaluate(() => { process.restoreWrite() })
  stop = pulse(next.page)
  start = Date.now()
  await bring(next.page)
  const back = Date.now() - start
  worst = await stop()
  ok(readdirSync(join(target, 'covers')).length === count && saved(target).series.length === 1, `then all of it comes back: opened in ${opened} ms, brought back in ${(back / 1000).toFixed(1)} s`)
  await next.app.close()
}

/* 6) The old PC still has 1.9.5, which makes no backups. Whoever has its data folder has everything all the same. */
if (!only || only === 6) {
  const old = oldPc()
  const state = () => JSON.stringify(readdirSync(old, { recursive: true }).sort().map((name) => { const { size, mtimeMs } = statSync(join(old, name)); return [name, size, mtimeMs] }))
  const before = state()
  const folder = join(TMP, 'After 1.9.5', 'data')
  const { app, page } = await launchApp({ userData: folder, env: OFFLINE })
  await page.waitForSelector('[data-testid=welcome-backup]')
  await answer(app, join(old, 'library.json'))
  await page.click('[data-testid=welcome-backup]')
  await looked(page)
  ok(/4 series · 19 chapters · 1 bookmark · 1 followed series · 1 site · 1 reminder · 1 cover/.test(await dialogText(page)), 'its library.json is taken for a backup, with what lies beside it')
  const notice = await bring(page)
  await page.waitForSelector('.series-card')
  const settings = saved(folder, 'settings.json')
  ok(saved(folder).series.length === 4 && existsSync(join(folder, 'covers', 'alpha-1_v1_0123456789.png')) && saved(folder, 'sites.json').sites.length === 1 && settings.lightMode === 'on', 'works, covers, sites and settings come out of it')
  ok(!settings.anilistToken && !settings.comicVineKey && !settings.anilistUserName && /Sign in to AniList and ComicVine again/.test(notice), 'and never a sign-in, which would not work here anyway')
  ok(state() === before, 'nothing is changed in the old folder')
  await app.close()
}

/* 7) Brought back before the manga was copied. The same file finds its folders later. */
if (!only || only === 7) {
  const root = join(TMP, 'Early')
  const titles = ['Alpha', 'Beta', 'Gamma']
  const covers = Array.from({ length: 40 }, (_, index) => `alpha-1_v${index + 1}_0123456789.jpg`)
  const file = join(root, 'early.mangashelf')
  mkdirSync(root, { recursive: true })
  writeFileSync(file, makeZip([
    { name: 'backup.json', data: Buffer.from(JSON.stringify({ app: 'Manga Shelf', format: 1, version: '1.9.6', savedAt: Date.now() })) },
    { name: 'library.json', data: Buffer.from(JSON.stringify(library(titles.map((title) => work(`${title.toLowerCase()}-1`, title, join(root, 'E', title), 4,
      title === 'Alpha' ? { customCovers: Object.fromEntries(covers.map((name, index) => [String(index + 1), name])) } : {})), { read: { 'alpha-1': ['1', '2'] } }))) },
    ...covers.map((name, index) => ({ name: `covers/${name}`, data: jpeg(index + 3, 9000) }))
  ]))
  const folder = userData('Early/data')
  const { app, page } = await launchApp({ userData: folder, env: OFFLINE })
  await page.waitForSelector('[data-testid=welcome-backup]')
  // A slow drive, so that there is time to press something.
  await app.evaluate(async () => {
    const handle = await process.getBuiltinModule('fs').promises.open(process.execPath)
    const kind = Object.getPrototypeOf(handle)
    await handle.close()
    const real = kind.writeFile
    kind.writeFile = async function (...given) { await new Promise((done) => setTimeout(done, 40)); return real.apply(this, given) }
  })
  await answer(app, file)
  await page.click('[data-testid=welcome-backup]')
  await looked(page)
  await page.evaluate(() => { window.before = true })
  await page.click('[data-testid=backup-bring]')
  await page.waitForFunction(() => /Restoring… \d+%/.test(document.querySelector('[data-testid=backup-bring]')?.textContent ?? ''))
  for (let press = 0; press < 3; press++) { await page.keyboard.press('Escape'); await sleep(100) }
  const state = await page.evaluate(() => ({ open: !!document.querySelector('#bring-back-dialog[open]'), cross: document.querySelector('#bring-back-dialog .icon-button').disabled, same: !!window.before }))
  await shot(page, 'backup-restoring')
  ok(state.open && state.cross && state.same, 'nobody goes on in the app while it is brought back: what is done meanwhile would not be kept')
  await page.waitForFunction(() => !window.before && !!document.querySelector('.app-notice'), null, { timeout: 60000 })
  await page.waitForSelector('.card-missing')
  ok(await page.locator('.card-missing').count() === 3, 'the works are there, and say that their folders are not')
  // The manga is copied, and lies elsewhere here.
  for (const title of titles) books(join(root, 'D', 'Comics', title), 4)
  await openSettings(page, 'library')
  await page.click('[data-testid=bring-backup]')
  await looked(page)
  ok(/Alpha, Beta and GammaNot found\. Was in/.test(await dialogText(page)), 'the same file asks for the folder once more')
  await answer(app, join(root, 'D', 'Comics'))
  await showFolder(page)
  await page.waitForTimeout(300)
  await shot(page, 'backup-later')
  const notice = await bring(page)
  ok(/^Restored: 3 series have their folder again\./.test(notice), `and says what came of it: "${notice.slice(0, 120)}"`)
  await page.waitForSelector('.series-card')
  await sleep(800)
  const now = saved(folder)
  ok(await page.locator('.card-missing').count() === 0 && now.series.length === 3 && now.series.every(({ rootPath }) => rootPath.startsWith(join(root, 'D', 'Comics'))) && now.read['alpha-1'].join() === '1,2', 'every work has its folder, and is there once with its marks')
  await page.click('.app-notice .icon-button')
  await page.locator('.series-card').filter({ hasText: 'Beta' }).first().click()
  await page.waitForSelector('#spread .page-host canvas, [data-chapter]')
  if (await page.locator('#reader').count() === 0) await page.click('[data-chapter="1"]')
  await page.waitForSelector('#spread .page-host canvas')
  ok(true, 'and a chapter opens')
  await app.close()
}
if (existsSync(TMP)) rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
