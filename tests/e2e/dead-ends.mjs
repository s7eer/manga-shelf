// Seven people meet Manga Shelf for the first time, each with a fresh data folder: files in many forms, one book, nothing
// at all, the address of a site, a list of sites, a wish to translate, and no connection. After every step the suite reads
// what stands on the screen and which buttons can be pressed, and keeps a picture of every empty or failed place in
// .tmp/dead-ends/<person>-<place>.png. node dead-ends.mjs [A|B|C|D|E|F|G] runs only the parts named.
import { spawn } from 'node:child_process'
import { generateKeyPairSync, sign } from 'node:crypto'
import { createServer } from 'node:http'
import { createServer as createHttpsServer } from 'node:https'
import { deflateSync } from 'node:zlib'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { drawPng, makePng, makeZip } from './fixtures.mjs'
import { makeRar5 } from '../fixtures/archives.ts'
import { epubFiles, story } from '../fixtures/books.ts'
import { goHome, launchApp, ROOT } from './harness.mjs'
import { startWorld } from './own-lists-sites.mjs'
import { startFakeCalendar } from './fake-calendar.mjs'

const ok = (value, label) => { checks++; console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
let checks = 0
const began = Date.now()
const until = async (check, ms = 12_000) => { for (const end = Date.now() + ms; Date.now() < end;) { try { const value = await check(); if (value) return value } catch { /* not there yet */ } await new Promise((done) => setTimeout(done, 100)) } return null }
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
const only = process.argv.slice(2)
const part = (name) => !only.length || only.includes(name)

const BASE = resolve(ROOT, '.tmp/dead-ends')
rmSync(BASE, { recursive: true, force: true })
mkdirSync(BASE, { recursive: true })
/** A picture of an empty or failed place: <person>-<place>.png. */
const picture = (page, name) => page.screenshot({ path: resolve(BASE, `${name}.png`) })
/** What stands on the screen: every visible sentence and every button, including whether it is disabled or ticked. */
const screen = (page) => page.evaluate(() => {
  const visible = (one) => { if (!one?.isConnected) return false; const box = one.getBoundingClientRect(), style = getComputedStyle(one); return box.width > 0 && box.height > 0 && style.visibility !== 'hidden' && style.display !== 'none' && style.opacity !== '0' }
  const words = (text) => (text ?? '').replace(/\s+/g, ' ').trim()
  const zones = [...document.querySelectorAll('#scene > section > *, .app-notices, .notices, dialog[open], #translate-note')].filter(visible)
  const sentences = zones.map((zone) => words(zone.innerText)).filter(Boolean)
  const controls = [...document.querySelectorAll('button, a[href], a.reader-control, input, textarea, select, [role=menuitem], [role=button]')].filter(visible)
  const buttons = controls.map((one) => ({
    says: words(one.getAttribute?.('aria-label') || one.innerText || one.getAttribute?.('placeholder') || one.value || one.getAttribute?.('title') || one.getAttribute?.('data-testid')),
    tag: one.tagName.toLowerCase(),
    testid: one.getAttribute?.('data-testid') || one.id || '',
    disabled: !!one.disabled,
    checked: one.tagName.toLowerCase() === 'input' && ['checkbox', 'radio'].includes(one.type) ? one.checked : undefined,
    field: ['input', 'textarea', 'select'].includes(one.tagName.toLowerCase()) ? (one.value ?? '') : undefined
  })).filter((one) => one.says)
  return { sentences, buttons, dialogs: [...document.querySelectorAll('dialog[open]')].length, route: document.querySelector('#scene > section')?.id ?? '' }
})
/** Looks at the screen after a step: every sentence that can be read and every button that can be pressed. */
async function look(page, label, { save = false } = {}) {
  const found = await screen(page)
  if (save) await picture(page, label)
  console.log(`LOOK ${label}: ${found.sentences.join(' | ').slice(0, 420)}`)
  console.log(`BUTTONS ${label}: ${found.buttons.map((one) => `${one.disabled ? '[' : ''}${one.says || one.testid}${one.disabled ? ']' : ''}${one.checked === true ? '+' : one.checked === false ? '-' : ''}`).join(' / ').slice(0, 520)}`)
  return found
}
const stamp = (page) => page.evaluate(() => `${document.querySelector('#scene > section')?.id}|${[...document.querySelectorAll('dialog[open]')].map((one) => one.id).join()}|${(document.querySelector('#scene')?.innerText ?? '').length}|${location.hash}`)
const button = (page, text) => page.locator('button', { hasText: text }).first()

/** A self-signed certificate for 127.0.0.1, so a site check meets a certificate it cannot trust. */
function wrongCertificate() {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const length = (size) => { if (size < 128) return Buffer.from([size]); const bytes = []; for (let left = size; left > 0; left = Math.floor(left / 256)) bytes.unshift(left & 255); return Buffer.from([0x80 | bytes.length, ...bytes]) }
  const der = (tag, ...parts) => { const body = Buffer.concat(parts); return Buffer.concat([Buffer.from([tag]), length(body.length), body]) }
  const seq = (...parts) => der(0x30, ...parts), set = (...parts) => der(0x31, ...parts)
  const oid = (hex) => der(0x06, Buffer.from(hex, 'hex')), text = (value) => der(0x0c, Buffer.from(value, 'utf8'))
  const time = (value) => der(0x17, Buffer.from(value.toISOString().replace(/[-:T]/g, '').slice(2, 14) + 'Z', 'ascii'))
  const sha256Rsa = seq(oid('2a864886f70d01010b'), Buffer.from([0x05, 0x00]))
  const name = seq(set(seq(oid('550403'), text('wrong-cert.example'))))
  const extension = (id, critical, value) => seq(oid(id), ...(critical ? [Buffer.from([0x01, 0x01, 0xff])] : []), der(0x04, value))
  const altName = seq(der(0x82, Buffer.from('wrong-cert.example', 'ascii')), der(0x87, Buffer.from([127, 0, 0, 1])))
  const extensions = der(0xa3, seq(
    extension('551d13', true, seq()),
    extension('551d0f', true, der(0x03, Buffer.from([0x05, 0xa0]))),
    extension('551d25', false, seq(oid('2b06010505070301'))),
    extension('551d11', false, altName)
  ))
  const tbs = seq(der(0xa0, der(0x02, Buffer.from([2]))), der(0x02, Buffer.from([1])), sha256Rsa, name,
    seq(time(new Date(Date.UTC(2025, 0, 1))), time(new Date(Date.UTC(2028, 0, 1)))), name, publicKey.export({ type: 'spki', format: 'der' }), extensions)
  const bytes = seq(tbs, sha256Rsa, der(0x03, Buffer.from([0]), sign('sha256', tbs, privateKey)))
  const pem = (label, body) => `-----BEGIN ${label}-----\n${body.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END ${label}-----\n`
  return { key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(), cert: pem('CERTIFICATE', bytes) }
}

/** A folder of app data with nothing installed on the PC it plays. */
function nothingInstalled(name) {
  const home = join(BASE, name, 'empty-home')
  for (const folder of ['', 'Pictures', 'Documents', 'Downloads', 'Desktop', 'AppData', 'AppData/Roaming', 'AppData/Local', 'bin']) mkdirSync(join(home, folder), { recursive: true })
  return {
    MANGA_SHELF_FAKE_CLAUDE: '', MANGA_SHELF_FAKE_CODEX: '', PATH: join(home, 'bin'),
    APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local'), USERPROFILE: home, HOME: home
  }
}
const NO_PROGRAMS = { MANGA_SHELF_FAKE_CLAUDE: join(BASE, 'no-claude.mjs'), MANGA_SHELF_FAKE_CODEX: join(BASE, 'no-codex.mjs') }
const QUIET = { MANGA_SHELF_WATCH: 'off', MANGA_SHELF_OPEN_EXTERNAL: 'off', ...NO_PROGRAMS }
let running = null
/** A fresh data folder for one person, and the app on it. */
async function startPerson(name, { env = {}, userData = join(BASE, name, 'data'), fresh = true, files = [] } = {}) {
  const { app, page } = await launchApp({ userData, fresh, env: { ...QUIET, ...env }, files })
  running = app
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.setDefaultTimeout(12_000)
  await page.waitForSelector('.rail')
  return { app, page, userData, errors, close: async () => { await app.close(); running = null } }
}
process.on('uncaughtException', async (error) => { console.log(`FAIL  ${String(error?.stack ?? error).slice(0, 900)}`); await running?.close().catch(() => {}); process.exit(1) })

/* ---------- A. A folder of manga in many forms beside one another ---------- */
if (part('A')) {
  const dir = join(BASE, 'A')
  const put = (path, bytes) => { mkdirSync(join(path, '..'), { recursive: true }); writeFileSync(path, bytes); return path }
  const page = makePng(400, 600)
  const zip = (pages = 3) => makeZip(Array.from({ length: pages }, (_, n) => ({ name: `${n + 1}.png`, data: page })))
  const ROOT_FOLDER = join(dir, 'Mixed Shelf')
  // Picture folders with Thumbs.db and a note beside the pictures.
  for (let n = 1; n <= 3; n++) for (let p = 1; p <= 3; p++) put(join(ROOT_FOLDER, 'Picture Story', `Chapter ${n}`, `00${p}.png`), page)
  put(join(ROOT_FOLDER, 'Thumbs.db'), 'thumbs')
  put(join(ROOT_FOLDER, 'Picture Story', 'Thumbs.db'), 'thumbs')
  put(join(ROOT_FOLDER, 'Picture Story', 'Chapter 1', 'read me.txt'), 'notes beside the pictures')
  put(join(ROOT_FOLDER, 'notes.txt'), 'a note beside the folder')
  put(join(ROOT_FOLDER, 'Silver Archive.cbz'), zip())
  put(join(ROOT_FOLDER, 'Silver Archive 2.zip'), zip())
  put(join(ROOT_FOLDER, 'Silver Archive 3.cbr'), makeRar5([1, 2, 3].map((n) => ({ name: `${n}.png`, data: page, packed: true }))))
  const draw = '0.8 0.2 0.2 rg 60 60 180 280 re f'
  const parts = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Contents 4 0 R /Resources << >> >>', `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`]
  let text = '%PDF-1.4\n'
  const from = parts.map((entry, index) => { const start = text.length; text += `${index + 1} 0 obj\n${entry}\nendobj\n`; return start })
  const table = text.length
  put(join(ROOT_FOLDER, 'Paper Book.pdf'), Buffer.from(`${text}xref\n0 ${parts.length + 1}\n0000000000 65535 f \n${from.map((start) => `${String(start).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${parts.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF`, 'latin1'))
  // A folder in a folder in a folder.
  put(join(ROOT_FOLDER, 'Deep Shelf', 'Level Two', 'Level Three', 'Chapter 1', '1.png'), page)
  put(join(ROOT_FOLDER, 'Deep Shelf', 'Level Two', 'Level Three', 'Chapter 2', '1.png'), page)
  // One loose picture, an empty folder, a file cut off in the middle, a file another program holds, Arabic and Japanese names.
  put(join(ROOT_FOLDER, 'Loose Picture.png'), page)
  mkdirSync(join(ROOT_FOLDER, 'Empty Folder'), { recursive: true })
  put(join(ROOT_FOLDER, 'Cut Off.cbz'), zip().subarray(0, 90))
  const held = put(join(ROOT_FOLDER, 'No Right 1.cbz'), zip())
  put(join(ROOT_FOLDER, 'فانوس الفضة', 'الفصل ١.cbz'), zip())
  put(join(ROOT_FOLDER, '銀の道 第1話.cbz'), zip())
  // A path of nearly 260 letters under the folder (at most four folders deep, as folders are read).
  let long = ROOT_FOLDER
  const longSegment = 'a folder with a long name for the shelf'
  for (let i = 0; i < 3; i++) long = join(long, longSegment)
  const room = 255 - join(long, 'Deep 3.cbz').length - 1
  if (room > 0) long = join(long, 'folder-with-a-long-name-'.repeat(8).slice(0, room))
  const longFile = put(join(long, 'Deep 3.cbz'), zip())
  const longLetters = longFile.length
  const holder = spawn('powershell.exe', ['-NoProfile', '-Command', `$f = [IO.File]::Open('${held}', 'Open', 'ReadWrite', 'None'); 'held'; Start-Sleep 120`], { windowsHide: true })
  await new Promise((done) => holder.stdout.once('data', done))

  const { app, page: view, errors, userData, close } = await startPerson('A')
  await view.waitForSelector('[data-testid=first-day]')
  const home = await look(view, 'A-home-empty', { save: true })
  ok(home.sentences.some((one) => /Add your files/.test(one)) && home.buttons.some((one) => /Add a site/.test(one.says)), 'A: empty Home offers files, a site and a backup')
  await view.click('[data-testid=welcome-add]')
  await view.waitForSelector('#add-dialog[open]')
  const dialog = await look(view, 'A-add-dialog', { save: true })
  ok(dialog.sentences.some((one) => /EPUB or TXT/.test(one)), 'A: the Add window says which kinds of file it reads')
  const setEnv = (name, value) => app.evaluate((_e, [key, text]) => { process.env[key] = text }, [name, value])
  await setEnv('MANGA_SHELF_PICK', ROOT_FOLDER)
  await view.click('[data-testid=choose-folder]')
  await view.waitForSelector('[data-testid=works-found]', { timeout: 30000 })
  await sleep(500)
  const scanned = await look(view, 'A-add-scanned', { save: true })
  const scannedText = await view.evaluate(() => document.querySelector('#add-dialog')?.innerText.replace(/\s+/g, ' ') ?? '')
  ok(/9 series found/.test(scannedText), `A: the mixed folder shows its works (${scannedText.slice(0, 220)})`)
  for (const name of ['Cut Off', 'No Right', 'Paper Book', 'Picture Story', 'Silver Archive', 'فانوس الفضة', '銀の道']) ok(scannedText.includes(name), `A: the mixed folder has ${name}`)
  ok(scannedText.includes('Picture Story 3 chapters'), 'A: a picture folder keeps its chapters beside Thumbs.db and a text')
  ok(/1 picture left out\./.test(scannedText) && !/Empty Folder/.test(scannedText), `A: a loose picture beside the works is counted, an empty folder says nothing (${scannedText.slice(0, 260)})`)
  ok(scannedText.includes('Deep 3') || /long-name/.test(scannedText) || scannedText.includes(`a folder with a long name`), `A: a path of ${longLetters} letters is found`)
  await view.click('#add-dialog button[type=submit]')
  const libraryFile = join(userData, 'library.json')
  await until(() => existsSync(libraryFile) && (JSON.parse(readFileSync(libraryFile, 'utf8')).series?.length ?? 0) >= 9, 20000)
  await sleep(700)
  const stored = JSON.parse(readFileSync(libraryFile, 'utf8'))
  ok(stored.series.length === 9, `A: all nine works join the library (${stored.series.length})`)
  ok(stored.series.some((one) => one.title === 'Picture Story' && one.chapters.length === 3) && stored.series.some((one) => one.title === 'Silver Archive' && one.chapters.length === 3), 'A: the picture folder and the archives have all their chapters')
  await look(view, 'A-after-add', { save: true })
  // A file cut off in the middle: what the reader says, and no button that cannot help.
  const openWork = async (title) => { await goHome(view); await sleep(250); await view.locator('.tome', { hasText: title }).first().locator('.tome-words').click(); await view.waitForSelector('#shelf') }
  await openWork('Cut Off')
  await view.click('#read')
  await view.waitForSelector('[data-testid=reader-error]', { timeout: 15000 })
  await sleep(300)
  const cut = await look(view, 'A-open-cutoff', { save: true })
  ok(cut.sentences.some((one) => /damaged.*Download it again/.test(one)) && await view.locator('#reader-retry').count() === 1, 'A: a file cut off in the middle says that it is damaged and what to do, and can be tried again when that is done')
  ok(await view.locator('[data-testid=reader-error] button', { hasText: 'Back' }).count() === 1, 'A: the reader still offers Back')
  await view.click('#reader-back')
  // Another program holds a file: Try again is right here, because closing that program helps.
  await openWork('No Right')
  await view.click('#read')
  await view.waitForSelector('[data-testid=reader-error]', { timeout: 15000 })
  await sleep(300)
  const inUse = await look(view, 'A-open-in-use', { save: true })
  ok(inUse.sentences.some((one) => /in use by another program/.test(one)), 'A: a file another program holds says so')
  ok(await view.locator('#reader-retry').count() === 1, 'A: a file in use keeps Try again, which helps once the program is closed')
  await view.click('#reader-back')
  // Dropped on the window.
  const dropFile = put(join(dir, 'Dropped', 'Dropped Work', 'Chapter 1.cbz'), zip())
  await goHome(view)
  const cdp = await view.context().newCDPSession(view)
  const drag = (type, file) => cdp.send('Input.dispatchDragEvent', { type, x: 720, y: 460, data: { items: [], files: [file], dragOperationsMask: 1 } })
  await drag('dragEnter', dropFile)
  await drag('dragOver', dropFile)
  await view.waitForSelector('[data-testid=drop-here]', { timeout: 5000 }).catch(() => {})
  ok(await view.locator('[data-testid=drop-here]').count() === 1, 'A: dropping a file on the window says it will be added')
  await drag('dragOver', dropFile)
  await drag('drop', dropFile)
  await view.waitForSelector('[data-testid=scan-summary]', { timeout: 12000 })
  await sleep(400)
  const dropped = await look(view, 'A-dropped', { save: true })
  ok(dropped.sentences.some((one) => /chapter/.test(one)) && await view.inputValue('input[name=title]') === 'Dropped Work', 'A: a file dropped on the window opens the Add window for it')
  if (await view.locator('[data-testid=find-online]').count() && await view.isChecked('[data-testid=find-online]')) await view.uncheck('[data-testid=find-online]')
  await view.click('#add-dialog button[type=submit]')
  await sleep(800)
  ok(JSON.parse(readFileSync(libraryFile, 'utf8')).series.length === 10, 'A: the dropped work joins the library')
  ok(errors.length === 0, `A: no page errors (${errors.join('; ')})`)
  await close()
  holder.kill()
  await new Promise((done) => { holder.once('exit', done); setTimeout(done, 3000) })
  // Opened with the app: a one-shot file, and an empty folder.
  const oneShot = put(join(dir, 'Open With', 'Silver One Shot.cbz'), zip())
  const opened = await launchApp({ userData, files: [oneShot], env: { ...QUIET } })
  running = opened.app
  const openPage = opened.page
  await openPage.waitForSelector('#reader-title', { timeout: 20000 })
  await sleep(900)
  const openShot = await look(openPage, 'A-open-with-file', { save: true })
  ok(/Silver One Shot/.test(openShot.sentences[0] ?? ''), `A: a file given to the app opens in the reader (${openShot.sentences[0]?.slice(0, 60)})`)
  ok(await openPage.locator('#keep-on-shelf').count() === 1, 'A: it stays off the shelf until kept')
  await opened.app.close()
  const emptyFolder = join(dir, 'Nothing At All')
  mkdirSync(emptyFolder, { recursive: true })
  const noFile = await launchApp({ userData: join(BASE, 'A', 'open-empty'), files: [emptyFolder], env: { ...QUIET } })
  running = noFile.app
  await noFile.page.waitForSelector('#open-problem', { timeout: 20000 })
  await sleep(300)
  const empty = await look(noFile.page, 'A-open-empty-folder', { save: true })
  ok(empty.sentences.some((one) => /nothing to read/i.test(one)), 'A: an empty folder opened with the app says there is nothing to read in it')
  ok(await noFile.page.locator('#open-problem button', { hasText: 'Close' }).count() === 1, 'A: the empty folder window offers Close')
  await noFile.app.close()
  running = null
}

/* ---------- B. One EPUB and one TXT, never read a manga ---------- */
if (part('B')) {
  const dir = join(BASE, 'B')
  const books = join(dir, 'books'); mkdirSync(books, { recursive: true })
  const epub = join(books, 'The Quiet Sea.epub'), txt = join(books, 'طريق الفضة.txt')
  writeFileSync(epub, makeZip(epubFiles({
    title: 'The Quiet Sea', pages: [1, 2, 3].map((n) => ({ file: `${n}.xhtml`, html: `<h1>Chapter ${n}</h1>${story(n, 40)}` })),
    contents: [1, 2, 3].map((n) => [`Chapter ${n}: Night ${n}`, `${n}.xhtml`]), cover: 'c.png', pictures: [{ file: 'c.png', data: makePng(300, 450) }]
  })))
  writeFileSync(txt, [1, 2, 3].map((n) => `الفصل ${n}\n\n${'هذه فقرة من الرواية، والكلمات فيها كثيرة حتى تصير فصلا كاملا يقرأه القارئ. '.repeat(12)}\n\n`).join(''))
  const { app, page: view, errors, close } = await startPerson('B')
  await view.waitForSelector('[data-testid=first-day]')
  const home = await look(view, 'B-home-empty', { save: true })
  ok(home.sentences.some((one) => /Add your files/.test(one)), 'B: Home offers to add the two books')
  await view.click('[data-testid=welcome-add]')
  await view.waitForSelector('#add-dialog[open]')
  await app.evaluate((_e, value) => { process.env.MANGA_SHELF_PICK_FILES = value }, [epub, txt].join('|'))
  await view.click('[data-testid=choose-files]')
  await view.waitForSelector('[data-testid=works-found]', { timeout: 20000 })
  await sleep(300)
  const choosing = await look(view, 'B-add-both', { save: true })
  const addText = await view.evaluate(() => document.querySelector('#add-dialog')?.innerText.replace(/\s+/g, ' ') ?? '')
  ok(/2 series found/.test(addText) && /The Quiet Sea/.test(addText) && /طريق الفضة/.test(addText) && (addText.match(/Novel, 3 chapters/g) ?? []).length === 2, `B: both books are offered as novels (${addText.slice(0, 160)})`)
  ok(choosing.buttons.some((one) => one.says === 'Add 2 series' || /Add 2 series/.test(one.says)), 'B: one button adds both')
  await view.click('#add-dialog button[type=submit]')
  const libraryFile = join(BASE, 'B', 'data', 'library.json')
  await until(() => existsSync(libraryFile) && (JSON.parse(readFileSync(libraryFile, 'utf8')).series?.length ?? 0) === 2, 15000)
  await sleep(800)
  const added = await look(view, 'B-home-after', { save: true })
  ok(added.sentences.join(' ').includes('The Quiet Sea') && added.sentences.join(' ').includes('طريق الفضة'), 'B: both books stand on Home')
  const before = await stamp(view)
  await view.click('#resume')
  await view.waitForSelector('#novel', { timeout: 12000 })
  await sleep(700)
  const reading = await look(view, 'B-home-start-reading', { save: true })
  ok(await stamp(view) !== before && reading.sentences.some((one) => /Chapter 1: Night 1|الفصل 1/.test(one)), 'B: Start reading opens the book on Home')
  for (let i = 0; i < 4 && await view.locator('#novel').count(); i++) { await view.keyboard.press('Escape'); await sleep(300) }
  await view.click('#home').catch(() => {})
  for (const [name, key] of [['The Quiet Sea', 'epub'], ['طريق الفضة', 'txt']]) {
    await view.locator('.tome', { hasText: name }).first().locator('.tome-words').click()
    await view.waitForSelector('#shelf')
    await sleep(500)
    const work = await look(view, `B-work-${key}`, { save: true })
    ok(work.sentences.some((one) => /Novel/.test(one)) && work.sentences.some((one) => /3 chapters/.test(one)), `B: the page of ${name} says Novel, 3 chapters`)
    await view.click('#read')
    await view.waitForSelector('#novel .novel-chunk', { timeout: 12000 })
    await sleep(700)
    const read = await look(view, `B-read-${key}`, { save: true })
    ok(read.sentences.some((one) => (key === 'epub' ? /Paragraph 1 of chapter 1/.test(one) : /هذه فقرة من الرواية/.test(one))), `B: ${name} opens at its first chapter`)
    if (key === 'txt') ok(await view.locator('#translate').isDisabled() && /in Arabic already/.test(await view.getAttribute('#translate', 'title')), 'B: the Arabic text is not offered for translation again')
    for (let i = 0; i < 4 && await view.locator('#novel').count(); i++) { await view.keyboard.press('Escape'); await sleep(300) }
    await view.click('#home').catch(() => {})
    await sleep(250)
  }
  ok(errors.length === 0, `B: no page errors (${errors.join('; ')})`)
  await close()
}

/* ---------- C. Nothing at all: Home, Sites, Calendar, Settings, and back, in every order ---------- */
if (part('C')) {
  const fake = await startFakeCalendar()
  const env = {
    ...nothingInstalled('C'), MANGA_SHELF_ANILIST_OFF: '', MANGA_SHELF_ANILIST_API: `${fake.url}/graphql`, MANGA_SHELF_ANILIST_MIN_INTERVAL_MS: '0', MANGA_SHELF_ANILIST_BACKOFF_MS: '10',
    MANGA_SHELF_CALENDAR_API: fake.url, MANGA_SHELF_CALENDAR_GAP_MS: '0', MANGA_SHELF_FAKE_SITE: fake.url,
    MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0'
  }
  const { page: view, errors, close } = await startPerson('C', { env })
  await view.waitForSelector('[data-testid=first-day]')
  const routes = { Home: ['library', 'first-day'], Sites: ['sources', 'first-site'], Calendar: ['calendar', 'calendar-title'], Settings: ['settings', 'settings-title'] }
  const go = async (name) => {
    if (name === 'Home') await view.click('#home')
    if (name === 'Sites') await view.click('[data-testid=topbar-browse]')
    if (name === 'Calendar') await view.click('[data-testid=topbar-calendar]')
    if (name === 'Settings') await view.click('[data-testid=topbar-settings]')
    await sleep(450)
    return view.evaluate(() => document.querySelector('#scene > section')?.id ?? '')
  }
  const emptyHome = await look(view, 'C-home-empty', { save: true })
  ok(emptyHome.sentences.some((one) => /Add your files/.test(one)), 'C: Home with nothing offers files, a site and a backup')
  const order = ['Sites', 'Calendar', 'Settings', 'Home', 'Calendar', 'Sites', 'Settings', 'Home', 'Settings', 'Calendar', 'Sites', 'Home']
  for (const name of order) {
    const route = await go(name)
    const found = await look(view, `C-${name.toLowerCase()}`)
    ok(route === routes[name][0] && (found.sentences.length > 0 || found.buttons.length > 0), `C: ${name} opens and shows something (${route})`)
    if (name === 'Sites') ok(found.sentences.some((one) => /Your sites go here/.test(one)), 'C: empty Sites explains where sites go')
    if (name === 'Calendar' && route === 'calendar') await sleep(1200)
  }
  // Calendar fills when there is a connection.
  await go('Calendar')
  await until(async () => (await view.textContent('#calendar-title').catch(() => '')) === 'Calendar' && await view.locator('#days-title, [data-testid=cal-card]').count() > 0, 12000)
  const calendar = await look(view, 'C-calendar', { save: true })
  ok(calendar.sentences.some((one) => /The next two weeks|Upcoming series/.test(one)) && !calendar.sentences.some((one) => /Could not load anything yet/.test(one)), 'C: Calendar fills with the days of famous series')
  // Every section of Settings opens and says something.
  await go('Settings')
  for (const section of ['translation', 'look', 'reading', 'library', 'upscaling', 'accounts', 'updates', 'about']) {
    await view.click(`[data-testid=settings-${section}]`)
    await sleep(section === 'upscaling' ? 1500 : 500)
    const found = await look(view, `C-settings-${section}`, { save: ['translation', 'look', 'library', 'upscaling', 'accounts'].includes(section) })
    ok(found.sentences.length > 0 && found.buttons.length > 0, `C: Settings, ${section} shows sentences and buttons`)
  }
  // Accounts: "client ID" is explained, and the buttons that cannot work yet are off.
  await view.click('[data-testid=settings-accounts]')
  await sleep(500)
  const accounts = await view.evaluate(() => document.querySelector('section[aria-labelledby=anilist-title]')?.innerText.replace(/\s+/g, ' ') ?? '')
  ok(/client ID is the number/i.test(accounts), `C: Accounts explains what a client ID is ("${accounts.slice(0, 220)}")`)
  await view.click('[data-testid=test-key]')
  await sleep(400)
  ok(/Paste your key first/.test(await view.textContent('[data-testid=key-message]').catch(() => '')), 'C: Test key with nothing typed says what to do')
  ok(await view.locator('[data-testid=save-key]').isDisabled() && await view.locator('[data-testid=anilist-authorize]').isDisabled(), 'C: buttons that need a field are off until it is filled')
  // Look with no series and an empty clipboard.
  await view.click('[data-testid=settings-look]')
  await sleep(400)
  const ofSeries = view.locator('[data-testid=colour-work]')
  ok(await ofSeries.isDisabled() && await ofSeries.getAttribute('title') === 'Your library is still empty', 'C: the colour of the series that is read is off while there is no series, and says why')
  const before2 = await stamp(view)
  await view.click('[data-testid=paste-design]')
  await sleep(500)
  ok(await stamp(view) !== before2 && /not a design/.test(await view.textContent('[data-testid=look-said]').catch(() => '')), 'C: Paste a design says what the clipboard holds')
  // Library: online info with nothing, and the older copies.
  await view.click('[data-testid=settings-library]')
  await sleep(500)
  ok(await view.locator('[data-testid=find-online-all-button]').isDisabled(), 'C: Find online info is off while there is no series')
  await view.click('[data-testid=show-library-copies]')
  await sleep(600)
  ok(/no older copy/i.test(await view.textContent('[data-testid=library-copies-list]').catch(() => '')), 'C: the copies list says there is no older copy yet')
  ok(errors.length === 0, `C: no page errors (${errors.join('; ')})`)
  await close()
  await fake.close()
}

/* ---------- D. The address of a site, given by a friend ---------- */
if (part('D')) {
  const page = makePng(900, 1300)
  const works = 'Alpha Bravo Charlie Delta Echo Foxtrot Golf Hotel'.split(' ').map((name) => ({ slug: `silver-${name.toLowerCase()}`, title: `Silver ${name}` }))
  const server = createServer((request, response) => {
    const [, host, path = request.url] = /^\/@([^/]+)(\/.*)$/.exec(request.url) ?? [, 'good-site.example', request.url]
    if (host === 'gone.example') { request.socket.destroy(); return }
    const html = (body, status = 200) => { response.writeHead(status, { 'content-type': 'text/html; charset=utf-8' }); response.end(`<html><head><meta property="og:site_name" content="Good Site"></head><body>${body}</body></html>`) }
    if (host === 'shut.example') return html('<h1>No programs, please</h1>', 403)
    if (host === 'gate.example') return html('<title>Just a moment...</title><script>window._cf_chl_opt={}</script>')
    if (host === 'video.example') return html('<title>A video</title><video src="/movie.mp4" controls></video><h1>Watch the video</h1><p>Likes and comments below.</p>')
    if (host === 'bare.example') return html('<title>Bare</title><h1>A page about boats</h1><p>There is nothing to read here.</p>')
    if (host !== 'good-site.example') return html('gone', 404)
    if (path === '/robots.txt') return html('gone', 404)
    if (/^\/(?:covers|scans)\//.test(path)) { response.writeHead(200, { 'content-type': 'image/png' }); response.end(page); return }
    const [, kind, slug, chapter] = path.split('/')
    const found = works.find((one) => one.slug === slug)
    if (!kind) return html(works.map((one) => `<div><a href="/manga/${one.slug}/"><img src="/covers/${one.slug}.png" alt="${one.title}"></a><h3><a href="/manga/${one.slug}/">${one.title}</a></h3></div>`).join(''))
    if (kind !== 'manga' || !found) return html('gone', 404)
    if (!chapter) return html(`<img src="/covers/${slug}.png" alt="${found.title}"><h1>${found.title}</h1><ul>${[3, 2, 1].map((n) => `<li><a href="/manga/${slug}/chapter-${n}/">Chapter ${n}</a></li>`).join('')}</ul>`)
    return html(`<h1>${found.title}</h1><div>${[1, 2, 3, 4, 5].map((n) => `<p><img src="/scans/${slug}/${chapter}/${n}.png"></p>`).join('')}</div>`)
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  const env = {
    MANGA_SHELF_FAKE_SITE: `http://127.0.0.1:${server.address().port}`, MANGA_SHELF_SOURCES_OFF: '1',
    MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0', MANGA_SHELF_CALENDAR_OFF: '1', MANGA_SHELF_AHEAD_FIRST_MS: '600000'
  }
  const cert = wrongCertificate()
  const certServer = createHttpsServer(cert, (_request, response) => {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    response.end('<html><body><h1>A page</h1></body></html>')
  })
  await new Promise((done) => certServer.listen(0, '127.0.0.1', done))
  const { page: view, errors, close } = await startPerson('D', { env })
  await view.click('[data-testid=topbar-browse]')
  await view.waitForSelector('[data-testid=first-site]')
  const check = async (address) => {
    const state0 = await view.getAttribute('[data-testid=first-site]', 'data-state')
    if (state0 === 'found') { await view.click('[data-testid=site-another]'); await sleep(200) }
    await view.fill('[data-testid=site-address]', '')
    await view.fill('[data-testid=site-address]', address)
    await view.press('[data-testid=site-address]', 'Enter')
    await view.waitForFunction(() => document.querySelector('[data-testid=first-site]')?.dataset.state === 'checking', null, { timeout: 5000 }).catch(() => {})
    await view.waitForFunction(() => { const state = document.querySelector('[data-testid=first-site]')?.dataset.state; return state && state !== 'checking' && state !== 'empty' }, null, { timeout: 45000 }).catch(() => {})
    await sleep(400)
    const state = await view.getAttribute('[data-testid=first-site]', 'data-state')
    const text = await view.evaluate(() => document.querySelector('[data-testid=first-site]')?.innerText.replace(/\s+/g, ' ') ?? '')
    return { state, text }
  }
  const cases = [
    ['space', 'good site.example', 'bad-address', /look like a site address.*Paste it from your browser/i],
    ['caps', 'GOOD-SITE.EXAMPLE', 'found', /Good Site/],
    ['noscheme', 'good-site.example', 'found', /Good Site/],
    ['noexist', 'gone.example', 'unreachable', /didn.t answer.*Check the address/i],
    ['video', 'video.example/watch?v=1', 'no-works', /couldn.t find any series/i],
    ['shut', 'shut.example', 'refused', /does not allow apps/i],
    ['gate', 'gate.example', 'human-check', /prove you are human/i],
    ['bare', 'bare.example', 'no-works', /couldn.t find any series/i]
  ]
  for (const [name, address, state, sentence] of cases) {
    const got = await check(address)
    const found = await look(view, `D-${name}`, { save: true })
    ok(got.state === state, `D: ${name} is "${state}" (${got.state})`)
    if (state === 'found') {
      ok(found.buttons.some((one) => one.says === 'Add this site') && found.buttons.some((one) => one.says === 'Another address'), 'D: a site that was found offers to add it or try another address')
    } else {
      ok(sentence.test(got.text), `D: ${name} says what happened and what to do (${got.text.slice(0, 150)})`)
      const hasBrowser = found.buttons.some((one) => /Open in browser/.test(one.says))
      ok(state === 'bad-address' ? !hasBrowser : hasBrowser, `D: ${name} keeps Open in browser only where a browser can help`)
      ok(found.buttons.some((one) => /Add|Open a site list/.test(one.says)), `D: ${name} leaves a way on`)
    }
  }
  // The friend's site is added and its works stand there.
  await check('good-site.example')
  await view.click('[data-testid=site-accept]')
  await view.waitForSelector('[data-testid=sites-plate]', { timeout: 10000 })
  await sleep(1500)
  const sites = await look(view, 'D-added', { save: true })
  ok(sites.sentences.some((one) => /Good Site/.test(one)) && await view.locator('[data-testid=lean-work]').count() >= 5, 'D: the friend\'s site is added and shows its works')
  ok(errors.length === 0, `D: no page errors (${errors.join('; ')})`)
  await close()
  await new Promise((done) => { server.closeAllConnections(); server.close(done) })
  // A site whose certificate is wrong.
  const badCert = await startPerson('D-cert', { env: { ...env, MANGA_SHELF_FAKE_SITE: `https://127.0.0.1:${certServer.address().port}` } })
  const certPage = badCert.page
  await certPage.click('[data-testid=topbar-browse]')
  await certPage.waitForSelector('[data-testid=first-site]')
  await certPage.fill('[data-testid=site-address]', 'wrong-cert.example')
  await certPage.press('[data-testid=site-address]', 'Enter')
  await certPage.waitForFunction(() => document.querySelector('[data-testid=first-site]')?.dataset.state === 'checking', null, { timeout: 5000 }).catch(() => {})
  await certPage.waitForFunction(() => { const state = document.querySelector('[data-testid=first-site]')?.dataset.state; return state && state !== 'checking' && state !== 'empty' }, null, { timeout: 30000 }).catch(() => {})
  await sleep(500)
  const certLook = await look(certPage, 'D-certificate', { save: true })
  const certState = await certPage.getAttribute('[data-testid=first-site]', 'data-state')
  ok(certState === 'certificate', `D: a certificate that cannot be trusted is its own state (${certState})`)
  ok(/This site cannot prove that it is the real one \(its certificate is not valid\), so the app does not open it\./i.test(certLook.sentences.join(' ')), `D: a wrong certificate says why the app does not open it (${certLook.sentences.join(' ').slice(0, 180)})`)
  ok(certLook.buttons.some((one) => one.says === 'Open in browser') && certLook.buttons.some((one) => /Open a site list/.test(one.says) || one.says === 'Add'), 'D: a wrong certificate leaves Open in browser and a way on')
  ok(!certLook.buttons.some((one) => /^Try again$/.test(one.says)), 'D: a wrong certificate offers no Try again that cannot help')
  ok(badCert.errors.length === 0, `D: no page errors for the wrong certificate (${badCert.errors.join('; ')})`)
  await badCert.close()
  await new Promise((done) => { certServer.closeAllConnections(); certServer.close(done) })
}

/* ---------- E. A list of sites from a friend ---------- */
if (part('E')) {
  const world = await startWorld()
  const LIST = { name: 'Quiet corner', made: '2026-12-20' }
  const sitesIn = [
    { name: 'Paper Moon', language: 'en', baseUrl: 'https://paper-moon.example', recipe: { render: [], works: 'work/*', list: '/all?page={n}', search: '/find?q={q}' } },
    { name: 'Lantern', language: 'en', baseUrl: 'https://lantern.example', recipe: { render: [], works: 'work/*', list: '/all?page={n}', search: '/find?q={q}' } }
  ]
  world.lists['/sites.json'] = { version: 1, ...LIST, sites: sitesIn }
  world.lists['/empty.json'] = { version: 1, ...LIST, sites: [] }
  world.lists['/page.json'] = '<!doctype html><html><head><title>Quiet corner list</title></head><body><h1>Quiet corner</h1><pre>{"version":1,"sites":[]}</pre></body></html>'
  const dir = join(BASE, 'E'); mkdirSync(dir, { recursive: true })
  const good = join(dir, 'A list.json'), damaged = join(dir, 'Damaged.json'), empty = join(dir, 'Empty.json')
  writeFileSync(good, JSON.stringify({ version: 1, ...LIST, sites: sitesIn }, null, 2))
  writeFileSync(damaged, '{ "version": 1,\n"sites": [ {"baseUrl": "https://paper')
  writeFileSync(empty, JSON.stringify({ version: 1, ...LIST, sites: [] }))
  const env = {
    MANGA_SHELF_FAKE_SITE: world.address, MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0',
    MANGA_SHELF_CALENDAR_OFF: '1', MANGA_SHELF_AHEAD_FIRST_MS: '600000'
  }
  const { app, page: view, errors, close } = await startPerson('E', { env })
  const answer = (path) => app.evaluate(({ dialog }, chosen) => { dialog.showOpenDialog = async (_window, options) => ({ canceled: !chosen, filePaths: chosen ? [chosen] : [] }) }, path)
  const closeDialog = async () => {
    await view.keyboard.press('Escape')
    await view.waitForFunction(() => !document.querySelector('#add-site-dialog')?.open, null, { timeout: 5000 }).catch(() => {})
    await sleep(200)
  }
  await view.click('[data-testid=topbar-browse]')
  await view.waitForSelector('[data-testid=first-site]')
  // 1) The list at an address.
  await view.fill('[data-testid=site-address]', 'lists.example/sites.json')
  await view.press('[data-testid=site-address]', 'Enter')
  await view.waitForSelector('[data-testid=listed-sites]', { timeout: 20000 })
  await sleep(400)
  const fromAddress = await look(view, 'E-list-address', { save: true })
  const rows = await view.locator('[data-testid=listed-site]').count()
  const ticked = await view.locator('[data-testid=listed-site] input:checked').count()
  ok(fromAddress.sentences.some((one) => /Sites in this list/.test(one)) && rows === 2 && ticked === 0, `E: a list at an address lies open with its 2 sites, none chosen (${rows} rows, ${ticked} chosen)`)
  ok(await view.locator('[data-testid=keep-list]').count() === 1 && await view.locator('[data-testid=listed-take]').isDisabled(), 'E: a list is not kept unless chosen, and without a choice nothing can be pressed')
  await closeDialog()
  // 2) As a file.
  await answer(good)
  await view.click('[data-testid=open-list]')
  await view.waitForSelector('[data-testid=listed-sites]', { timeout: 20000 })
  await sleep(300)
  const fromFile = await look(view, 'E-list-file', { save: true })
  ok(fromFile.sentences.some((one) => /Quiet corner/.test(one)) && await view.locator('[data-testid=listed-site]').count() === 2, 'E: a list opened from a file shows its name, 2 sites and its date')
  await closeDialog()
  // 3) A damaged one.
  await answer(damaged)
  await view.click('[data-testid=open-list]')
  await view.waitForSelector('[data-testid=list-problem]', { timeout: 20000 })
  await sleep(300)
  const bad = await look(view, 'E-damaged', { save: true })
  ok(/incomplete or has an error: check line 2/.test(bad.sentences.join(' ')), 'E: a damaged list says what is wrong and where (line 2)')
  ok(bad.buttons.some((one) => /Add to your library|https:\/\/|Check/.test(one.says) || one.says === 'Close'), 'E: the damaged list leaves the field and Close to hand')
  await closeDialog()
  // 4) An empty one.
  await answer(empty)
  await view.click('[data-testid=open-list]')
  await view.waitForSelector('[data-testid=listed-sites]', { timeout: 20000 })
  await sleep(300)
  const none = await look(view, 'E-empty', { save: true })
  ok(/has no sites Manga Shelf can use/.test(none.sentences.join(' ')) && await view.locator('[data-testid=listed-take]').isDisabled() && await view.locator('[data-testid=listed-back]').count() === 1, 'E: an empty list says so and offers Back, nothing else')
  await closeDialog()
  // 5) A web page that shows one.
  await view.fill('[data-testid=site-address]', 'lists.example/page.json')
  await view.press('[data-testid=site-address]', 'Enter')
  await view.waitForSelector('[data-testid=list-problem]', { timeout: 20000 })
  await sleep(300)
  const page = await look(view, 'E-page', { save: true })
  ok(/opens a web page, not a site list/.test(page.sentences.join(' ')) && /“Raw” or “Download”/.test(page.sentences.join(' ')), 'E: a web page that shows a list says to copy the link for Raw or Download')
  ok(page.buttons.some((one) => one.says === 'Add') && page.buttons.some((one) => /site-address/.test(one.testid) || one.field !== undefined), 'E: the address field stays to try the right link')
  ok(errors.length === 0, `E: no page errors (${errors.join('; ')})`)
  await close()
  await world.close()
}

/* ---------- F. A translation, and no program, a program not signed in, a program at its limit ---------- */
if (part('F')) {
  const dir = join(BASE, 'F')
  const userData = join(dir, 'data'); mkdirSync(userData, { recursive: true })
  writeFileSync(join(userData, 'settings.json'), JSON.stringify({ autoLookupOnline: false, autoUpdate: false, gpuAcceleration: false }))
  const drawnPage = (shade) => {
    const width = 600, height = 860
    const rows = Buffer.alloc((width * 3 + 1) * height, 215 - shade)
    for (let y = 0; y < height; y++) {
      rows[y * (width * 3 + 1)] = 0
      for (let x = 100; x < 500; x++) if (y > 200 && y < 420) {
        const ink = y > 270 && y < 330 && x > 200 && x < 400 && x % 12 < 5 && y % 20 < 13
        rows.fill(ink ? 10 : 255, y * (width * 3 + 1) + 1 + x * 3, y * (width * 3 + 1) + 4 + x * 3)
      }
    }
    const crc = (bytes) => { let c = ~0; for (const b of bytes) { c ^= b; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1 } return ~c >>> 0 }
    const data = deflateSync(rows)
    const chunk = Buffer.concat([Buffer.alloc(4), Buffer.from('IDAT'), data, Buffer.alloc(4)])
    chunk.writeUInt32BE(data.length, 0)
    chunk.writeUInt32BE(crc(chunk.subarray(4, -4)), chunk.length - 4)
    const png = makePng(width, height, [0, 0, 0])
    return Buffer.concat([png.subarray(0, 33), chunk, png.subarray(-12)])
  }
  const book = join(dir, 'books', 'Translate Me', 'Chapter 1')
  mkdirSync(book, { recursive: true })
  for (let n = 1; n <= 6; n++) writeFileSync(join(book, `0${n}.png`), drawnPage(n))
  const fake = resolve(ROOT, 'tests/fixtures/fake-claude.mjs')
  const signedOut = join(dir, 'signed-out'), limit = join(dir, 'limit')
  const launch = async (env) => {
    const { app, page } = await launchApp({ userData, env: { ...QUIET, ...env } })
    running = app
    page.setDefaultTimeout(15000)
    return { app, page, setEnv: (name, value) => app.evaluate((_e, [key, text]) => { process.env[key] = text }, [name, value]) }
  }
  const openChapter = async (page) => {
    await page.locator('.series-card').first().click()
    await page.waitForSelector('#shelf')
    await page.locator('#read').click()
    await page.waitForSelector('#reader')
    await page.waitForSelector('#spread .page-host canvas', { timeout: 15000 }).catch(() => {})
  }
  // 1) Neither program.
  let { app, page: view, setEnv } = await launch(nothingInstalled('F'))
  await view.click('[data-testid=topbar-settings]')
  await view.click('[data-testid=settings-translation]')
  await sleep(800)
  const settingsNone = await look(view, 'F-settings-none', { save: true })
  const noneText = settingsNone.sentences.join(' ')
  ok(/Claude Not installed/.test(noneText) && /ChatGPT Not installed/.test(noneText), 'F: Settings names both programs and says they are not installed')
  ok(/Install Claude Code from its official site/.test(noneText) && /claude auth login/.test(noneText) && settingsNone.buttons.some((one) => one.says === 'Copy'), 'F: Settings gives the install page, the sign-in command and Copy')
  ok(/press the Windows key/i.test(noneText), 'F: the sign-in step explains how to open a terminal')
  await view.click('#home')
  await view.click('[data-testid=welcome-add]')
  await view.waitForSelector('#add-dialog[open]')
  setEnv('MANGA_SHELF_PICK', join(dir, 'books', 'Translate Me'))
  await view.click('[data-testid=choose-folder]')
  await view.waitForSelector('[data-testid=scan-summary]')
  await view.click('#add-dialog button[type=submit]')
  await view.waitForSelector('.series-card')
  await openChapter(view)
  await view.click('#translate')
  await sleep(1200)
  const readerNone = await look(view, 'F-reader-none', { save: true })
  const readerNoneText = readerNone.sentences.join(' ')
  ok(/Translating with Claude needs Claude Code/.test(readerNoneText) && /Claude not installed/.test(readerNoneText) && /ChatGPT not installed/.test(readerNoneText), 'F: Translate in the reader says what is needed and that both are not installed')
  ok(readerNone.buttons.some((one) => one.says === 'Check again') && readerNone.buttons.some((one) => one.says === 'Copy') && readerNone.buttons.some((one) => one.says === 'Close'), 'F: the reader note offers Check again, Copy and Close')
  await app.close(); running = null
  // 2) One installed, not signed in.
  writeFileSync(signedOut, '')
  ;({ app, page: view, setEnv } = await launch({ MANGA_SHELF_FAKE_CLAUDE: fake, MANGA_SHELF_FAKE_CODEX: '', FAKE_CLAUDE_SIGNED_OUT: signedOut, ANTHROPIC_API_KEY: 'must-not-be-used' }))
  await view.waitForSelector('.series-card')
  await view.click('[data-testid=topbar-settings]')
  await view.click('[data-testid=settings-translation]')
  await sleep(800)
  const settingsOut = await look(view, 'F-settings-signed-out', { save: true })
  ok(/Claude Not signed in/.test(settingsOut.sentences.join(' ')) && /claude auth login/.test(settingsOut.sentences.join(' ')), 'F: Settings says the installed program is not signed in and what to run')
  await view.click('#home')
  await openChapter(view)
  await view.click('#translate')
  await sleep(1200)
  const readerOut = await look(view, 'F-reader-signed-out', { save: true })
  ok(/Claude Code is not signed in/.test(readerOut.sentences.join(' ')) && /Claude not signed in/.test(readerOut.sentences.join(' ')), 'F: the reader note names the program that is not signed in')
  await app.close(); running = null
  // 3) Signed in, at its limit.
  rmSync(signedOut, { force: true }); writeFileSync(limit, '')
  ;({ app, page: view, setEnv } = await launch({ MANGA_SHELF_FAKE_CLAUDE: fake, MANGA_SHELF_FAKE_CODEX: '', FAKE_CLAUDE_LIMIT: limit, ANTHROPIC_API_KEY: 'must-not-be-used' }))
  await view.waitForSelector('.series-card')
  await openChapter(view)
  await view.click('#translate')
  await view.waitForFunction(() => document.querySelector('#translate-note')?.dataset.note === 'failed', null, { timeout: 20000 })
  await sleep(600)
  const limitNote = await look(view, 'F-reader-limit', { save: true })
  const limitText = limitNote.sentences.join(' ')
  ok(/usage limit is reached/.test(limitText) && /You can wait, or switch to the other one/.test(limitText), 'F: a reached limit says what happened and what can be done')
  ok(!/What is already translated is kept/.test(limitText), 'F: a limit on a chapter with nothing translated does not claim something was kept')
  ok(limitNote.buttons.some((one) => one.says === 'Claude ready') && limitNote.buttons.some((one) => one.says === 'ChatGPT not installed') && limitNote.buttons.some((one) => one.says === 'Try again') && limitNote.buttons.some((one) => one.says === 'Close'), 'F: the limit note offers the two translators, Try again and Close')
  await view.click('#translate-note [data-testid=translator-chatgpt]')
  await sleep(700)
  const switched = await look(view, 'F-reader-switch', { save: true })
  ok(/Translating with ChatGPT needs Codex/.test(switched.sentences.join(' ')), 'F: switching to the other one shows how to set it up')
  await app.close(); running = null
}

/* ---------- G. No connection from the first second, it comes back, and it goes away in the middle of adding ---------- */
if (part('G')) {
  const dir = join(BASE, 'G')
  mkdirSync(join(dir, 'lookup'), { recursive: true })
  writeFileSync(join(dir, 'lookup', 'wikipedia-search.json'), JSON.stringify({ query: { search: [] } }))
  const NAMES = 'Alpha Bravo Charlie Delta Echo Foxtrot Golf Hotel'.split(' ').map((one) => ({ slug: `silver-${one.toLowerCase()}`, title: `Silver ${one}` }))
  const otherArt = (key) => drawPng(900, 1300, (x, y) => [40 + (x / 20) % 180, 70 + (y / 30) % 150, (key * 37) % 200])
  const goodSite = (url) => {
    const host = url.hostname
    if (!/^(?:good|other)-site\.example$/.test(host)) return undefined
    const page = (body) => `<html><head><meta property="og:site_name" content="${host === 'good-site.example' ? 'Good Site' : 'Other Site'}"></head><body>${body}</body></html>`
    if (/^\/(?:covers|scans)\//.test(url.pathname)) return otherArt(url.pathname.length)
    const [, kind, slug, chapter] = url.pathname.split('/')
    const found = NAMES.find((one) => one.slug === slug)
    if (!kind) return page(NAMES.map((one) => `<div><a href="/manga/${one.slug}/"><img src="/covers/${one.slug}.png" alt="${one.title}"></a><h3><a href="/manga/${one.slug}/">${one.title}</a></h3></div>`).join(''))
    if (kind !== 'manga' || !found) return null
    if (!chapter) return page(`<img src="/covers/${slug}.png" alt="${found.title}"><h1>${found.title}</h1><ul>${[3, 2, 1].map((n) => `<li><a href="/manga/${slug}/chapter-${n}/">Chapter ${n}</a></li>`).join('')}</ul>`)
    return page(`<h1>${found.title}</h1><div>${[1, 2, 3, 4, 5, 6].map((n) => `<p><img src="/scans/${slug}/${chapter}/${n}.png"></p>`).join('')}</div>`)
  }
  const fake = await startFakeCalendar(goodSite)
  fake.state.offline = true
  const env = {
    MANGA_SHELF_ANILIST_OFF: '', MANGA_SHELF_ANILIST_API: `${fake.url}/graphql`, MANGA_SHELF_ANILIST_MIN_INTERVAL_MS: '0', MANGA_SHELF_ANILIST_BACKOFF_MS: '10',
    MANGA_SHELF_CALENDAR_API: fake.url, MANGA_SHELF_CALENDAR_GAP_MS: '0', MANGA_SHELF_FAKE_SITE: fake.url, MANGA_SHELF_LOOKUP_FIXTURES: join(dir, 'lookup'),
    MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0', MANGA_SHELF_AHEAD_FIRST_MS: '600000'
  }
  const books = join(dir, 'books')
  mkdirSync(join(books, 'G Book'), { recursive: true })
  writeFileSync(join(books, 'G Book', 'Chapter 1.cbz'), makeZip([1, 2, 3].map((n) => ({ name: `${n}.png`, data: makePng(400, 600) }))))
  mkdirSync(join(books, 'G Second'), { recursive: true })
  writeFileSync(join(books, 'G Second', 'Chapter 1.cbz'), makeZip([1, 2, 3].map((n) => ({ name: `${n}.png`, data: makePng(400, 600, [40, 140, 90]) }))))
  const { app, page: view, errors, close } = await startPerson('G', { env })
  await view.waitForSelector('[data-testid=first-day]')
  const setOnline = (on) => view.evaluate((value) => { window.__onLine = value; window.dispatchEvent(new Event(value ? 'online' : 'offline')) }, on)
  await view.evaluate(() => { window.__onLine = false; Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => window.__onLine }); window.dispatchEvent(new Event('offline')) })
  const offlineHome = await look(view, 'G-home-offline', { save: true })
  ok(offlineHome.sentences.some((one) => /Add your files/.test(one)), 'G: with no connection Home offers to add files')
  // Sites offline at an address.
  await view.click('[data-testid=topbar-browse]')
  await view.waitForSelector('[data-testid=first-site]')
  await view.fill('[data-testid=site-address]', 'good-site.example')
  await view.press('[data-testid=site-address]', 'Enter')
  await view.waitForFunction(() => document.querySelector('[data-testid=first-site]')?.dataset.state === 'checking', null, { timeout: 5000 }).catch(() => {})
  await view.waitForFunction(() => { const state = document.querySelector('[data-testid=first-site]')?.dataset.state; return state && state !== 'checking' && state !== 'empty' }, null, { timeout: 30000 }).catch(() => {})
  await sleep(400)
  const siteOffline = await look(view, 'G-site-offline', { save: true })
  ok(/No answer/.test(siteOffline.sentences.join(' ')) && /Check the address|connection/i.test(siteOffline.sentences.join(' ')), `G: a site check with no connection says no answer and what to do (${siteOffline.sentences.join(' ').slice(0, 140)})`)
  // Adding files offline.
  await view.click('#home')
  await view.click('[data-testid=welcome-add]')
  await view.waitForSelector('#add-dialog[open]')
  await app.evaluate((_e, path) => { process.env.MANGA_SHELF_PICK = path }, join(books, 'G Book'))
  await view.click('[data-testid=choose-folder]')
  await view.waitForSelector('[data-testid=scan-summary]')
  await sleep(400)
  const addOffline = await look(view, 'G-add-offline', { save: true })
  ok(await view.locator('[data-testid=find-online]').isChecked() === false, 'G: offline the online lookup box is not ticked')
  await view.click('#add-dialog button[type=submit]')
  await view.waitForSelector('.tome, .series-card', { timeout: 10000 })
  await sleep(800)
  const addedOffline = await look(view, 'G-home-after-offline-add', { save: true })
  ok(addedOffline.sentences.some((one) => /G Book is in your library/.test(one)), 'G: a work added with no connection joins the library')
  // Calendar with no connection.
  await view.click('[data-testid=topbar-calendar]')
  await view.waitForSelector('[data-testid=cal-empty]', { timeout: 15000 })
  await sleep(400)
  const calendarOffline = await look(view, 'G-calendar-offline', { save: true })
  const calText = calendarOffline.sentences.join(' ')
  ok(/You seem to be offline/.test(calText), 'G: Calendar says there is no connection')
  ok(await view.locator('[data-testid=look-now]').count() === 0, 'G: Calendar does not offer Try again while there is no connection')
  ok(/loads by itself/.test(await view.locator('[data-testid=cal-empty]').innerText()), 'G: and says that it loads by itself')
  // The connection comes back.
  fake.state.offline = false
  await setOnline(true)
  await sleep(2200)
  const calendarOnline = await look(view, 'G-calendar-online', { save: true })
  ok(!/You seem to be offline/.test(calendarOnline.sentences.join(' ')) && calendarOnline.sentences.some((one) => /The next two weeks|Upcoming series/.test(one)), 'G: when the connection comes back Calendar fills by itself')
  // A site can be added again.
  await view.click('[data-testid=topbar-browse]')
  await view.waitForSelector('[data-testid=first-site]')
  await view.fill('[data-testid=site-address]', 'good-site.example')
  await view.press('[data-testid=site-address]', 'Enter')
  await view.waitForFunction(() => document.querySelector('[data-testid=first-site]')?.dataset.state === 'checking', null, { timeout: 5000 }).catch(() => {})
  await view.waitForFunction(() => { const state = document.querySelector('[data-testid=first-site]')?.dataset.state; return state && state !== 'checking' && state !== 'empty' }, null, { timeout: 30000 }).catch(() => {})
  await sleep(500)
  await view.waitForSelector('[data-testid=site-accept]', { timeout: 10000 })
  await view.click('[data-testid=site-accept]')
  await view.waitForSelector('[data-testid=sites-plate]', { timeout: 10000 })
  await sleep(1500)
  const sitesOnline = await look(view, 'G-sites-online', { save: true })
  ok(sitesOnline.sentences.some((one) => /Good Site/.test(one)) && await view.locator('[data-testid=lean-work]').count() >= 5, 'G: with the connection back the site is found, added and shows its works')
  // The connection goes away in the middle of adding another folder: the online review is open.
  await view.click('#home')
  await view.click('#add')
  await view.waitForSelector('#add-dialog[open]')
  await app.evaluate((_e, path) => { process.env.MANGA_SHELF_PICK = path }, join(books, 'G Second'))
  await view.click('[data-testid=choose-folder]')
  await view.waitForSelector('[data-testid=scan-summary]')
  await sleep(400)
  const addSecond = await look(view, 'G-add-second-online', { save: true })
  ok(await view.locator('[data-testid=find-online]').isChecked(), 'G: online the lookup box is ticked')
  await view.click('#add-dialog button[type=submit]')
  await view.waitForSelector('[data-testid=online-review]', { timeout: 10000 })
  await sleep(500)
  const review = await look(view, 'G-online-review', { save: true })
  fake.state.offline = true
  await setOnline(false)
  await view.click('[data-testid=online-search]')
  await sleep(900)
  const reviewOffline = await look(view, 'G-online-review-offline', { save: true })
  ok(reviewOffline.buttons.some((one) => one.testid === 'online-skip' && !one.disabled) && reviewOffline.buttons.some((one) => one.says === 'Back'), 'G: when the connection goes in the middle of the online review, Add without online info and Back stay')
  await view.click('[data-testid=online-skip]')
  await until(() => existsSync(join(BASE, 'G', 'data', 'library.json')) && JSON.parse(readFileSync(join(BASE, 'G', 'data', 'library.json'), 'utf8')).series.length === 2, 12000)
  await sleep(600)
  ok(JSON.parse(readFileSync(join(BASE, 'G', 'data', 'library.json'), 'utf8')).series.length === 2, 'G: the work is added after the connection went away')
  // Sites with a site, offline: no Try again that changes nothing.
  await view.click('[data-testid=topbar-browse]')
  await view.waitForSelector('[data-testid=sites-plate]', { timeout: 10000 })
  await sleep(700)
  const sitesOffline = await look(view, 'G-sites-offline', { save: true })
  ok(/No connection/.test(sitesOffline.sentences.join(' ')), 'G: Sites says there is no connection')
  ok(await view.locator('[data-testid=sites-again]').count() === 0, 'G: Sites does not offer Try again while there is no connection')
  ok(errors.length === 0, `G: no page errors (${errors.join('; ')})`)
  await close()
  await fake.close()
}

if (process.exitCode) console.log('DEAD ENDS: FAILURES ABOVE')
else console.log(`DEAD ENDS: ${checks} checks passed in ${Math.round((Date.now() - began) / 1000)} s`)
