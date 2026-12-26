// What somebody new meets on the first day and in the weeks after it: a folder chosen wrongly, a name in Arabic, no connection,
// a small screen, a PC without a graphics card. Everything is played on this computer. node first-day.mjs [number]: only that part.
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { drawPng, makePng, makeZip } from './fixtures.mjs'
import { startOnline } from './fake-online.mjs'
import { INKWELL } from './made-up-sites.mjs'
import { chooseSite, launchApp, openAddSite, openSeriesSettings, openSettings, openSheet, openSiteWork, ROOT, shot } from './harness.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
const until = async (test, ms = 12000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) { const value = await test(); if (value) return value } return null }
const only = Number(process.argv[2]) || 0
const TMP = resolve(ROOT, '.tmp/first-day')
rmSync(TMP, { recursive: true, force: true })
const page300 = makePng(300, 450)
/** A page of a site, with rows of dark letters on a white panel: a page without any is never sent to be translated. */
const scan = drawPng(600, 860, (x, y) => (y > 270 && y < 330 && x > 200 && x < 400 && x % 12 < 5 && y % 20 < 13 ? [10, 10, 10] : x > 100 && x < 500 && y > 200 && y < 420 ? [255, 255, 255] : [190, 190, 190]))
/** A part that breaks off leaves no app behind. */
let running
process.on('uncaughtException', async (error) => { console.log(`FAIL  ${String(error?.stack ?? error).slice(0, 900)}`); await running?.close().catch(() => {}); process.exit(1) })
const words = async (page, selector) => (await page.locator(selector).first().innerText()).replace(/\s+/g, ' ').trim()

/** A site on this computer: ten works of six chapters, six pages each. */
const TITLES = 'Alpha Bravo Charlie Delta Echo Foxtrot Golf Hotel India Juliett'.split(' ').map((name) => `Silver ${name}`)
const slugOf = (title) => title.toLowerCase().replace(' ', '-')
/** The address was sold: whatever is asked for, this is the answer. */
let sold = false
const site = createServer((request, response) => {
  if (sold) { response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); response.end('<html><head><title>This domain is for sale</title><meta name="description" content="Buy it now."></head><body><h1>This domain is for sale</h1><a href="/offer">Make an offer</a></body></html>'); return }
  const url = new URL(request.url, 'https://fake-site.com')
  const [, kind, slug, chapter] = url.pathname.split('/')
  if (kind === 'covers' || kind === 'scans') { response.writeHead(200, { 'content-type': 'image/png' }); response.end(kind === 'scans' ? scan : page300); return }
  const title = TITLES.find((one) => slugOf(one) === slug)
  const body = !kind ? TITLES.map((one) => `<div><a href="/comic/${slugOf(one)}/"><img src="/covers/${slugOf(one)}.png" alt="${one}"></a><h3><a href="/comic/${slugOf(one)}/">${one}</a></h3></div>`).join('')
    : !title ? null
      : chapter ? `<h1>${title}</h1><div>${[1, 2, 3, 4, 5, 6].map((number) => `<p><img src="/scans/${slug}/${chapter}/${number}.png"></p>`).join('')}</div>`
        : `<div><img src="/covers/${slug}.png" alt="${title}"><h1>${title}</h1></div><ul>${[6, 5, 4, 3, 2, 1].map((number) => `<li><a href="/comic/${slug}/chapter-${number}/">Chapter ${number}</a></li>`).join('')}</ul>`
  response.writeHead(body === null ? 404 : 200, { 'content-type': 'text/html; charset=utf-8' })
  response.end(`<html><head><meta property="og:site_name" content="Fake Site"></head><body>${body ?? 'gone'}</body></html>`)
})
await new Promise((done) => site.listen(0, '127.0.0.1', done))
const SITES = { version: 1, sites: [{ id: 'custom:fake-site.com', name: 'Fake Site', baseUrl: 'https://fake-site.com', language: 'en', recipe: { render: [], works: 'comic/*', list: null, search: '/?s={q}' } }] }
/** The same, and one that knows names and volumes. */
const KNOWING = { 'sites.json': { version: 1, sites: [...SITES.sites, INKWELL] } }
const siteEnv = { MANGA_SHELF_FAKE_SITE: `http://127.0.0.1:${site.address().port}`, MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0', MANGA_SHELF_DOWNLOAD_DEBOUNCE: '150', MANGA_SHELF_DOWNLOAD_POLL: '400', MANGA_SHELF_DOWNLOAD_STABLE_MS: '500' }

/** A folder of small archives, and the work in the library that is read from it. */
function work(id, title, chapters, extra = {}) {
  const rootPath = extra.rootPath ?? join(TMP, 'books', id)
  mkdirSync(rootPath, { recursive: true })
  for (let number = 1; number <= chapters; number++) if (!existsSync(join(rootPath, `ch${number}.cbz`))) writeFileSync(join(rootPath, `ch${number}.cbz`), makeZip([1, 2, 3, 4, 5, 6].map((name) => ({ name: `${name}.png`, data: page300 }))))
  return { id, title, rootPath, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, chapters: Array.from({ length: chapters }, (_, index) => ({ key: String(index + 1), number: index + 1, label: `Chapter ${index + 1}`, file: `ch${index + 1}.cbz`, kind: 'zip', pageCount: 6, variants: [] })), ...extra }
}
const library = (series, extra = {}) => ({ version: 1, series, progress: {}, read: {}, bookmarks: {}, readerPrefs: { mode: 'single', fit: 'height', zoom: 1 }, followed: [], generation: 3, savedAt: Date.now() - 3_600_000, seriesCount: series.length, ...extra })
/** The app with a data folder of its own. `settings` are laid over quiet ones. */
async function start(name, { series, settings = {}, files = {}, env = {}, size = [1366, 728], again = false } = {}) {
  const userData = join(TMP, name)
  if (!again) {
    mkdirSync(userData, { recursive: true })
    const all = { ...(series ? { 'library.json': library(series) } : {}), 'settings.json': { gpuAcceleration: false, autoLookupOnline: false, autoUpdate: false, ...settings }, 'sites.json': SITES, ...files }
    for (const [file, content] of Object.entries(all)) writeFileSync(join(userData, file), JSON.stringify(content))
  }
  const { app, page } = await launchApp({ userData, env: { ...siteEnv, ...env } })
  running = app
  await app.evaluate(({ BrowserWindow }, [width, height]) => BrowserWindow.getAllWindows()[0].setContentSize(width, height), size)
  await page.waitForSelector('#add, .series-card, #hero-title', { timeout: 20000 })
  return { app, page, saved: (file = 'library.json') => JSON.parse(readFileSync(join(userData, file), 'utf8')) }
}
/** What the next question of Windows for a folder is answered with. */
const answerFolder = (app, path) => app.evaluate(({ dialog }, chosen) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [chosen] }) }, path)
/** A stand-in for the upscaler, which takes its time. */
function upscaler() {
  const models = join(TMP, 'models')
  mkdirSync(models, { recursive: true })
  for (const scale of [2, 3, 4]) for (const ending of ['param', 'bin']) writeFileSync(join(models, `realesr-animevideov3-x${scale}.${ending}`), 'x')
  return { MANGA_SHELF_FAKE_UPSCALER: resolve(ROOT, 'tests/fixtures/fake-upscaler.mjs'), MANGA_SHELF_FAKE_UPSCALER_MODELS: models, MANGA_SHELF_FAKE_UPSCALER_DELAY_MS: '1500' }
}
const chaptersIn = (folder) => (existsSync(folder) ? readdirSync(folder, { recursive: true }).filter((name) => /Chapter \d+$/.test(name)).map((name) => name.replace(/\\/g, '/')).sort() : [])

