// More file formats and chapters that are never lost: CBR, CB7 and CBT beside CBZ, chapters in volume folders and
// with Arabic names, books (EPUB, TXT) as novels, dropping files on the window, several series at once, a download
// folder with seasons, and an old library whose keys must stay. Every file is made here, under .tmp/more-files.
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import { launchApp, ROOT, shot, goHome, openSettings, openSeriesSettings } from './harness.mjs'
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
/** A page with a white panel and rows of dark letters: pages without any are never sent to a translator. */
const letters = (ground) => {
  const [width, height] = [600, 860]
  const line = width * 3 + 1
  const rows = Buffer.alloc(line * height, ground)
  for (let y = 0; y < height; y++) {
    rows[y * line] = 0
    if (y > 200 && y < 420) for (let x = 100; x < 500; x++) {
      const ink = y > 270 && y < 330 && x > 200 && x < 400 && x % 12 < 5 && y % 20 < 13
      rows.fill(ink ? 10 : 255, y * line + 1 + x * 3, y * line + 4 + x * 3)
    }
  }
  const data = Buffer.concat([Buffer.from('IDAT'), deflateSync(rows)])
  const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)]
  size.writeUInt32BE(data.length - 4)
  sum.writeUInt32BE(crc32(data))
  const frame = makePng(width, height, [0, 0, 0])
  return Buffer.concat([frame.subarray(0, 33), size, data, sum, frame.subarray(-12)])
}
put(join(ROAD, 'Chapter 10.cbr'), makeRar5([210, 200].map((ground, index) => ({ name: `ص ${index + 1}.png`, data: letters(ground), packed: true }))))
put(join(ROAD, 'Extra.cbz'), makeZip(pages(['1.png'], [GREEN])))
put(join(ROAD, 'Chapter 9.mobi'), 'a book for another reader')
const before = snapshot(SHELF)

