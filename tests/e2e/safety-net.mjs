// What protects a library besides damage: another version of the app, a mistake that is noticed late, a folder that is
// empty or gone for a while, a data folder that cannot be written, and sites that mean no good. Everything lives in .tmp.
// node safety-net.mjs [number]: only that part.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import electronPath from 'electron'
import { makePng, makeZip } from './fixtures.mjs'
import { cleanEnv, goHome, launchApp, openSettings, ROOT, shot } from './harness.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
const only = Number(process.argv[2]) || 0
const TMP = resolve(ROOT, '.tmp/safety-net')
rmSync(TMP, { recursive: true, force: true })
const SETTINGS = JSON.stringify({ gpuAcceleration: false, autoLookupOnline: false, autoUpdate: false })
const words = (text) => (text ?? '').replace(/\s+/g, ' ').trim()
const until = async (test, ms = 12000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) { const value = await test(); if (value) return value } return null }

/** A folder with small archives, and the library entry for it. */
function work(id, title, folder, chapters, extra = {}) {
  mkdirSync(folder, { recursive: true })
  const page = makePng(300, 450)
  for (let number = 1; number <= chapters; number++) writeFileSync(join(folder, `ch${number}.cbz`), makeZip([1, 2, 3, 4, 5, 6].map((name) => ({ name: `${name}.png`, data: page }))))
  return {
    id, title, rootPath: folder, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1,
    chapters: Array.from({ length: chapters }, (_, index) => ({ key: String(index + 1), number: index + 1, label: `Chapter ${index + 1}`, file: `ch${index + 1}.cbz`, kind: 'zip', pageCount: 6, variants: [] })), ...extra
  }
}
const library = (series, extra = {}) => ({ version: 1, series, progress: {}, read: {}, bookmarks: {}, readerPrefs: { mode: 'single', fit: 'height', zoom: 1 }, followed: [], generation: 3, savedAt: Date.now() - 3_600_000, seriesCount: series.length, ...extra })
function userData(name, files) {
  const folder = join(TMP, name)
  mkdirSync(folder, { recursive: true })
  for (const [file, content] of Object.entries({ 'settings.json': SETTINGS, ...files })) writeFileSync(join(folder, file), typeof content === 'string' ? content : JSON.stringify(content))
  return folder
}
const saved = (folder, file = 'library.json') => JSON.parse(readFileSync(join(folder, file), 'utf8'))
const names = (folder, start) => readdirSync(folder).filter((name) => name.startsWith(start))

/* 1) A library a newer version saved: left alone, not called damaged, and the way on is the update. */
if (!only || only === 1) {
  const installer = Buffer.from('A fake test payload. The test never executes it.')
  const manifest = `version: 99.0.0\nfiles:\n  - url: setup.exe\n    sha512: ${createHash('sha512').update(installer).digest('base64')}\n    size: ${installer.length}\nreleaseDate: '2026-12-24T00:00:00.000Z'\n`
  const feed = createServer((request, response) => response.end(request.url.startsWith('/latest.yml') ? manifest : installer))
  await new Promise((done) => feed.listen(0, '127.0.0.1', done))
  const text = JSON.stringify({ ...library([work('mine-1', 'Mine', join(TMP, 'newer-books'), 3)]), version: 2, shelves: [{ name: 'New' }] })
  const folder = userData('newer', { 'library.json': text, 'library.json.bak': text, 'library.before-99.0.0.json': library([work('mine-1', 'Mine', join(TMP, 'newer-books'), 3)]), 'test-app-update.yml': 'updaterCacheDirName: manga-shelf-e2e-safety\n' })
  const { app, page } = await launchApp({ userData: folder, env: { MANGA_SHELF_TEST_UPDATE_FEED: `http://127.0.0.1:${feed.address().port}/`, MANGA_SHELF_TEST_UPDATE_STARTUP_MS: '600000' } })
  await page.waitForSelector('#library-recovery')
  const screen = words(await page.textContent('#library-recovery'))
  ok(/saved by a newer Manga Shelf/.test(screen) && !/damaged|empty library/i.test(screen), `the window says why the library does not open: "${screen.slice(0, 170)}"`)
  ok(await page.locator('.series-card').count() === 0, 'no empty shelf is shown in its place')
  await shot(page, 'safety-newer-library')
  await page.click('#get-update')
  ok(!!(await until(async () => /Update ready · Version 99\.0\.0/.test(words(await page.textContent('[data-testid=update-needed]'))))), `one button gets the update: "${words(await page.textContent('[data-testid=update-needed]'))}"`)
  ok(readFileSync(join(folder, 'library.json'), 'utf8') === text && readFileSync(join(folder, 'library.json.bak'), 'utf8') === text && names(folder, 'library.json.corrupt').length === 0, 'the files are where they were, unchanged')
  await page.click('#recovery-older-copy')
  await page.click('[data-testid=library-copy-choose]')
  await page.click('[data-testid=library-copy-confirm]')
  await page.waitForSelector('.series-card')
  ok(saved(folder, names(folder, 'library.replaced-')[0]).version === 2, 'whoever stays on the old version can use an older copy; the newer file is kept')
  await app.close()
  feed.close()
}

