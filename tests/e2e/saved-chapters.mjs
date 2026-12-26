// Chapters that are saved from a site, over a few weeks: a folder with other things in it, a line that breaks, a drive that is not
// plugged in while the site takes chapters down, the folder at another place, a new PC, works that were taken down among the followed
// ones, chapters that join a work of files, and a folder from somebody else. A made-up site on this computer.
// node saved-chapters.mjs [number]: only that part (2 to 4 go on where 1 ended).
import { createServer } from 'node:http'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { makePng, makeZip } from './fixtures.mjs'
import { chooseSite, goHome, launchApp, openSettings, openSiteWork, ROOT, shot } from './harness.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
const until = async (test, ms = 15000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) { const value = await Promise.resolve().then(test).catch(() => null); if (value) return value } return null }
const only = Number(process.argv[2]) || 0
const TMP = resolve(ROOT, '.tmp/saved-chapters')
rmSync(TMP, { recursive: true, force: true })
mkdirSync(TMP, { recursive: true })
let running
process.on('uncaughtException', async (error) => { console.log(`FAIL  ${String(error?.stack ?? error).slice(0, 900)}`); await running?.close().catch(() => {}); process.exit(1) })
const words = async (page, selector) => ((await page.locator(selector).first().textContent({ timeout: 3000 }).catch(() => null)) ?? '').replace(/\s+/g, ' ').trim()