// A script stands in for the tool that enlarges pages; what it makes goes into a folder of this test.
const MODELS = join(BASE, 'fake-models')
for (const factor of [2, 3, 4]) for (const ending of ['param', 'bin']) put(join(MODELS, `realesr-animevideov3-x${factor}.${ending}`), '')
const INBOX = join(BASE, 'inbox')
const LARGE = join(BASE, 'enlarged')
for (const dir of [INBOX, LARGE]) mkdirSync(dir, { recursive: true })
const env = {
  MANGA_SHELF_LOOKUP_FAIL: '1', MANGA_SHELF_DOWNLOAD_DEBOUNCE: '150', MANGA_SHELF_DOWNLOAD_POLL: '400', MANGA_SHELF_DOWNLOAD_STABLE_MS: '800',
  MANGA_SHELF_FAKE_UPSCALER: resolve(ROOT, 'tests/fixtures/fake-upscaler.mjs'), MANGA_SHELF_FAKE_UPSCALER_MODELS: MODELS, MANGA_SHELF_PICK_UPSCALE: LARGE,
  MANGA_SHELF_PICK_AUTO_IMPORT: INBOX, MANGA_SHELF_AUTO_IMPORT_DEBOUNCE: '300',
  MANGA_SHELF_FAKE_CLAUDE: resolve(ROOT, 'tests/fixtures/fake-claude.mjs'), FAKE_CLAUDE_LOG: join(BASE, 'asked.jsonl'), ANTHROPIC_API_KEY: 'must-not-be-used'
}
const { app, page } = await launchApp({ fresh: true, userData: USER, pick: ROAD, env })
/** How many archives are unpacked now. */
const unpackedNow = () => { try { return readdirSync(join(USER, 'unpacked')).filter((name) => name.endsWith('.bin')).length } catch { return 0 } }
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
ok(await summary() === '10 chapters found', `every format, the volume folder, the Arabic name and the extra are found: "${await summary()}"`)
ok(/^1 file left out: Chapter 9\.mobi\.$/.test(await page.textContent('[data-testid=scan-skipped]')), `what cannot be opened is named: "${await page.textContent('[data-testid=scan-skipped]')}"`)
await page.uncheck('[data-testid=find-online]')
await shot(page, 'more-files-add-found')
await page.click('#add-dialog button[type=submit]')
let lib = await waitLibrary((l) => seriesNamed(l, 'Silver Road')?.chapters.length === 10, 'the series')
ok(seriesNamed(lib, 'Silver Road').chapters.map((c) => c.label).join(', ') === 'Chapter 1, Chapter 2, Chapter 3, Chapter 4, Chapter 5, Chapter 6, Chapter 7, Chapter 8, Chapter 10, Extra', `in order: ${seriesNamed(lib, 'Silver Road').chapters.map((c) => c.label).join(', ')}`)
await page.waitForSelector('.series-card-wrap .cover-art', { timeout: 15000 }).catch(() => {})
ok(await page.locator('.series-card-wrap .cover-art').count() > 0, 'the cover is page 1 of the CBR')
await page.locator('.series-card', { hasText: 'Silver Road' }).first().click() // its own page counts the pages
await waitLibrary((l) => seriesNamed(l, 'Silver Road').chapters.filter((c) => c.pageCount).length === 9, 'page counts of all that can be opened')
ok(seriesNamed(library(), 'Silver Road').chapters.map((c) => c.pageCount ?? 0).join() === '3,2,3,2,1,1,2,0,2,1' && unpackedNow() === 0, `the cover and all page counts are there, and nothing was unpacked for them (${seriesNamed(library(), 'Silver Road').chapters.map((c) => c.pageCount ?? 0).join()}; ${unpackedNow()})`)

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
// Enhance works on its pages like on any other.
await page.waitForSelector('#enhance-toggle:not([disabled])', { timeout: 20000 })
await page.keyboard.press('e')
await page.waitForFunction(() => { const boxes = [...document.querySelectorAll('#spread .page-button:not(.end-card)')]; return boxes.length > 0 && boxes.every((box) => box.querySelector('.page-enhance[data-state="ready"] img')) }, null, { timeout: 30000 }).catch(() => {})
ok(await page.locator('#spread .page-enhance[data-state="ready"] img').count() === 2, 'Enhance sharpens the pages of a packed CBR')
await page.keyboard.press('e')
await page.waitForFunction(() => document.querySelector('#enhance-toggle')?.getAttribute('aria-pressed') === 'false')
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
// Translation works on them too. A script plays the translator: nothing is sent anywhere.
await openChapter('10')
await waitRendered().catch(() => {})
await page.click('#translate')
const lettered = await page.waitForFunction(() => { const layers = [...document.querySelectorAll('#spread .page-translate')]; return layers.length > 0 && layers.every((layer) => layer.dataset.state === 'ready' && layer.querySelector('canvas')) }, null, { timeout: 20000 }).then(() => true, () => false)
await page.waitForTimeout(400)
await shot(page, 'more-files-translated')
ok(lettered, 'the pages of a packed CBR can be translated')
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
// A whole chapter enlarged: every page of the CB7 arrives.
await page.evaluate(() => window.mangaShelf.pickUpscaleOutputFolder())
await page.evaluate(([id, key]) => window.mangaShelf.startChapterUpscale(id, key), [seriesNamed(lib, 'Silver Road').id, '3'])
lib = await waitLibrary((l) => seriesNamed(l, 'Silver Road').chapters[2].variants.length === 1, 'the enlarged edition', 60000)
const larger = seriesNamed(lib, 'Silver Road').chapters[2].variants[0]
ok(larger?.absolutePath?.startsWith(LARGE) && readdirSync(larger.absolutePath).filter((name) => /\.(?:png|jpe?g|webp)$/i.test(name)).length === 3, `a CB7 can be enlarged as a whole chapter (${larger?.name}: ${larger?.absolutePath && readdirSync(larger.absolutePath).join(', ')})`)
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
// Home may have moved under the mouse meanwhile. Windows tells of a mouse that rests, too, so a real drop always follows a last look.
await drag('dragOver', [join(BOOKS, 'طريق الفضة.txt')])
await drag('drop', [join(BOOKS, 'طريق الفضة.txt')])
await page.waitForSelector('[data-testid=scan-summary]', { timeout: 10000 }).catch(() => {})
ok(await page.inputValue('input[name=title]') === 'طريق الفضة' && await summary() === '3 chapters found', `a dropped text file is a novel: ${await summary().catch(() => '')}`)
await page.click('#add-dialog button[type=submit]')
lib = await waitLibrary((l) => !!seriesNamed(l, 'طريق الفضة'), 'the text file')
const road = seriesNamed(lib, 'طريق الفضة')
const arabic = await readChapter(road.chapters[1].absolutePath, road.chapters[1].file.split('#').pop())
ok(road.chapters.map((c) => c.label).join() === 'الفصل 1,الفصل 2,الفصل 3' && arabic.value?.dir === 'rtl' && /الفقرة 1 من الفصل 2/.test(arabic.value?.blocks[1]?.t), `old Arabic letters are read right: ${JSON.stringify(arabic.value?.blocks.slice(0, 2))}`)
ok(snapshot(BOOKS) === booksBefore, 'no book was written to')

