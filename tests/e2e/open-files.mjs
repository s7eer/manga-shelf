// Files and folders given to the program, as the Explorer does it: at the start, and by a second start while it runs. They
// open in the reader at the page they were left at, nothing joins the library before "Keep on the shelf", and what cannot be
// opened is said plainly. Every file is made here, under .tmp/open-files. `node tests/e2e/open-files.mjs keep errors` runs only these parts.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import electronPath from 'electron'
import { cleanEnv, launchApp, QUIET, ROOT, shot } from './harness.mjs'
import { HAZELWOOD } from './made-up-sites.mjs'
import { drawPng, makePng, makeZip } from './fixtures.mjs'
import { makePlain7z, makeRar5 } from '../fixtures/archives.ts'
import { epubFiles, story, storyArabic } from '../fixtures/books.ts'

const ok = (cond, label) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); if (!cond) process.exitCode = 1 }
const nap = (ms) => new Promise((done) => setTimeout(done, ms))
const BASE = resolve(ROOT, '.tmp/open-files')
rmSync(BASE, { recursive: true, force: true })
const at = (...parts) => join(BASE, ...parts)
const put = (path, bytes) => { mkdirSync(join(path, '..'), { recursive: true }); writeFileSync(path, bytes); return path }
const snapshot = (dir) => {
  const out = []
  const walk = (folder) => { for (const name of readdirSync(folder).sort()) { const full = join(folder, name); const stat = statSync(full); out.push(`${full}|${stat.size}|${stat.mtimeMs}`); if (stat.isDirectory()) walk(full) } }
  walk(dir)
  return out.join('\n')
}