/* 1) The folder for downloads: chosen wrongly, or on a drive that is gone, another one takes its place. */
if (!only || only === 1) {
  const gone = `${[...'QRSTUVWXYZ'].find((letter) => !existsSync(`${letter}:\\`))}:\\Manga`
  const second = join(TMP, 'مانجا', 'التحميلات'), third = join(TMP, 'third')
  for (const folder of [second, third]) mkdirSync(folder, { recursive: true })
  const { app, page, saved } = await start('place', { settings: { webDownloadFolder: gone, downloadFolders: [{ path: gone, layout: 'series' }] } })
  const openWork = async (title) => { await page.click('#home'); await page.click('[data-testid=topbar-browse]'); await chooseSite(page, 'Fake Site'); await openSiteWork(page, title); await page.locator('.source-chapter-open').first().waitFor() }
  await openWork('Silver Bravo')
  for (const number of [1, 2]) await page.click(`button[aria-label="Download this chapter: Chapter ${number}"]`)
  await page.locator('.rail-item', { hasText: 'Downloads' }).click()
  await page.waitForSelector('.dl-job.status-error >> nth=1')
  ok(/Folder not found/.test(await words(page, '[data-testid=download-place]')), `the downloads say which folder is not there: "${await words(page, '[data-testid=download-place]')}"`)
  await shot(page, 'first-day-1-gone')
  await answerFolder(app, second)
  await page.click('[data-testid=change-download-place]')
  await until(() => chaptersIn(second).length === 2)
  ok(chaptersIn(second).join() === 'Silver Bravo/Chapter 1,Silver Bravo/Chapter 2', `another folder is chosen beside them, and what had failed goes on there by itself (${chaptersIn(second).join()})`)
  await until(async () => await page.locator('.dl-job.status-done').count() === 2)
  ok(saved('settings.json').webDownloadFolder === second && !saved('settings.json').downloadFolders?.length, 'the one that is gone and held nothing is not missed at the next start')
  await page.keyboard.press('Escape')
  await openSettings(page, 'library')
  await until(async () => (await words(page, '[data-testid=web-downloads-path]')).endsWith('التحميلات'))
  ok(await page.locator('[data-testid=remove-download-folder]').count() === 0 && /No download folder linked/.test(await words(page, '[data-testid=download-folders]')), 'Settings, Library names the folder the app writes into. It is no folder that is looked through for whatever lies in it')
  await answerFolder(app, third)
  await page.click('[data-testid=choose-web-downloads]')
  await until(async () => (await words(page, '[data-testid=web-downloads-path]')).endsWith('third'))
  await shot(page, 'first-day-1-settings')
  ok(saved('settings.json').webDownloadFolder === third, 'it is changed there too')
  await openWork('Silver Alpha')
  await page.click('button[aria-label="Download this chapter: Chapter 3"]')
  await until(() => chaptersIn(third).length === 1)
  const files = () => saved().series.map((series) => `${series.title} ${series.chapters.filter((chapter) => chapter.absolutePath).length}`).sort().join()
  await until(() => files() === 'Silver Alpha 1,Silver Bravo 2')
  ok(chaptersIn(third).join() === 'Silver Alpha/Chapter 3' && files() === 'Silver Alpha 1,Silver Bravo 2', `new chapters go there, and what was saved before stays in the library (${files()})`)
  await app.close()
}

/** A folder with chapters, nowhere in the library yet. */
function lay(path, chapters) {
  mkdirSync(path, { recursive: true })
  for (let number = 1; number <= chapters; number++) writeFileSync(join(path, `الفصل ${number}.cbz`), makeZip([1, 2, 3].map((name) => ({ name: `${name}.png`, data: page300 }))))
  return path
}
/** The Add dialog with a folder that was chosen in it. */
async function choose(app, page, folder) {
  await answerFolder(app, folder)
  if (!(await page.locator('#add-dialog[open]').count())) await page.locator('#add').first().click()
  await page.click('[data-testid=choose-folder]')
  await page.waitForSelector('[data-testid=scan-summary], [data-testid=works-found]', { timeout: 15000 })
}

/* 2) and 9) A folder with an Arabic name: Inkwell says what the work is called elsewhere, and where nobody does, it can be typed. */
if (!only || only === 2 || only === 9) {
  const online = await startOnline(join(TMP, 'online'), siteEnv.MANGA_SHELF_FAKE_SITE)
  const { app, page, saved } = await start('names', { settings: { autoLookupOnline: true }, files: KNOWING, env: online.env })
  const told = (title) => { const one = (existsSync(join(TMP, 'names', 'library.json')) ? saved().series : []).find((series) => series.title === title); return one && `${one.anilist?.id ?? 'no info'}, ${one.volumeMap?.join('+') ?? 'no volumes'}, covers ${Object.keys(one.customCovers ?? {}).join() || 'none'}, also ${one.aliases?.join() || 'nothing'}` }
  await choose(app, page, lay(join(TMP, 'names-books', 'فانوس الفضة'), 6))
  await page.click('#add-dialog button[type=submit]')
  await page.waitForSelector('[data-testid=split-source]', { timeout: 15000 })
  ok(await page.inputValue('[data-testid=online-name]') === 'Silver Lantern' && /2 volumes, 6 chapters/.test(await words(page, '[data-testid=split-source]')), `by hand: found as "${await page.inputValue('[data-testid=online-name]')}" (${await words(page, '[data-testid=split-source]')})`)
  const covers = await words(page, '[data-testid=covers-need-key]')
  ok(/They come from AniList and your sites/.test(covers) && !/page 1/.test(covers), `the words about covers are true without a key ("${covers}")`)
  await shot(page, 'first-day-2-found')
  await page.click('[data-testid=online-apply]')
  await until(() => told('فانوس الفضة') === '101, 3+3, covers 1,2, also Silver Lantern')
  ok(told('فانوس الفضة') === '101, 3+3, covers 1,2, also Silver Lantern', `and it has its volumes, both covers and its texts (${told('فانوس الفضة')})`)
  await choose(app, page, lay(join(TMP, 'names-books', 'قنديل النحاس'), 6))
  await page.click('#add-dialog button[type=submit]')
  await page.waitForSelector('[data-testid=online-nothing]', { timeout: 15000 })
  ok(true, `a name nobody knows: "${await words(page, '[data-testid=online-nothing]')}"`)
  await shot(page, 'first-day-2-type')
  await page.fill('[data-testid=online-name]', 'Copper Lantern')
  await page.click('[data-testid=online-search]')
  await page.waitForSelector('[data-testid=split-source]', { timeout: 15000 })
  await page.click('[data-testid=online-apply]')
  await until(() => told('قنديل النحاس') === '102, 2+4, covers 1,2, also Copper Lantern')
  ok(told('قنديل النحاس') === '102, 2+4, covers 1,2, also Copper Lantern', `typed in English it is found, and keeps its Arabic title (${told('قنديل النحاس')})`)
  // What was found is not wanted: nothing of it is taken, now or a moment later.
  await choose(app, page, lay(join(TMP, 'names-books', 'فانوس الحديد Iron Lantern'), 6))
  await page.click('#add-dialog button[type=submit]')
  await page.waitForSelector('[data-testid=online-skip]:has-text("Add without online info")', { timeout: 15000 })
  await page.click('[data-testid=online-skip]')
  await until(() => told('فانوس الحديد Iron Lantern'))
  await sleep(2500)
  ok(told('فانوس الحديد Iron Lantern') === 'no info, no volumes, covers none, also nothing', `"Add without online info" does what it says (${told('فانوس الحديد Iron Lantern')})`)
  await app.close()
  // Several at once are looked up without a question.
  const group = join(TMP, 'names-group')
  for (const name of ['فانوس الفضة', 'مانجا فانوس الحديد Iron Lantern']) lay(join(group, name), 6)
  const second = await start('names-group-data', { settings: { autoLookupOnline: true }, files: KNOWING, env: online.env })
  await choose(second.app, second.page, group)
  await second.page.click('#add-dialog button[type=submit]')
  const both = () => (existsSync(join(TMP, 'names-group-data', 'library.json')) ? second.saved().series : []).map((series) => series.anilist?.id ?? 0).sort().join()
  await until(() => both() === '101,103', 20000)
  ok(both() === '101,103', `and so are several at once, by an Arabic name or the English one beside it (${both()})`)
  await second.app.close()
  online.close()
}