// ---- look again: these files and no others, also when one of them grew
const rescan = async (title) => {
  await goHome(page)
  await page.locator('.series-card', { hasText: title }).first().click()
  await openSeriesSettings(page)
  await page.click('[data-testid=rescan-series]')
  await page.waitForFunction(() => /found|new|removed|can.t/i.test(document.querySelector('#settings-dialog [aria-live=polite]')?.textContent ?? '') || document.querySelector('#settings-dialog .dialog-error'), null, { timeout: 15000 }).catch(() => {})
  const said = await page.textContent('#settings-dialog [aria-live=polite]').catch(() => '')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(700)
  return said
}
const chaptersOf = (title) => seriesNamed(library(), title).chapters
let said = await rescan('Overlord')
ok(said === 'No changes found.' && chaptersOf('Overlord').length === 9, `chosen books looked at again: "${said}", ${chaptersOf('Overlord').length} chapters, and not the other book in their folder`)
const keysBefore = chaptersOf('Overlord').map((c) => c.key)
const longer = makeZip(epubFiles({
  title: 'Overlord, Vol. 2', version: 2, cover: 'images/cover.png', pictures: [{ file: 'images/cover.png', data: makePng(300, 450, GOLD) }],
  pages: [{ file: 'cover.xhtml', html: '<img src="images/cover.png"/>' }, ...[1, 2, 3, 4].map((n) => ({ file: `c ${n}.xhtml`, html: `<h1>Chapter ${n}</h1>${story(n)}` }))],
  contents: [['Cover', 'cover.xhtml'], ...[1, 2, 3, 4].map((n) => [`Chapter ${n}: Night ${n}`, `c%20${n}.xhtml`])]
}))
put(join(BOOKS, 'Overlord v02.epub'), longer)
said = await rescan('Overlord')
overlord = seriesNamed(library(), 'Overlord')
ok(overlord.chapters.length === 10 && overlord.volumeMap.join() === '3,4,3' && overlord.chapters.map((c) => c.number).join() === '1,2,3,4,5,6,7,8,9,10', `a longer second book: its new chapter stands in its place (${said}; ${overlord.volumeMap}; ${overlord.chapters.map((c) => c.number).join()})`)
ok(keysBefore.every((key) => overlord.chapters.some((c) => c.key === key)), 'and every chapter is known by the key it had')
// The folder they lie in holds two novels, and the library has both already.
await setEnv('MANGA_SHELF_PICK', BOOKS)
await openAdd()
await page.click('[data-testid=choose-folder]')
await page.waitForSelector('#add-dialog .dialog-error')
ok(/already in your library/.test(await page.textContent('#add-dialog .dialog-error')), `a folder with books of two novels is no novel of its own: ${await page.textContent('#add-dialog .dialog-error')}`)
await page.keyboard.press('Escape')

// ---- a novel in a folder of its own: when something changes in it, a book chosen from it alone stays as it is
const HARBOUR = join(BASE, 'The Harbour')
for (const volume of [1, 2]) put(join(HARBOUR, `The Harbour v0${volume}.epub`), novel(volume))
put(join(HARBOUR, 'scrap.txt'), 'A few words that belong to nothing.')
await setEnv('MANGA_SHELF_PICK_FILES', join(HARBOUR, 'The Harbour v01.epub'))
await openAdd()
await page.click('[data-testid=choose-files]')
await page.waitForSelector('[data-testid=scan-summary]')
await page.fill('input[name=title]', 'Only the first')
await page.click('#add-dialog button[type=submit]')
await waitLibrary((l) => !!seriesNamed(l, 'Only the first'), 'the single book')
await setEnv('MANGA_SHELF_PICK', HARBOUR)
await openAdd()
await page.click('[data-testid=choose-folder]')
await page.waitForSelector('[data-testid=scan-summary]')
// A short text without a number is taken for a note beside the books, and named.
ok(await page.textContent('[data-testid=scan-skipped]') === '1 file left out: scrap.txt.', `what is left out is named: "${await page.textContent('[data-testid=scan-skipped]').catch(() => '')}"`)
await page.fill('input[name=title]', 'The whole folder')
await page.click('#add-dialog button[type=submit]')
lib = await waitLibrary((l) => !!seriesNamed(l, 'The whole folder'), 'the folder of books')
const inFolder = seriesNamed(lib, 'The whole folder').chapters.length
put(join(HARBOUR, 'The Harbour v03.txt'), [1, 2].map((n) => `Chapter ${n}\n\n${'Some more words for this story. '.repeat(60)}\n\n`).join(''))
lib = await waitLibrary((l) => seriesNamed(l, 'The whole folder').chapters.length === inFolder + 2, 'the new book in the folder')
await page.waitForTimeout(700)
ok(inFolder === 6 && seriesNamed(library(), 'The whole folder').chapters.length === 8 && chaptersOf('Only the first').length === 3, `a new book in the folder reaches the work of the folder (${inFolder} then ${seriesNamed(library(), 'The whole folder').chapters.length}), not the book chosen from it (${chaptersOf('Only the first').length})`)

