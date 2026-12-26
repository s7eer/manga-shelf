// What can happen to a PC, and what is left of the app's things afterwards: the power goes, a virus scanner holds fresh
// files, the folder with the downloads comes to a new PC, the clock stood wrong. Everything is made up and lives in .tmp.
// node mishaps.mjs [number]: only that part.
//
// A power cut is played: the app is killed, and every file it wrote in the last seconds without sending it to the drive is
// filled with zeros, which is what Windows leaves of it (mishaps.cjs writes down what was written, and what was sent).
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import { make7z, makeRar5 } from '../fixtures/archives.ts'
import { drawPng, makeZip } from './fixtures.mjs'
import { chooseSite, goHome, launchApp, openAddSite, openSettings, openSheet, openSiteWork, ROOT, shot, sitesShown, siteWork } from './harness.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const only = Number(process.argv[2]) || 0
const TMP = resolve(ROOT, '.tmp/mishaps')
rmSync(TMP, { recursive: true, force: true })
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
const until = async (test, ms = 15000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) { const value = await Promise.resolve().then(test).catch(() => null); if (value) return value } return null }
const words = async (page, selector) => ((await page.locator(selector).first().textContent({ timeout: 3000 }).catch(() => null)) ?? '').replace(/\s+/g, ' ').trim()
const saved = (userData, file = 'library.json') => JSON.parse(readFileSync(join(userData, file), 'utf8'))
const place = (...names) => { const folder = join(TMP, ...names); mkdirSync(folder, { recursive: true }); return folder }

/* ---------- pictures with a number on them ---------- */
const DIGITS = { 0: '111101101101111', 1: '010110010010111', 2: '111001111100111', 3: '111001111001111', 4: '101101111001001', 5: '111100111001111', 6: '111100111101111', 7: '111001001001001', 8: '111101111101111', 9: '111101111001111' }
function numbered(width, height, number, ground = [232, 232, 236]) {
  const text = String(number), cell = Math.floor(width / (text.length * 4 + 3)), left = Math.floor((width - text.length * 4 * cell) / 2), top = Math.floor((height - 5 * cell) / 2)
  return drawPng(width, height, (x, y) => {
    const column = Math.floor((x - left) / cell), row = Math.floor((y - top) / cell)
    return column >= 0 && column % 4 < 3 && row >= 0 && row < 5 && DIGITS[text[Math.floor(column / 4)]]?.[row * 3 + (column % 4)] === '1' ? [40, 44, 60] : ground
  })
}

