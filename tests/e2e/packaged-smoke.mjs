// The packaged build itself (release/win-unpacked, or the path of another Manga Shelf.exe as argument):
// the shelf opens, an archive page and a PDF page are drawn under the production rules, the switches for
// developers are off, and files on its command line open. Playwright's electron.launch attaches through
// --inspect, which the packaged app refuses on purpose, so this starts the exe like a person does and looks
// at its window over CDP.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { makePng, makeZip } from './fixtures.mjs'
import { ROOT, cleanEnv } from './harness.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
const EXE = resolve(process.argv[2] ?? resolve(ROOT, 'release/win-unpacked/Manga Shelf.exe'))
if (!existsSync(EXE)) { console.log(`FAIL  there is no packaged app at ${EXE}`); process.exit(1) }

/** One page with a black square on it: the smallest PDF pdf.js draws something from. */
function makePdf() {
  const content = '0 0 0 rg 60 60 180 280 re f'
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Contents 4 0 R /Resources << >> >>', `<< /Length ${content.length} >>\nstream\n${content}\nendstream`]
  let text = '%PDF-1.4\n'
  const offsets = objects.map((object, index) => { const at = text.length; text += `${index + 1} 0 obj\n${object}\nendobj\n`; return at })
  const start = text.length
  return Buffer.from(`${text}xref\n0 5\n0000000000 65535 f \n${offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`, 'latin1')
}

const DATA = resolve(ROOT, '.tmp/packaged-smoke')
const BOOKS = resolve(DATA, 'books')
const USER_DATA = resolve(DATA, 'userdata')
rmSync(DATA, { recursive: true, force: true })
mkdirSync(BOOKS, { recursive: true })
mkdirSync(USER_DATA, { recursive: true })
writeFileSync(resolve(BOOKS, 'ch1.cbz'), makeZip([1, 2].map((page) => ({ name: `${page}.png`, data: makePng(300, 450) }))))
writeFileSync(resolve(BOOKS, 'ch2.pdf'), makePdf())
writeFileSync(resolve(USER_DATA, 'settings.json'), JSON.stringify({ gpuAcceleration: false, autoLookupOnline: false, autoUpdate: false }))
writeFileSync(resolve(USER_DATA, 'library.json'), JSON.stringify({
  version: 1, series: [{ id: 'smoke-1', title: 'Smoke Test', rootPath: BOOKS, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1,
    chapters: [{ key: '1', number: 1, label: 'Chapter 1', file: 'ch1.cbz', kind: 'zip', variants: [] }, { key: '2', number: 2, label: 'Chapter 2', file: 'ch2.pdf', variants: [] }] }],
  progress: {}, read: {}, bookmarks: {}, readerPrefs: { mode: 'single', fit: 'height', zoom: 1 }, followed: [], generation: 1, seriesCount: 1
}))
const env = cleanEnv({ MANGA_SHELF_USER_DATA: USER_DATA, MANGA_SHELF_ANILIST_OFF: '1', MANGA_SHELF_INKWELL_OFF: '1', MANGA_SHELF_SOURCES_OFF: '1', ELECTRON_RENDERER_URL: '' })