/* 3) The name of the library and its buttons never lie on the books: not on the first evening, when all are alike, nor after some days. */
if (!only || only === 3) {
  const names = ['Copper Gate', 'Silver Road', 'Harbour', 'Lantern', 'Stone Garden', 'Night Ferry', 'Blue Attic', 'Paper Moon'], DAY = 86_400_000
  for (const [count, days, what] of [[7, null, 'none begun'], [8, null, 'none begun'], [8, 6, 'read six days ago'], [7, 0, 'read today']]) {
    const series = names.slice(0, count).map((name, index) => work(`shelf-${index}`, name, 1, { addedAt: Date.now() - 20 * DAY - index }))
    const files = days === null ? {} : { 'library.json': library(series, { progress: { [series[0].id]: { chapterKey: '1', page: 2, variant: null, updatedAt: Date.now() - days * DAY } } }) }
    const { app, page } = await start(`shelf-${count}-${days}`, { series, files })
    for (const [width, height] of [[960, 529], [1366, 689], [1920, 1000]]) {
      await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(...size), [width, height])
      await page.waitForTimeout(700)
      const found = await page.evaluate(() => {
        const range = document.createRange()
        range.selectNodeContents(document.querySelector('#library-title'))
        const parts = [range, ...document.querySelectorAll('#series-count, .library-tools button')].map((one) => one.getBoundingClientRect())
        const covers = [...document.querySelectorAll('.tome-cover')].map((one) => one.getBoundingClientRect())
        return { on: covers.filter((cover) => parts.some((part) => part.left < cover.right && part.right > cover.left && part.top < cover.bottom && part.bottom > cover.top)).length, corner: !!document.querySelector('.has-corner') }
      })
      ok(found.on === 0 && (days !== 0 || found.corner), `${count} works, ${what}, ${width} wide: the name of the library lies on no book${days === 0 ? ', and stands in its corner' : ''}${found.on ? ` (on ${found.on})` : ''}`)
      if (width === 1366) await shot(page, `first-day-3-${count}-${days ?? 'new'}`)
    }
    await app.close()
  }
}

/* 4), 10), 14) and 26) Works that were added without a connection, or a moment before the app was closed, get their covers later. */
if (!only || [4, 10, 14, 26].includes(only)) {
  const online = await startOnline(join(TMP, 'online'), siteEnv.MANGA_SHELF_FAKE_SITE)
  const names = ['فانوس الفضة', 'Copper Lantern', 'Iron Lantern']
  const group = (folder, count) => { for (const name of names.slice(0, count)) lay(join(TMP, folder, name), 6); return join(TMP, folder) }
  // Wikipedia stays away the whole time: the others are enough.
  const app4 = await start('later', { settings: { autoLookupOnline: true }, files: KNOWING, env: { ...online.env, MANGA_SHELF_LOOKUP_FAIL: 'offline' } })
  const { page } = app4
  const told = async () => (await page.locator('.notice').allInnerTexts()).map((text) => text.replace(/[\s\u2068\u2069]+/g, ' ').trim())
  const info = (name) => (existsSync(join(TMP, name, 'library.json')) ? JSON.parse(readFileSync(join(TMP, name, 'library.json'), 'utf8')).series : []).map((series) => `${series.anilist?.id ?? '-'} ${Object.keys(series.customCovers ?? {}).length}`).sort().join()
  online.away = true
  await choose(app4.app, page, group('later-books', 3))
  await page.click('#add-dialog button[type=submit]')
  await page.waitForSelector('.notice:has-text("when there is a connection")', { timeout: 20000 })
  await sleep(2000)
  ok(/when there is a connection/.test((await told()).at(-1)) && (await told()).length <= 2, `without a connection it is said once that they come later (${(await told()).join(' | ')})`)
  await shot(page, 'first-day-4-offline')
  await until(() => info('later') === '- 0,- 0,- 0')
  ok(info('later') === '- 0,- 0,- 0', 'and nothing is there yet')
  online.away = false
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await until(() => info('later') === '101 2,102 2,103 1', 25000)
  ok(info('later') === '101 2,102 2,103 1', `when the connection is back they come by themselves (${info('later')})`)
  await page.waitForSelector('.notice:has-text("are here now")', { timeout: 10000 }).catch(() => {})
  ok((await told()).some((text) => /^The covers and information of 3 works are here now\.$/.test(text)), `and it is said once (${(await told()).join(' | ')})`)
  await app4.app.close()
  // AniList and Inkwell are out of order for a while, as they are now and then.
  const out = await start('broken', { settings: { autoLookupOnline: true }, files: KNOWING, env: online.env })
  online.broken = true
  await choose(out.app, out.page, group('broken-books', 3))
  await out.page.click('#add-dialog button[type=submit]')
  await out.page.waitForSelector('.notice:has-text("come later")', { timeout: 30000 }).catch(() => {})
  const without = info('broken'), saying = (await out.page.locator('.notice').allInnerTexts()).join(' | ').replace(/\s+/g, ' ')
  online.broken = false
  await out.page.evaluate(() => window.dispatchEvent(new Event('online')))
  await until(() => info('broken') === '101 2,102 2,103 1', 25000)
  ok(without === '- 0,- 0,- 0' && info('broken') === '101 2,102 2,103 1', `added while the lists are out of order, they get theirs once those answer again (${without} before, ${info('broken')} after, "${saying}")`)
  await out.app.close()
  // The app is closed right after they were added.
  const closed = await start('closed', { settings: { autoLookupOnline: true }, files: KNOWING, env: online.env })
  await choose(closed.app, closed.page, group('closed-books', 3))
  await closed.page.click('#add-dialog button[type=submit]')
  await closed.page.waitForSelector('.tome:has-text("Iron Lantern")', { timeout: 15000 })
  await closed.app.close()
  const before = info('closed')
  const again = await start('closed', { env: online.env, again: true })
  await until(() => info('closed') === '101 2,102 2,103 1', 30000)
  ok(before !== '101 2,102 2,103 1' && info('closed') === '101 2,102 2,103 1', `closed a moment after adding, they are looked up at the next start (${before} before, ${info('closed')} after)`)
  // Undo beside "Added" takes back the work itself.
  await choose(again.app, again.page, lay(join(TMP, 'closed-books-2', 'Silver Lantern'), 3))
  await again.page.uncheck('[data-testid=find-online]')
  await again.page.click('#add-dialog button[type=submit]')
  await again.page.locator('.notice', { hasText: 'Silver Lantern is in your library' }).locator('button', { hasText: 'Undo' }).click()
  await until(() => again.saved().series.length === 3)
  ok(again.saved().series.length === 3 && !again.saved().series.some((series) => series.title === 'Silver Lantern'), 'Undo takes back what was added')
  await again.app.close()
  online.close()
}