/* ---------- a site ---------- */
const NAMES = 'Alpha Bravo Charlie Delta Echo Foxtrot Golf Hotel'.split(' ')
async function startSite({ pages, chapters }) {
  const site = { pageMs: 0, down: false }
  const works = NAMES.map((name, index) => ({ slug: `silver-${name.toLowerCase()}`, title: `Silver ${name}`, cover: numbered(300, 450, index + 1, [60 + index * 13, 90, 150 - index * 9]) }))
  const scans = Array.from({ length: pages }, (_, index) => numbered(700, 1000, index + 1))
  const server = createServer(async (request, response) => {
    if (site.down) { request.socket.destroy(); return }
    const [, kind, name, chapter, page] = new URL(request.url, 'https://fake-site.com').pathname.split('/')
    const send = (type, body) => response.writeHead(200, { 'content-type': type }).end(body)
    const html = (body) => send('text/html; charset=utf-8', `<html lang="en"><head><meta property="og:site_name" content="Fake Site"></head><body>${body}</body></html>`)
    if (kind === 'covers') return send('image/png', works.find(({ slug }) => name === `${slug}.png`)?.cover ?? works[0].cover)
    if (kind === 'scans') { await sleep(site.pageMs); return send('image/png', scans[parseInt(page, 10) - 1]) }
    const work = works.find(({ slug }) => slug === name)
    if (!work) return html(works.map(({ slug, title }) => `<div><a href="/comic/${slug}/"><img src="/covers/${slug}.png" alt="${title}"></a><h3><a href="/comic/${slug}/">${title}</a></h3></div>`).join(''))
    if (chapter) return html(`<h1>${work.title}</h1><div>${scans.map((_, index) => `<p><img src="/scans/${name}/${chapter}/${index + 1}.png"></p>`).join('')}</div>`)
    return html(`<div><img src="/covers/${name}.png" alt="${work.title}"><h1>${work.title}</h1></div><ul>${Array.from({ length: chapters }, (_, index) => chapters - index).map((number) => `<li><a href="/comic/${name}/chapter-${number}/">Chapter ${number}</a><span>2026-11-${String(1 + (number % 28)).padStart(2, '0')}</span></li>`).join('')}</ul>`)
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  const env = (downloads) => ({ MANGA_SHELF_FAKE_SITE: `http://127.0.0.1:${server.address().port}`, MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0', MANGA_SHELF_PICK_WEB_DOWNLOAD: downloads })
  return Object.assign(site, { env, close: () => { server.closeAllConnections(); server.close() } })
}
async function addSite(page, name = 'My Site') {
  await page.click('[data-testid=topbar-browse]')
  await openAddSite(page)
  await page.fill('[data-testid=site-address]', 'fake-site.com')
  await page.click('[data-testid=site-check]')
  await page.waitForSelector('[data-testid=site-ready]', { timeout: 60000 })
  await page.fill('[data-testid=site-name]', name)
  await page.click('[data-testid=site-accept]')
  await sitesShown(page, name)
  await page.locator('[data-testid=lean-work]').first().waitFor()
}
async function openWork(page, title) {
  if (!(await siteWork(page, title).count())) {
    await page.click('[data-testid=topbar-browse]')
    await chooseSite(page, 'My Site')
  }
  await openSiteWork(page, title)
  await page.locator('.source-chapter-open').first().waitFor()
}
const downloads = (page) => page.evaluate(() => window.mangaShelf.listSourceDownloads())
const allDone = async (page, count) => { const list = await downloads(page); return list.length === count && list.every(({ status }) => status === 'done') }
const chaptersIn = (folder) => (existsSync(folder) ? readdirSync(folder).filter((name) => !name.startsWith('.')) : [])
/** Pages that are zeros, by "Chapter 3/001.png". */
const blankPages = (folder) => chaptersIn(folder).flatMap((name) => readdirSync(join(folder, name)).filter((file) => readFileSync(join(folder, name, file)).subarray(0, 12).every((byte) => byte === 0)).map((file) => `${name}/${file}`))
/** Every work of the library in a few words. */
const shelf = (userData) => saved(userData).series.map((series) => `${series.title} [${series.web ? 'site' : 'files'}, ${series.chapters.length} chapters, ${series.chapters.filter(({ absolutePath }) => absolutePath).length} saved]`).join(' + ')

/* ---------- the app, and the power ---------- */
const start = (userData, env = {}, more = {}) => {
  const log = `${userData}.writes`
  writeFileSync(log, '')
  return launchApp({ userData, preload: [resolve(import.meta.dirname, 'mishaps.cjs')], env: { MANGA_SHELF_LOOKUP_FAIL: '1', MANGA_SHELF_TEST_WRITES: log, ...env }, ...more })
}
/** The app ends in the middle of whatever it does, and what was not on the drive yet is lost. Answers with those files. */
async function powerCut(app, userData, within = 5000) {
  // One more file that nobody sends to the drive: it shows that the cut takes something.
  const probe = join(userData, 'probe.bin')
  await app.evaluate(({ app: main }, path) => process.getBuiltinModule('node:fs').writeFileSync(path, main.getName()), probe)
  const at = Date.now()
  spawnSync('taskkill', ['/PID', String(app.process().pid), '/T', '/F'], { windowsHide: true })
  await app.close().catch(() => {})
  await sleep(400)
  const files = new Map()
  for (const line of readFileSync(`${userData}.writes`, 'utf8').split('\n').filter(Boolean)) {
    const [time, kind, path, to] = JSON.parse(line)
    if (kind === 'write' || kind === 'flush') files.set(path, { time, safe: kind === 'flush' })
    if (kind !== 'rename') continue
    const known = files.get(path)
    files.delete(path); files.delete(to)
    if (known) files.set(to, known)
    // A folder takes along what is in it.
    for (const [name, state] of [...files]) if (name.startsWith(`${path}\\`)) { files.delete(name); files.set(to + name.slice(path.length), state) }
  }
  const lost = [...files].flatMap(([path, { time, safe }]) => (!safe && time > at - within && existsSync(path) && statSync(path).isFile() ? [path] : []))
  for (const path of lost) writeFileSync(path, Buffer.alloc(statSync(path).size))
  if (!lost.includes(probe)) throw new Error('The power cut took nothing: this suite proves nothing.')
  return lost.filter((path) => path !== probe)
}
const blank = (path) => writeFileSync(path, Buffer.alloc(statSync(path).size))
/** The covers, the pages and the open book on Home, by their width: 0 is a broken one. */
const pictures = (page) => page.evaluate(() => [...document.querySelectorAll('.tome-book img, .lead img')].map((image) => (image.complete ? image.naturalWidth : 0)))
/** How many pages are drawn in a reader. */
const drawn = (page) => page.evaluate(() => [...document.querySelectorAll('.source-reader-image, #spread img, #spread canvas')].map((one) => one.naturalWidth ?? one.width).filter((width) => width > 0).length)

/* 1) The power goes in a night of downloads. */
if (!only || only === 1) {
  const [folder, userData] = [place('night-downloads'), place('night')]
  const site = await startSite({ pages: 10, chapters: 24 }), env = site.env(folder), series = join(folder, 'Silver Bravo')
  let { app, page } = await start(userData, env)
  await addSite(page)
  await openWork(page, 'Silver Bravo')
  site.pageMs = 350
  await page.click('[data-testid=download-menu]')
  await page.click('[data-testid=download-all]')
  await until(() => chaptersIn(series).length >= 5, 60000)
  const lost = await powerCut(app, userData)
  ok(chaptersIn(series).length >= 5 && blankPages(series).length === 0, `the power goes in a night of downloads: ${chaptersIn(series).length} chapters are there and whole (${lost.length} files that can be made again are lost)`)
  site.pageMs = 0
  ;({ app, page } = await start(userData, env))
  await page.waitForSelector('[data-testid=topbar-browse]')
  ok((await downloads(page)).length === 24, 'the list of downloads still has all of them')
  ok(await until(() => allDone(page, 24), 60000), 'and they go on by themselves, to the last one')
  const left = readdirSync(series).filter((name) => name.startsWith('.'))
  ok(chaptersIn(series).length === 24 && blankPages(series).length === 0 && left.length === 0, `each chapter is there once, with all its pages, and nothing half done is left (${chaptersIn(series).length} folders${left.length ? `, ${left.join(', ')}` : ''})`)
  await sleep(1500)
  ok(shelf(userData) === 'Silver Bravo [site, 24 chapters, 24 saved]', `the work stands on the shelf once: ${shelf(userData)}`)
  await app.close()
  site.close()
}

/* 2) The power goes in an evening: archives were opened, a cover chosen, names corrected, a chapter saved, a site renamed. */
if (!only || only === 2) {
  const [road, userData, folder] = [place('evening-books', 'Silver Road'), place('evening'), place('evening-downloads')]
  const pages = (chapter) => [1, 2, 3].map((number) => ({ name: `${number}.png`, data: numbered(350, 500, chapter * 10 + number), packed: true }))
  writeFileSync(join(road, 'Chapter 1.cbr'), makeRar5(pages(1)))
  for (const { name, data } of pages(2)) writeFileSync(join(place('evening-pages'), name), data)
  const has7z = make7z(place('evening-pages'), join(road, 'Chapter 2.cb7'))
  writeFileSync(join(road, 'Chapter 3.cbr'), makeRar5(pages(3)))
  writeFileSync(join(TMP, 'cover.png'), numbered(400, 600, 77, [120, 60, 60]))
  const site = await startSite({ pages: 6, chapters: 6 }), env = site.env(folder)
  const pick = { pick: road }
  let { app, page } = await start(userData, { ...env, MANGA_SHELF_PICK_IMAGE: join(TMP, 'cover.png') }, pick)
  await addSite(page)
  await openWork(page, 'Silver Alpha')
  await page.locator('[data-testid=source-download]').first().click()
  await until(() => allDone(page, 1))
  await goHome(page)
  await page.click('#add'); await page.click('[data-testid=choose-folder]'); await page.waitForSelector('[data-testid=scan-summary]')
  await page.uncheck('[data-testid=find-online]'); await page.click('#add-dialog button[type=submit]')
  const open = async (key) => {
    await goHome(page)
    await page.locator('.series-card', { hasText: 'Silver Road' }).first().click()
    await page.locator(`[data-chapter="${key}"]`).first().click()
    return until(() => drawn(page), 10000)
  }
  await page.locator('.series-card', { hasText: 'Silver Road' }).first().click()
  await page.locator('.book').first().click(); await page.click('#detail-more'); await page.click('button:has-text("Choose cover image")')
  await until(() => readdirSync(join(userData, 'covers')).length)
  const opened = [await open(1), !has7z || await open(2)]
  await page.evaluate(async () => {
    for (const [name, arabic] of [['Touka', 'توكا'], ['Kaneki', 'كانيكي']]) await window.mangaShelf.setWorkName('Silver Road', name, arabic)
    await window.mangaShelf.renameSite((await window.mangaShelf.listSources()).find(({ name }) => name === 'My Site').id, 'My Best Site')
  })
  await sleep(300)
  await powerCut(app, userData)
  for (const time of ['the first start', 'the next one']) {
    ;({ app, page } = await start(userData, env))
    await page.waitForSelector('.series-card')
    const again = [await open(1), !has7z || await open(2)]
    ok(opened.every(Boolean) && again.every(Boolean), `${time} after a power cut: a CBR${has7z ? ' and a CB7' : ''} that were opened before it open again`)
    const names = await page.evaluate(() => window.mangaShelf.getWorkNames('Silver Road'))
    ok(names.some(({ arabic }) => arabic === 'توكا') && names.some(({ arabic }) => arabic === 'كانيكي'), `the names of the work are kept: ${names.map(({ arabic }) => arabic).join(', ')}`)
    await goHome(page)
    await page.click('[data-testid=topbar-browse]')
    await openSheet(page)
    ok(await until(() => page.locator('[data-testid=site-slice]:has-text("My Best Site")').count()), 'so is the site, with its new name')
    await goHome(page)
    ok(await until(async () => (await pictures(page)).length >= 3 && (await pictures(page)).every(Boolean)), `no picture on Home is broken: ${(await pictures(page)).join(', ')} wide`)
    await app.close()
  }

  /* The same cut in version 1.9.5, which sent none of this to the drive: all of it is zeros. */
  const lists = ['sites.json', 'source-downloads.json', 'saved-chapters.json'].flatMap((name) => [name, `${name}.bak`]).filter((name) => existsSync(join(userData, name)))
  const kept = ['thumbnails', 'covers', 'unpacked'].flatMap((name) => readdirSync(join(userData, name), { recursive: true }).map((file) => join(name, file))).filter((file) => statSync(join(userData, file)).isFile())
  for (const file of [...lists, ...kept]) blank(join(userData, file))
  ;({ app, page } = await start(userData, env))
  await page.waitForSelector('.app-notice')
  const notice = await words(page, '.app-notice')
  ok(/sites you added was damaged/.test(notice) && /list of your downloads was damaged/.test(notice), `what an earlier version lost for good is said: "${notice}"`)
  await shot(page, 'mishaps-lost-lists')
  // An update is ready as well, in the smallest window: what is said leads to Settings, and must not lie over it.
  await openSettings(page, 'library')
  await app.evaluate(({ BrowserWindow }) => {
    const [win] = BrowserWindow.getAllWindows()
    win.webContents.send('updates:status', { currentVersion: '1.0.0', automatic: true, status: { kind: 'ready', version: '1.0.1', dismissed: false } })
    win.unmaximize()
    win.setContentSize(720, 560)
  })
  await page.waitForSelector('[data-testid=update-banner]')
  const free = () => page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight)
    const button = document.querySelector('[data-testid=topbar-settings]'), { x, y, width, height } = button.getBoundingClientRect()
    const last = document.querySelector('[data-testid=library-copies]').getBoundingClientRect().bottom, over = document.querySelector('.app-notices').getBoundingClientRect().top
    return { end: Math.round(over - last), button: button.contains(document.elementFromPoint(x + width / 2, y + height / 2)) }
  })
  ok(await until(async () => { const { end, button } = await free(); return end >= 0 && button }, 3000), `the end of the page and the button of Settings are free of it: ${JSON.stringify(await free())}`)
  await shot(page, 'mishaps-lost-lists-small')
  await page.click('[data-testid=find-online-all-button]')
  await page.waitForSelector('[data-testid=notice]')
  const boxes = await page.evaluate(() => ['.notices', '.app-notices'].map((one) => { const { top, bottom } = document.querySelector(one).getBoundingClientRect(); return [Math.round(top), Math.round(bottom)] }))
  ok(boxes[0][1] <= boxes[1][0], `a note that passes stands above it: ${boxes.map((box) => box.join(' to ')).join(', ')}`)
  await shot(page, 'mishaps-lost-lists-note')
  await page.locator('.app-notice').last().locator('button').click()
  await app.evaluate(({ BrowserWindow }) => { const [win] = BrowserWindow.getAllWindows(); win.webContents.send('updates:status', { currentVersion: '1.0.0', automatic: true, status: { kind: 'idle' } }); win.setContentSize(1366, 768) })
  await goHome(page)
  ok(await open(1) && (!has7z || await open(2)), 'the archives open again')
  await goHome(page)
  ok(await until(async () => (await pictures(page)).length >= 3 && (await pictures(page)).every(Boolean)), `the pictures are made again: ${(await pictures(page)).join(', ')} wide`)
  const savedNow = () => page.evaluate(() => window.mangaShelf.savedChapters().then((list) => list.length))
  ok(await until(async () => await savedNow() === 1), 'and the chapter that was saved is known by the note in its folder')
  await shot(page, 'mishaps-after-an-old-cut')

  /* Its pages are zeros as well. */
  const chapter = join(folder, 'Silver Alpha', 'Chapter 1')
  for (const file of readdirSync(chapter).filter((name) => name.endsWith('.png'))) blank(join(chapter, file))
  await page.locator('.series-card', { hasText: 'Silver Alpha' }).first().click()
  await page.locator('[data-chapter="1"]').first().click()
  ok(await until(async () => await savedNow() === 0), 'a chapter that lost its pages does not count as saved once it was opened')
  await goHome(page)
  await app.close()
  ;({ app, page } = await start(userData, { ...env, MANGA_SHELF_DOWNLOAD_POLL: '300', MANGA_SHELF_DOWNLOAD_STABLE_MS: '300' }))
  await page.waitForSelector('.series-card')
  await sleep(4000)
  ok(await savedNow() === 0 && / 0 saved\]/.test(shelf(userData).split(' + ').find((name) => name.startsWith('Silver Alpha'))), `nor after the next start, when its folder was looked through: ${shelf(userData)}`)
  await app.close()
  site.close()
}