// ---- a novel with a text file for each chapter
const TALE = join(BASE, 'Night Tale')
for (const [name, times] of [['Chapter 1.txt', 10], ['Chapter 2.txt', 12], ['Chapter 10.txt', 90], ['Prologue.txt', 5]]) put(join(TALE, name), 'A few words of this short chapter. '.repeat(times))
await setEnv('MANGA_SHELF_PICK', TALE)
await openAdd()
await page.click('[data-testid=choose-folder]')
await page.waitForSelector('[data-testid=scan-summary]')
await page.click('#add-dialog button[type=submit]')
lib = await waitLibrary((l) => !!seriesNamed(l, 'Night Tale'), 'the novel in single files')
ok(seriesNamed(lib, 'Night Tale').chapters.map((c) => c.label).join() === 'Prologue,Chapter 1,Chapter 2,Chapter 10' && !seriesNamed(lib, 'Night Tale').volumeMap, `a text file for each chapter is one novel in order: ${seriesNamed(lib, 'Night Tale').chapters.map((c) => c.label).join()}`)

// ---- a folder with many series, and other things beside them: a bill, a one-shot, a second season, a series in the folder of a site
const MANY = join(BASE, 'many')
for (const name of ['Alpha', 'Beta', 'Gamma', 'One Punch S2', 'Inkwell (EN)/Delta', 'قاتل الشياطين']) for (const n of [1, 2]) put(join(MANY, name, `Chapter ${n}.cbz`), makeZip(pages(['1.png'], [BLUE])))
put(join(MANY, 'invoice.pdf'), '%PDF-1.4 not a manga')
put(join(MANY, 'notes.mobi'), 'x')
put(join(MANY, 'Look Back', '1.png'), makePng(400, 600, GOLD))
await page.evaluate(() => window.mangaShelf.setAutoLookupOnline(false))
await setEnv('MANGA_SHELF_PICK', MANY)
await openAdd()
await page.click('[data-testid=choose-folder]')
await page.waitForSelector('[data-testid=works-found]')
const offered = (await page.locator('.add-works bdi').allTextContents()).sort().join(', ')
ok(await page.textContent('[data-testid=works-found]') === '8 series found' && offered === 'Alpha, Beta, Delta, Gamma, Look Back, One Punch S2, invoice, قاتل الشياطين', `a folder of series offers each of them, whatever lies beside them: ${offered}`)
for (const name of ['Beta', 'invoice', 'قاتل الشياطين', 'One Punch S2']) await page.locator('.add-works .check', { hasText: name }).locator('input').uncheck()
await shot(page, 'more-files-add-several')
/** From the check mark to the first letter of the name. */
const gap = (name) => page.locator('.add-works .check', { hasText: name }).evaluate((label) => {
  const range = document.createRange()
  range.selectNodeContents(label.querySelector('bdi'))
  return Math.round(range.getBoundingClientRect().left - label.querySelector('input').getBoundingClientRect().right)
})
ok(Math.abs(await gap('قاتل الشياطين') - await gap('Alpha')) <= 2, `an Arabic name stands beside its check mark like the others (${await gap('قاتل الشياطين')} and ${await gap('Alpha')} px)`)
await size(1100, 700)
await page.waitForTimeout(300)
await shot(page, 'more-files-add-several-small')
ok((await page.textContent('#add-dialog button[type=submit]')).trim() === 'Add 4 series', 'the button says how many')
await size(1093, 535)
await page.waitForTimeout(300)
const cut = await page.evaluate(() => document.querySelector('#add-dialog').getBoundingClientRect().bottom - document.querySelector('#add-dialog button[type=submit]').getBoundingClientRect().bottom)
ok(cut >= 0, `and is whole in the window of a small laptop (${Math.round(cut)} px above its edge)`)
await size(1100, 700)
await page.click('#add-dialog button[type=submit]')
lib = await waitLibrary((l) => ['Alpha', 'Gamma', 'Delta', 'Look Back'].every((name) => seriesNamed(l, name)), 'four of the eight')
ok(['Alpha', 'Gamma', 'Delta', 'Look Back'].every((name) => seriesNamed(lib, name)) && !['Beta', 'invoice', 'One Punch S2', 'many'].some((name) => seriesNamed(lib, name)), 'the chosen ones are added, the others are not')
ok(seriesNamed(lib, 'Alpha').chapters.every((c) => !c.variants.length) && seriesNamed(lib, 'Delta').rootPath === join(MANY, 'Inkwell (EN)', 'Delta'), 'each has only its own chapters')
// Covers are made for cards that are in sight.
await page.locator('.series-card', { hasText: 'Look Back' }).first().scrollIntoViewIfNeeded()
await page.waitForSelector('.series-card-wrap:has-text("Look Back") .cover-art', { timeout: 10000 }).catch(() => {})
ok(await page.locator('.series-card-wrap', { hasText: 'Look Back' }).locator('.cover-art').count() === 1, 'a one-shot whose folder is the work itself has its cover at once')
await size(1600, 1000)