/* 2) Fields a newer version added survive an evening in this one. */
if (!only || only === 2) {
  const own = work('mine-1', 'Mine', join(TMP, 'fields-books'), 3, { mood: 'dark', shelves: ['Favourites'] })
  own.chapters[0].season = 2
  delete own.chapters[1].kind // An older version did not know the word for it.
  const folder = userData('fields', { 'library.json': library([own], { collections: [{ name: 'To read', works: ['mine-1'] }], novelPrefs: { size: 18 } }) })
  const before = readFileSync(join(folder, 'library.json'), 'utf8')
  const { app, page } = await launchApp({ userData: folder })
  await page.click('.series-card')
  await page.click('[data-chapter="2"]')
  await page.waitForSelector('#spread .page-host canvas')
  ok(true, 'a chapter that lost its kind opens: its name says what it is')
  for (let turn = 0; turn < 4; turn++) { await page.keyboard.press('ArrowLeft'); await sleep(400) }
  await until(() => saved(folder).progress['mine-1']?.page > 3)
  await app.close()
  const now = saved(folder)
  ok(now.series[0].mood === 'dark' && now.series[0].shelves?.[0] === 'Favourites' && now.series[0].chapters[0].season === 2 && now.collections?.length === 1 && now.novelPrefs?.size === 18, 'what a newer version added is still there after reading')
  const version = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')).version
  ok(readFileSync(join(folder, `library.before-${version}.json`), 'utf8') === before, `the library as it was before version ${version} is kept`)
  const copies = names(folder, 'library.json.bak').map((name) => saved(folder, name).progress['mine-1']?.page ?? 0)
  ok(copies.length === 1 && copies[0] === 0, `four page turns did not push the older state out of the copies (${copies.join(', ')})`)
  ok(names(folder, 'library.day-').length === 1, 'the day has its own copy')
}