/* 5) The command to sign in is copied, and every field has cut, copy and paste under the right mouse button. */
if (!only || only === 5) {
  const { app, page } = await start('text', { series: [work('shelf-0', 'Copper Gate', 1), work('shelf-1', 'Silver Road', 1)], env: { MANGA_SHELF_FAKE_CLAUDE: join(TMP, 'nobody.mjs'), MANGA_SHELF_FAKE_CODEX: '' } })
  const clipboard = (text) => app.evaluate((_, value) => { if (value !== null) globalThis.__clipboard.text = value; return globalThis.__clipboard.text }, text ?? null)
  const menu = async () => Object.fromEntries(await page.locator('[data-testid=pop-menu] button').evaluateAll((all) => all.map((one) => [one.textContent, !one.disabled])))
  // The field of a small library goes away when it is left empty, and the menu takes the focus.
  await clipboard('silver')
  await page.click('.library-tools button:has-text("Find")')
  await page.locator('#library-search').click({ button: 'right' })
  await page.click('[data-testid=text-paste]')
  await until(async () => await page.locator('.tome-words:not(#add)').count() === 1, 4000)
  const found = await page.locator('#library-search').inputValue({ timeout: 1000 }).catch(() => 'the field is gone')
  ok(found === 'silver', `a name is pasted into "Find in your library" (${found})`)
  await openSettings(page, 'translation')
  const copy = page.locator('.translate-command button').first()
  await copy.click()
  await until(async () => await copy.textContent() === 'Copied', 4000)
  ok(await copy.textContent() === 'Copied' && await clipboard() === 'claude auth login', `"Copy" beside the command copies it (${await clipboard()})`)

  await page.click('[data-testid=topbar-browse]')
  await openAddSite(page)
  const address = page.locator('[data-testid=site-address]')
  await clipboard('https://fake-site.com/latest')
  await address.click({ button: 'right' })
  await page.waitForSelector('[data-testid=pop-menu]')
  ok(JSON.stringify(await menu()) === '{"Cut":false,"Copy":false,"Paste":true,"Select all":false}', `an empty field offers to paste (${JSON.stringify(await menu())})`)
  await shot(page, 'first-day-5-paste')
  await page.keyboard.press('Escape')
  ok(await page.locator('[data-testid=pop-menu]').count() === 0 && await page.locator('#add-site-dialog[open]').count() === 1 && await address.evaluate((one) => one === document.activeElement), 'Escape closes the menu alone, and the field has the focus again')
  await address.click({ button: 'right' })
  await page.click('[data-testid=text-paste]')
  await until(async () => await address.inputValue() !== '', 4000)
  ok(await address.inputValue() === 'https://fake-site.com/latest', `the address is pasted (${await address.inputValue()})`)
  await address.click({ button: 'right' })
  await page.click('[data-testid=text-all]')
  await address.click({ button: 'right' })
  await page.waitForSelector('[data-testid=text-cut]:enabled')
  await clipboard('')
  await page.click('[data-testid=text-cut]')
  await until(async () => await address.inputValue() === '', 4000)
  ok(await address.inputValue() === '' && await clipboard() === 'https://fake-site.com/latest', 'and what is marked in it is cut out')
  await page.keyboard.press('Escape')

  await openSettings(page, 'accounts')
  const key = page.locator('[data-testid=comicvine-key]')
  await key.click({ button: 'right' })
  await page.click('[data-testid=text-paste]')
  await until(async () => await key.inputValue() !== '', 4000)
  await key.press('Control+a')
  await key.click({ button: 'right' })
  await page.waitForSelector('[data-testid=pop-menu]')
  ok((await menu()).Copy === false && (await menu()).Paste === true, 'a key can be pasted, and never copied out of its field again')
  await page.keyboard.press('Escape')
  await page.locator('.set-pane h2').first().click({ button: 'right' })
  await sleep(400)
  ok(await page.locator('[data-testid=pop-menu]').count() === 0, 'nothing opens over words that are not marked')
  const heading = { position: { x: 30, y: 14 } }
  await page.locator('.set-pane h2').first().dblclick(heading)
  await page.locator('.set-pane h2').first().click({ ...heading, button: 'right' })
  await page.click('[data-testid=text-copy]')
  await until(async () => await clipboard() === 'Accounts', 4000)
  ok(await clipboard() === 'Accounts', `marked words are copied (${await clipboard()})`)
  await app.close()
}