// ---- the same series from another folder: known chapters get another version, new ones join, and it can be undone
const OTHER = join(BASE, 'old pc', 'Alpha')
for (const n of [1, 2, 3]) put(join(OTHER, `Alpha - 00${n}.cbz`), makeZip(pages(['1.png'], [RED])))
await setEnv('MANGA_SHELF_PICK', OTHER)
await openAdd()
await page.click('[data-testid=choose-folder]')
await page.waitForSelector('[data-testid=add-twin]')
await page.click('#add-dialog button[type=submit]')
lib = await waitLibrary((l) => seriesNamed(l, 'Alpha').chapters.length === 3, 'the third chapter')
ok(seriesNamed(lib, 'Alpha').chapters.map((c) => `${c.label} +${c.variants.length}`).join() === 'Chapter 1 +1,Chapter 2 +1,Chapter 3 +0', `no chapter stands in the list twice: ${seriesNamed(lib, 'Alpha').chapters.map((c) => `${c.label} +${c.variants.length}`).join()}`)
// By its words: what is said about the four works before comes a moment after the last of them, and can stand under it.
const told = page.locator('[data-testid=notice]', { hasText: 'added to Alpha' })
await told.waitFor({ timeout: 5000 }).catch(() => {})
const joined = await told.count() ? await told.textContent() : 'nothing'
ok(/1 chapter and 2 extra versions added to Alpha/.test(joined), `the notice says what came in: ${joined}`)
await shot(page, 'more-files-joined')
await told.getByRole('button', { name: 'Undo' }).click()
lib = await waitLibrary((l) => seriesNamed(l, 'Alpha').chapters.length === 2, 'Undo')
ok(seriesNamed(lib, 'Alpha').chapters.map((c) => `${c.file} +${c.variants.length}`).join() === 'Chapter 1.cbz +0,Chapter 2.cbz +0', `Undo takes them out again: ${seriesNamed(lib, 'Alpha').chapters.map((c) => `${c.file} +${c.variants.length}`).join()}`)

// ---- a folder in which the chapters of two works lie, chosen again once more of both came
const LOOSE = join(BASE, 'مجلد جديد')
const lay = (...names) => { for (const name of names) put(join(LOOSE, name), makeZip(pages(['1.png'], [RED]))) }
const lookAgain = async () => {
  await setEnv('MANGA_SHELF_PICK', LOOSE)
  await openAdd()
  await page.click('[data-testid=choose-folder]')
  await page.waitForSelector('[data-testid=works-found]')
}
lay('Rain Harbor - Chapter 1.cbz', 'Rain Harbor - Chapter 2.cbz', 'بوابة النحاس الفصل 1.cbz', 'Tin Road 1.cbz')
await lookAgain()
await page.locator('.add-works .check', { hasText: 'Tin Road' }).locator('input').uncheck()
await page.click('#add-dialog button[type=submit]')
await waitLibrary((l) => seriesNamed(l, 'Rain Harbor') && seriesNamed(l, 'بوابة النحاس'), 'two works of one folder')
lay('Rain Harbor - Chapter 3.cbz', 'بوابة النحاس الفصل 2.cbz')
await lookAgain()
const withNew = (await page.textContent('#add-dialog button[type=submit]')).trim()
await page.click('#add-dialog button[type=submit]')
const numbers = (l) => ['Rain Harbor', 'بوابة النحاس'].map((name) => l.series.filter((series) => series.title === name).map((series) => series.chapters.map((chapter) => chapter.number).join('+')).join('/')).join(' ')
lib = await waitLibrary((l) => numbers(l) === '1+2+3 1+2' && seriesNamed(l, 'Tin Road'), 'the new chapters of both works').catch(() => library())
ok(numbers(lib) === '1+2+3 1+2' && withNew === 'Add 1 series and new chapters', `new chapters of works that are there join them ("${withNew}": ${numbers(lib)})`)
const both = page.locator('[data-testid=notice]', { hasText: 'added to 2 series' })
await both.waitFor({ timeout: 5000 }).catch(() => {})
ok(/^2 chapters added to 2 series/.test(await both.textContent().catch(() => '')), `and it is said: ${await both.textContent().catch(() => 'nothing')}`)
await both.getByRole('button', { name: 'Undo' }).click().catch(() => {})
lib = await waitLibrary((l) => numbers(l) === '1+2 1', 'Undo of both').catch(() => library())
ok(numbers(lib) === '1+2 1', `one Undo takes them out of both (${numbers(lib)})`)