/* 3) A virus scanner holds one fresh file in ten for a moment. */
if (!only || only === 3) {
  const [folder, userData] = [place('scanner-downloads'), place('scanner')]
  const site = await startSite({ pages: 12, chapters: 12 })
  const { app, page } = await start(userData, { ...site.env(folder), MANGA_SHELF_TEST_HOLD: '0.1' })
  await addSite(page)
  await openWork(page, 'Silver Bravo')
  await page.click('[data-testid=download-menu]')
  await page.click('[data-testid=download-all]')
  await until(async () => { const list = await downloads(page); return list.length === 12 && list.every(({ status }) => status === 'done' || status === 'error') }, 60000)
  const list = await downloads(page), held = readFileSync(`${userData}.writes`, 'utf8').split('\n').filter((line) => line.includes('"refused"')).length
  ok(held > 0 && list.length === 12 && list.every(({ status }) => status === 'done') && chaptersIn(join(folder, 'Silver Bravo')).length === 12, `a virus scanner held ${held} files, and all twelve chapters are saved${list.find(({ error }) => error)?.error ?? ''}`)
  await app.close()
  site.close()
}

/* 4) The folder with the downloads is all that came along to a new PC. Then the person goes back to a copy from before a work was there. */
if (!only || only === 4) {
  const [folder, old] = [place('moved-downloads'), place('old-pc')]
  const site = await startSite({ pages: 6, chapters: 8 }), env = site.env(folder)
  let { app, page } = await start(old, env)
  await addSite(page)
  await openWork(page, 'Silver Bravo')
  for (const row of [0, 1, 4]) await page.locator('[data-testid=source-download]').nth(row).click()
  await until(() => allDone(page, 3))
  await sleep(500)
  await app.close()

  const userData = place('new-pc')
  site.down = true
  ;({ app, page } = await start(userData, env))
  await page.waitForSelector('#add')
  await page.evaluate(() => window.mangaShelf.pickWebDownloadFolder())
  await until(() => /Silver Bravo/.test(shelf(userData)), 30000)
  ok(await until(async () => (await pictures(page)).length > 0 && (await pictures(page)).every(Boolean)), 'with its first page for a cover')
  ok(shelf(userData) === 'Silver Bravo [site, 3 chapters, 3 saved]', `on a new PC, without a connection, the chapters come back as the work of their site: ${shelf(userData)}`)
  await shot(page, 'mishaps-new-pc')
  await page.click('#resume')
  ok(await until(() => drawn(page)), `and can be read: ${await words(page, '#counter')}`)
  await goHome(page)
  site.down = false
  await addSite(page)
  await openWork(page, 'Silver Bravo')
  ok(await until(() => shelf(userData) === 'Silver Bravo [site, 8 chapters, 3 saved]'), `its site fills in the rest: ${shelf(userData)}`)
  ok(!saved(userData).news?.length && !saved(userData).series[0].newChapters?.length, 'and none of that is called new')
  await page.locator('[data-testid=source-download]').nth(2).click()
  ok(await until(() => shelf(userData) === 'Silver Bravo [site, 8 chapters, 4 saved]'), 'one more chapter joins it')
  await app.close()

  // On another PC a chapter from elsewhere lies among them, and the folder is added as one of another downloader: everything in it counts.
  const [mixed, another] = [join(TMP, 'mixed-downloads'), place('another-pc')]
  cpSync(folder, mixed, { recursive: true })
  rmSync(join(mixed, 'Silver Bravo', 'Chapter 2', '.manga-shelf.json'))
  ;({ app, page } = await start(another, { ...site.env(mixed), MANGA_SHELF_PICK_DOWNLOAD: mixed }))
  await page.waitForSelector('#add')
  await page.evaluate(() => window.mangaShelf.pickDownloadFolder())
  await until(() => /Silver Bravo/.test(shelf(another)), 30000)
  await sleep(1000)
  ok(shelf(another) === 'Silver Bravo [files, 4 chapters, 0 saved]', `a folder with chapters from elsewhere in it is one work of files: ${shelf(another)}`)
  await app.close()

  // A copy from a day on which the work was not there yet.
  const now = saved(userData)
  writeFileSync(join(userData, 'library.day-2026-12-20.json'), JSON.stringify({ ...now, series: [{ id: 'other-1', title: 'Other Work', rootPath: join(TMP, 'other'), volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, chapters: [{ key: '1', number: 1, label: 'Chapter 1', file: 'Chapter 1.cbz', kind: 'zip', variants: [] }] }], progress: {}, read: {}, bookmarks: {}, seriesCount: 1, savedAt: new Date(2026, 11, 20, 21, 40).getTime() }))
  ;({ app, page } = await start(userData, env))
  await page.waitForSelector('.series-card')
  await openSettings(page, 'library')
  await page.click('[data-testid=show-library-copies]')
  await page.locator('[data-testid=library-copy]').filter({ hasText: 'December 20' }).first().locator('[data-testid=library-copy-choose]').click()
  await page.click('[data-testid=library-copy-confirm]')
  ok(await until(() => shelf(userData) === 'Other Work [files, 1 chapters, 0 saved] + Silver Bravo [site, 4 chapters, 4 saved]'), `after going back to an older copy they come back in the same way: ${shelf(userData)}`)
  await openWork(page, 'Silver Bravo')
  await sleep(1500)
  await goHome(page)
  ok(await until(() => shelf(userData) === 'Other Work [files, 1 chapters, 0 saved] + Silver Bravo [site, 8 chapters, 4 saved]'), `and the work never stands there twice: ${shelf(userData)}`)
  await app.close()
  site.close()
}