/** The site: eight works of eight chapters, whose pages and pictures can be in trouble each on their own. */
const picture = makePng(300, 450)
const works = new Map('Alpha Bravo Charlie Delta Echo Foxtrot Golf Hotel'.split(' ').map((name) => [`silver-${name.toLowerCase()}`, { title: `Silver ${name}`, chapters: 8, gone: new Set(), status: 200 }]))
const site = { down: false, pictures: null, pictureMs: 0, asked: [], given: 0 }
const server = createServer(async (request, response) => {
  const { pathname } = new URL(request.url, 'https://fake-site.com')
  site.asked.push(pathname)
  if (site.down) return request.socket.destroy()
  const send = (status, type, body) => { response.writeHead(status, { 'content-type': type }); response.end(body) }
  const [, kind, slug, chapter] = pathname.split('/')
  if (kind === 'covers') return send(200, 'image/png', picture)
  if (kind === 'scans') {
    if (site.pictureMs) await sleep(site.pictureMs)
    if (site.down) return request.socket.destroy()
    if (site.pictures) return send(site.pictures, 'text/html', 'no')
    site.given++
    return send(200, 'image/png', picture)
  }
  const work = works.get(slug)
  if (kind && !work) return send(404, 'text/html', 'gone')
  if (work && work.status !== 200) return send(work.status, 'text/html', 'no')
  const numbers = work ? Array.from({ length: work.chapters }, (_, index) => work.chapters - index).filter((number) => !work.gone.has(number)) : []
  const body = !kind ? [...works].map(([name, { title }]) => `<div><a href="/comic/${name}/"><img src="/covers/${name}.png" alt="${title}"></a><h3><a href="/comic/${name}/">${title}</a></h3></div>`).join('')
    : chapter ? (numbers.includes(Number(chapter.split('-')[1])) ? `<h1>${work.title}</h1><div>${[1, 2, 3, 4, 5, 6].map((number) => `<p><img src="/scans/${slug}/${chapter}/${number}.png"></p>`).join('')}</div>` : null)
      : `<div><img src="/covers/${slug}.png" alt="${work.title}"><h1>${work.title}</h1></div><ul>${numbers.map((number) => `<li><a href="/comic/${slug}/chapter-${number}/">Chapter ${number}</a></li>`).join('')}</ul>`
  send(body === null ? 404 : 200, 'text/html; charset=utf-8', `<html><head><meta property="og:site_name" content="Fake Site"></head><body>${body ?? 'gone'}</body></html>`)
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const SITE = 'custom:fake-site.com'
const SITES = { version: 1, hidden: [], sites: [{ id: SITE, name: 'Fake Site', baseUrl: 'https://fake-site.com', language: 'en', recipe: { render: [], works: 'comic/*', list: null, search: '/?s={q}' } }] }

async function start(name, { downloads, settings = {}, library, env = {} } = {}) {
  const userData = join(TMP, name)
  if (!existsSync(userData)) {
    mkdirSync(userData, { recursive: true })
    const files = { 'settings.json': { gpuAcceleration: false, autoLookupOnline: false, autoUpdate: false, ...settings }, 'sites.json': SITES, ...(library ? { 'library.json': library } : {}) }
    for (const [file, content] of Object.entries(files)) writeFileSync(join(userData, file), JSON.stringify(content))
  }
  const { app, page } = await launchApp({ userData, env: {
    MANGA_SHELF_FAKE_SITE: `http://127.0.0.1:${server.address().port}`, MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '30',
    MANGA_SHELF_DOWNLOAD_DEBOUNCE: '150', MANGA_SHELF_DOWNLOAD_POLL: '400', MANGA_SHELF_DOWNLOAD_STABLE_MS: '500', MANGA_SHELF_PICK_WEB_DOWNLOAD: downloads, ...env
  } })
  running = app
  await page.waitForSelector('#add, .series-card, #hero-title', { timeout: 20000 })
  const read = (file) => JSON.parse(readFileSync(join(userData, file), 'utf8'))
  /** What the library has of each work: where it is from, its chapters, and how many of them lie on the disk. */
  const shelf = () => read('library.json').series.map(({ title, web, chapters }) => `${title} ${web ? 'site' : 'folder'} ${chapters.length}/${chapters.filter((chapter) => chapter.absolutePath || !web).length}`).sort().join(', ')
  return { app, page, userData, read, shelf }
}
/** What the app wrote is changed while it is closed. */
const change = (userData, file, edit) => { const path = join(userData, file), content = JSON.parse(readFileSync(path, 'utf8')); edit(content); writeFileSync(path, JSON.stringify(content)) }
const aDayAgo = (userData) => change(userData, 'library.json', (library) => { for (const entry of [...library.followed, ...library.series.flatMap((series) => series.web ?? [])]) entry.checkedAt -= 24 * 3600_000 })
const openWork = async (page, name) => { await goHome(page); await page.click('[data-testid=topbar-browse]'); await chooseSite(page, 'Fake Site'); await openSiteWork(page, name); await page.locator('.source-chapter-open').first().waitFor() }
const download = (page, number) => page.click(`button[aria-label="Download this chapter: Chapter ${number}"]`)
const downloadAll = async (page) => { await page.click('[data-testid=download-menu]'); await page.click('[data-testid=download-all]') }
const jobs = (page) => page.evaluate(() => window.mangaShelf.listSourceDownloads())
const here = (folder, work) => (existsSync(join(folder, work)) ? readdirSync(join(folder, work)).filter((name) => !name.startsWith('.')) : [])
const wifi = async (app, on) => { site.down = !on; await app.evaluate(({ net, session }, there) => { net.isOnline = () => there; if (!there) void session.fromPartition('manga-site-requests', { cache: false }).closeAllConnections() }, on) }
const put = (folder, files, data = picture) => { mkdirSync(folder, { recursive: true }); for (const file of files) writeFileSync(join(folder, file), data) }

const first = join(TMP, 'Pictures'), second = join(TMP, 'New drive', 'Manga')

/* 1) "Pictures" is chosen for downloads, and the site and the line have their moods. */
if (!only || only <= 4) {
  put(join(first, 'Phone', '2023', '11'), ['a.png', 'b.png', 'c.png'])
  put(join(first, 'Camera Roll', '2024-05'), ['a.png', 'b.png', 'c.png'])
  put(join(first, 'Signals and Systems'), ['Chapter 1.pdf', 'Chapter 2.pdf'], '%PDF-1.4')
  const { app, page, userData, read, shelf } = await start('one', { downloads: first })
  await openWork(page, 'Silver Bravo')
  // The pictures break off in the middle, while the pages of the site answer.
  await downloadAll(page)
  await until(() => here(first, 'Silver Bravo').length >= 2)
  site.pictures = 503
  await until(async () => (await jobs(page)).some((job) => job.waitsFor))
  await sleep(1500)
  ok(!(await jobs(page)).some((job) => job.status === 'error'), 'pictures that do not come for a while cost no chapter')
  ok(await app.evaluate(({ powerSaveBlocker }) => Array.from({ length: 9 }, (_, id) => id).some((id) => powerSaveBlocker.isStarted(id))), 'the PC is kept awake for what waits')
  site.pictures = null
  await until(async () => (await jobs(page)).every((job) => job.status === 'done'), 60000)
  ok(here(first, 'Silver Bravo').length === 8, `they go on by themselves when it is back (${here(first, 'Silver Bravo').length} of 8)`)
  await until(() => shelf() === 'Silver Bravo site 8/8')
  await sleep(2500)
  ok(shelf() === 'Silver Bravo site 8/8', `nothing but that work came from "Pictures" into the library (${shelf()})`)
  // One chapter alone, and the Wi-Fi goes.
  await openWork(page, 'Silver Delta')
  site.pictureMs = 250
  site.given = 0
  await download(page, 8)
  await until(() => site.given >= 2)
  await wifi(app, false)
  await sleep(1500)
  await wifi(app, true)
  await until(() => here(first, 'Silver Delta').length === 1, 30000)
  ok(here(first, 'Silver Delta').length === 1, 'a single chapter goes on after the Wi-Fi was gone')
  // Cancelled while the site is slow.
  site.pictureMs = 20000
  await openWork(page, 'Silver Golf')
  await download(page, 3)
  await until(async () => (await jobs(page)).some((job) => job.status === 'running'))
  await sleep(500)
  await page.locator('.rail-item', { hasText: 'Downloads' }).click()
  await page.locator('.dl-job.status-running .dl-cancel').click()
  const gone = await until(async () => !(await jobs(page)).some((job) => job.status !== 'done'), 2000)
  ok(gone, '"Cancel" ends a chapter at once, however slow the site is')
  await until(() => !existsSync(join(first, 'Silver Golf')))
  ok(!existsSync(join(first, 'Silver Golf')), 'and leaves no empty folder')
  site.pictureMs = 0
  await page.keyboard.press('Escape')
  await openSettings(page, 'library')
  ok((await words(page, '[data-testid=web-downloads-path]')).endsWith('Pictures') && !(read('settings.json').downloadFolders ?? []).length, 'the folder is the one for downloads, and none that is looked through')
  await app.close()

  /* 2) The site takes three chapters down, and on that day the drive is not plugged in. */
  works.get('silver-bravo').gone = new Set([1, 2, 3])
  aDayAgo(userData)
  renameSync(first, `${first}-away`)
  site.asked.length = 0
  {
    const { app, shelf } = await start('one', { downloads: first })
    await until(() => site.asked.includes('/comic/silver-bravo/'), 30000)
    await sleep(2500)
    ok(/Silver Bravo site 8\/8/.test(shelf()), `chapters the site took down stay while their drive is away (${shelf()})`)
    await app.close()
  }

  /* 3) Version 1.9.5 lost them. The folder lies elsewhere by now, and is shown to the app. */
  change(userData, 'library.json', (library) => { const bravo = library.series.find((series) => series.title === 'Silver Bravo'); bravo.chapters = bravo.chapters.filter((chapter) => chapter.number > 3) })
  mkdirSync(join(TMP, 'New drive'))
  renameSync(`${first}-away`, second)
  {
    const { app, page, shelf, read } = await start('one', { downloads: second })
    await openSettings(page, 'library')
    await page.click('[data-testid=choose-web-downloads]')
    await until(() => /Silver Bravo site 8\/8/.test(shelf()))
    ok(/Silver Bravo site 8\/8, Silver Delta site 8\/1/.test(shelf()), `the folder at its new place takes the library along, and what was lost is back (${shelf()})`)
    const bravo = read('library.json').series.find((series) => series.title === 'Silver Bravo')
    ok(bravo.chapters.map((chapter) => chapter.key).join() === '1,2,3,4,5,6,7,8' && bravo.chapters.every((chapter) => chapter.absolutePath.startsWith(second)), 'in their order, and every one from there')
    await shot(page, 'saved-chapters-3-settings')
    await openWork(page, 'Silver Bravo')
    const listed = await page.locator('.source-chapter-dl.is-done').count()
    ok(listed === 8, `the page of the work lists them as well, as saved (${listed})`)
    await openWork(page, 'Silver Alpha')
    await download(page, 1)
    await until(() => here(second, 'Silver Alpha').length === 1)
    ok(here(second, 'Silver Alpha').length === 1 && !existsSync(first), 'new chapters go there, and the old folder is not made again')
    await app.close()
  }

  /* 4) A new PC: the app knows nothing, and the old folder is chosen. */
  {
    const { app, page, shelf, read } = await start('new', { downloads: second })
    await openWork(page, 'Silver Echo')
    await download(page, 2)
    const whole = 'Silver Alpha site 1/1, Silver Bravo site 8/8, Silver Delta site 1/1, Silver Echo site 8/1'
    await until(() => shelf() === whole, 30000)
    ok(shelf() === whole, `the works come back as works of their site (${shelf()})`)
    ok(read('library.json').series.every((series) => !series.newChapters?.length), 'and nothing in them is called new')
    await goHome(page)
    await shot(page, 'saved-chapters-4-home')
    await app.close()
  }
}

/* 5) Two of the followed works were taken down. The others have a new chapter. */
if (!only || only === 5) {
  const { app, page, userData } = await start('follow', { downloads: join(TMP, 'unused') })
  const names = ['Alpha', 'Charlie', 'Echo', 'Foxtrot', 'Hotel'].map((name) => `Silver ${name}`)
  for (const name of names) { await openWork(page, name); await page.click('.source-follow'); if (name === 'Silver Alpha') await page.click('#source-to-library') }
  await sleep(1200)
  await app.close()
  aDayAgo(userData)
  // The newest followed one is asked first.
  for (const slug of ['silver-hotel', 'silver-foxtrot']) works.get(slug).status = 403
  for (const work of works.values()) work.chapters = 9
  const again = await start('follow', { downloads: join(TMP, 'unused') })
  await until(async () => /^3 new/.test(await words(again.page, '[data-testid=news-badge]')), 40000)
  ok(/^3 new/.test(await words(again.page, '[data-testid=news-badge]')), `works that were taken down do not stop the news of the others (${await words(again.page, '[data-testid=news-badge]')})`)
  // Read on the phone, and marked here.
  await again.page.click('[data-testid=topbar-browse]')
  await again.page.click('[data-testid=yours-menu]')
  ok(/^Looked/.test(await words(again.page, '[data-testid=news-status]')), `and the site is not called silent (${await words(again.page, '[data-testid=news-status]')})`)
  await again.page.keyboard.press('Escape')
  await openWork(again.page, 'Silver Alpha')
  // A menu closes when the page is scrolled: the row is brought into view before.
  await again.page.locator('.source-chapter', { hasText: /^Chapter 9/ }).scrollIntoViewIfNeeded(); await sleep(300)
  await again.page.locator('.source-chapter', { hasText: /^Chapter 9/ }).click({ button: 'right' })
  await again.page.click('text="Mark as read up to here"')
  await until(async () => /^2 new/.test(await words(again.page, '[data-testid=news-badge]')))
  ok(/^2 new/.test(await words(again.page, '[data-testid=news-badge]')), 'a chapter that is marked as read is no longer new on the side')
  await again.app.close()
  for (const work of works.values()) Object.assign(work, { status: 200, chapters: 8 })
}

/* 6) A PC that 1.9.5 set up: the folder for downloads stands among those that are looked through. It is taken off that list. */
if (!only || only === 6) {
  const folder = join(TMP, 'old way'), books = join(TMP, 'books', 'Silver Charlie')
  put(books, ['ch1.cbz', 'ch2.cbz'], makeZip([{ name: '1.png', data: picture }]))
  mkdirSync(folder)
  const chapters = [1, 2].map((number) => ({ key: String(number), number, label: `Chapter ${number}`, file: `ch${number}.cbz`, kind: 'zip', variants: [] }))
  const library = { version: 1, series: [{ id: 'charlie', title: 'Silver Charlie', rootPath: books, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, chapters }], progress: {}, read: {}, bookmarks: {}, readerPrefs: { mode: 'single', fit: 'height', zoom: 1 }, followed: [], generation: 3, savedAt: Date.now() - 3_600_000, seriesCount: 1 }
  const { app, page, shelf } = await start('old', { downloads: folder, library, settings: { webDownloadFolder: folder, downloadFolders: [{ path: folder, layout: 'series' }] } })
  await openSettings(page, 'library')
  await page.click('[data-testid=remove-download-folder]')
  await until(async () => await page.locator('[data-testid=remove-download-folder]').count() === 0)
  await openWork(page, 'Silver Charlie')
  await download(page, 5)
  await until(() => shelf() === 'Silver Charlie folder 3/3')
  ok(shelf() === 'Silver Charlie folder 3/3', `chapters go on joining their folder work after the folder was taken off the list (${shelf()})`)
  await app.close()

  // That chapter says nothing of the app. The folder is copied, the copy is chosen, and the first one deleted later.
  const copy = join(TMP, 'new way')
  cpSync(folder, copy, { recursive: true })
  const lies = (read) => read('library.json').series[0].chapters.find((chapter) => chapter.number === 5)?.absolutePath
  {
    const { app, page, read } = await start('old', { downloads: copy })
    await openSettings(page, 'library')
    await page.click('[data-testid=choose-web-downloads]')
    await until(() => read('settings.json').webDownloadFolder === copy)
    await sleep(1500)
    ok(lies(read) === join(folder, 'Silver Charlie', 'Chapter 5'), 'a copy of the folder is chosen: while the first one is there everything stays where it is')
    await app.close()
  }
  rmSync(folder, { recursive: true })
  {
    const { app, read } = await start('old', { downloads: copy })
    await until(() => lies(read) === join(copy, 'Silver Charlie', 'Chapter 5'))
    ok(lies(read) === join(copy, 'Silver Charlie', 'Chapter 5'), `and is read from the copy once the first one is gone (${lies(read)})`)
    await app.close()
  }
  {
    const { app, page, shelf } = await start('old-new', { downloads: copy, library })
    await openSettings(page, 'library')
    await page.click('[data-testid=choose-web-downloads]')
    await until(() => shelf() === 'Silver Charlie folder 3/3')
    ok(shelf() === 'Silver Charlie folder 3/3', `on a new PC it joins its work again (${shelf()})`)
    await app.close()
  }
}

/* 7) Chapters the app saved on another PC are put into the folder for auto-import. */
if (!only || only === 7) {
  const inbox = join(TMP, 'inbox'), work = 'https://fake-site.com/comic/silver-golf/'
  mkdirSync(inbox)
  const { app, shelf } = await start('auto-import', { downloads: join(TMP, 'unused'), settings: { autoImportFolder: inbox }, env: { MANGA_SHELF_AUTO_IMPORT_DEBOUNCE: '300' } })
  for (const number of [1, 2]) {
    const chapter = join(inbox, 'Silver Golf', `Chapter ${number}`)
    put(chapter, ['001.png', '002.png'])
    writeFileSync(join(chapter, '.manga-shelf.json'), JSON.stringify({ version: 1, sourceId: SITE, workUrl: work, workTitle: 'Silver Golf', chapterUrl: `${work}chapter-${number}/`, chapterTitle: `Chapter ${number}`, number, pages: [1, 2].map((page) => `https://fake-site.com/scans/silver-golf/chapter-${number}/${page}.png`) }))
  }
  await until(() => shelf() === 'Silver Golf folder 2/2', 20000)
  ok(shelf() === 'Silver Golf folder 2/2', `chapters somebody else saved come in like any other folder (${shelf()})`)
  await app.close()
}

server.closeAllConnections()
server.close()
if (!process.exitCode) rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