// ---- files that are left out are named, also when another one is in the library already
put(join(OTHER, 'Alpha - 004.mobi'), 'x')
put(join(OTHER, 'Omega - 001.cbz'), makeZip(pages(['1.png'], [RED])))
await setEnv('MANGA_SHELF_PICK_FILES', [join(MANY, 'Alpha', 'Chapter 1.cbz'), join(OTHER, 'Omega - 001.cbz'), join(OTHER, 'Alpha - 004.mobi')].join('|'))
await openAdd()
await page.click('[data-testid=choose-files]')
await page.waitForSelector('[data-testid=scan-summary]')
ok(await page.textContent('[data-testid=scan-skipped]').catch(() => '') === '1 file left out: Alpha - 004.mobi.' && await page.inputValue('input[name=title]') === 'Omega', `of three files one is there, one is new and one is named: "${await page.textContent('[data-testid=scan-skipped]').catch(() => '')}"`)
await page.keyboard.press('Escape')

// ---- a comic dropped on the large cover of a series is added; a picture is still its cover
await goHome(page)
await page.locator('.series-card', { hasText: 'Alpha' }).first().click()
await page.waitForSelector('.book.is-chosen')
await page.waitForTimeout(900)
const dropOnCover = async (path) => {
  const box = await page.locator('.book.is-chosen').boundingBox()
  const at = (type) => cdp.send('Input.dispatchDragEvent', { type, x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2), data: { items: [], files: [path], dragOperationsMask: 1 } })
  await at('dragEnter'); await at('dragOver'); await page.waitForTimeout(200); await at('drop')
}
await dropOnCover(join(OTHER, 'Omega - 001.cbz'))
await page.waitForSelector('[data-testid=scan-summary]', { timeout: 8000 }).catch(() => {})
ok(await page.locator('#add-dialog[open]').count() === 1 && await page.inputValue('input[name=title]').catch(() => '') === 'Omega', 'a comic dropped on a cover opens the dialog that adds it')
await page.keyboard.press('Escape')
put(join(BASE, 'art.png'), makePng(300, 450, GREEN))
await page.waitForTimeout(300)
await dropOnCover(join(BASE, 'art.png'))
lib = await waitLibrary((l) => !!seriesNamed(l, 'Alpha').customCovers?.['1'], 'the dropped cover')
ok(!!seriesNamed(lib, 'Alpha').customCovers?.['1'] && await page.locator('#add-dialog[open]').count() === 0, 'a picture dropped there becomes the cover')

// ---- auto-import: folders of the new kinds come in by themselves, and one more book joins its novel
await openSettings(page, 'library')
await page.click('[data-testid=choose-auto-import]')
await page.waitForFunction((path) => document.querySelector('[data-testid=auto-import-path]')?.textContent?.includes(path), 'inbox', { timeout: 15000 }).catch(() => {})
const arrive = (name, files) => { for (const [file, bytes] of files) put(join(BASE, 'staging', name, file), bytes); renameSync(join(BASE, 'staging', name), join(INBOX, name)) }
arrive('Night Walk', [['Chapter 1.cbr', makeRar5(pages(['1.png', '2.png'], [RED, BLUE], { packed: true }))], ['Chapter 2.cb7', makePlain7z(pages(['1.png'], [GOLD]))]])
arrive('Moon Tales', [['Moon Tales v01.epub', novel(1)], ['Moon Tales v02.epub', novel(2)]])
lib = await waitLibrary((l) => seriesNamed(l, 'Night Walk') && seriesNamed(l, 'Moon Tales'), 'the auto-import', 30000)
ok(seriesNamed(lib, 'Night Walk')?.chapters.map((c) => c.file).join() === 'Chapter 1.cbr,Chapter 2.cb7', `CBR and CB7 come in by themselves: ${seriesNamed(lib, 'Night Walk')?.chapters.map((c) => c.file).join()}`)
let moon = seriesNamed(lib, 'Moon Tales')
ok(moon?.workKind?.kind === 'novel' && moon.chapters.length === 6 && moon.volumeMap?.join() === '3,3' && Object.keys(moon.customCovers ?? {}).join() === '1,2', `so do books, as a novel with covers (${JSON.stringify([moon?.workKind?.kind, moon?.chapters.length, moon?.volumeMap, Object.keys(moon?.customCovers ?? {})])})`)
put(join(INBOX, 'Moon Tales', 'Moon Tales v03.epub'), novel(3))
lib = await waitLibrary((l) => seriesNamed(l, 'Moon Tales')?.chapters.length === 9, 'the third book in the folder', 30000)
moon = seriesNamed(lib, 'Moon Tales')
ok(moon.volumeMap?.join() === '3,3,3' && Object.keys(moon.customCovers).join() === '1,2,3', `a third book laid into its folder is a third volume with its cover (${moon.volumeMap}, covers ${Object.keys(moon.customCovers)})`)