const freePort = () => new Promise((done) => { const server = createServer().listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => done(port)) }) })
const answers = (port) => fetch(`http://127.0.0.1:${port}/json/version`).then((response) => response.ok, () => false)
const [port, inspectPort] = [await freePort(), await freePort()]
const switches = [`--remote-debugging-port=${port}`, `--inspect=127.0.0.1:${inspectPort}`]
// Beside the screen, out of sight of whoever works at this PC; MANGA_SHELF_TEST_VISIBLE=1 shows the window. A window that
// nobody can see would otherwise be slowed down.
const unseen = ['--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding']
const errors = []
async function start(...files) {
  const app = process.env.MANGA_SHELF_TEST_VISIBLE
    ? spawn(EXE, [...switches, ...files], { env, stdio: 'ignore' })
    : spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', resolve(import.meta.dirname, 'aside.ps1'), '-Exe', EXE, '-Arguments', [...switches, ...unseen, ...files.map((file) => `"${file}"`)].join(' ')], { env, stdio: 'ignore', windowsHide: true })
  const ended = new Promise((done) => app.once('exit', (code) => done(code)))
  process.on('exit', () => { if (app.exitCode === null) spawnSync('taskkill', ['/pid', String(app.pid), '/t', '/f'], { stdio: 'ignore' }) })
  for (let tries = 0; tries < 80 && app.exitCode === null && !(await answers(port)); tries++) await sleep(250)
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`)
  let page
  for (let tries = 0; tries < 80 && !page; tries++) { page = browser.contexts()[0].pages().find((entry) => entry.url().startsWith('manga://app/')); if (!page) await sleep(250) }
  page?.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
  page?.on('pageerror', (error) => errors.push(error.message))
  /** Closes the window; the exit code of the app, or that there is none. */
  const close = async () => {
    await page.evaluate(() => window.close()).catch(() => {})
    const code = await Promise.race([ended, sleep(15000).then(() => 'still running')])
    await browser.close().catch(() => {})
    return code
  }
  return { page, close }
}
const { page, close } = await start()
ok(!!page, `the packaged app opens its window: ${page?.url()}`)

const drawn = async (chapter) => {
  await page.click(`[data-chapter="${chapter}"]`)
  await page.waitForSelector('#spread .page-host canvas', { timeout: 20000 })
  await sleep(600)
  const dark = await page.evaluate(() => {
    const canvas = document.querySelector('#spread .page-host canvas')
    const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
    const colours = new Set()
    for (let at = 0; at < data.length; at += 4 * 97) colours.add(`${data[at] >> 5},${data[at + 1] >> 5},${data[at + 2] >> 5}`)
    return colours.size
  })
  await page.click('[data-back]')
  await page.waitForSelector(`[data-chapter="${chapter}"]`)
  return dark > 1
}
await page.waitForSelector('.series-card', { timeout: 20000 })
await page.click('.series-card')
await page.waitForSelector('[data-chapter="1"]')
ok(await drawn(1), 'a page of an archive is drawn')
ok(await drawn(2), 'a page of a PDF is drawn (pdf.js and its worker come with the window)')
ok(errors.length === 0, `no errors in the window${errors.length ? `: ${errors.join(' | ')}` : ''}`)

ok(!(await answers(inspectPort)), '--inspect is not listened to')
const asNode = spawnSync(EXE, ['-e', `require('node:fs').writeFileSync(${JSON.stringify(resolve(DATA, 'ran-as-node'))}, 'x')`], { env: { ...env, ELECTRON_RUN_AS_NODE: '1', MANGA_SHELF_USER_DATA: resolve(DATA, 'other') }, timeout: 6000, stdio: 'ignore', windowsHide: true })
if (asNode.pid) spawnSync('taskkill', ['/pid', String(asNode.pid), '/t', '/f'], { stdio: 'ignore' })
ok(!existsSync(resolve(DATA, 'ran-as-node')), 'the exe does not run code of others as plain Node')

const code = await close()
ok(code === 0, `closing the window ends the app (${code})`)
const saved = JSON.parse(readFileSync(resolve(USER_DATA, 'library.json'), 'utf8'))
ok(saved.progress['smoke-1']?.chapterKey === '2', 'the reading place was saved')

// As the Explorer starts it: with a file, and a second time while it runs.
const [road, moon] = ['طريق الفضة 12.cbz', 'Paper Moon 3.cbz'].map((name) => {
  const path = resolve(DATA, 'My files', name)
  mkdirSync(resolve(DATA, 'My files'), { recursive: true })
  writeFileSync(path, makeZip([1, 2].map((number) => ({ name: `${number}.png`, data: makePng(300, 450) }))))
  return path
})
const reader = await start(road)
const opens = (words) => reader.page.waitForFunction((name) => document.querySelector('.reader-heading')?.textContent.includes(name) && document.querySelector('#spread .page-host canvas'), words, { timeout: 20000 }).then(() => true, () => false)
ok(await opens('طريق الفضة'), 'a file on the command line opens in the reader')
const second = await new Promise((done) => spawn(EXE, [moon], { env, stdio: 'ignore', windowsHide: true }).once('exit', done))
ok(second === 0 && await opens('Paper Moon'), 'a second start hands its file to the app that runs')
await reader.close()
process.exit()
