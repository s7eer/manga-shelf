// What a friend meets on the first day and in the weeks after it: a folder chosen wrongly, a name in Arabic, no connection,
// a small screen, a PC without a graphics card. Everything is played on this computer. node first-day.mjs [number]: only that part.
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { makePng, makeZip } from './fixtures.mjs'
import { launchApp, openSettings, ROOT, shot } from './harness.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
const until = async (test, ms = 12000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) { const value = await test(); if (value) return value } return null }
const only = Number(process.argv[2]) || 0
const TMP = resolve(ROOT, '.tmp/first-day')
rmSync(TMP, { recursive: true, force: true })
const page300 = makePng(300, 450)
/** A part that breaks off leaves no app behind. */
let running
process.on('uncaughtException', async (error) => { console.log(`FAIL  ${String(error?.stack ?? error).slice(0, 900)}`); await running?.close().catch(() => {}); process.exit(1) })
const words = async (page, selector) => (await page.locator(selector).first().innerText()).replace(/\s+/g, ' ').trim()

/** A site on this computer: ten works of six chapters, six pages each. */
const TITLES = 'Alpha Bravo Charlie Delta Echo Foxtrot Golf Hotel India Juliett'.split(' ').map((name) => `Silver ${name}`)
const slugOf = (title) => title.toLowerCase().replace(' ', '-')
const site = createServer((request, response) => {
  const url = new URL(request.url, 'https://fake-site.com')
  const [, kind, slug, chapter] = url.pathname.split('/')
  if (kind === 'covers' || kind === 'scans') { response.writeHead(200, { 'content-type': 'image/png' }); response.end(page300); return }
  const title = TITLES.find((one) => slugOf(one) === slug)
  const body = !kind ? TITLES.map((one) => `<div><a href="/comic/${slugOf(one)}/"><img src="/covers/${slugOf(one)}.png" alt="${one}"></a><h3><a href="/comic/${slugOf(one)}/">${one}</a></h3></div>`).join('')
    : !title ? null
      : chapter ? `<h1>${title}</h1><div>${[1, 2, 3, 4, 5, 6].map((number) => `<p><img src="/scans/${slug}/${chapter}/${number}.png"></p>`).join('')}</div>`
        : `<div><img src="/covers/${slug}.png" alt="${title}"><h1>${title}</h1></div><ul>${[6, 5, 4, 3, 2, 1].map((number) => `<li><a href="/comic/${slug}/chapter-${number}/">Chapter ${number}</a></li>`).join('')}</ul>`
  response.writeHead(body === null ? 404 : 200, { 'content-type': 'text/html; charset=utf-8' })
  response.end(`<html><head><meta property="og:site_name" content="Fake Site"></head><body>${body ?? 'gone'}</body></html>`)
})
await new Promise((done) => site.listen(0, '127.0.0.1', done))
const SITES = { version: 1, hidden: [], sites: [{ id: 'custom:fake-site.com', name: 'Fake Site', baseUrl: 'https://fake-site.com', language: 'en', recipe: { render: [], works: 'comic/*', list: null, search: '/?s={q}' } }] }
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
const chaptersIn = (folder) => (existsSync(folder) ? readdirSync(folder, { recursive: true }).filter((name) => /Chapter \d+$/.test(name)).map((name) => name.replace(/\\/g, '/')).sort() : [])

/* 1) The folder for downloads: chosen wrongly, or on a drive that is gone, another one takes its place. */
if (!only || only === 1) {
  const gone = `${[...'QRSTUVWXYZ'].find((letter) => !existsSync(`${letter}:\\`))}:\\Manga`
  const second = join(TMP, 'مانجا', 'التحميلات'), third = join(TMP, 'third')
  for (const folder of [second, third]) mkdirSync(folder, { recursive: true })
  const { app, page, saved } = await start('place', { settings: { webDownloadFolder: gone, downloadFolders: [{ path: gone, layout: 'series' }] } })
  const openWork = async (title) => { await page.click('#home'); await page.click('[data-testid=topbar-browse]'); await page.click('[data-testid=source-tab]:has-text("Fake Site")'); await page.locator('.work', { hasText: title }).first().click(); await page.locator('.source-chapter-open').first().waitFor() }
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

site.closeAllConnections()
site.close()
if (!process.exitCode) rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