/* 2b) New words in fields this version knows are no damage, and nothing weeks old takes the place of a whole library. */
if (!only || only === 2) {
  const works = [work('one-1', 'Old Work', join(TMP, 'words-one'), 3), work('two-1', 'Work of this month', join(TMP, 'words-two'), 5, { volumeMap: [3, 2], volumeMapSource: 'oracle', readingDirection: 'vertical' })]
  works[1].chapters.splice(1, 0, { key: '1.5', number: 1.5, label: 'Announced', announced: '2027-01-01' })
  const now = library(works, { generation: 900, savedAt: Date.now() - 60_000, progress: { 'two-1': { chapterKey: '4', page: 5, variant: null, updatedAt: Date.now() } } })
  const old = library(works.slice(0, 1), { generation: 12, savedAt: Date.now() - 20 * 86_400_000 })
  const folder = userData('words', { 'library.json': now, 'library.json.bak': now, 'library.before-1.0.0.json': old })
  let { app, page } = await launchApp({ userData: folder })
  await page.waitForSelector('.series-card >> nth=1')
  ok(await page.locator('.series-card').count() === 2 && names(folder, 'library.json.corrupt').length === 0, 'a library with words of a later version opens, with all its works')
  await page.locator('.series-card').filter({ hasText: 'Old Work' }).click()
  await page.click('[data-chapter="1"]')
  await page.waitForSelector('#spread .page-host canvas')
  for (let turn = 0; turn < 2; turn++) { await page.keyboard.press('ArrowLeft'); await sleep(400) }
  await until(() => saved(folder).progress['one-1']?.page > 1)
  await app.close()
  const second = saved(folder).series[1]
  ok(second.volumeMapSource === 'oracle' && second.readingDirection === 'vertical' && second.chapters[1].announced === '2027-01-01', 'and they are all still there after reading')

  const broken = userData('frame', { 'library.json': { ...library(works), seriesCount: 9 }, 'library.before-1.0.0.json': old })
  ;({ app, page } = await launchApp({ userData: broken }))
  await page.waitForSelector('#library-recovery')
  await page.click('#recovery-check-again')
  await sleep(600)
  ok(await page.locator('.series-card').count() === 0 && saved(broken).seriesCount === 9, 'a library that cannot be used is not replaced by one that is weeks old')
  await page.click('#recovery-older-copy')
  await page.waitForSelector('[data-testid=library-copy]')
  await shot(page, 'safety-damaged-older-copies')
  await page.click('[data-testid=library-copy-choose]')
  await page.click('[data-testid=library-copy-confirm]')
  await page.waitForSelector('.series-card')
  ok(saved(broken).series.length === 1, 'the person can choose that')
  await app.close()
}

/* 3) Go back to an older copy: a list, a question, and the present state kept. */
if (!only || only === 3) {
  const works = [work('one-1', 'First Work', join(TMP, 'copy-one'), 3), work('two-1', 'Second Work', join(TMP, 'copy-two'), 5)]
  const folder = userData('copies', {
    'library.json': library([works[0]], { read: { 'one-1': ['1', '2', '3'] }, generation: 9, savedAt: Date.now() }),
    'library.day-2026-12-20.json': library(works, { generation: 4, savedAt: new Date(2026, 11, 20, 21, 40).getTime() }),
    'library.day-2026-12-21.json': '{"version":1,"ser'
  })
  const { app, page } = await launchApp({ userData: folder })
  await page.waitForSelector('.series-card')
  await openSettings(page, 'library')
  await page.click('[data-testid=show-library-copies]')
  await page.waitForSelector('[data-testid=library-copy]')
  const row = page.locator('[data-testid=library-copy]').filter({ hasText: '2 works' })
  ok(/Sunday, December 20, 2026, 9:40 PM ?2 works · 8 chapters/.test(words(await row.textContent())), `a copy is named by its day and what is in it: "${words(await row.textContent())}"`)
  await row.locator('[data-testid=library-copy-choose]').click()
  const question = words(await row.locator('.set-confirm').textContent())
  ok(/kept as a copy for at least two weeks, so you can come back/.test(question), `it asks first: "${question}"`)
  await row.scrollIntoViewIfNeeded()
  await shot(page, 'safety-library-copies')
  ok(saved(folder).series.length === 1, 'and nothing has happened until then')
  await page.click('[data-testid=library-copy-confirm]')
  await page.waitForSelector('[data-testid=notice]')
  ok(/as it was on Sunday, December 20, 2026/.test(words(await page.textContent('[data-testid=notice]'))), `it says what happened: "${words(await page.textContent('[data-testid=notice]'))}"`)
  await goHome(page)
  await page.waitForSelector('.series-card >> nth=1')
  ok(await page.locator('.series-card').count() === 2, 'both works of that day are on the shelf again')
  const replaced = names(folder, 'library.replaced-')
  ok(replaced.length === 1 && saved(folder, replaced[0]).read['one-1'].length === 3, 'what was there before is kept')
  await openSettings(page, 'library')
  await page.click('[data-testid=show-library-copies]')
  await page.waitForSelector('[data-why=replaced]')
  ok(await page.locator('[data-why=day] [data-testid=library-copy-open]').count() === 1, 'the list says which copy is open now')
  await page.locator('[data-why=replaced] [data-testid=library-copy-choose]').click()
  await page.click('[data-testid=library-copy-confirm]')
  ok(!!(await until(() => saved(folder).series.length === 1)), 'and it can be taken back the same way')
  await app.close()
}