/* 5) A work was read while the clock of the PC stood ten years ahead. It is right again. */
if (!only || only === 5) {
  const userData = place('clock')
  const work = (id, title) => {
    const rootPath = place('clock-books', title)
    for (const chapter of [1, 2, 3]) writeFileSync(join(rootPath, `Chapter ${chapter}.cbz`), makeZip([1, 2, 3, 4].map((number) => ({ name: `${number}.png`, data: numbered(350, 500, number) }))))
    return { id, title, rootPath, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, chapters: [1, 2, 3].map((number) => ({ key: String(number), number, label: `Chapter ${number}`, file: `Chapter ${number}.cbz`, kind: 'zip', variants: [] })) }
  }
  const at = (day) => ({ chapterKey: '1', page: 2, variant: null, updatedAt: Date.parse(day) })
  writeFileSync(join(userData, 'library.json'), JSON.stringify({ version: 1, series: [work('copper-1', 'Copper Gate'), work('silver-1', 'Silver Road')], progress: { 'copper-1': at('2036-01-01T20:00:00'), 'silver-1': at('2026-12-01') }, read: {}, bookmarks: {}, readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 }, followed: [], seriesCount: 2, generation: 3 }))
  const { app, page } = await start(userData)
  await page.waitForSelector('.series-card')
  ok(await words(page, '#hero-title') === 'Silver Road', `a work that was read in 2036 does not stand in front on Home: ${await words(page, '#hero-title')}`)
  const cards = await page.locator('.series-card').evaluateAll((all) => all.map((card) => card.textContent.replace(/\s+/g, ' ').trim()))
  ok(cards[0].includes('Silver Road') && cards[1].includes('Copper Gate') && !/2036|Today/.test(cards.join()), `nor in the library, and no day is named for it: ${cards.join(' | ')}`)
  // Opened where it was left, and no page turned.
  await page.locator('.series-card-wrap', { hasText: 'Copper Gate' }).locator('.tome-book').click()
  await until(() => drawn(page))
  await sleep(700)
  await goHome(page)
  ok(await until(async () => await words(page, '#hero-title') === 'Copper Gate'), 'once it is read again it stands in front')
  await app.close()
}

rmSync(TMP, { recursive: true, force: true })