// ---- a download folder: Arabic names, two seasons, no number at all
const DOWNLOADS = join(BASE, 'downloads')
const one = (color) => makeZip(pages(['1.png', '2.png'], [color, GOLD]))
for (const n of [1, 2, 3]) put(join(DOWNLOADS, 'هجوم العمالقة', `الفصل ${n}`, '001.png'), makePng(300, 450, RED))
for (const season of [1, 2]) for (const n of [1, 2]) put(join(DOWNLOADS, 'Tower', `S${season} - Episode ${n}.cbz`), one(BLUE))
put(join(DOWNLOADS, 'Tower', 'Side Story.cbz'), one(GREEN))
for (const name of ['invoice #12.pdf', 'Homework 03.pdf', 'Homework 04.pdf', 'EE330 HW 01.pdf', 'EE330 Chapter 3.pdf', 'Lecture 05.pdf', 'scan_0001.pdf', 'Slides/Lecture 01.pdf', 'Slides/Signals - 03.pdf']) put(join(DOWNLOADS, name), '%PDF-1.4 not a manga')
put(join(DOWNLOADS, 'backup-001.zip'), makeZip(pages(['1.png'], [RED])))
// Gamma is in the library: then a title and a number are enough.
put(join(DOWNLOADS, 'Gamma - 3.zip'), makeZip(pages(['1.png'], [RED])))
await setEnv('MANGA_SHELF_PICK_DOWNLOAD', DOWNLOADS)
await openSettings(page, 'library')
await page.click('[data-testid=choose-download-folder]')
lib = await waitLibrary((l) => seriesNamed(l, 'هجوم العمالقة')?.chapters.length === 3 && seriesNamed(l, 'Tower')?.chapters.length === 5, 'the downloads', 30000)
ok(seriesNamed(lib, 'هجوم العمالقة')?.chapters.map((c) => c.label).join() === 'Chapter 1,Chapter 2,Chapter 3', 'chapters with Arabic names come in from a download folder')
ok(seriesNamed(lib, 'Tower')?.chapters.map((c) => c.label).join() === 'Season 1 Chapter 1,Season 1 Chapter 2,Season 2 Chapter 1,Season 2 Chapter 2,Side Story', `both seasons and the side story: ${seriesNamed(lib, 'Tower')?.chapters.map((c) => c.label).join()}`)
await page.waitForTimeout(2500)
const strange = library().series.filter((s) => s.rootPath.startsWith(DOWNLOADS) && !['هجوم العمالقة', 'Tower'].includes(s.title)).map((s) => s.title)
ok(!strange.length, `bills, homework, slides and a backup in the same folder are not taken for manga (${strange.join() || 'none'})`)
lib = await waitLibrary((l) => seriesNamed(l, 'Gamma')?.chapters.length === 3, 'the loose chapter of Gamma')
ok(seriesNamed(lib, 'Gamma').chapters.map((c) => c.label).join() === 'Chapter 1,Chapter 2,Chapter 3', `a loose file joins the series of its name: ${seriesNamed(lib, 'Gamma').chapters.map((c) => c.label).join()}`)
put(join(DOWNLOADS, 'Tower', 'S2 - Episode 3.cbr'), makeRar5(pages(['1.png'], [RED], { packed: true })))
lib = await waitLibrary((l) => seriesNamed(l, 'Tower')?.chapters.length === 6, 'the new chapter')
ok(seriesNamed(lib, 'Tower')?.chapters[4]?.number === 3 && seriesNamed(lib, 'Tower').chapters.length === 6, `a new CBR joins its season: ${seriesNamed(lib, 'Tower')?.chapters.map((c) => c.label).join()}`)

ok(errors.length === 0, `no page errors (${errors.join('; ')})`)
await app.close()