/* 3b) Somebody looks for the right day, one copy after the other; and the library is saved while the list is on the screen. */
if (!only || only === 3) {
  const works = Array.from({ length: 8 }, (_, index) => work(`w${index}-1`, `Work ${index + 1}`, join(TMP, `look-${index}`), 2))
  const day = (number, count) => library(works.slice(0, count), { generation: 10 + number, savedAt: new Date(2026, 11, number, 21, 0).getTime() })
  const folder = userData('look', {
    'library.json': library(works.slice(0, 7), { generation: 99, savedAt: Date.now() - 1000, read: { 'w6-1': ['1', '2'] } }),
    // From before a work was taken out, 25 minutes ago.
    'library.json.bak': library(works, { generation: 90, savedAt: Date.now() - 25 * 60_000 }),
    ...Object.fromEntries([20, 21, 22, 23].map((number, index) => [`library.day-2026-12-${number}.json`, day(number, index + 1)]))
  })
  const before = Date.now() / 1000 - 25 * 60
  utimesSync(join(folder, 'library.json.bak'), before, before)
  const { app, page } = await launchApp({ userData: folder })
  const goTo = async (words, meanwhile) => {
    await openSettings(page, 'library')
    await page.click('[data-testid=show-library-copies]')
    const row = page.locator('[data-testid=library-copy]').filter({ hasText: words })
    await row.locator('[data-testid=library-copy-choose]').click()
    await meanwhile?.()
    await page.click('[data-testid=library-copy-confirm]')
    await page.waitForSelector('[data-testid=notice]:has-text("Your library is as it was")')
    await sleep(700)
    await goHome(page)
    await page.waitForSelector('.series-card')
    return saved(folder).series.length
  }
  await page.waitForSelector('.series-card')
  const steps = []
  for (const number of [23, 22, 21, 20, 23]) steps.push(await goTo(`December ${number}, 2026`))
  ok(steps.join() === '4,3,2,1,4', `one copy after the other can be looked at (${steps.join(', ')} works)`)
  const kept = names(folder, 'library.replaced-').map((name) => saved(folder, name))
  ok(kept.some((copy) => copy.series.length === 7 && copy.read['w6-1']?.length === 2), `what was there before the first step is still kept (${kept.map((copy) => copy.series.length).join(', ')} works)`)
  ok(await goTo('7 works') === 7, 'and is found again in the list')
  // A new chapter arrives in a folder after the copy was chosen: the library is saved, and the copies move on.
  const chosen = await goTo('8 works', async () => {
    copyFileSync(join(works[0].rootPath, 'ch1.cbz'), join(works[0].rootPath, 'ch3.cbz'))
    await until(() => saved(folder).series[0].chapters.length === 3)
  })
  ok(chosen === 8, `the copy that was chosen is the one that comes, although the copies have moved on (${chosen} works)`)
  await openSettings(page, 'library')
  await page.click('[data-testid=show-library-copies]')
  await page.locator('[data-testid=library-copy]').filter({ hasText: 'December 21, 2026' }).locator('[data-testid=library-copy-choose]').click()
  rmSync(join(folder, 'library.day-2026-12-21.json'))
  await page.click('[data-testid=library-copy-confirm]')
  await page.waitForSelector('[data-testid=library-copies-list] [role=alert]')
  await sleep(300)
  await shot(page, 'safety-copy-is-gone')
  const list = words(await page.textContent('[data-testid=library-copies-list]'))
  ok(/That copy is no longer there\. Your library was not changed\./.test(list) && !/December 21/.test(list) && saved(folder).series.length === 8, 'a copy that is gone by then is not replaced by another: the window says so and shows what is left')
  await app.close()
}

