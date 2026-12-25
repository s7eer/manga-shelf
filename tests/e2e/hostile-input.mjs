// A book and an archive that mean no good, the app's own addresses asked for what they must not give, and updates that are not
// what their list says. Nothing here reaches past this computer.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import { epubFiles } from '../fixtures/books.ts'
import { makePng, makeZip } from './fixtures.mjs'
import { goHome, launchApp, openSettings, ROOT, shot } from './harness.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
const BASE = resolve(ROOT, '.tmp/hostile-input')
rmSync(BASE, { recursive: true, force: true })
const listen = async (answer) => { const server = createServer(answer); await new Promise((done) => server.listen(0, '127.0.0.1', done)); return server }

/* ---------- a book, an archive, and the app's own addresses ---------- */
const asked = []
const listener = await listen((request, response) => { asked.push(request.url); response.end('x') })
const home = `http://127.0.0.1:${listener.address().port}`
const books = join(BASE, 'books'), comics = join(BASE, 'comics', 'Silver Road'), userData = join(BASE, 'user')
for (const folder of [books, comics]) mkdirSync(folder, { recursive: true })
const bad = `<h1>One</h1><script>window.RAN = 1; fetch('${home}/script')</script><img src="${home}/picture.png" onerror="window.RAN = 2"/><iframe src="${home}/frame"></iframe>
<svg onload="window.RAN = 3"><script>window.RAN = 4</script></svg><p style="background:url(${home}/style)">Words &lt;img src=x onerror=window.RAN=5&gt; of the story.</p><p><a href="javascript:window.RAN=6">a link</a></p>
<img src="../../../../../../Windows/win.ini"/><img src="data:image/svg+xml;base64,PHN2Zy8+"/><link rel="stylesheet" href="${home}/css"/><object data="${home}/object"/>${'<p>More of the story.</p>'.repeat(30)}`
const plain = ['Two', 'Three'].map((name) => ({ file: `${name}.xhtml`, html: `<h1>${name}</h1><p>Fine.</p>` }))
const book = join(books, 'Silver Book.epub')
writeFileSync(book, makeZip(epubFiles({ title: '<img src=x onerror=window.RAN=7>Silver Book', pages: [{ file: 'One.xhtml', html: bad }, ...plain], contents: [['One <b onmouseover="window.RAN=8">x</b>', 'One.xhtml'], ['Two', 'Two.xhtml'], ['Three', 'Three.xhtml']] })))
writeFileSync(join(comics, 'Chapter 1.cbz'), makeZip([
  { name: '../../../../out-1.png', data: makePng(400, 600) }, { name: 'C:\\out-2.png', data: makePng(400, 600) }, { name: '3.png', data: Buffer.from('<html><script>window.RAN=9</script>') },
  { name: '4.svg', data: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="window.RAN=10"/>') }
]))
const beside = readdirSync(BASE).join()

let { app, page } = await launchApp({ userData, pick: comics, env: { MANGA_SHELF_LOOKUP_FAIL: '1', MANGA_SHELF_OPEN_EXTERNAL: 'off' } })
const add = async () => {
  await page.click('#add'); await page.click('[data-testid=choose-folder]'); await page.waitForSelector('[data-testid=scan-summary]')
  await page.uncheck('[data-testid=find-online]').catch(() => {})
  await page.click('#add-dialog button[type=submit]'); await page.waitForTimeout(1200); await goHome(page)
}
const ran = () => page.evaluate(() => window.RAN ?? null)
await add()
await app.evaluate((_electron, folder) => { process.env.MANGA_SHELF_PICK = folder }, books)
await add()
await page.locator('.series-card', { hasText: 'Silver Book' }).first().click()
await page.locator('[data-chapter]').first().click()
await page.waitForSelector('#novel')
await page.waitForFunction(() => /More of the story/.test(document.querySelector('#novel')?.textContent ?? ''))
await page.waitForTimeout(1200)
await shot(page, 'hostile-book')
ok(await ran() === null && asked.length === 0, `a book full of scripts is read as text: nothing of it ran, nobody was asked (${asked.join(', ') || 'nobody'})`)
await goHome(page)
await page.locator('.series-card', { hasText: 'Silver Road' }).first().click()
await page.locator('[data-chapter="1"]').first().click()
await page.waitForSelector('#spread canvas')
ok(await ran() === null && readdirSync(BASE).filter((name) => name !== 'user').join() === beside, 'pages whose names lead out of the archive are pages, and no file was made anywhere')
await goHome(page)
const here = encodeURIComponent
const doors = {
  'a file of this PC as a PDF': `manga://file/${here('C:\\Windows\\win.ini')}`, 'as a picture': `manga://img/${here('C:\\Windows\\Web\\Screen\\img100.jpg')}`, 'as an archive': `manga://zip/${here('C:\\Windows\\win.ini')}/0`,
  'out of the folder of a work': `manga://img/${here(`${comics}\\..\\..\\..\\cover.png`)}`, 'the settings': `manga://file/${here(join(userData, 'settings.json'))}`, 'the settings as a cover': `manga://cover/${here('..\\settings.json')}`,
  'the settings as a small picture': `manga://thumb/${here('../settings.json')}`, 'out of the app': `manga://app/${here('..\\..\\package.json')}`, 'another PC': `manga://img/${here('\\\\192.0.2.1\\share\\a.png')}`,
  'a device': `manga://img/${here('\\\\.\\C:\\a.png')}`, 'the router': `manga://web/${here('http://192.168.1.1/a.png')}`, 'this PC': `manga://web/${here(`${home}/a.png`)}`, 'a part of a book that is no picture': `manga://novel/${here(book)}/${here('OEBPS/content.opf')}`
}
const open = []
for (const [name, address] of Object.entries(doors)) if (await page.evaluate((url) => fetch(url).then(({ ok: given }) => given, () => false), address)) open.push(name)
ok(open.length === 0 && asked.length === 0, `the app's own addresses give nothing they must not (${open.join(', ') || `${Object.keys(doors).length} tried`})`)
ok(await page.evaluate(() => window.mangaShelf.listPages('images', 'C:\\Windows\\Web\\Screen').then(() => false, () => true)), 'nor does the bridge list a folder that is not in the library')
await app.close()
listener.close()

/* ---------- updates ---------- */
const honest = Buffer.from('The installer of this test. It is never started.'), other = Buffer.from('Another program in its place....................')
const sum = (bytes) => createHash('sha512').update(bytes).digest('base64')
const list = (version, hash, size) => `version: ${version}\nfiles:\n  - url: setup.exe\n${hash ? `    sha512: ${hash}\n` : ''}    size: ${size}\npath: setup.exe\n${hash ? `sha512: ${hash}\n` : ''}releaseDate: '2026-11-23T00:00:00.000Z'\n`
let plan, strangers = 0
const elsewhere = await listen((_request, response) => { strangers++; response.end(other) })
const feed = await listen((request, response) => {
  if (request.url.startsWith('/latest.yml')) return response.end(plan.list)
  if (plan.away) return response.writeHead(302, { Location: `http://localhost:${elsewhere.address().port}/setup.exe` }).end()
  response.end(plan.file)
})
const PLANS = [
  ['an update that is what its list says is taken', { list: list('99.0.0', sum(honest), honest.length), file: honest, good: true }],
  ['another file under the same checksum is not', { list: list('99.0.0', sum(honest), honest.length), file: other }],
  ['nor one that was cut off', { list: list('99.0.0', sum(honest), honest.length), file: honest.subarray(0, 20) }],
  ['nor one without a checksum', { list: list('99.0.0', null, honest.length), file: honest }],
  ['nor an older version', { list: list('1.0.0', sum(honest), honest.length), file: honest }],
  ['nor one from another server over plain http, which is not even asked', { list: list('99.0.0', sum(other), other.length), away: true }]
]
for (const [index, [label, one]] of PLANS.entries()) {
  plan = one
  const data = join(BASE, `update-${index}`)
  mkdirSync(data, { recursive: true })
  writeFileSync(join(data, 'test-app-update.yml'), `updaterCacheDirName: hostile-${index}\n`)
  ;({ app, page } = await launchApp({ userData: data, env: { LOCALAPPDATA: join(BASE, 'local'), MANGA_SHELF_TEST_UPDATE_FEED: `http://127.0.0.1:${feed.address().port}/`, MANGA_SHELF_TEST_UPDATE_STARTUP_MS: '60000' } }))
  await openSettings(page, 'updates')
  await page.getByRole('button', { name: 'Check now', exact: true }).click()
  let kind = 'checking'
  for (let tries = 0; tries < 60 && (kind === 'checking' || kind === 'downloading' || kind === 'idle'); tries++) { await sleep(200); kind = await page.evaluate(() => window.mangaShelf.getUpdateStatus().then(({ status }) => status.kind)) }
  // "Restart now" is pressed all the same.
  await page.evaluate(() => window.mangaShelf.restartForUpdate()).catch(() => {})
  await sleep(1500)
  await app.close().catch(() => {})
  const installed = existsSync(join(data, 'test-update-install.json'))
  ok(installed === !!one.good && (kind === 'ready') === !!one.good, `${label} (${kind})`)
}
ok(strangers === 0, 'the other server never heard of it')
feed.close(); elsewhere.close()
rmSync(BASE, { recursive: true, force: true })
