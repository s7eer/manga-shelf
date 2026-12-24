// More file formats and chapters that are never lost: CBR, CB7 and CBT beside CBZ, chapters in volume folders and
// with Arabic names, books (EPUB, TXT) as novels, dropping files on the window, several series at once, a download
// folder with seasons, and an old library whose keys must stay. Every file is made here, under .tmp/more-files.
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { launchApp, ROOT, shot, goHome, openSettings } from './harness.mjs'
import { makePng, makeZip } from './fixtures.mjs'
import { makePlain7z, makeRar4, makeRar5, makeTar } from '../fixtures/archives.ts'
import { epubFiles, story, storyArabic, windows1256 } from '../fixtures/books.ts'

const ok = (cond, label) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); if (!cond) process.exitCode = 1 }
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
const BASE = resolve(ROOT, '.tmp/more-files')
const USER = join(BASE, 'userdata')
rmSync(BASE, { recursive: true, force: true })
const put = (path, bytes) => { mkdirSync(join(path, '..'), { recursive: true }); writeFileSync(path, bytes) }
const snapshot = (dir) => {
  const out = []
  const walk = (at) => { for (const name of readdirSync(at).sort()) { const full = join(at, name); const stat = statSync(full); out.push(`${full}|${stat.size}|${stat.mtimeMs}`); if (stat.isDirectory()) walk(full) } }
  walk(dir)
  return out.join('\n')
}
const library = () => JSON.parse(readFileSync(join(USER, 'library.json'), 'utf8'))
async function waitLibrary(check, label, timeout = 20000) {
  const end = Date.now() + timeout
  let last = null
  while (Date.now() < end) {
    try { last = library() } catch { /* not saved yet */ }
    if (last && check(last)) return last
    await sleep(200)
  }
  console.log(`  (timed out: ${label}; ${last?.series.map((s) => `${s.title}: ${s.chapters.map((c) => c.key)}`).join(' | ')})`)
  return last
}
const seriesNamed = (lib, title) => lib?.series.find((series) => series.title === title)

// ---- a series in every format
const RED = [200, 60, 40], GREEN = [40, 140, 70], BLUE = [30, 80, 200], GOLD = [220, 160, 20]
const pages = (names, colors, extra = {}) => names.map((name, index) => ({ name, data: makePng(index === 2 ? 900 : 400, 600, colors[index]), ...extra }))
const ARABIC = ['الفصل/صفحة ٢.png', 'الفصل/صفحة ١.png', 'الفصل/صفحة ١٠.png']
const SHELF = join(BASE, 'shelf')
const ROAD = join(SHELF, 'Silver Road')
// By name the pages are 2, 1, 10: red has to come second.
put(join(ROAD, 'Chapter 1.cbr'), makeRar5([...pages(ARABIC, [RED, GREEN, BLUE], { packed: true }), { name: 'info.txt', data: Buffer.from('hello '.repeat(300)), packed: true }]))
put(join(ROAD, 'Chapter 2.cbr'), makeZip(pages(['1.png', '2.png'], [GREEN, BLUE])))
put(join(ROAD, 'Chapter 3.cb7'), makePlain7z(pages(ARABIC, [GREEN, GOLD, RED])))
put(join(ROAD, 'Chapter 4.cbt'), makeTar(pages(['صفحة ١.png', 'صفحة ٢.png'], [BLUE, GOLD])))
put(join(ROAD, 'Volume 2', 'Chapter 5.cbz'), makeZip(pages(['1.png'], [GOLD])))
put(join(ROAD, 'الفصل ٦', '1.png'), makePng(400, 600, RED))
put(join(ROAD, 'Chapter 7.rar'), makeRar4(pages(['1.png', '2.png'], [RED, BLUE], { packed: true })))
put(join(ROAD, 'Chapter 8.cbr'), makeRar5(pages(['1.png'], [RED], { packed: true, encrypted: true })))
put(join(ROAD, 'Extra.cbz'), makeZip(pages(['1.png'], [GREEN])))
put(join(ROAD, 'Chapter 9.mobi'), 'a book for another reader')
const before = snapshot(SHELF)