/* 8) A press on the page number of a chapter opens the chapter. Upscaling stands in its menu. */
if (!only || only === 8) {
  const series = [work('shelf-0', 'Copper Gate', 4)]
  const { app, page } = await start('rows', {
    series, files: { 'library.json': library(series, { progress: { 'shelf-0': { chapterKey: '2', page: 4, variant: null, updatedAt: Date.now() - 1000 } } }) },
    settings: { upscaleOutputFolder: join(TMP, 'upscaled') }, env: upscaler()
  })
  await page.click('.series-card')
  for (const [key, number] of [['2', 4], ['3', 1]]) {
    const place = await page.locator(`.chapter-row:has([data-chapter="${key}"]) .chapter-pages`).boundingBox()
    const said = await page.locator(`.chapter-row:has([data-chapter="${key}"]) .chapter-pages`).textContent()
    await page.mouse.move(place.x + place.width / 2, place.y + place.height / 2, { steps: 4 })
    await sleep(400)
    await page.mouse.click(place.x + place.width / 2, place.y + place.height / 2)
    await page.waitForSelector('#reader', { timeout: 5000 }).catch(() => {})
    await until(async () => await page.locator(`[data-page="${number}"]`).count() > 0, 5000)
    ok(await page.locator('#reader').count() === 1 && new RegExp(`Chapter ${key}`).test(await page.textContent('#reader-title')) && await page.locator(`[data-page="${number}"]`).count() > 0, `a press on "${said}" opens chapter ${key} at page ${number}`)
    await page.click('#reader-back')
    await page.waitForSelector('#chapters')
  }
  await page.click('[data-testid=chapter-more-4]')
  await shot(page, 'first-day-8-menu')
  await page.click('[data-testid=upscale-chapter-4]')
  await page.waitForSelector('[data-testid=upscaling-chapter-4]', { timeout: 10000 }).catch(() => {})
  ok(await page.locator('[data-testid=upscaling-chapter-4]').count() === 1, 'its menu upscales it, and the row says so meanwhile')
  await shot(page, 'first-day-8-upscaling')
  await app.close()
}

/* 11) Series settings: Save is in sight however low the window is, and what was not saved does not go without a word. */
if (!only || only === 11) {
  // A work from a download folder has its own title among its other names, and the name of the third has a comma in it.
  const downloads = join(TMP, 'settings-downloads')
  lay(join(downloads, 'Silver Road'), 2)
  const { app, page, saved } = await start('settings', {
    series: [work('shelf-0', 'Copper Gate', 4), work('shelf-1', 'Night Ferry', 1, { aliases: ['No Ferry, No Night'] })],
    settings: { downloadFolders: [{ path: downloads, layout: 'series' }] }, size: [1366, 689]
  })
  const settings = async () => { await openSeriesSettings(page); await page.waitForSelector('#settings-dialog[open]') }
  const foot = () => page.evaluate(() => { const dialog = document.querySelector('#settings-dialog').getBoundingClientRect(), button = document.querySelector('#settings-dialog .settings-actions button[type=submit]').getBoundingClientRect(); return button.top >= dialog.top && button.bottom <= dialog.bottom })
  const button = page.locator('#settings-dialog .settings-actions button[type=submit]')
  const kept = () => { const [series] = saved().series; return `${series.title}, ${series.readingDirection}` }
  await until(() => saved().series.length === 3)
  await page.waitForSelector('.notice:has-text("Silver Road")').catch(() => {})
  for (const title of ['Silver Road', 'Night Ferry']) {
    await page.click('#home')
    await page.locator('.tome', { hasText: title }).locator('.tome-words').click()
    await settings()
    const said = await button.textContent()
    await page.keyboard.press('Escape')
    await sleep(700)
    ok(said === 'Done' && await page.locator('.notice:has-text("were not saved")').count() === 0, `opened and closed, the settings of ${title} do not speak of changes (the button said "${said}")`)
  }
  await page.click('#home')
  await page.locator('.tome', { hasText: 'Copper Gate' }).locator('.tome-words').click()
  await settings()
  ok(await foot() && await button.textContent() === 'Done', 'its last button is in sight at once, and says that there is nothing to save')
  await page.locator('#settings-dialog input[type=text]').first().fill('مدرسة اللعنات')
  await page.locator('#settings-dialog label', { hasText: 'Left to right' }).locator('input').check()
  ok(await foot() && await button.textContent() === 'Save', 'after a change it says "Save"')
  await shot(page, 'first-day-11-save')
  await page.locator('#settings-dialog button[aria-label=Close]').first().click()
  await page.waitForSelector('.notice:has-text("were not saved")', { timeout: 4000 })
  await sleep(700)
  ok(await page.locator('.notice:has-text("were not saved")').count() === 1 && kept() === 'Copper Gate, rtl', `closed with the cross, it says once that nothing was saved ("${await words(page, '.notice:has-text("were not saved")')}")`)
  await page.click('.notice button:has-text("Save them")')
  await until(() => kept() === 'مدرسة اللعنات, ltr')
  ok(kept() === 'مدرسة اللعنات, ltr', `and one press saves it after all (${kept()})`)
  await settings()
  await page.keyboard.press('Escape')
  await sleep(700)
  ok(await page.locator('.notice:has-text("were not saved")').count() === 0, 'without a change it closes without a word')
  await settings()
  await page.click('#settings-dialog button:has-text("Remove from library")')
  ok(await page.locator('.settings-foot:has-text("This cannot be undone")').isVisible() && await foot(), 'what removing means stands right above the button that does it')
  await page.click('#settings-dialog button:has-text("Keep series")')
  await page.fill('#settings-dialog textarea', 'two')
  await button.click()
  await page.waitForSelector('#settings-dialog .settings-foot .dialog-error')
  ok(await page.locator('#settings-dialog[open] .settings-foot .dialog-error').isVisible(), `what is wrong is said where Save is ("${await words(page, '#settings-dialog .dialog-error')}")`)
  await app.close()
}

/* 12) T in a chapter that is Arabic already asks first: nothing is sent, and no Arabic laid over Arabic. */
if (!only || only === 12) {
  const LOG = join(TMP, 'asked.jsonl')
  const arabic = { ...SITES, sites: SITES.sites.map((one) => ({ ...one, name: 'موقع عربي', language: 'ar' })) }
  const { app, page } = await start('arabic', { series: [work('shelf-0', 'Copper Gate', 1)], files: { 'sites.json': arabic }, env: { MANGA_SHELF_FAKE_CLAUDE: resolve(ROOT, 'tests/fixtures/fake-claude.mjs'), FAKE_CLAUDE_LOG: LOG } })
  const sent = () => (existsSync(LOG) ? readFileSync(LOG, 'utf8').trim().split('\n').length : 0)
  await page.click('[data-testid=topbar-browse]')
  await chooseSite(page, 'موقع عربي')
  await openSiteWork(page, 'Silver Alpha')
  await page.locator('.source-chapter-open').first().click()
  await page.waitForFunction(() => document.querySelector('.source-reader-image')?.naturalWidth > 0, null, { timeout: 15000 })
  await page.keyboard.press('t')
  await page.waitForSelector('#translate-note[data-note=already]', { timeout: 5000 }).catch(() => {})
  await sleep(2500)
  ok(await page.locator('#translate-note[data-note=already]').count() === 1 && sent() === 0, `on an Arabic site T asks first, and nothing is sent ("${await words(page, '#translate-note')}")`)
  await shot(page, 'first-day-12-already')
  await page.keyboard.press('Escape')
  await sleep(300)
  ok(await page.locator('#translate-note').count() === 0 && await page.locator('#source-reader').count() === 1, 'Escape closes the question, not the reader')
  await page.keyboard.press('t')
  await page.click('#translate-anyway')
  await until(() => sent() > 0, 15000)
  ok(sent() > 0, 'whoever wants it all the same gets it')
  await page.click('[data-back]')
  await page.locator('.source-chapter-open').nth(2).click()
  await page.waitForFunction(() => document.querySelector('.source-reader-image')?.naturalWidth > 0, null, { timeout: 15000 })
  const before = sent()
  await sleep(2500)
  await page.keyboard.press('t')
  await until(() => sent() > before, 15000)
  ok(sent() > before, 'and is not asked again in the next chapter of this work')
  await app.close()
}