/* ---------- files ---------- */
/** Each chapter has a colour of its own, so that the page on the screen says which one is open. */
const RED = [200, 40, 40], GREEN = [40, 160, 60], BLUE = [40, 70, 200], GOLD = [210, 160, 40], PINK = [220, 90, 160]
const pages = (color, count = 8) => Array.from({ length: count }, (_, index) => ({ name: `${index + 1}.png`, data: makePng(400, 600, color) }))
const novel = (title, count = 3) => makeZip(epubFiles({
  title, pages: Array.from({ length: count }, (_, i) => ({ file: `${i + 1}.xhtml`, html: `<h1>Chapter ${i + 1}</h1>${story(i + 1, 40)}` })),
  contents: Array.from({ length: count }, (_, i) => [`Chapter ${i + 1}: Night ${i + 1}`, `${i + 1}.xhtml`]), cover: 'c.png', pictures: [{ file: 'c.png', data: makePng(300, 450) }]
}))
const pdf = () => {
  const draw = '0.8 0.2 0.2 rg 60 60 180 280 re f'
  const parts = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R 5 0 R 6 0 R] /Count 3 >>', ...[4].flatMap(() => ['<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Contents 4 0 R /Resources << >> >>', `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`]), ...[5, 6].map(() => '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Contents 4 0 R /Resources << >> >>')]
  let text = '%PDF-1.4\n'
  const from = parts.map((part, index) => { const start = text.length; text += `${index + 1} 0 obj\n${part}\nendobj\n`; return start })
  const table = text.length
  return Buffer.from(`${text}xref\n0 ${parts.length + 1}\n0000000000 65535 f \n${from.map((start) => `${String(start).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${parts.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF`, 'latin1')
}

/* ---------- the app ---------- */
const errors = []
let count = 0
/** A folder for the app's own data, with these works in its library. */
function data(series = [], more = {}) {
  const user = at(`user-${++count}`)
  mkdirSync(user, { recursive: true })
  if (series.length) writeFileSync(join(user, 'library.json'), JSON.stringify({ version: 1, series, progress: {}, read: {}, bookmarks: {}, readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 }, followed: [], news: [], ...more }))
  return user
}
/** What a part of this suite wants besides. */
let besides = {}
const OWN = {
  MANGA_SHELF_ANILIST_OFF: '1', MANGA_SHELF_INKWELL_OFF: '1', MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_CALENDAR_OFF: '1', MANGA_SHELF_LOOKUP_FAIL: '1',
  MANGA_SHELF_WATCH: 'off', MANGA_SHELF_FIRST_ROUND_MS: '600000'
}
const env = (user) => cleanEnv({ MANGA_SHELF_USER_DATA: user, ...OWN, ...besides, ELECTRON_RENDERER_URL: '' })
const running = new Set()
/** Starts the app with these files on its command line. */
async function open(user, ...files) {
  const { app, page } = await launchApp({ userData: user, sites: [HAZELWOOD], env: { ...OWN, ...besides }, files })
  running.add(app)
  app.once('close', () => running.delete(app))
  page.on('pageerror', (error) => errors.push(error.message))
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1300, 860))
  const library = () => { try { return JSON.parse(readFileSync(join(user, 'library.json'), 'utf8')) } catch { return { series: [], progress: {}, read: {}, bookmarks: {} } } }
  // What is started within a moment is one opening, and a script is faster than a hand.
  return { app, page, user, library, more: async (...others) => { await nap(700); return again(user, others) }, ...looks(page) }
}
/** A second start: it hands its files to the app that runs, and ends. */
const again = (user, files) => new Promise((done) => spawn(electronPath, [...QUIET, ROOT, ...files], { env: env(user), stdio: 'ignore', windowsHide: true }).once('exit', done))

const near = (a, b) => !!a && b.every((value, index) => Math.abs(a[index] - value) < 24)
const looks = (page) => ({
  /** The colour of the first page on the screen; of two that lie open that is the right one. */
  color: () => page.evaluate(() => { const canvas = [...document.querySelectorAll('#spread .page-button[data-page]')].sort((a, b) => a.dataset.page - b.dataset.page)[0]?.querySelector('.page-host canvas'); return canvas ? [...canvas.getContext('2d').getImageData(Math.floor(canvas.width / 2), 1, 1, 1).data].slice(0, 3) : null }),
  name: () => page.evaluate(() => [document.querySelector('.reader-heading h1')?.textContent, document.querySelector('.reader-heading p')?.textContent].filter(Boolean).join(' | ')),
  /** Which pages are open, once they were counted. */
  counter: async () => { await page.waitForFunction(() => !/^Loading/.test(document.querySelector('#counter')?.textContent ?? 'Loading'), null, { timeout: 10000 }).catch(() => {}); return page.textContent('#counter') },
  keep: page.locator('#keep-on-shelf'),
  problem: async () => { await page.waitForSelector('#open-problem[open]', { timeout: 15000 }).catch(() => {}); return (await page.locator('.open-problem, .open-problems li').allInnerTexts()).map((words) => words.replace(/\s*\n\s*/g, ' | ')) },
  /** Waits until this is the page that is open. */
  async shows(name, color) {
    const end = Date.now() + 15000
    let now = ''
    while (Date.now() < end) {
      now = await this.name()
      if (now === name && (!color || near(await this.color(), color))) return true
      await nap(100)
    }
    console.log(`      it shows: ${now} (${await this.color()})`)
    return false
  },
  async turn(times = 1) { for (let i = 0; i < times; i++) { await page.keyboard.press('ArrowLeft'); await nap(850) } }
})

const parts = {
  async start() {
    const road = put(at('Downloads', 'Silver Road 12.cbz'), makeZip(pages(RED)))
    put(at('Downloads', 'Silver Road 13.cbz'), makeZip(pages(BLUE)))
    put(at('Downloads', 'Paper Moon 3.cbz'), makeZip(pages(GREEN)))
    const before = snapshot(at('Downloads'))
    const user = data()
    let run = await open(user, road)
    ok(await run.shows('Chapter 12 | Silver Road', RED) && (await run.counter()) === 'Pages 1–2 of 8', `a file given at the start opens in the reader: ${await run.name()}, ${await run.counter()}`)
    ok(await run.page.locator('#library').count() === 0 && await run.keep.isVisible(), '"Keep on the shelf" stands in the bar')
    await shot(run.page, 'open-files-reader')
    await run.turn()
    // Closed at once after a turn: nothing of the place is lost.
    await run.page.keyboard.press('ArrowLeft')
    await run.page.waitForFunction(() => document.querySelector('#counter')?.textContent === 'Pages 5–6 of 8')
    await run.app.close()
    ok(!existsSync(join(user, 'library.json')), 'nothing joins the library')
    ok(snapshot(at('Downloads')) === before, 'and nothing in its folder is changed')

    run = await open(user, road)
    ok(await run.shows('Chapter 12 | Silver Road', RED) && (await run.counter()) === 'Pages 5–6 of 8', `opened again it is where it was left: ${await run.counter()}`)
    await run.turn(3)
    ok(await run.shows('Chapter 13 | Silver Road', BLUE), 'the next file of the same work in the folder follows')
    await run.page.keyboard.press('Escape')
    await run.page.waitForSelector('#library', { timeout: 10000 })
    ok(await run.page.locator('.series-card').count() === 0, 'Escape leads to an empty library')
    await run.more(road)
    ok(await run.shows('Chapter 12 | Silver Road', RED) && (await run.counter()) === 'Pages 1–2 of 8', `what was read to its end begins anew: ${await run.counter()}`)
    await run.app.close()

    // Moved to another folder, it is known by its name and size. Another file of its name is not.
    const moved = at('Manga', 'Silver Road 13.cbz')
    mkdirSync(at('Manga'), { recursive: true })
    run = await open(user, at('Downloads', 'Silver Road 13.cbz'))
    await run.shows('Chapter 13 | Silver Road', BLUE)
    await run.turn()
    await nap(1800)
    renameSync(at('Downloads', 'Silver Road 13.cbz'), moved)
    await run.more(moved)
    await nap(500)
    ok(await run.shows('Chapter 13 | Silver Road', BLUE) && await run.page.waitForFunction(() => document.querySelector('#counter')?.textContent === 'Pages 3–4 of 8', null, { timeout: 10000 }).then(() => true, () => false), `a file that was moved keeps its place: ${await run.counter()}`)
    await run.app.close()
    put(moved, makeZip(pages(PINK, 6)))
    run = await open(user, moved)
    ok(await run.shows('Chapter 13 | Silver Road', PINK) && (await run.counter()) === 'Pages 1–2 of 6', `another file of the same name begins at its beginning: ${await run.counter()}`)
    await run.turn()
    await run.page.keyboard.press('Escape')
    await run.page.waitForSelector('#library')
    put(moved, makeZip(pages(GREEN, 7)))
    await run.more(moved)
    ok(await run.shows('Chapter 13 | Silver Road', GREEN) && (await run.counter()) === 'Pages 1–2 of 7', `also while the app runs: ${await run.counter()}`)
    await run.app.close()
  },

  async second() {
    const road = put(at('Second', 'Silver Road 12.cbz'), makeZip(pages(RED)))
    const moon = put(at('Second', 'Paper Moon 3.cbz'), makeZip(pages(GREEN)))
    const run = await open(data(), road)
    await run.shows('Chapter 12 | Silver Road', RED)
    await run.page.keyboard.press('Escape')
    await run.page.waitForSelector('#library')
    await run.more(road)
    ok(await run.shows('Chapter 12 | Silver Road', RED), 'a second start opens its file in the window that is there')
    await run.turn()
    await run.page.evaluate(() => { document.querySelector('#spread canvas').dataset.same = 'yes' })
    await run.more(road)
    await nap(700)
    ok(await run.page.evaluate(() => document.querySelector('#spread canvas')?.dataset.same === 'yes') && (await run.counter()) === 'Pages 3–4 of 8', 'the file that is being read stays as it is when it is opened again')
    await run.more(moon)
    ok(await run.shows('Chapter 3 | Paper Moon', GREEN), 'another one takes its place')
    ok(!(await run.page.isVisible('#opened-more')), 'two files that were opened one after the other are not one opening')
    await run.page.keyboard.press('Escape')
    await run.page.waitForSelector('#library')
    ok(true, 'and one press leads back to the library')
    await run.more()
    await nap(400)
    ok(await run.page.locator('#library').count() === 1 && await run.page.locator('dialog[open]').count() === 0, 'a second start without a file only shows the window')
    // A question that stands open gives way to what was opened.
    await run.page.click('#add')
    await run.page.waitForSelector('#add-dialog[open]')
    await run.more(road)
    ok(await run.shows('Chapter 12 | Silver Road', RED) && await run.page.locator('dialog[open]').count() === 0, 'an open dialog gives way')
    // A restart, which Settings offers, does not open once more what the first start was given.
    const words = at('restart.json')
    await run.app.evaluate(({ app }, path) => { app.relaunch = (options) => process.getBuiltinModule('node:fs').writeFileSync(path, JSON.stringify(options?.args ?? process.argv)) }, words)
    await Promise.all([new Promise((done) => run.app.once('close', done)), run.page.evaluate(() => window.mangaShelf.relaunch())])
    ok(JSON.parse(readFileSync(words, 'utf8')).includes(ROOT) && !/\.cbz/.test(readFileSync(words, 'utf8')), 'a restart begins without a file')

    // Over the page of another work: Back says where it leads.
    const lantern = { id: 'lantern', title: 'Lantern', rootPath: at('Second', 'Lantern'), volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, chapters: [{ key: '1', number: 1, label: 'Chapter 1', file: 'Chapter 1.cbz', kind: 'zip', variants: [] }] }
    put(join(lantern.rootPath, 'Chapter 1.cbz'), makeZip(pages(BLUE)))
    const over = await open(data([lantern]))
    await over.page.click('.series-card')
    await over.page.waitForSelector('#shelf')
    await over.more(road)
    await over.shows('Chapter 12 | Silver Road', RED)
    const said = await over.page.getAttribute('#reader-back', 'title')
    await over.page.click('#reader-back')
    await over.page.waitForSelector('#shelf')
    ok(said === 'Back to Lantern' && /Lantern/.test(await over.page.textContent('#shelf h1')), `Back names the page it leads to: ${said}`)
    // While a backup is restored its dialog stays, and the window begins anew after it: what was opened waits.
    await over.page.evaluate(() => { const busy = document.createElement('dialog'); busy.id = 'busy'; busy.setAttribute('closedby', 'none'); document.body.append(busy); busy.showModal() })
    await over.more(moon)
    await nap(1500)
    const waits = await over.page.evaluate(() => document.querySelector('#busy').open && !document.querySelector('#reader') && window.mangaShelf.givenName() === 'Paper Moon 3.cbz')
    await over.page.evaluate(() => document.querySelector('#busy').remove())
    ok(waits && await over.shows('Chapter 3 | Paper Moon', GREEN), 'a dialog that nobody may close now is left alone, and the file opens after it')
    await over.app.close()
  },

  /** Somebody looks into another chapter of a work, whose place stays where it is, and opens a file meanwhile. */
  async look() {
    const files = [12, 13, 14].map((n) => put(at('Look', `Silver Road ${n}.cbz`), makeZip(pages(n === 12 ? RED : BLUE))))
    const user = data()
    let run = await open(user, files[0])
    await run.shows('Chapter 12 | Silver Road', RED)
    await run.turn()
    await run.app.close()
    run = await open(user, files[0])
    await run.shows('Chapter 12 | Silver Road', RED)
    const lookInto = async () => {
      await run.page.click('#reader-chapters')
      await run.page.locator('#reader-chapter-list button', { hasText: 'Chapter 14' }).first().click()
      await run.shows('Chapter 14 | Silver Road', BLUE)
      await run.turn()
    }
    await lookInto()
    await run.more(files[0])
    ok(await run.shows('Chapter 12 | Silver Road', RED) && (await run.counter()) === 'Pages 3–4 of 8', `the file of the place opens there, though another chapter is looked into: ${await run.name()}, ${await run.counter()}`)
    await lookInto()
    await run.more(files[2])
    await nap(700)
    ok((await run.name()) === 'Chapter 14 | Silver Road' && (await run.counter()) === 'Pages 3–4 of 8', `and the chapter that is looked into stays as it is when its own is opened: ${await run.name()}, ${await run.counter()}`)
    await run.app.close()
  },

  async several() {
    const folder = (name) => at('Several', name)
    for (const [name, color] of [['Silver Road 11.cbz', PINK], ['Silver Road 12.cbz', RED], ['Paper Moon 3.cbz', GREEN], ['Paper Moon 4.cbz', GOLD]]) put(folder(name), makeZip(pages(color)))
    put(folder('The Quiet Sea.epub'), novel('The Quiet Sea'))
    const names = ['Paper Moon 3.cbz', 'Silver Road 12.cbz', 'Silver Road 11.cbz', 'The Quiet Sea.epub', 'notes.docx']
    put(folder('notes.docx'), 'x')
    let run = await open(data(), ...names.map(folder))
    ok(await run.shows('Chapter 3 | Paper Moon', GREEN), 'of several files the first opens')
    ok(await run.page.textContent('#opened-more') === '2 more', `the others are offered together: ${await run.page.textContent('#opened-more')}`)
    ok((await run.page.locator('[data-testid=notice]').allInnerTexts()).some((words) => /notes\.docx.+could not be opened/.test(words)), 'what cannot be opened is named')
    await run.page.click('#opened-more')
    ok((await run.page.locator('[data-testid=pop-menu] button').allTextContents()).join(', ') === 'Paper Moon · Chapter 3, Silver Road · Chapter 11, The Quiet Sea', `by their names: ${(await run.page.locator('[data-testid=pop-menu] button').allTextContents()).join(', ')}`)
    await shot(run.page, 'open-files-more')
    await run.page.locator('[data-testid=pop-menu] button', { hasText: 'Quiet Sea' }).click()
    await run.page.waitForSelector('.novel-flow [data-n]', { timeout: 15000 })
    await run.page.click('#opened-more')
    await run.page.locator('[data-testid=pop-menu] button', { hasText: 'Silver Road' }).click()
    ok(await run.shows('Chapter 11 | Silver Road', PINK), 'one press leads from one to the other, and each begins with the first file that was given')
    ok(run.library().series.length === 0, 'none of them joins the library')
    await run.app.close()

    // Windows starts the program once for each file. They reach the app one after the other, in any order.
    run = await open(data())
    await run.page.waitForSelector('#library')
    await Promise.all(['Silver Road 12.cbz', 'Paper Moon 4.cbz', 'Silver Road 11.cbz'].map((name) => run.more(folder(name))))
    await nap(1500)
    const menu = async () => { await run.page.click('#opened-more'); const all = await run.page.locator('[data-testid=pop-menu] button').allTextContents(); await run.page.keyboard.press('Escape'); return all.sort().join(', ') }
    ok(await run.page.textContent('#opened-more') === '1 more' && await menu() === 'Paper Moon · Chapter 4, Silver Road · Chapter 11', `a start for each file is one opening all the same: ${await menu()}`)
    // All chapters of a work are given: it begins with the first, whichever came through first.
    ok(['Chapter 11 | Silver Road', 'Chapter 4 | Paper Moon'].includes(await run.name()), `it begins with the first chapter that was given: ${await run.name()}`)
    await run.app.close()

    // The same while the app itself is still starting.
    const user = data()
    const starting = open(user, folder('Silver Road 12.cbz'))
    await nap(250)
    await again(user, [folder('Silver Road 11.cbz')])
    run = await starting
    ok(await run.shows('Chapter 11 | Silver Road', PINK), 'also when they come while the app is still starting')
    await run.app.close()

    run = await open(data())
    await run.page.waitForSelector('#library')
    await run.more(...Array.from({ length: 200 }, (_, n) => put(at('Many', `A folder with a long name for many files`, `${n % 2 ? 'Paper Moon' : 'Silver Road'} and some more words ${n + 1}.cbz`), makeZip(pages(n ? GREEN : GOLD, 2)))))
    ok(await run.shows('Chapter 1 | Silver Road and some more words', GOLD) && await run.page.textContent('#opened-more') === '1 more', `200 files on one command line: ${await run.name()}, ${await run.page.textContent('#opened-more')}`)
    await run.more(...Array.from({ length: 40 }, (_, n) => put(at('Many', 'Works', `${['Silver', 'Paper', 'Golden', 'Quiet'][n % 4]} work of ${'abcdefghij'[n % 10]}${'klmn'[Math.floor(n / 10)]} 7.cbz`), makeZip(pages(PINK, 2)))))
    await run.page.waitForFunction(() => document.querySelector('#opened-more')?.textContent === '39 more', null, { timeout: 15000 }).catch(() => {})
    await run.page.click('#opened-more')
    const last = run.page.locator('[data-testid=pop-menu] button').last()
    const name = await last.textContent()
    const inside = await run.page.evaluate(() => { const { top, bottom } = document.querySelector('[data-testid=pop-menu]').getBoundingClientRect(); return top >= 0 && bottom <= innerHeight })
    await last.click({ timeout: 3000 }).catch(() => {})
    ok(inside && await run.shows(`Chapter 7 | ${name.split(' · ')[0]}`, PINK), `the last of 40 works can be reached in the list: ${name}`)
    await run.app.close()
  },

  async kinds() {
    const kinds = at('Kinds')
    const chapter = join(kinds, 'Harvest Moon 7')
    for (const n of [1, 2, 10]) put(join(chapter, `${n}.png`), makePng(400, 600, n === 10 ? GOLD : BLUE))
    put(join(kinds, 'Lantern', 'Chapter 1.cbz'), makeZip(pages(PINK)))
    put(join(kinds, 'Lantern', 'Chapter 2.cbz'), makeZip(pages(GOLD)))
    const long = join(kinds, ...Array.from({ length: 9 }, (_, index) => `مجلد طويل جدا رقم ${index + 1} للتجربة`))
    const cases = [
      ['a CBR with Arabic page names', put(join(kinds, 'Harbour 1.cbr'), makeRar5(['ص ٢.png', 'ص ١.png'].map((name, index) => ({ name, data: makePng(400, 600, index ? RED : BLUE), packed: true })))), 'Chapter 1 | Harbour', RED],
      ['a CB7', put(join(kinds, 'Orchard 2.cb7'), makePlain7z(pages(GREEN, 2))), 'Chapter 2 | Orchard', GREEN],
      ['a ZIP with an Arabic name', put(join(kinds, 'طريق الفضة الفصل ١٢.zip'), makeZip(pages(GOLD))), 'Chapter 12 | طريق الفضة', GOLD],
      ['a CBZ with a Japanese name', put(join(kinds, '銀の道 第5話.cbz'), makeZip(pages(PINK))), 'Chapter 5 | 銀の道', PINK],
      ['a file at the end of a path of more than 260 letters', put(join(long, 'Deep 3.cbz'), makeZip(pages(BLUE))), 'Chapter 3 | Deep', BLUE],
      ['a one-shot, which is called like its work', put(join(kinds, 'The Lighthouse.cbz'), makeZip(pages(RED))), 'The Lighthouse', RED],
      ['a folder of pictures', chapter, 'Chapter 7 | Harvest Moon 7', BLUE],
      ['a picture, with its chapter', join(chapter, '10.png'), 'Chapter 7 | Harvest Moon 7', GOLD],
      ['the folder of a work', join(kinds, 'Lantern'), 'Chapter 1 | Lantern', PINK],
      ['a picture that lies beside comics', put(join(kinds, 'Lantern', 'cover.png'), makePng(400, 600, RED)), 'Lantern', RED],
      ['a chapter that is a folder in the folder of its work', join(put(join(kinds, 'Berserk', 'Chapter 5', '1.png'), makePng(400, 600, GOLD)), '..'), 'Chapter 5 | Berserk', GOLD]
    ]
    const run = await open(data())
    await run.page.waitForSelector('#library')
    for (const [label, path, name, color] of cases) {
      await run.more(path)
      ok(await run.shows(name, color), `${label}: ${await run.name()}`)
    }
    await run.more(put(join(kinds, 'Harvest.pdf'), pdf()))
    ok(await run.shows('Harvest') && (await run.counter()) === 'Pages 1–2 of 3', `a PDF: ${await run.name()}, ${await run.counter()}`)
    await run.more(put(join(kinds, 'The Quiet Sea.epub'), novel('The Quiet Sea')))
    await run.page.waitForSelector('.novel-flow [data-n="3"]', { timeout: 15000 })
    ok(await run.name() === 'Chapter 1: Night 1 | The Quiet Sea', `an EPUB: ${await run.name()}`)
    await run.page.mouse.move(600, 400)
    for (let i = 0; i < 4; i++) { await run.page.mouse.wheel(0, 400); await nap(80) }
    await nap(2600)
    const read = () => run.page.evaluate(() => { const box = document.querySelector('.novel-viewport').getBoundingClientRect(); return [...document.querySelectorAll('.novel-flow [data-n]')].find((entry) => entry.getBoundingClientRect().bottom > box.top + 90)?.textContent.slice(0, 26) })
    const place = await read()
    await run.more(put(join(kinds, 'رواية البحر.txt'), Array.from({ length: 3 }, (_, i) => `الفصل ${i + 1}\n\n${storyArabic(i + 1, 40).replace(/<\/?p>/g, '')}\n\n`).join('')))
    await run.page.waitForFunction(() => /رواية البحر/.test(document.querySelector('.reader-heading p')?.textContent ?? ''), null, { timeout: 15000 }).catch(() => {})
    ok(await run.name() === 'الفصل 1 | رواية البحر', `a text in Arabic: ${await run.name()}`)
    await run.more(join(kinds, 'The Quiet Sea.epub'))
    await run.page.waitForFunction(() => /Quiet Sea/.test(document.querySelector('.reader-heading p')?.textContent ?? ''), null, { timeout: 15000 }).catch(() => {})
    await nap(900)
    ok(place && !/^Paragraph 1 /.test(place) && await read() === place, `a novel opens at its paragraph: ${await read()} (${place})`)
    ok(run.library().series.length === 0, 'none of them joins the library')
    // A file can be another edition of the chapter beside it.
    for (const name of ['ch4.pdf', 'ch4-color.pdf']) put(join(kinds, 'Clockwork', name), pdf())
    await run.more(join(kinds, 'Clockwork', 'ch4-color.pdf'))
    ok(await run.shows('Chapter 4 · Color | Clockwork'), `an edition of a chapter: ${await run.name()}`)
    await run.more(join(kinds, 'Clockwork', 'ch4.pdf'))
    ok(await run.shows('Chapter 4 | Clockwork'), 'and the chapter itself, though the same one is on the screen')
    // A strip keeps the place inside its long picture.
    const long2 = drawPng(300, 2600, (x, y) => [Math.floor(y / 11), 120, x % 200])
    const tower = put(join(kinds, 'Tower Line 5.cbz'), makeZip([1, 2, 3].map((n) => ({ name: `${n}.png`, data: long2, deflate: true }))))
    await run.more(tower)
    await run.page.waitForSelector('.vertical-pages.is-strip', { timeout: 15000 })
    await nap(500)
    for (let i = 0; i < 8; i++) { await run.page.mouse.wheel(0, 600); await nap(60) }
    await nap(400)
    const down = () => run.page.evaluate(() => Math.round(document.querySelector('.reader-viewport').scrollTop))
    const far = await down()
    await run.more(join(kinds, 'Orchard 2.cb7'))
    await run.shows('Chapter 2 | Orchard', GREEN)
    await run.more(tower)
    await run.page.waitForSelector('.vertical-pages.is-strip', { timeout: 15000 })
    await nap(900)
    ok(far > 2000 && Math.abs(await down() - far) < 40, `a strip opens where it was left: ${await down()} of ${far}`)
    await run.app.close()
  },

  async keep() {
    const down = at('Keep', 'Downloads')
    const road = put(join(down, 'Silver Road 12.cbz'), makeZip(pages(RED)))
    put(join(down, 'Silver Road 13.cbz'), makeZip(pages(BLUE)))
    const before = snapshot(down)
    let run = await open(data(), road)
    await run.shows('Chapter 12 | Silver Road', RED)
    await run.turn()
    await run.page.keyboard.press('b')
    await run.page.keyboard.press('2')
    await run.page.click('#reader-view')
    await run.page.waitForSelector('.reader-tools')
    ok(!(await run.page.isVisible('#upscale-chapter')), 'an enlarged copy of a chapter, which is kept in the library, is not offered')
    await run.page.click('#reader-view')
    await run.page.mouse.click(600, 400, { button: 'right' })
    ok((await run.page.locator('[data-testid=pop-menu] button').allTextContents()).join(', ') === 'Copy picture, Save picture…, Rotate page, Remove bookmark', 'nor is a page as a cover, for there is no shelf for it')
    await run.page.keyboard.press('Escape')
    await run.page.evaluate(() => { document.querySelector('#spread canvas').dataset.same = 'yes' })
    await run.keep.click()
    await run.page.waitForSelector('.is-kept', { timeout: 10000 })
    ok(await run.page.evaluate(() => document.querySelector('#spread canvas')?.dataset.same === 'yes') && await run.keep.count() === 0, 'kept on the shelf, the page stays as it is')
    await shot(run.page, 'open-files-kept')
    await nap(900)
    const [work] = run.library().series
    const { progress, bookmarks } = run.library()
    ok(work?.title === 'Silver Road' && work.chapters.map(({ key }) => key).join() === '12,13' && work.downloadSource?.layout === 'flat', `it is in the library with its files: ${work?.title}, ${work?.chapters.map(({ label }) => label).join(', ')}`)
    ok(progress[work?.id]?.chapterKey === '12' && progress[work?.id]?.page === 4 && bookmarks[work?.id]?.[0]?.page === 4, `with its place and its bookmark: ${JSON.stringify(progress[work?.id])}`)
    await run.turn()
    await nap(500)
    ok(run.library().progress[work?.id]?.page === 6, 'and is read on there')
    await run.more(road)
    await nap(500)
    ok(await run.keep.count() === 0 && (await run.counter()) === 'Pages 5–6 of 8', 'opened again it opens in the library')
    await run.app.close()
    ok(snapshot(down) === before, 'its files are not changed, moved or copied')

    // A folder that holds nothing else is kept as a folder, so that new chapters are found.
    const folder = at('Keep', 'Lantern')
    for (const n of [1, 2]) put(join(folder, `Chapter ${n}.cbz`), makeZip(pages(n === 1 ? PINK : GOLD)))
    run = await open(data(), join(folder, 'Chapter 2.cbz'))
    await run.shows('Chapter 2 | Lantern', GOLD)
    await run.keep.click()
    await run.page.waitForSelector('.is-kept')
    await nap(700)
    ok(run.library().series[0]?.rootPath === folder && !run.library().series[0]?.downloadSource && run.library().series[0]?.title === 'Lantern', `the folder of a work is kept as such: ${run.library().series[0]?.title}, ${run.library().series[0]?.rootPath}`)
    await run.app.close()

    // One more chapter of a work that is there joins it, and Undo takes it out again.
    const moon = { id: 'moon', title: 'Paper Moon', rootPath: at('Keep', 'Paper Moon'), volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, chapters: [1, 2].map((n) => ({ key: String(n), number: n, label: `Chapter ${n}`, file: `Chapter ${n}.cbz`, kind: 'zip', variants: [] })) }
    for (const n of [1, 2]) put(join(moon.rootPath, `Chapter ${n}.cbz`), makeZip(pages(BLUE)))
    const third = put(join(down, 'Paper Moon 3.cbz'), makeZip(pages(GREEN)))
    run = await open(data([moon], { progress: { moon: { chapterKey: '2', page: 5, variant: null, updatedAt: 5 } } }), third)
    await run.shows('Chapter 3 | Paper Moon', GREEN)
    await run.turn()
    await run.keep.click()
    await run.page.waitForSelector('.is-kept')
    await nap(700)
    ok(run.library().series.length === 1 && run.library().series[0].chapters.map(({ key }) => key).join() === '1,2,3' && run.library().progress.moon.chapterKey === '3', `a chapter of a work that is there joins it: ${run.library().series[0].chapters.map(({ key }) => key).join()}`)
    ok(await run.page.locator('[data-testid=notice]', { hasText: '1 chapter added to Paper Moon' }).count() === 1, 'and it is said')
    await run.page.locator('[data-testid=notice-action]', { hasText: 'Undo' }).click()
    ok(await run.shows('Chapter 3 | Paper Moon', GREEN) && await run.keep.isVisible() && (await run.counter()) === 'Pages 3–4 of 8', `after Undo it is read on without the library: ${await run.counter()}`)
    await nap(600)
    const back = run.library()
    ok(back.series[0].chapters.length === 2 && back.progress.moon.chapterKey === '2' && back.progress.moon.page === 5 && !back.progress.moon.other, `which has its two chapters again, and its place in them: ${JSON.stringify(back.progress.moon)}`)
    // A second file of a chapter that is there.
    await run.more(put(join(down, 'Paper Moon 2.cbz'), makeZip(pages(PINK))))
    await run.shows('Chapter 2 | Paper Moon', PINK)
    await run.keep.click()
    await run.page.waitForSelector('.is-kept', { timeout: 10000 })
    await nap(700)
    ok(run.library().series.length === 1 && run.library().series[0].chapters.map(({ key }) => key).join() === '1,2,3' && run.library().series[0].chapters[1].variants.length === 1, `a second file of a chapter becomes an extra version of it: ${JSON.stringify(run.library().series[0].chapters[1].variants.map(({ name }) => name))}`)
    ok(near(await run.color(), PINK) && await run.page.locator('[data-testid=notice]', { hasText: '1 chapter and 1 extra version added to Paper Moon' }).count() === 1, `and is read on there: ${await run.name()}`)
    await run.app.close()

    // A work of the library that lies somewhere else now: it is read from here, and not a second time in the library.
    const lamp = { ...moon, id: 'lamp', title: 'Lamplight', rootPath: at('Keep', 'Old place', 'Lamplight') }
    for (const n of [1, 2]) put(join(at('Keep', 'New place', 'Lamplight'), `Chapter ${n}.cbz`), makeZip(pages([GOLD, RED][n - 1])))
    run = await open(data([lamp], { progress: { lamp: { chapterKey: '1', page: 3, variant: null, updatedAt: 5 } } }), join(at('Keep', 'New place', 'Lamplight'), 'Chapter 2.cbz'))
    await run.shows('Chapter 2 | Lamplight', RED)
    await run.turn()
    await run.keep.click()
    await run.page.waitForSelector('.is-kept', { timeout: 10000 })
    await nap(700)
    const { series: [here, ...second], progress: { lamp: there } } = run.library()
    ok(!second.length && here.rootPath === at('Keep', 'New place', 'Lamplight') && here.chapters.length === 2 && !here.chapters.some(({ variants }) => variants.length), `a work whose files were moved is read from where they are: ${here.rootPath}`)
    ok(there.chapterKey === '2' && there.page === 4 && there.other?.chapterKey === '1' && /Back to chapter 1/.test(await run.page.textContent('#way-back').catch(() => '')), `and the place it had is the way back: ${JSON.stringify(there)}`)
    await run.page.locator('[data-testid=notice-action]', { hasText: 'Undo' }).click()
    ok(await run.shows('Chapter 2 | Lamplight', RED) && await run.keep.isVisible(), 'after Undo it is read on without the library')
    await nap(600)
    ok(run.library().series[0].rootPath === lamp.rootPath && run.library().progress.lamp.chapterKey === '1' && run.library().progress.lamp.page === 3, `which is as it was: ${JSON.stringify(run.library().progress.lamp)}`)
    await run.app.close()

    // Kept, and left before it was there: the place goes along all the same.
    for (const [file, away] of [[road, 'Home'], [folder, 'another file']]) {
      run = await open(data(), file, third)
      await run.keep.waitFor()
      await run.counter()
      await run.turn()
      await run.page.keyboard.press('b')
      await run.page.evaluate(async (home) => {
        const press = (what) => document.querySelector(what).click()
        press('#keep-on-shelf')
        if (home) { press('[data-back]'); return }
        press('#opened-more')
        await new Promise((done) => setTimeout(done))
        press('[data-testid=pop-menu] button:last-of-type')
      }, away === 'Home')
      await nap(1500)
      const { series: [left], progress: places, bookmarks: marks } = run.library()
      ok(places[left?.id]?.page === 4 && marks[left?.id]?.length === 1, `kept, and left for ${away} before it was there: ${left?.title} has its place and its bookmark (${JSON.stringify(places[left?.id])})`)
      await run.app.close()
    }

    // Pictures beside other files are no folder of the library.
    run = await open(data(), put(join(folder, 'cover.png'), makePng(400, 600, RED)))
    await run.shows('Lantern', RED)
    await run.keep.click()
    ok(await run.page.waitForFunction(() => /Other files are in the same folder as these pictures/.test(document.querySelector('.notices')?.textContent ?? ''), null, { timeout: 10000 }).then(() => true, () => false) && await run.keep.isVisible(), `pictures that lie beside comics are kept apart, and it is said why: ${await run.page.locator('[data-testid=notice]').allInnerTexts()}`)
    await run.app.close()

    // What another program put into Windows' folder for a while is gone soon.
    run = await open(data(), put(join(tmpdir(), 'manga-shelf-open-files', 'Silver Road 9.cbz'), makeZip(pages(GOLD))))
    ok(await run.shows('Chapter 9 | Silver Road', GOLD) && await run.keep.count() === 0, 'a file in the folder for temporary files opens and is not offered for the shelf')
    await run.app.close()
    rmSync(join(tmpdir(), 'manga-shelf-open-files'), { recursive: true, force: true })

    // A novel brings its cover, and only when it is kept.
    const sea = put(join(down, 'The Quiet Sea.epub'), novel('The Quiet Sea'))
    const user = data()
    run = await open(user, sea)
    await run.page.waitForSelector('.novel-flow [data-n="3"]', { timeout: 15000 })
    const covers = () => { try { return readdirSync(join(user, 'covers')).filter((name) => /\.(png|jpg|webp)$/.test(name)).length } catch { return 0 } }
    ok(covers() === 0, 'nothing is stored of a book that is only read')
    await run.page.mouse.move(600, 400)
    for (let i = 0; i < 4; i++) { await run.page.mouse.wheel(0, 400); await nap(80) }
    await nap(500)
    const line = () => run.page.evaluate(() => { const first = document.querySelector('.novel-flow [data-n="14"]'); return first ? Math.round(first.getBoundingClientRect().top) : null })
    const before2 = await line()
    await run.page.mouse.move(600, 20)
    await run.keep.click()
    await run.page.waitForSelector('.is-kept')
    await nap(700)
    ok(before2 !== null && await line() === before2, `its text stands still when it is kept (${await line()}, ${before2})`)
    ok(covers() === 1 && run.library().series[0]?.title === 'The Quiet Sea' && run.library().series[0]?.workKind?.kind === 'novel', 'a novel is kept with its cover')
    const paragraph = () => run.page.evaluate(() => { const box = document.querySelector('.novel-viewport').getBoundingClientRect(); return [...document.querySelectorAll('.novel-flow [data-n]')].find((entry) => entry.getBoundingClientRect().bottom > box.top + 90)?.dataset.n })
    const at2 = await paragraph()
    await run.page.locator('[data-testid=notice-action]', { hasText: 'Undo' }).click()
    await run.keep.waitFor()
    await nap(900)
    ok(run.library().series.length === 0 && Number(at2) > 3 && await paragraph() === at2, `and stays at its paragraph when that is taken back: ${await paragraph()} (${at2})`)
    await run.app.close()
  },

  /** Translating and enlarging pages, with programs that stand in for the real ones. */
  async helpers() {
    const models = at('models')
    for (const end of ['param', 'bin']) put(join(models, `realesr-animevideov3-x2.${end}`), '')
    const log = at('asked.jsonl')
    besides = {
      MANGA_SHELF_FAKE_CLAUDE: resolve(ROOT, 'tests/fixtures/fake-claude.mjs'), FAKE_CLAUDE_LOG: log, ANTHROPIC_API_KEY: '',
      MANGA_SHELF_FAKE_UPSCALER: resolve(ROOT, 'tests/fixtures/fake-upscaler.mjs'), MANGA_SHELF_FAKE_UPSCALER_MODELS: models
    }
    // A white panel with rows of dark strokes: pages without anything that looks like letters are not sent.
    const page = drawPng(300, 430, (x, y) => {
      if (x < 50 || x > 250 || y < 100 || y > 210) return [190, 190, 190]
      return y > 135 && y < 165 && x > 100 && x < 200 && x % 6 < 3 && y % 10 < 6 ? [10, 10, 10] : [255, 255, 255]
    })
    const chapter = (name) => put(at('Helpers', name), makeZip([1, 2, 3, 4].map((n) => ({ name: `${n}.png`, data: page }))))
    const road = chapter('Silver Road 12.cbz')
    const user = data()
    let run = await open(user, road)
    const waits = (words, test) => run.page.waitForFunction(test, null, { timeout: 20000 }).then(() => ok(true, words), () => ok(false, words))
    const lettered = () => { const layers = [...document.querySelectorAll('#spread .page-translate')]; return layers.length > 0 && layers.every((layer) => layer.dataset.state === 'ready' && layer.querySelector('canvas')) }
    await run.page.waitForSelector('#spread .page-host canvas')
    await run.page.click('#translate')
    await waits('a file that is only open can be translated', lettered)
    await run.page.click('#enhance-toggle')
    await waits('and its pages are enhanced', () => { const layers = [...document.querySelectorAll('#spread .page-enhance[data-state="ready"] img')]; return layers.length > 0 && layers.every((picture) => picture.naturalWidth > 0) })
    await run.keep.click()
    await run.page.waitForSelector('.is-kept', { timeout: 10000 })
    ok(await run.page.evaluate(lettered), 'kept on the shelf, the translation stays')
    await nap(700)
    ok(run.library().series[0]?.title === 'Silver Road', `and the work is called as it was, not like its folder: ${run.library().series[0]?.title}`)
    await run.app.close()
    run = await open(user, road)
    await run.page.waitForSelector('#spread .page-host canvas')
    await waits('and is there when the file is opened again', lettered)
    const asked = readFileSync(log, 'utf8').trim().split('\n').length
    ok(asked === 1, `nothing was asked twice (${asked})`)
    await run.app.close()
    besides = {}
  },

  async library() {
    const folder = at('Library', 'Paper Moon')
    for (const [n, color] of [[1, BLUE], [2, GOLD], [3, GREEN]]) put(join(folder, `Chapter ${n}.cbz`), makeZip(pages(color)))
    const moon = { id: 'moon', title: 'Paper Moon', rootPath: folder, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, chapters: [1, 2].map((n) => ({ key: String(n), number: n, label: `Chapter ${n}`, file: `Chapter ${n}.cbz`, kind: 'zip', variants: [] })) }
    const run = await open(data([moon], { progress: { moon: { chapterKey: '2', page: 4, variant: null, updatedAt: 5 } }, read: { moon: ['1'] } }), join(folder, 'Chapter 2.cbz'))
    ok(await run.shows('Chapter 2 | Paper Moon · Volume 1', GOLD) && (await run.counter()) === 'Pages 3–4 of 8' && await run.keep.count() === 0, `a file of the library opens there, at its page: ${await run.name()}, ${await run.counter()}`)
    await run.more(join(folder, 'Chapter 1.cbz'))
    ok(await run.shows('Chapter 1 | Paper Moon · Volume 1', BLUE), 'another of its chapters')
    await run.more(join(folder, 'Chapter 3.cbz'))
    ok(await run.shows('Chapter 3 | Paper Moon · Volume 1', GREEN) && await run.keep.count() === 0, 'one that came into its folder unseen is found and opens there')
    await run.page.keyboard.press('Escape')
    await run.page.waitForSelector('#library')
    await run.more(folder)
    ok(await run.shows('Chapter 3 | Paper Moon · Volume 1', GREEN), 'its folder goes on where reading stopped')
    await run.app.close()

    // A work with a second folder.
    const more = at('More', 'Paper Moon')
    for (const [n, color] of [[4, RED], [5, PINK]]) put(join(more, `Chapter ${n}.cbz`), makeZip(pages(color)))
    const wide = { ...moon, folders: [more], chapters: [...moon.chapters, { key: '4', number: 4, label: 'Chapter 4', file: 'Chapter 4.cbz', absolutePath: join(more, 'Chapter 4.cbz'), kind: 'zip', variants: [] }] }
    const both = await open(data([wide]), join(more, 'Chapter 5.cbz'))
    ok(await both.shows('Chapter 5 | Paper Moon · Volume 1', PINK) && await both.keep.count() === 0, `one that came unseen into another folder of its work opens there, too: ${await both.name()}`)
    const keys = () => both.library().series[0].chapters.map(({ key }) => key).join()
    for (let i = 0; i < 100 && keys() !== '1,2,3,4,5'; i++) await nap(100)
    ok(keys() === '1,2,3,4,5', `and the work has the chapters of both: ${keys()}`)
    await both.app.close()

    // Read first, and then added by the dialog.
    const own = at('Library', 'Orchard')
    for (const n of [1, 2]) put(join(own, `Chapter ${n}.cbz`), makeZip(pages([PINK, GREEN][n - 1])))
    besides = { MANGA_SHELF_PICK: own }
    const first = await open(data(), join(own, 'Chapter 2.cbz'))
    await first.shows('Chapter 2 | Orchard', GREEN)
    await first.turn(2)
    await first.page.keyboard.press('b')
    await first.page.keyboard.press('Escape')
    await first.page.click('#add')
    await first.page.click('[data-testid=choose-folder]')
    await first.page.waitForSelector('[data-testid=scan-summary]')
    if (await first.page.isChecked('[data-testid=find-online]')) await first.page.click('[data-testid=find-online]')
    await first.page.click('#add-dialog button[type=submit]')
    await first.page.waitForSelector('#add-dialog[open]', { state: 'detached' })
    await first.more(join(own, 'Chapter 2.cbz'))
    ok(await first.shows('Chapter 2 | Orchard · Volume 1', GREEN) && (await first.counter()) === 'Pages 5–6 of 8' && await first.page.getAttribute('#bookmark', 'aria-pressed') === 'true', `added to the library later, it opens where it was left, with its bookmark: ${await first.counter()}`)
    await first.app.close()
    besides = {}

    // Single files of a work, one by one in the library.
    const loose = at('Loose')
    const files = [1, 2, 3].map((n) => put(join(loose, `Lantern ${n}.cbz`), makeZip(pages([PINK, GOLD, RED][n - 1]))))
    const lantern = {
      id: 'lantern', title: 'Lantern', rootPath: loose, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, downloadSource: { folder: loose, layout: 'flat', name: 'Lantern' },
      chapters: [1, 2].map((n) => ({ key: String(n), number: n, label: `Chapter ${n}`, file: `Lantern ${n}.cbz`, absolutePath: files[n - 1], kind: 'zip', variants: [] }))
    }
    const single = await open(data([lantern], { progress: { lantern: { chapterKey: '2', page: 6, variant: null, updatedAt: 5 } } }), files[0], files[2])
    ok(await single.shows('Chapter 1 | Lantern', PINK) && await single.keep.isVisible(), `of two files the library has only one: both stay together outside it (${await single.name()})`)
    rmSync(files[2])
    await single.page.keyboard.press('Escape')
    await single.page.waitForSelector('#library')
    await single.more(loose)
    ok(await single.shows('Chapter 2 | Lantern · Volume 1', GOLD) && (await single.counter()) === 'Pages 5–6 of 8' && await single.keep.count() === 0, `a folder with nothing but chapters of a work opens that work at its place: ${await single.name()}, ${await single.counter()}`)
    await single.app.close()

    // A chapter that was saved from a site: its folder, or a picture in it.
    const url = 'https://hazelwood.example/manga/silver-road/'
    const saved = at('Saved', 'Silver Road', 'Chapter 5')
    for (let n = 1; n <= 6; n++) put(join(saved, `00${n}.png`), makePng(400, 600, BLUE))
    put(join(saved, '.manga-shelf.json'), JSON.stringify({ version: 1, sourceId: 'hazelwood', workUrl: url, workTitle: 'Silver Road', chapterUrl: `${url}5/`, chapterTitle: 'Chapter 5', pages: Array.from({ length: 6 }, (_, n) => `${url}5/${n + 1}.png`) }))
    const web = {
      id: 'web', title: 'Silver Road', rootPath: url, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, web: { sourceId: 'hazelwood', url, thumbnail: null, shelved: true, checkedAt: Date.now() },
      chapters: [5, 6].map((n) => ({ key: String(n), number: n, label: `Chapter ${n}`, file: `${url}${n}/`, kind: 'images', variants: [], ...(n === 5 ? { absolutePath: saved } : {}) }))
    }
    const user = data([web], { progress: { web: { chapterKey: '5', page: 3, variant: null, updatedAt: 5 } } })
    writeFileSync(join(user, 'saved-chapters.json'), JSON.stringify({ version: 1, chapters: [{ sourceId: 'hazelwood', workUrl: url, chapterUrl: `${url}5/`, folder: saved, pageCount: 6 }] }))
    const site = await open(user, saved)
    const at34 = await site.page.waitForFunction(() => document.querySelector('#counter')?.textContent === 'Pages 3–4 of 6', null, { timeout: 15000 }).then(() => true, () => false)
    ok(at34 && await site.name() === 'Chapter 5 | Silver Road' && await site.keep.count() === 0, `a chapter saved from a site opens as a chapter of that work: ${await site.name()}, ${await site.counter()}`)
    await site.app.close()
  },

  async shelves() {
    const folder = at('Library', 'Paper Moon')
    put(join(folder, 'Chapter 1.cbz'), makeZip(pages(BLUE)))
    const moon = { id: 'moon', title: 'Paper Moon', rootPath: folder, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, chapters: [{ key: '1', number: 1, label: 'Chapter 1', file: 'Chapter 1.cbz', kind: 'zip', variants: [] }] }
    const run = await open(data([moon]))
    await run.page.waitForSelector('#library')
    // A folder with several works: nobody said which one.
    for (const name of ['Lantern', 'Orchard']) put(at('Library', name, 'Chapter 1.cbz'), makeZip(pages(RED)))
    await run.more(at('Library'))
    await run.page.waitForSelector('.add-works label', { timeout: 15000 }).catch(() => {})
    ok((await run.page.locator('.add-works bdi').allTextContents()).join(', ') === 'Lantern, Orchard', `a folder of works offers those that are not in the library: ${(await run.page.locator('.add-works bdi').allTextContents()).join(', ')}`)
    await run.app.close()
    const start = await open(data(), at('Library'))
    await start.page.waitForSelector('.add-works label', { timeout: 15000 }).catch(() => {})
    ok((await start.page.locator('.add-works bdi').allTextContents()).join(', ') === 'Lantern, Orchard, Paper Moon', 'also when it is given at the start')
    await start.app.close()
  },

  async errors() {
    const folder = (name) => at('Errors', name)
    const letter = [...'QXYZWV'].find((name) => !existsSync(`${name}:\\`))
    put(folder('empty.cbz'), '')
    put(folder('book.mobi'), 'x')
    put(folder('رواية مكسورة.epub'), 'no book')
    put(folder('broken.cbz'), 'no archive '.repeat(200))
    put(folder('Locked 1.cbr'), makeRar5(pages(RED, 2).map((page) => ({ ...page, packed: true, encrypted: true }))))
    mkdirSync(folder('Nothing here'), { recursive: true })
    const run = await open(data(), folder('Late 1.cbz'))
    ok((await run.problem()).join() === 'Late 1.cbz | It is not there any more. Was it moved or deleted?', `a file that is gone: ${await run.problem()}`)
    await shot(run.page, 'open-files-gone')
    put(folder('Late 1.cbz'), makeZip(pages(GREEN)))
    await run.page.click('#open-problem .button')
    ok(await run.shows('Chapter 1 | Late', GREEN), '"Try again" opens it once it is there')
    for (const [path, words] of [
      [folder('empty.cbz'), 'The file is empty. Its download may have failed.'], [folder('book.mobi'), 'Manga Shelf cannot open this kind of file.'],
      [folder('رواية مكسورة.epub'), 'This file is damaged or is not an EPUB book. Download it again.'], [folder('Nothing here'), 'There is nothing to read in this folder.'],
      [`${letter}:\\Manga\\Silver Road 1.cbz`, `Drive ${letter}: is not there. Connect it and try again.`]
    ]) {
      await run.more(path)
      ok((await run.problem()).join().endsWith(words), `${await run.problem()}`)
      await run.page.keyboard.press('Escape')
      await nap(200)
    }
    ok(await run.name() === 'Chapter 1 | Late', 'what was being read stays open')
    // Another program holds a file so that nobody else may read it.
    const held = put(folder('Held 1.cbz'), makeZip(pages(RED)))
    const holder = spawn('powershell.exe', ['-NoProfile', '-Command', `$f = [IO.File]::Open('${held}', 'Open', 'ReadWrite', 'None'); 'held'; Start-Sleep 60`], { windowsHide: true })
    await new Promise((done) => holder.stdout.once('data', done))
    await run.more(held)
    ok(/Another program is using it/.test((await run.problem()).join()), `a file in use: ${await run.problem()}`)
    await new Promise((done) => { holder.once('exit', done); holder.kill() })
    await nap(200)
    await run.page.click('#open-problem .button')
    ok(await run.shows('Chapter 1 | Held', RED), 'and it opens once it is free')
    for (const [name, words] of [['broken.cbz', /damaged/], ['Locked 1.cbr', /password/]]) {
      await run.more(folder(name))
      await run.page.waitForFunction((pattern) => new RegExp(pattern).test(document.querySelector('[data-testid=reader-error]')?.textContent ?? ''), words.source, { timeout: 15000 }).catch(() => {})
      const said = await run.page.textContent('[data-testid=reader-error] .reader-error-text').catch(() => '')
      ok(words.test(said) && !(await run.keep.isVisible()), `${name}: ${said}`)
    }
    // Very large files, which take no room on the drive. The third is a download that never came to its end.
    for (const [name, gigabytes, words] of [['Huge 1.cbz', 12, /damaged/], ['Huge 2.pdf', 12, /too large/], ['Huge 3.pdf', 1.5, /incomplete/]]) {
      const path = put(folder(name), /pdf$/.test(name) ? '%PDF-1.4\n' : 'x')
      spawnSync('fsutil', ['sparse', 'setflag', path], { windowsHide: true })
      truncateSync(path, gigabytes * 1024 ** 3)
      await run.more(path)
      await run.page.waitForFunction(([title, pattern]) => document.querySelector('.reader-heading h1')?.textContent === title && new RegExp(pattern).test(document.querySelector('[data-testid=reader-error]')?.textContent ?? ''), [`Chapter ${/\d/.exec(name)[0]}`, words.source], { timeout: 20000 }).catch(() => {})
      ok(words.test(await run.page.textContent('[data-testid=reader-error] .reader-error-text').catch(() => '')), `${name} of ${gigabytes} GB: ${await run.page.textContent('[data-testid=reader-error] .reader-error-text').catch(() => 'nothing is said')}`)
      rmSync(path)
    }
    // Several at once, none of which can be opened.
    await run.more(folder('empty.cbz'), folder('book.mobi'), folder('gone.pdf'))
    ok((await run.problem()).length === 3 && await run.page.textContent('#open-problem-title') === '3 files cannot be opened', `several: ${await run.page.textContent('#open-problem-title')}`)
    await shot(run.page, 'open-files-problems')
    await run.app.close()
  }
}

const wanted = process.argv.slice(2)
for (const [name, run] of Object.entries(parts)) {
  if (wanted.length && !wanted.includes(name)) continue
  console.log(`--- ${name}`)
  await run().catch((error) => ok(false, `${name} ended early: ${error.stack ?? error}`))
  for (const app of running) await app.close().catch(() => {})
}
ok(errors.length === 0, `no errors in the window${errors.length ? `: ${errors.join(' | ')}` : ''}`)