/* 4) A folder that is empty for a moment, and a drive that is plugged in after the start. */
if (!only || only === 4) {
  const books = join(TMP, 'emptied-books')
  const aside = join(TMP, 'emptied-aside')
  const away = join(TMP, 'away', 'Late')
  const enlarged = join(TMP, 'enlarged')
  const own = work('mine-1', 'Mine', books, 5)
  own.chapters = own.chapters.map((chapter) => {
    const folder = join(enlarged, chapter.label)
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, '001.jpg'), makePng(300, 450))
    return { ...chapter, variants: [{ name: 'upscaled', file: chapter.label, kind: 'images', absolutePath: folder, pageCount: 1 }] }
  })
  const late = work('late-1', 'Late', away, 2)
  mkdirSync(aside, { recursive: true })
  renameSync(join(TMP, 'away'), join(TMP, 'away-unplugged'))
  const folder = userData('folders', { 'library.json': library([own, late], { read: { 'mine-1': ['1', '2'] }, progress: { 'mine-1': { chapterKey: '3', page: 4, variant: 'upscaled', updatedAt: 1 } } }) })
  const { app, page } = await launchApp({ userData: folder, env: { MANGA_SHELF_LOOK_AGAIN_MS: '700' } })
  const card = (title) => page.locator('.series-card-wrap, .work, [data-testid=work-card]').filter({ hasText: title }).first()
  await page.waitForSelector('.series-card')
  const missing = async (title) => /Folder not found/.test(await card(title).textContent())
  ok(await missing('Late') && !(await missing('Mine')), 'a work on a drive that is not there says so')
  renameSync(join(TMP, 'away-unplugged'), join(TMP, 'away'))
  ok(!!(await until(async () => !(await missing('Late')))), 'and stops saying it soon after the drive is plugged in')

  for (const file of readdirSync(books)) renameSync(join(books, file), join(aside, file))
  ok(!!(await until(() => missing('Mine'))), 'a folder that is suddenly empty counts as not found')
  const state = () => { const { chapters } = saved(folder).series[0]; return `${chapters.length} chapters, ${chapters.filter((chapter) => chapter.variants.length).length} enlarged, ${chapters.filter((chapter) => chapter.pageCount).length} counted` }
  await sleep(600)
  ok(state() === '5 chapters, 5 enlarged, 5 counted', `its chapters stay: ${state()}`)
  // One of them comes back under another name.
  for (const file of readdirSync(aside)) renameSync(join(aside, file), join(books, file === 'ch2.cbz' ? 'Chapter 2.cbz' : file))
  ok(!!(await until(async () => !(await missing('Mine')))), 'when the files are back, so is the work')
  await until(() => saved(folder).series[0].chapters.some((chapter) => chapter.file === 'Chapter 2.cbz'))
  ok(state() === '5 chapters, 5 enlarged, 5 counted', `with everything it had, also the renamed chapter: ${state()}`)
  // Two files go, and come back later: until then the work has three chapters.
  for (const file of ['ch4.cbz', 'ch5.cbz']) renameSync(join(books, file), join(aside, file))
  await until(() => saved(folder).series[0].chapters.length === 3)
  ok(state() === '3 chapters, 3 enlarged, 3 counted', `a chapter whose file is gone leaves the list: ${state()}`)
  for (const file of readdirSync(aside)) renameSync(join(aside, file), join(books, file))
  await until(() => saved(folder).series[0].chapters.length === 5)
  ok(state() === '5 chapters, 5 enlarged, 5 counted' && !saved(folder).series[0].newChapters, `and has everything again when the file returns: ${state()}`)
  // The whole folder is moved away and copied back, a file after the other.
  cpSync(books, `${books}-moved`, { recursive: true })
  rmSync(books, { recursive: true, force: true })
  ok(!!(await until(() => missing('Mine'))), 'a folder that is moved to another drive is noticed')
  mkdirSync(books)
  const lengths = new Set()
  for (const file of readdirSync(`${books}-moved`).sort()) { copyFileSync(join(`${books}-moved`, file), join(books, file)); await sleep(1900); lengths.add(saved(folder).series[0].chapters.length) }
  ok(!!(await until(async () => !(await missing('Mine')))), 'it is back as soon as its last file is there')
  await sleep(600)
  ok(state() === '5 chapters, 5 enlarged, 5 counted' && [...lengths].join() === '5', `and lost nothing while it was filled: ${state()}`)
  await card('Mine').locator('.series-card').click()
  for (const file of readdirSync(books)) renameSync(join(books, file), join(aside, file))
  await page.click('[data-focus-key=series-settings]')
  await page.click('[data-testid=rescan-series]')
  ok(!!(await until(async () => /empty now, so its chapters were kept/.test(words(await page.textContent('dialog[open]'))))), '“Rescan folder” says that an empty folder keeps its chapters')
  await page.keyboard.press('Escape')
  await goHome(page)
  for (const file of readdirSync(aside)) renameSync(join(aside, file), join(books, file))
  await until(async () => !(await missing('Mine')))
  rmSync(books, { recursive: true, force: true })
  ok(!!(await until(() => missing('Mine'))), 'a deleted folder is noticed')
  const from = await app.evaluate(() => process.cpuUsage())
  await sleep(1500)
  const used = await app.evaluate((_electron, before) => { const now = process.cpuUsage(before); return (now.user + now.system) / 1000 / 1500 }, from)
  ok(used < 0.4, `and does not keep the processor busy (${(used * 100).toFixed(0)} % of a core)`)
  await app.close()
}