const { app, page } = await launchApp({ fresh: true, userData: USER, pick: ROAD, env: { MANGA_SHELF_LOOKUP_FAIL: '1', MANGA_SHELF_DOWNLOAD_DEBOUNCE: '150', MANGA_SHELF_DOWNLOAD_POLL: '400', MANGA_SHELF_DOWNLOAD_STABLE_MS: '800' } })
const errors = []
page.on('pageerror', (error) => errors.push(error.message))
const size = (width, height) => app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [width, height])
const setEnv = (name, value) => app.evaluate((_electron, [key, text]) => { process.env[key] = text }, [name, value])
const openAdd = async () => { await goHome(page).catch(() => {}); await page.click('#add'); await page.waitForSelector('#add-dialog[open]') }
const summary = () => page.textContent('[data-testid=scan-summary]')

await size(1600, 1000)
await page.waitForSelector('#add')
await shot(page, 'more-files-welcome')
await openAdd()
await shot(page, 'more-files-add-empty')
await page.click('[data-testid=choose-folder]')
await page.waitForSelector('[data-testid=scan-summary]')
ok(await summary() === '9 chapters found', `every format, the volume folder, the Arabic name and the extra are found: "${await summary()}"`)
ok(/^1 file cannot be opened: Chapter 9\.mobi\.$/.test(await page.textContent('[data-testid=scan-skipped]')), `what cannot be opened is named: "${await page.textContent('[data-testid=scan-skipped]')}"`)
await page.uncheck('[data-testid=find-online]')
await shot(page, 'more-files-add-found')
await page.click('#add-dialog button[type=submit]')
let lib = await waitLibrary((l) => seriesNamed(l, 'Silver Road')?.chapters.length === 9, 'the series')
ok(seriesNamed(lib, 'Silver Road').chapters.map((c) => c.label).join(', ') === 'Chapter 1, Chapter 2, Chapter 3, Chapter 4, Chapter 5, Chapter 6, Chapter 7, Chapter 8, Extra', `in order: ${seriesNamed(lib, 'Silver Road').chapters.map((c) => c.label).join(', ')}`)
await page.waitForSelector('.series-card .cover-art', { timeout: 15000 }).catch(() => {})
ok(await page.locator('.series-card .cover-art').count() > 0, 'the cover is page 1 of the CBR')