/* 13) A wrong auto-import folder: photos of the family stay off the shelf, and what came from it is taken off with one press. */
if (!only || only === 13) {
  const photos = join(TMP, 'الصور'), wrong = join(TMP, 'wrong')
  const zip = makeZip([1, 2, 3].map((name) => ({ name: `${name}.png`, data: page300 })))
  const put = (path, data) => { mkdirSync(resolve(path, '..'), { recursive: true }); writeFileSync(path, data) }
  for (const [name, picture] of [['Camera', (n) => `IMG_20${n}4.jpg`], ['Screenshots', (n) => `Screenshot (${n}).png`], ['العائلة', (n) => `20240102_12345${n}.jpg`], ['سفرة ابها 2025', (n) => `WhatsApp Image 2025-01-0${n}.jpeg`]]) for (const n of [1, 2, 3, 4]) put(join(photos, name, picture(n)), page300)
  put(join(photos, 'Berserk', 'Berserk 1.cbz'), zip)
  for (const name of ['Alpha', 'Bravo', 'Charlie']) put(join(wrong, name, 'Chapter 1.cbz'), zip)
  const { app, page, saved } = await start('photos', { series: [work('shelf-0', 'Copper Gate', 1)] })
  const shelf = () => saved().series.map((series) => series.title).sort().join()
  await openSettings(page, 'library')
  await answerFolder(app, photos)
  await page.click('[data-testid=choose-auto-import]')
  await until(() => shelf() === 'Berserk,Copper Gate')
  await page.waitForSelector('[data-testid=auto-import-left-out]', { timeout: 8000 })
  await sleep(3000)
  ok(shelf() === 'Berserk,Copper Gate', `of the Pictures folder only the manga comes in (${shelf()})`)
  const left = await words(page, '[data-testid=auto-import-left-out]')
  ok(['Camera', 'Screenshots', 'العائلة', 'سفرة ابها 2025'].every((name) => left.includes(name)), `and the others are named ("${left}")`)
  await shot(page, 'first-day-13-left-out')
  await answerFolder(app, wrong)
  await page.click('[data-testid=choose-auto-import]')
  await until(() => shelf() === 'Alpha,Berserk,Bravo,Charlie,Copper Gate')
  ok(await page.locator('[data-testid=auto-import-left-out]').count() === 0, 'what the folder before had left out is no longer named once another one is chosen')
  await page.click('#home')
  await page.click('.tome:has-text("Bravo") .tome-book')
  await page.waitForSelector('#reader')
  await sleep(700)
  await page.click('#reader-back')
  await openSettings(page, 'library')
  await page.click('[data-testid=auto-import] button:has-text("Turn off")')
  await page.waitForSelector('[data-testid=auto-import-unopened]', { timeout: 8000 })
  ok(/^2 works from wrong were never opened/.test(await words(page, '[data-testid=auto-import-unopened]')), `turned off, it offers to take away what it brought ("${await words(page, '[data-testid=auto-import-unopened]')}")`)
  await shot(page, 'first-day-13-take-away')
  await page.click('[data-testid=auto-import-unopened] button')
  await until(() => shelf() === 'Berserk,Bravo,Copper Gate')
  ok(shelf() === 'Berserk,Bravo,Copper Gate' && existsSync(join(wrong, 'Alpha', 'Chapter 1.cbz')), `one press does it; what was read stays, and so do all files (${shelf()})`)
  await app.close()
}

/* 15) The manga lies on a USB drive that is not plugged in: one line says so for all of it, and Windows may give it another letter. */
if (!only || only === 15) {
  const free = [...'QRSTUVWXYZ'].filter((letter) => !existsSync(`${letter}:\\`)).map((letter) => `${letter}:`)
  // Where the works really lie, and the same place on a drive that nobody has.
  const place = (title) => join(TMP, 'usb', title), away = (title) => `${free[0]}${place(title).slice(2)}`
  const titles = ['Copper Gate', 'Silver Road', 'Iron Tide', 'منارة الخليج']
  const series = titles.map((title, index) => ({ ...work(`usb-${index}`, title, 4, { rootPath: place(title) }), rootPath: away(title) }))
  const lost = { ...work('lost', 'Paper Moon', 2), rootPath: join(TMP, 'nowhere', 'Paper Moon') }
  const elsewhere = { ...work('other', 'Glass Tower', 3), rootPath: `${free[1]}${join(TMP, 'usb-2', 'Glass Tower').slice(2)}` }
  renameSync(join(TMP, 'usb'), join(TMP, 'usb-in-a-drawer'))
  const { app, page, saved } = await start('usb-data', { files: { 'library.json': library([...series, lost, elsewhere], { progress: { 'usb-0': { chapterKey: '2', page: 3, variant: null, updatedAt: Date.now() - 1000 }, other: { chapterKey: '1', page: 2, variant: null, updatedAt: Date.now() - 1e7 } } }) }, size: [1366, 900] })
  await page.waitForSelector('[data-testid=gone-folders]', { timeout: 15000 })
  await until(async () => /4 works/.test(await words(page, '.away-works')))
  ok(await page.locator('[data-testid=away-read-there]').count() === 0, `with the drive in a drawer nothing is offered ("${await words(page, '[data-testid=away-drive]')}")`)
  renameSync(join(TMP, 'usb-in-a-drawer'), join(TMP, 'usb'))
  await page.waitForSelector('[data-testid=away-read-there]', { timeout: 20000 }).catch(() => {})
  ok(/4 works are on drive [A-Z]: now/.test(await words(page, '[data-testid=away-drive]')), `it is plugged in while Home is open, and got another letter ("${await words(page, '[data-testid=away-drive]')}")`)
  const lines = await page.locator('.away-works > *').allInnerTexts()
  ok(lines.length === 3 && await page.locator('.card-missing').count() === 6 && await page.locator('#collection .missing-folder').count() === 0, `one line for each reason, and no box under a book (${lines.map((line) => line.replace(/\s+/g, ' ').trim()).join(' | ')})`)
  await shot(page, 'first-day-15-away')
  await page.locator('.tome', { hasText: 'Glass Tower' }).locator('.tome-book').click()
  await page.waitForSelector('[data-testid=reader-error]')
  await until(async () => /is not connected/.test(await words(page, '[data-testid=reader-error]')))
  ok(/^Drive [A-Z]: is not connected\. The chapter opens by itself when it is\./.test(await words(page, '[data-testid=reader-error]')), `the reader does not speak of a file that was deleted ("${await words(page, '[data-testid=reader-error]')}")`)
  await page.click('#reader-back')
  await page.click('[data-testid=away-read-there]')
  const there = () => saved().series.filter((one) => one.rootPath.toLowerCase().startsWith(join(TMP, 'usb').toLowerCase())).length
  await until(() => there() === 4)
  ok(there() === 4 && saved().progress['usb-0'].page === 3, `with another letter one press reads all of them from there, each at its place (${there()} of 4)`)
  await until(async () => await page.locator('.card-missing').count() === 2)
  ok(await page.locator('.card-missing').count() === 2, 'and only the two others are still missed')
  // The second drive comes back with a part of what it had: that is asked about, and the press is not without an answer.
  lay(join(TMP, 'usb-2', 'Glass Tower'), 1)
  await page.waitForSelector('[data-testid=away-read-there]', { timeout: 20000 }).catch(() => {})
  await page.click('[data-testid=away-read-there]')
  await page.waitForSelector('[data-testid=away-drive] [data-testid=move-question]', { timeout: 8000 })
  ok(/holds 1 of the 3 chapters/.test(await words(page, '[data-testid=move-question]')), `a drive with fewer chapters is asked about ("${await words(page, '[data-testid=move-question]')}")`)
  await app.close()
}