/* 5) A site that means no good. */
if (!only || only === 5) {
  const asked = []
  const home = createServer((request, response) => { asked.push(request.url); response.end('home') })
  await new Promise((done) => home.listen(0, '127.0.0.1', done))
  const router = `http://127.0.0.1:${home.address().port}`
  const cover = makePng(200, 300)
  const scan = makePng(1100, 1600)
  const slugs = 'alpha bravo charlie delta echo foxtrot golf hotel'.split(' ').map((name) => `silver-${name}`)
  let hostile = false
  const slashes = Array.from({ length: 40 }, (_, index) => `k${index % 10}`).join('/')
  const site = createServer((request, response) => {
    const url = new URL(request.url, 'https://fake-site.com')
    const html = (body) => { response.writeHead(200, { 'content-type': 'text/html' }); response.end(`<html><head><meta property="og:site_name" content="Fake Site"></head><body>${body}</body></html>`) }
    if (url.pathname === '/to-home') { response.writeHead(302, { location: `${router}/redirected` }); return response.end() }
    if (/^\/(covers|scans)\//.test(url.pathname)) { response.writeHead(200, { 'content-type': 'image/png' }); return response.end(url.pathname.startsWith('/covers') ? cover : scan) }
    const [, , slug, chapter] = url.pathname.split('/')
    const covers = [`${router}/reboot.jpg`, '/to-home', `http://localhost:${home.address().port}/name.jpg`]
    if (url.pathname === '/') return html(slugs.map((name, index) => `<div><a href="/comic/${name}/"><img src="${hostile && covers[index] ? covers[index] : `/covers/${name}.png`}" alt="${name}"></a><h3><a href="/comic/${name}/">${name.replace('-', ' ')}</a></h3></div>`).join(''))
    if (!slugs.includes(slug)) { response.writeHead(404); return response.end() }
    if (chapter) return html(`<h1>${slug}</h1><div>${[1, 2, 3, 4, 5, 6].map((page) => `<p><img src="/scans/${slug}/${chapter}/${page}.png"></p>`).join('')}</div>${hostile ? `<script>var ad="https://ads.example.net/${slashes}"</script>${'<a '.repeat(30000)}` : ''}`)
    return html(`<div><img src="/covers/${slug}.png" alt="${slug}"><h1>${slug.replace('-', ' ')}</h1></div><ul>${[4, 3, 2, 1].map((number) => `<li><a href="/comic/${slug}/chapter-${number}/">Chapter ${number}</a></li>`).join('')}</ul>`)
  })
  await new Promise((done) => site.listen(0, '127.0.0.1', done))
  const { app, page } = await launchApp({ userData: userData('site', {}), env: { MANGA_SHELF_FAKE_SITE: `http://127.0.0.1:${site.address().port}`, MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0' } })
  await page.click('[data-testid=topbar-browse]')
  await page.click('[data-testid=add-site]')
  await page.fill('[data-testid=site-address]', 'fake-site.com')
  await page.click('[data-testid=site-check]')
  await page.waitForSelector('[data-testid=site-ready], [data-testid=site-problem]', { timeout: 40000 })
  await page.fill('[data-testid=site-name]', 'My Site')
  hostile = true
  await page.click('[data-testid=site-accept]')
  await page.waitForSelector('[data-testid=source-tab][aria-pressed=true]:has-text("My Site")')
  await page.locator('.work').first().waitFor()
  await until(() => page.evaluate(() => [...document.querySelectorAll('.work img')].some((image) => image.naturalWidth === 200)))
  await sleep(1500)
  ok(await page.evaluate(() => [...document.querySelectorAll('.work img')].some((image) => image.naturalWidth === 200)), 'the covers of the site are shown')
  ok(asked.length === 0, `its covers cannot make the app knock on this computer: by address, by a redirect or by name (${asked.join(', ') || 'nothing arrived'})`)
  await page.locator('.work').nth(4).click()
  await page.locator('.source-chapter-open').first().waitFor()
  let worst = 0
  let on = true
  const pulse = (async () => { while (on) { const start = Date.now(); await page.evaluate(() => window.mangaShelf.getSettings().then(() => true)); worst = Math.max(worst, Date.now() - start); await sleep(20) } })()
  await page.locator('.source-chapter-open').first().click()
  await page.waitForFunction(() => document.querySelector('.source-reader-image')?.naturalWidth === 1100, null, { timeout: 30000 }).catch(() => {})
  on = false
  await pulse
  ok(await page.evaluate(() => document.querySelector('.source-reader-image')?.naturalWidth === 1100), 'a chapter page full of broken things is still read')
  ok(worst < 1500, `and the app goes on answering meanwhile (at most ${worst} ms)`)
  await app.close()
  site.close()
  home.close()
}

/* 6) The data folder cannot be written: a message, not a window that never comes. */
if (process.platform === 'win32' && (!only || only === 6)) {
  const folder = userData('locked', { 'library.json': library([]) })
  const who = `${process.env.USERDOMAIN}\\${process.env.USERNAME}`
  execFileSync('icacls', [folder, '/deny', `${who}:(OI)(CI)(WD,AD,WEA,WA,DC,DE)`], { stdio: 'pipe' })
  const child = spawn(electronPath, [ROOT], { env: cleanEnv({ MANGA_SHELF_USER_DATA: folder, ELECTRON_RENDERER_URL: '' }), stdio: ['ignore', 'ignore', 'pipe'] })
  let said = ''
  child.stderr.on('data', (data) => { said += data })
  try {
    // Before the app is ready Windows calls the box "Error"; the app's own title stands inside it, where only a person can read it.
    const box = () => spawnSync('powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${child.pid} -ErrorAction SilentlyContinue).MainWindowTitle`], { encoding: 'utf8' }).stdout.trim()
    const shown = await until(() => box() || null, 15000)
    await sleep(300)
    ok(shown && child.exitCode === null && /data folder cannot be written/.test(said), `a message says that nothing can be saved there (${shown ? 'it is waiting to be read' : child.exitCode === null ? 'no message' : 'it closed without a word'})`)
  } finally {
    if (child.exitCode === null) spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' })
    execFileSync('icacls', [folder, '/remove:d', who], { stdio: 'pipe' })
  }
}
if (existsSync(TMP)) rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