const waitRendered = () => page.waitForFunction(() => {
  const boxes = [...(document.querySelector('#spread')?.querySelectorAll('.page-button:not(.end-card)') ?? [])]
  return boxes.length > 0 && boxes.every((box) => box.querySelector('.page-host canvas'))
}, null, { timeout: 20000 })
const near = (a, b) => a && b.every((value, i) => Math.abs(a[i] - value) < 24)
/** Colours on screen, in reading order. */
const colors = () => page.evaluate(() => [...document.querySelectorAll('#spread .page-button:not(.end-card)')].map((box) => {
  const canvas = box.querySelector('.page-host canvas')
  const [r, g, b] = canvas.getContext('2d').getImageData(Math.floor(canvas.width / 2), 1, 1, 1).data
  return { page: Number(/\d+/.exec(box.getAttribute('aria-label') ?? '')?.[0] ?? 0), color: [r, g, b], unreadable: canvas.dataset.unreadable === 'true' }
}))
async function openChapter(key) {
  await goHome(page)
  await page.waitForTimeout(250)
  await page.locator('.series-card', { hasText: 'Silver Road' }).first().click()
  await page.waitForSelector(`[data-chapter="${key}"]`)
  await page.click(`[data-chapter="${key}"]`)
}
await openChapter('1')
await waitRendered()
let shown = await colors()
ok((await page.textContent('#counter')).includes('of 3'), `a packed CBR with Arabic page names opens: ${await page.textContent('#counter')}`)
ok(shown.some((s) => near(s.color, GREEN)) && shown.some((s) => near(s.color, RED)) && !shown.some((s) => near(s.color, BLUE)), `its pages come in the order of their names: ${JSON.stringify(shown)}`)
await shot(page, 'more-files-cbr')
await page.keyboard.press('ArrowLeft')
await page.waitForTimeout(500)
await waitRendered().catch(() => {})
shown = await colors()
ok(shown.length === 1 && near(shown[0].color, BLUE), `the wide page stands alone: ${JSON.stringify(shown)}`)
for (const [key, name, expected] of [['2', 'a CBR that is really a ZIP', [GREEN, BLUE]], ['3', 'a CB7 with Arabic names', [GOLD, GREEN]], ['4', 'a CBT', [BLUE, GOLD]], ['5', 'a chapter in a volume folder', [GOLD]], ['6', 'a chapter with Arabic digits', [RED]], ['7', 'a RAR of the older kind', [RED, BLUE]]]) {
  await openChapter(key)
  await waitRendered().catch(() => {})
  shown = await colors().catch(() => [])
  ok(shown.length === expected.length && expected.every((color) => shown.some((s) => near(s.color, color))), `${name} opens (${JSON.stringify(shown.map((s) => s.color))})`)
}
await openChapter('8')
await page.waitForSelector('[data-testid=reader-error]', { timeout: 15000 }).catch(() => {})
ok(/locked with a password/.test(await page.textContent('[data-testid=reader-error]').catch(() => '')), `a locked archive says so: ${await page.textContent('[data-testid=reader-error]').catch(() => '')}`)
await shot(page, 'more-files-locked')
await page.click('#reader-back')
await waitLibrary((l) => { const [first] = seriesNamed(l, 'Silver Road').chapters; return first.pageCount === 3 && first.widePages?.join() === '3' }, 'page counts')
lib = library()
ok(seriesNamed(lib, 'Silver Road').chapters[0].widePages?.join() === '3', 'page count and wide pages of the CBR are known')
const unpacked = readdirSync(join(USER, 'unpacked'))
ok(unpacked.length > 0 && unpacked.every((name) => /^[a-f0-9]{40}\.bin$/.test(name)), `unpacked chapters lie in the app's own folder, under numbers (${unpacked.length})`)
ok(snapshot(SHELF) === before, 'nothing in the folder of the manga was written')

// ---- the pages as an address: only what is allowed
const answer = (url) => page.evaluate(async (address) => { const reply = await fetch(address).catch(() => null); return reply ? { status: reply.status, type: reply.headers.get('Content-Type'), bytes: (await reply.arrayBuffer()).byteLength } : null }, url)
put(join(BASE, 'secret', 'other.cbr'), makeRar5(pages(['1.png'], [RED])))
ok((await answer(`manga://zip/${encodeURIComponent(join(BASE, 'secret', 'other.cbr'))}/0`)).status === 403, 'an archive outside the library is not given out')