// ---- after a restart everything is there, and may still be read
const kept1 = library()
const again = await launchApp({ userData: USER, env })
await again.page.waitForSelector('.series-card')
await again.page.waitForTimeout(1200)
const kept2 = library()
ok(kept1.series.every((series) => { const now = kept2.series.find((s) => s.id === series.id); return now && now.chapters.map((c) => `${c.key}|${c.file}|${c.kind}`).join() === series.chapters.map((c) => `${c.key}|${c.file}|${c.kind}`).join() }), `all ${kept1.series.length} works and their chapters are the same after a restart`)
const reread = await again.page.evaluate(([path, id]) => window.mangaShelf.readNovelChapter({ from: 'file', path, id }), [overlord.chapters[8].absolutePath, overlord.chapters[8].file.split('#').pop()])
ok(reread.ok && reread.value.blocks.length > 5, 'a chosen book is still open to the app after a restart')
const spread = await again.page.evaluate(async (url) => { const reply = await fetch(url); return { status: reply.status, bytes: (await reply.arrayBuffer()).byteLength } }, `manga://zip/${encodeURIComponent(join(ROAD, 'Chapter 1.cbr'))}/0`)
ok(spread.status === 200 && spread.bytes === makePng(400, 600, GREEN).length, `and so is a page of the CBR (${JSON.stringify(spread)})`)
await again.app.close()

// ---- an old library: the keys stay, the numbers become right
const OLD = join(BASE, 'old', 'Mob Psycho 100')
for (const n of [1, 2, 3]) put(join(OLD, `Mob Psycho 100 - 00${n}.cbz`), one(RED))
// "2 Agent 47" is chapter 2, as 1.9.3 read it, also after a new chapter came in.
const TRAIN = join(BASE, 'old', 'Night Train')
const stops = ['1 Departure.cbz', '2 Agent 47.cbz', '3 Room 101.cbz', '4 The End of the Line - Incomplete.cbz']
for (const name of stops) put(join(TRAIN, name), one(GOLD))
const OLD_USER = join(BASE, 'old-userdata')
mkdirSync(OLD_USER, { recursive: true })
const chapter = (key, n, label) => ({ key, number: 100, label, file: `Mob Psycho 100 - 00${n}.cbz`, kind: 'zip', variants: [], pageCount: 2, widePages: [] })
writeFileSync(join(OLD_USER, 'library.json'), JSON.stringify({
  version: 1,
  series: [{ id: 'mob-1', title: 'Mob Psycho 100', rootPath: OLD, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, chapters: [chapter('100', 1, 'Chapter 100'), chapter('Mob Psycho 100 - 002', 2, 'Mob Psycho 100 - 002')] },
    { id: 'train-1', title: 'Night Train', rootPath: TRAIN, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 2, chapters: stops.map((file, index) => ({ key: String(index + 1), number: index + 1, label: `Chapter ${index + 1}`, file, kind: 'zip', variants: [], pageCount: 2, widePages: [] })) }],
  progress: { 'mob-1': { chapterKey: 'Mob Psycho 100 - 002', page: 2, variant: null, updatedAt: 5 } }, read: { 'mob-1': ['100'] }, bookmarks: {}, readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 }, followed: []
}))
const old = await launchApp({ userData: OLD_USER })
await old.page.waitForSelector('.series-card')
put(join(TRAIN, '5 Home.cbz'), one(GOLD))
await old.page.locator('.series-card', { hasText: 'Mob Psycho 100' }).first().click()
await openSeriesSettings(old.page)
await old.page.click('[data-testid=rescan-series]')
const end = Date.now() + 15000
let kept = null
while (Date.now() < end) { kept = JSON.parse(readFileSync(join(OLD_USER, 'library.json'), 'utf8')); if (kept.series[0].chapters.length === 3) break; await sleep(200) }
ok(kept.series[0].chapters.map((c) => `${c.key}=${c.number}`).join() === '100=1,Mob Psycho 100 - 002=2,3=3', `keys of an old library stay, their numbers are read right: ${kept.series[0].chapters.map((c) => `${c.key}=${c.number}`).join()}`)
ok(kept.progress['mob-1']?.chapterKey === 'Mob Psycho 100 - 002' && kept.progress['mob-1'].page === 2 && kept.read['mob-1']?.join() === '100', 'the reading place and the read mark are where they were')
const trainEnd = Date.now() + 15000
let train = null
while (Date.now() < trainEnd) { train = JSON.parse(readFileSync(join(OLD_USER, 'library.json'), 'utf8')).series.find((item) => item.id === 'train-1'); if (train.chapters.length === 5) break; await sleep(200) }
ok(train.chapters.map((c) => `${c.key}=${c.number} ${c.file}`).join(' | ') === [...stops, '5 Home.cbz'].map((file, index) => `${index + 1}=${index + 1} ${file}`).join(' | '), `titles with numbers in them keep their order when a chapter comes in: ${train.chapters.map((c) => `${c.key}=${c.number}`).join()}`)
await old.app.close()