/* 18) Settings in a window that is half a screen wide open on the settings, not on a picture. */
if (!only || only === 18) {
  const { app, page } = await start('narrow', { series: [work('shelf-0', 'Copper Gate', 1)], size: [960, 560], env: upscaler() })
  const tops = (picture) => page.evaluate((selector) => [document.querySelector('.set-pane h2'), document.querySelector(selector)].map((element) => Math.round(element.getBoundingClientRect().top)), picture)
  await openSettings(page, 'translation')
  await page.waitForSelector('[data-testid=lettering-preview][data-drawn]', { timeout: 15000 })
  const [heading, picture] = await tops('.set-preview')
  ok(heading < 300 && picture > heading && await page.locator('[data-testid=translator-claude]').isVisible(), `Translation begins with its heading (at ${heading}), the picture comes after the lettering it shows (at ${picture})`)
  await shot(page, 'first-day-18-translation')
  await openSettings(page, 'upscaling')
  await page.waitForSelector('[data-testid=upscale-preview]', { timeout: 15000 })
  const [second, part] = await tops('.set-preview')
  ok(second < 300 && part > second, `Upscaling too (${second}, ${part})`)
  await app.close()
}

/* 19) Another page at the address of a site: it is no empty list, and its headline no name of a work. */
if (!only || only === 19) {
  const address = (slug) => `https://fake-site.com/comic/${slug}/`
  const shelved = { ...work('shelf-1', 'Silver Alpha', 1), rootPath: address('silver-alpha'), chapters: [1, 2].map((number) => ({ key: String(number), number, label: `Chapter ${number}`, file: `${address('silver-alpha')}chapter-${number}/`, kind: 'web', pageCount: 6, variants: [] })), web: { sourceId: SITES.sites[0].id, url: address('silver-alpha'), thumbnail: null, shelved: true, checkedAt: Date.now() } }
  const followed = [{ sourceId: SITES.sites[0].id, url: address('silver-bravo'), title: 'Silver Bravo', thumbnail: null, followedAt: 1, checkedAt: Date.now(), seen: [] }]
  const { app, page, saved } = await start('sold', { files: { 'library.json': library([shelved], { followed }) } })
  sold = true
  await page.click('[data-testid=topbar-browse]')
  await openSheet(page)
  await page.waitForSelector('.slice.is-silent:has-text("Fake Site")', { timeout: 20000 })
  await page.keyboard.press('Escape')
  await page.waitForSelector('.source-state[role=alert]', { timeout: 10000 })
  ok(/Fake Site did not answer Another page stands at this address now/.test(await words(page, '.source-state[role=alert]')), `Sites says so instead of "lists no works" ("${await words(page, '.source-state[role=alert]')}")`)
  await shot(page, 'first-day-19-sites')
  await page.click('#home')
  await page.locator('.following-card', { hasText: 'Silver Bravo' }).click()
  await page.waitForSelector('[data-testid=site-silent]', { timeout: 10000 })
  ok(await page.locator('.source-follow').count() === 0 && await page.locator('text=This domain is for sale').count() === 0, `nor is its headline a work that can be followed ("${await words(page, '[data-testid=site-silent]')}")`)
  sold = false
  await page.click('#source-again')
  await page.waitForSelector('.source-chapter-open', { timeout: 10000 })
  ok(await page.locator('h1:has-text("Silver Bravo")').count() === 1 && saved().followed[0].title === 'Silver Bravo', 'and when the site is itself again, all is as it was')
  await app.close()
}

/* 20) to 22) The Add dialog: with lookups turned off nobody is asked, the box stands alone, and one chapter leads to its work. */
if (!only || (only >= 20 && only <= 22)) {
  const online = await startOnline(join(TMP, 'online'), siteEnv.MANGA_SHELF_FAKE_SITE)
  const { app, page, saved } = await start('off', { series: [work('shelf-0', 'Copper Gate', 1)], env: online.env })
  const folder = lay(join(TMP, 'off-books', 'Silver Lantern'), 3)
  await choose(app, page, folder)
  ok(!(await page.isChecked('[data-testid=find-online]')) && await page.locator('#add-dialog button[type=submit]').textContent() === 'Add to library', 'with "Look up new series online" off the box is not ticked')
  const [box, button] = await page.evaluate(() => ['#add-dialog .check', '#add-dialog button[type=submit]'].map((selector) => { const { left, right, top, bottom } = document.querySelector(selector).getBoundingClientRect(); return { left, right, top, bottom } }))
  ok(button.top >= box.bottom, `the box and the button do not touch (${Math.round(button.top - box.bottom)} px between them)`)
  await shot(page, 'first-day-21-box')
  await page.click('#add-dialog button[type=submit]')
  await until(() => saved().series.length === 2)
  await sleep(2500)
  ok(online.asked.length === 0, `and nobody is asked for it (${online.asked.join() || 'nobody'})`)
  await page.click('[data-testid=topbar-browse]')
  await chooseSite(page, 'Fake Site')
  await openSiteWork(page, 'Silver Alpha')
  await page.click('#source-to-library')
  await page.waitForSelector('.notice:has-text("Silver Alpha is in your library")')
  ok(!/Looking for/.test(await page.locator('.notices').innerText()) && online.asked.length === 0, 'nor said to be looked for when a work comes from a site')
  await page.click('#home')
  const chapter = join(TMP, 'off-books', 'One Lantern', 'Volume 2', 'Chapter 5')
  for (const name of [4, 5, 6]) { mkdirSync(join(chapter, '..', `Chapter ${name}`), { recursive: true }); for (const number of [1, 2, 3]) writeFileSync(join(chapter, '..', `Chapter ${name}`, `${number}.png`), page300) }
  for (const part of [chapter, resolve(chapter, '..')]) {
    await choose(app, page, part)
    await page.waitForSelector('[data-testid=add-above]', { timeout: 5000 }).catch(() => {})
    ok(await page.inputValue('#add-dialog input[name=title]') === 'One Lantern' && await page.locator('[data-testid=add-above]').count() === 1, `"${part.split('\\').pop()}" is offered under the name of its work ("${await words(page, '[data-testid=add-above]')}")`)
  }
  await shot(page, 'first-day-22-chapter')
  await page.click('[data-testid=add-above] button')
  await until(async () => /3 chapters found/.test(await page.locator('[data-testid=scan-summary]').textContent().catch(() => '')))
  ok(/3 chapters found/.test(await words(page, '[data-testid=scan-summary]')) && await page.inputValue('#add-dialog input[name=title]') === 'One Lantern', 'and one press takes all of them')
  await app.close()
  online.close()
}