// ---- books
const BOOKS = join(BASE, 'books')
const novel = (volume) => makeZip(epubFiles({
  title: `Overlord, Vol. ${volume}`, version: volume % 2 ? 3 : 2, cover: 'images/cover.png',
  pictures: [{ file: 'images/cover.png', data: makePng(300, 450, volume === 1 ? BLUE : GOLD) }, { file: 'images/map 1.png', data: makePng(500, 300, GREEN) }],
  pages: [{ file: 'cover.xhtml', html: '<img src="images/cover.png"/>' }, ...[1, 2, 3].map((n) => ({ file: `c ${n}.xhtml`, html: `<h1>Chapter ${n}</h1>${story(n)}${n === 1 ? '<img src="images/map%201.png" alt="Map"/><script>window.hacked = true</script>' : ''}` }))],
  contents: [['Cover', 'cover.xhtml'], ...[1, 2, 3].map((n) => [`Chapter ${n}: Night ${n}`, `c%20${n}.xhtml`])]
}))
for (const volume of [1, 2, 3]) put(join(BOOKS, `Overlord v0${volume}.epub`), novel(volume))
put(join(BOOKS, 'طريق الفضة.txt'), windows1256([1, 2, 3].map((n) => `الفصل ${n}\r\n\r\n${storyArabic(n).replace(/<[^>]+>/g, '').replace(/\n/g, '\r\n')}\r\n\r\n`).join('')))
const booksBefore = snapshot(BOOKS)
await setEnv('MANGA_SHELF_PICK_FILES', ['Overlord v02.epub', 'Overlord v01.epub'].map((name) => join(BOOKS, name)).join('|'))
await openAdd()
await page.click('[data-testid=choose-files]')
await page.waitForSelector('[data-testid=scan-summary]')
ok(await summary() === '6 chapters found · 2 volumes', `two books are one novel with two volumes: "${await summary()}"`)
ok(await page.inputValue('input[name=title]') === 'Overlord', `its name comes from the books: ${await page.inputValue('input[name=title]')}`)
ok(await page.locator('[data-testid=find-online]').count() === 0, 'a novel is not looked up as manga')
await page.waitForTimeout(400)
await shot(page, 'more-files-add-novel')
await page.click('#add-dialog button[type=submit]')
lib = await waitLibrary((l) => seriesNamed(l, 'Overlord')?.chapters.length === 6, 'the novel')
let overlord = seriesNamed(lib, 'Overlord')
ok(overlord.workKind?.kind === 'novel' && overlord.chapters.every((c) => c.kind === 'text') && overlord.volumeMap?.join() === '3,3' && Object.keys(overlord.customCovers ?? {}).join() === '1,2', `it is a novel with volumes and covers (${JSON.stringify([overlord.workKind, overlord.volumeMap, overlord.customCovers])})`)
ok(overlord.chapters[0].file.startsWith('Overlord v01.epub#') && overlord.chapters[0].label === 'Chapter 1: Night 1', `the first volume comes first: ${overlord.chapters[0].file} ${overlord.chapters[0].label}`)
await waitLibrary(() => true, '')
await page.waitForTimeout(700)
await shot(page, 'more-files-home')

const readChapter = (path, id) => page.evaluate(([file, chapter]) => window.mangaShelf.readNovelChapter({ from: 'file', path: file, id: chapter }), [path, id])
const [first] = overlord.chapters
const text = await readChapter(first.absolutePath, first.file.split('#').pop())
ok(text.ok && text.value.blocks[0].t === 'Chapter 1' && text.value.blocks.filter((b) => b.k === 'p').length === 8 && !JSON.stringify(text).includes('hacked'), 'a chapter comes as blocks of text, without scripts')
const picture = text.value?.blocks.find((b) => b.k === 'img')
ok(picture?.w === 500 && picture?.h === 300, `a picture has its place in the text and its size: ${JSON.stringify(picture)}`)
const got = await answer(picture.src)
ok(got.status === 200 && got.type === 'image/png' && got.bytes === makePng(500, 300, GREEN).length, `the picture is served from inside the book: ${JSON.stringify(got)}`)
ok((await answer(picture.src.replace(/images%2Fmap%201\.png$/, 'content.opf'))).status === 404, 'nothing but pictures is served from a book')
put(join(BASE, 'secret', 'other.epub'), novel(1))
ok((await answer(`manga://novel/${encodeURIComponent(join(BASE, 'secret', 'other.epub'))}/${encodeURIComponent('OEBPS/images/cover.png')}`)).status === 403, 'a book outside the library is not served')
ok(!(await readChapter(join(BASE, 'secret', 'other.epub'), first.file.split('#').pop())).ok, 'and its text is not read')

// ---- one more volume: it joins the novel that is there
await setEnv('MANGA_SHELF_PICK_FILES', join(BOOKS, 'Overlord v03.epub'))
await openAdd()
await page.click('[data-testid=choose-files]')
await page.waitForSelector('[data-testid=add-twin]')
await shot(page, 'more-files-add-twin')
await page.click('#add-dialog button[type=submit]')
lib = await waitLibrary((l) => seriesNamed(l, 'Overlord')?.chapters.length === 9, 'the third volume')
overlord = seriesNamed(lib, 'Overlord')
ok(overlord.chapters.length === 9 && overlord.volumeMap.join() === '3,3,3' && !!overlord.customCovers['3'] && lib.series.filter((s) => s.title === 'Overlord').length === 1, `a third volume joins the novel (${overlord.volumeMap}, covers ${Object.keys(overlord.customCovers)})`)
// The same files again are not taken twice.
await openAdd()
await page.click('[data-testid=choose-files]')
await page.waitForSelector('#add-dialog .dialog-error')
ok(/already in your library/.test(await page.textContent('#add-dialog .dialog-error')), `chosen again: ${await page.textContent('#add-dialog .dialog-error')}`)
await page.keyboard.press('Escape')