/* 24) and 25) Without a mouse, and with a contrast theme of Windows. */
if (!only || only === 24 || only === 25) {
  const { app, page } = await start('hands', { series: [work('shelf-0', 'Copper Gate', 4)] })
  await page.click('.series-card')
  await page.click('.chapter-button >> nth=1')
  await page.waitForSelector('#reader')
  await sleep(800)
  const paint = (selector, part) => page.evaluate(([at, pseudo]) => getComputedStyle(document.querySelector(at), pseudo).backgroundColor, [selector, part])
  await page.emulateMedia({ forcedColors: 'active' })
  await page.keyboard.press('g')
  await page.waitForSelector('.all-pages-cell[aria-current]')
  const open = [['the page that is read', await paint('.all-pages-cell[aria-current] > .all-pages-label'), await paint('.all-pages-cell:not([aria-current]) > .all-pages-label')], ['the button of all pages', await paint('#reader-pages'), await paint('#translate')]]
  // White on white is no difference, whether one of them is clear or not.
  const plain = (colour) => colour.match(/\d+/g).slice(0, 3).join()
  ok(open.every(([, on, off]) => plain(on) !== plain(off)), `with a contrast theme the open page differs from the others (${open.map((pair) => pair.join(' ')).join(' | ')})`)
  await shot(page, 'first-day-25-pages')
  await page.keyboard.press('g')
  await page.emulateMedia({ forcedColors: 'none' })
  const stops = []
  for (let press = 0; press < 24; press++) {
    await page.keyboard.press('Tab')
    stops.push(await page.evaluate(() => { const one = document.activeElement; return one.closest('.rail') ? 'RAIL' : (one.getAttribute('aria-label') ?? one.textContent.trim().slice(0, 20)) || one.id }))
  }
  ok(!stops.includes('RAIL') && new Set(stops).size > 6, `Tab in the reader stops only at what can be seen (${[...new Set(stops)].slice(0, 12).join(', ')})`)
  await page.click('#reader-back')
  await sleep(500)
  await page.locator('.rail-item', { hasText: 'Settings' }).focus()
  await page.keyboard.press('Enter')
  await page.waitForSelector('#settings-title')
  ok(await page.locator('.rail[inert]').count() === 0, 'and out of it the rail is there again')
  await page.emulateMedia({ forcedColors: 'active' })
  await page.click('[data-testid=settings-translation]')
  await page.waitForSelector('[data-testid=translate-notes]:enabled')
  const pairs = [
    ['sections', await paint('.set-nav button[aria-current]', '::before'), await paint('.set-nav button:not([aria-current])', '::before')],
    ['the rail', await paint('.rail-item[aria-current]', '::before'), await paint('.rail-item:not([aria-current])', '::before')],
    ['styles', await paint('[data-testid=style-balanced]'), await paint('[data-testid=style-close]')],
    ['letter size', await paint('.switcher button[aria-pressed="true"]'), await paint('.switcher button[aria-pressed="false"]')]
  ]
  ok(pairs.every(([, on, off]) => on !== off), `with a contrast theme what is chosen differs from the rest (${pairs.map((pair) => pair.join(' ')).join(' | ')})`)
  await shot(page, 'first-day-25-light')
  await page.emulateMedia({ forcedColors: 'active', colorScheme: 'dark' })
  await shot(page, 'first-day-25-dark')
  await app.close()
}

/* 27) The last words of one's own instructions are kept, also when the window is closed at once. */
if (!only || only === 27) {
  const first = await start('notes', { series: [work('shelf-0', 'Copper Gate', 1)] })
  await openSettings(first.page, 'translation')
  await first.page.waitForSelector('[data-testid=translate-notes]:enabled')
  await first.page.locator('[data-testid=translate-notes]').pressSequentially('خلّ الأسماء كما هي قبل الإغلاق')
  await first.app.close()
  const notes = first.saved('settings.json').translate?.notes
  ok(notes === 'خلّ الأسماء كما هي قبل الإغلاق', `what was typed right before closing is kept ("${notes ?? ''}")`)
}

/* 28) Nothing is there on the first day: the empty Home leads to files, to sites and to a backup, in every window. */
if (!only || only === 28) {
  const { app, page } = await start('nothing-yet', { files: { 'sites.json': { version: 1, sites: [] } }, size: [1093, 535] })
  await page.waitForSelector('[data-testid=first-day]')
  /** What can be pressed, whether it is in the window, and whether the book lies over it or over the name of the app. */
  const stands = () => page.evaluate(() => {
    const boxOf = (one) => one.getBoundingClientRect(), book = boxOf(document.querySelector('.first-day-book')), title = boxOf(document.querySelector('#hero-title span:first-child'))
    const all = [...document.querySelectorAll('.first-actions button')].map((one) => ({ says: one.textContent.trim(), box: boxOf(one) }))
    return { says: all.map(({ says }) => says).join(), isIn: all.every(({ box }) => box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight) && title.top >= 0, isFree: all.every(({ box }) => box.right < book.left || box.top > book.bottom), scrolls: document.documentElement.scrollHeight > innerHeight + 1 }
  })
  const small = await stands()
  ok(small.says === 'Add your files,Add a site,Restore a backup…' && small.isIn && small.isFree, `the empty Home leads to files, to a site and to a backup, all of it inside of a small window: ${JSON.stringify(small)}`)
  await shot(page, 'first-day-28-empty')
  for (const [wide, high] of [[1920, 1040], [1366, 700], [1000, 700]]) {
    await app.evaluate(({ BrowserWindow }, box) => { const window = BrowserWindow.getAllWindows()[0]; window.unmaximize(); window.setContentSize(...box) }, [wide, high])
    await page.waitForFunction((wide) => Math.abs(innerWidth - wide) < 30, wide)
    await page.waitForTimeout(250)
    const now = await stands()
    ok(now.isIn && now.isFree && !now.scrolls, `and in one of ${wide} by ${high}, with nothing to scroll: ${JSON.stringify(now)}`)
    await shot(page, `first-day-28-${wide}`)
  }
  await page.locator('[data-testid=welcome-sites]').focus()
  await page.keyboard.press('Enter')
  await page.waitForSelector('[data-testid=first-site]')
  ok(/Sites/.test(await words(page, '.rail-item[aria-current]')) && await words(page, '#sources-title') === 'Your sites go here', 'one press leads to where a site is added')
  await page.keyboard.press('Escape')
  await page.waitForSelector('[data-testid=first-day]')
  ok(await until(() => page.evaluate(() => document.activeElement?.dataset.testid === 'welcome-sites')), 'and Escape leads back to the button')
  await app.close()
}

site.closeAllConnections()
site.close()
if (!process.exitCode) rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