// ---- an old Arabic text file, dropped on the window
await goHome(page)
const cdp = await page.context().newCDPSession(page)
const drag = (type, files) => cdp.send('Input.dispatchDragEvent', { type, x: 700, y: 500, data: { items: [], files, dragOperationsMask: 1 } })
await drag('dragEnter', [join(BOOKS, 'طريق الفضة.txt')])
await drag('dragOver', [join(BOOKS, 'طريق الفضة.txt')])
await page.waitForSelector('[data-testid=drop-here]', { timeout: 5000 }).catch(() => {})
ok(await page.locator('[data-testid=drop-here]').count() === 1, 'the window says that files can be dropped')
await shot(page, 'more-files-drop')
await drag('drop', [join(BOOKS, 'طريق الفضة.txt')])
await page.waitForSelector('[data-testid=scan-summary]', { timeout: 10000 }).catch(() => {})
ok(await page.inputValue('input[name=title]') === 'طريق الفضة' && await summary() === '3 chapters found', `a dropped text file is a novel: ${await summary().catch(() => '')}`)
await page.click('#add-dialog button[type=submit]')
lib = await waitLibrary((l) => !!seriesNamed(l, 'طريق الفضة'), 'the text file')
const road = seriesNamed(lib, 'طريق الفضة')
const arabic = await readChapter(road.chapters[1].absolutePath, road.chapters[1].file.split('#').pop())
ok(road.chapters.map((c) => c.label).join() === 'الفصل 1,الفصل 2,الفصل 3' && arabic.value?.dir === 'rtl' && /الفقرة 1 من الفصل 2/.test(arabic.value?.blocks[1]?.t), `old Arabic letters are read right: ${JSON.stringify(arabic.value?.blocks.slice(0, 2))}`)
ok(snapshot(BOOKS) === booksBefore, 'no book was written to')

// ---- a folder with many series
const MANY = join(BASE, 'many')
for (const name of ['Alpha', 'Beta', 'Gamma']) for (const n of [1, 2]) put(join(MANY, name, `ch${n}.cbz`), makeZip(pages(['1.png'], [BLUE])))
await page.evaluate(() => window.mangaShelf.setAutoLookupOnline(false))
await setEnv('MANGA_SHELF_PICK', MANY)
await openAdd()
await page.click('[data-testid=choose-folder]')
await page.waitForSelector('[data-testid=works-found]')
ok(await page.textContent('[data-testid=works-found]') === '3 works found', `a folder of series offers each of them: ${await page.textContent('[data-testid=works-found]')}`)
await page.locator('.add-works .check', { hasText: 'Beta' }).locator('input').uncheck()
await shot(page, 'more-files-add-several')
await size(1100, 700)
await page.waitForTimeout(300)
await shot(page, 'more-files-add-several-small')
ok((await page.textContent('#add-dialog button[type=submit]')).trim() === 'Add 2 works', 'the button says how many')
await page.click('#add-dialog button[type=submit]')
lib = await waitLibrary((l) => !!seriesNamed(l, 'Alpha') && !!seriesNamed(l, 'Gamma'), 'two of the three')
ok(!!seriesNamed(lib, 'Alpha') && !!seriesNamed(lib, 'Gamma') && !seriesNamed(lib, 'Beta'), 'the chosen ones are added, the other is not')
await size(1600, 1000)

// ---- a download folder: Arabic names, two seasons, no number at all
const DOWNLOADS = join(BASE, 'downloads')
const one = (color) => makeZip(pages(['1.png', '2.png'], [color, GOLD]))
for (const n of [1, 2, 3]) put(join(DOWNLOADS, 'هجوم العمالقة', `الفصل ${n}`, '001.png'), makePng(300, 450, RED))
for (const season of [1, 2]) for (const n of [1, 2]) put(join(DOWNLOADS, 'Tower', `S${season} - Episode ${n}.cbz`), one(BLUE))
put(join(DOWNLOADS, 'Tower', 'Side Story.cbz'), one(GREEN))
put(join(DOWNLOADS, 'invoice #12.pdf'), '%PDF-1.4 not a manga')
await setEnv('MANGA_SHELF_PICK_DOWNLOAD', DOWNLOADS)
await openSettings(page, 'library')
await page.click('[data-testid=choose-download-folder]')
lib = await waitLibrary((l) => seriesNamed(l, 'هجوم العمالقة')?.chapters.length === 3 && seriesNamed(l, 'Tower')?.chapters.length === 5, 'the downloads', 30000)
ok(seriesNamed(lib, 'هجوم العمالقة')?.chapters.map((c) => c.label).join() === 'Chapter 1,Chapter 2,Chapter 3', 'chapters with Arabic names come in from a download folder')
ok(seriesNamed(lib, 'Tower')?.chapters.map((c) => c.label).join() === 'Season 1 Chapter 1,Season 1 Chapter 2,Season 2 Chapter 1,Season 2 Chapter 2,Side Story', `both seasons and the side story: ${seriesNamed(lib, 'Tower')?.chapters.map((c) => c.label).join()}`)
ok(!lib.series.some((s) => /invoice/.test(s.title)), 'a bill in the same folder is not taken for a manga')
put(join(DOWNLOADS, 'Tower', 'S2 - Episode 3.cbr'), makeRar5(pages(['1.png'], [RED], { packed: true })))
lib = await waitLibrary((l) => seriesNamed(l, 'Tower')?.chapters.length === 6, 'the new chapter')
ok(seriesNamed(lib, 'Tower')?.chapters[4]?.number === 3 && seriesNamed(lib, 'Tower').chapters.length === 6, `a new CBR joins its season: ${seriesNamed(lib, 'Tower')?.chapters.map((c) => c.label).join()}`)

ok(errors.length === 0, `no page errors (${errors.join('; ')})`)
await app.close()

// ---- an old library: the keys stay, the numbers become right
const OLD = join(BASE, 'old', 'Mob Psycho 100')
for (const n of [1, 2, 3]) put(join(OLD, `Mob Psycho 100 - 00${n}.cbz`), one(RED))
const OLD_USER = join(BASE, 'old-userdata')
mkdirSync(OLD_USER, { recursive: true })
const chapter = (key, n, label) => ({ key, number: 100, label, file: `Mob Psycho 100 - 00${n}.cbz`, kind: 'zip', variants: [], pageCount: 2, widePages: [] })
writeFileSync(join(OLD_USER, 'library.json'), JSON.stringify({
  version: 1,
  series: [{ id: 'mob-1', title: 'Mob Psycho 100', rootPath: OLD, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, chapters: [chapter('100', 1, 'Chapter 100'), chapter('Mob Psycho 100 - 002', 2, 'Mob Psycho 100 - 002')] }],
  progress: { 'mob-1': { chapterKey: 'Mob Psycho 100 - 002', page: 2, variant: null, updatedAt: 5 } }, read: { 'mob-1': ['100'] }, bookmarks: {}, readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 }, followed: []
}))
const old = await launchApp({ userData: OLD_USER })
await old.page.waitForSelector('.series-card')
await old.page.click('.series-card')
await old.page.click('[data-focus-key=series-settings]')
await old.page.click('[data-testid=rescan-series]')
const end = Date.now() + 15000
let kept = null
while (Date.now() < end) { kept = JSON.parse(readFileSync(join(OLD_USER, 'library.json'), 'utf8')); if (kept.series[0].chapters.length === 3) break; await sleep(200) }
ok(kept.series[0].chapters.map((c) => `${c.key}=${c.number}`).join() === '100=1,Mob Psycho 100 - 002=2,3=3', `keys of an old library stay, their numbers are read right: ${kept.series[0].chapters.map((c) => `${c.key}=${c.number}`).join()}`)
ok(kept.progress['mob-1']?.chapterKey === 'Mob Psycho 100 - 002' && kept.progress['mob-1'].page === 2 && kept.read['mob-1']?.join() === '100', 'the reading place and the read mark are where they were')
await old.app.close()
