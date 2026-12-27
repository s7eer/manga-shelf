// A finished translation as a file, between two people: each has a data folder and manga folders of their own. One translates
// (through a FAKE Claude Code) and saves, the other one has no program at all, opens the files and reads. Chapters from files,
// from a site and out of a book; what fits, what does not, a translation that is there already, and files that are none.
// The site is played by a server on this computer. `node tests/e2e/translation-files.mjs save files` runs only those parts.
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { epubFiles } from '../fixtures/books.ts'
import { ENGLISH } from '../fixtures/novel-story.mjs'
import { makeZip } from './fixtures.mjs'
import electronPath from 'electron'
import { chooseSite, cleanEnv, goHome, launchApp, openSiteWork, QUIET, ROOT, shot, SLOW } from './harness.mjs'
import { paper } from './together-sites.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const nap = (ms) => new Promise((done) => setTimeout(done, ms))
const until = async (check, ms = 15_000) => { for (const end = Date.now() + ms; Date.now() < end;) { try { if (await check()) return true } catch { /* not there yet */ } await nap(100) } return false }
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => from + index)

const BASE = resolve(ROOT, '.tmp/translation-files')
const SENT = join(BASE, 'sent')
rmSync(BASE, { recursive: true, force: true })
mkdirSync(SENT, { recursive: true })
const put = (path, bytes) => { mkdirSync(join(path, '..'), { recursive: true }); writeFileSync(path, bytes); return path }

/* ---------- what both of them have ---------- */
/** Pages as scans are: none is quite as wide as the next one, and the fourth is a double page. */
const sizes = (chapter, pages = 8) => range(1, pages).map((page) => [page === 4 ? 2010 : 990 + ((chapter * 17 + page * 23) % 60), 1450])
const pictures = (chapter, { pages = 8, scale = 1 } = {}) => sizes(chapter, pages).map(([width, height], index) => ({ name: `${String(index + 1).padStart(3, '0')}.png`, data: paper(Math.round(width * scale), Math.round(height * scale), [236, 232 - chapter * 6, 222]) }))
const story = (chapter) => range(1, 14).map((line) => ENGLISH[(chapter * 5 + line) % ENGLISH.length])
const book = (title, chapters) => makeZip(epubFiles({
  title, version: 3, pages: chapters.map((n) => ({ file: `c${n}.xhtml`, html: `<h1>Chapter ${n}: Night ${n}</h1>${story(n).map((words) => `<p>${words.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>`).join('')}` })), contents: chapters.map((n) => [`Chapter ${n}: Night ${n}`, `c${n}.xhtml`])
}))
/** A PDF whose pages have the sizes of a scan, with lines of writing where the made-up translation has its place. */
function pdf(n) {
  const pages = sizes(n, 4)
  const parts = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${pages.map((_, at) => `${3 + at * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`]
  pages.forEach(([width, height], at) => {
    const draw = range(0, 9).map((line) => range(0, 30).map((sign) => `${Math.round(width * 0.3 + sign * 12)} ${Math.round(height * (0.95 - line * 0.1))} 5 26 re f`).join('\n')).join('\n')
    parts.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Contents ${4 + at * 2} 0 R /Resources << >> >>`, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`)
  })
  let text = '%PDF-1.4\n'
  const at = parts.map((part, index) => { const from = text.length; text += `${index + 1} 0 obj\n${part}\nendobj\n`; return from })
  const table = text.length
  return Buffer.from(`${text}xref\n0 ${parts.length + 1}\n0000000000 65535 f \n${at.map((from) => `${String(from).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${parts.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`, 'latin1')
}
const chapter = (n, more) => ({ key: String(n), number: n, label: `Chapter ${n}`, variants: [], ...more })
const work = (id, title, rootPath, chapters, more = {}) => ({ id, title, rootPath, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1_700_000_000_000, chapters, ...more })
const SITE = { id: 'custom:fake-site.com', name: 'Fake Site', baseUrl: 'https://fake-site.com', language: 'en', recipe: { render: [], works: 'comic/*', list: '/comic?page={n}', search: '/?s={q}' } }

const NOVELS = { id: 'custom:novel-fake-site.com', name: 'Harbour Novels', baseUrl: 'https://novel-fake-site.com', language: 'en', recipe: { render: [], works: 'novel/*', list: '/?page={n}', search: '/?s={q}', novels: true } }

/** What the comic's site puts behind the names of its chapters: some give them other addresses now and then. */
let renamed = ''
/** Pages of chapters the comic's site was asked for. */
let chaptersAsked = 0
/** The sites: one with a comic of five chapters, one with a novel of three. */
const server = createServer((request, response) => {
  const url = new URL(request.url.replace(/^\/@[^/]+/, ''), 'https://fake-site.com')
  const send = (type, body, status = 200) => { response.writeHead(status, { 'content-type': type }); response.end(body) }
  const html = (body) => send('text/html; charset=utf-8', `<html><head><meta property="og:site_name" content="Fake Site"></head><body>${body}</body></html>`)
  const [, kind, slug, name] = url.pathname.split('/')
  if (kind === 'covers') return send('image/png', paper(300, 450, [90, 120, 150]))
  if (kind === 'scans') { const n = Number(slug.slice(1)); return send('image/png', pictures(n)[Number.parseInt(name, 10) - 1].data) }
  if (request.url.startsWith('/@novel-fake-site.com')) {
    if (kind === 'novel' && name) return html(`<h1>Harbour Lights</h1><div class="body">${story(Number(name.replace(/\D/g, '')) + 20).map((words) => `<p>${words}</p>`).join('')}</div>`)
    if (kind === 'novel') return html(`<div><img src="/covers/lights.png" alt="Harbour Lights"><h1>Harbour Lights</h1></div><ul>${[3, 2, 1].map((n) => `<li><a href="/novel/harbour-lights/chapter-${n}/">Chapter ${n}</a></li>`).join('')}</ul>`)
    return html('<div><a href="/novel/harbour-lights/"><img src="/covers/lights.png" alt="Harbour Lights"></a><h3><a href="/novel/harbour-lights/">Harbour Lights</a></h3></div>')
  }
  if (kind === 'comic' && slug && name) { chaptersAsked++; return html(`<h1>Copper Tower</h1><div>${range(1, 8).map((page) => `<p><img src="/scans/c${name.replace(/\D/g, '')}/${page}.png"></p>`).join('')}</div>`) }
  if (kind === 'comic' && slug) return html(`<div><img src="/covers/tower.png" alt="Copper Tower"><h1>Copper Tower</h1></div><ul>${[5, 4, 3, 2, 1].map((n) => `<li><a href="/comic/copper-tower/chapter-${n}${renamed}/">Chapter ${n}</a></li>`).join('')}</ul>`)
  return html('<div><a href="/comic/copper-tower/"><img src="/covers/tower.png" alt="Copper Tower"></a><h3><a href="/comic/copper-tower/">Copper Tower</a></h3></div>')
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const TOWER = 'https://fake-site.com/comic/copper-tower/'

/* ---------- the two of them ---------- */
const errors = []
class Person {
  constructor(name, { signedIn }) {
    this.name = name
    this.home = join(BASE, name)
    this.data = join(this.home, 'data')
    this.log = join(this.home, 'asked.jsonl')
    mkdirSync(this.data, { recursive: true })
    writeFileSync(join(this.data, 'settings.json'), JSON.stringify({ autoLookupOnline: false, autoUpdate: false }))
    this.sites([SITE, NOVELS])
    const out = put(join(this.home, 'signed-out'), '')
    if (signedIn) rmSync(out)
    this.env = {
      MANGA_SHELF_FAKE_SITE: `http://127.0.0.1:${server.address().port}`, MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0', MANGA_SHELF_LOOKUP_FAIL: '1',
      MANGA_SHELF_FAKE_CLAUDE: resolve(ROOT, 'tests/fixtures/fake-claude.mjs'), FAKE_CLAUDE_SIGNED_OUT: out, FAKE_CLAUDE_LOG: this.log, FAKE_CLAUDE_LINE_EN: 'Where is Tokio? Tell Tokio', FAKE_NOVEL_LOG: this.log, FAKE_NOVEL_DELAY: '100', MANGA_SHELF_TRANSLATIONS_TO: SENT
    }
  }
  file(path, bytes) { return put(join(this.home, path), bytes) }
  sites(sites) { writeFileSync(join(this.data, 'sites.json'), JSON.stringify({ version: 1, sites })) }
  library(series, progress = {}) {
    writeFileSync(join(this.data, 'library.json'), JSON.stringify({ version: 1, series, progress, read: {}, bookmarks: {}, readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 }, followed: [] }))
  }
  size([width, height]) { return this.app.evaluate(({ BrowserWindow }, box) => { const window = BrowserWindow.getAllWindows()[0]; window.unmaximize(); window.setContentSize(...box) }, [width, height]) }
  /** `files`: those of the Explorer. */
  async start(files = []) {
    const { app, page } = await launchApp({ userData: this.data, env: this.env, files })
    Object.assign(this, { app, page })
    page.on('pageerror', (error) => errors.push(`${this.name}: ${error.message}`))
    await page.waitForSelector('.series-card, #hero-title')
    await this.size([1500, 940])
    return this
  }
  /** Files are opened in the Explorer while the app runs: Windows starts it once more, and that start hands them over. */
  given(files) {
    const env = cleanEnv({ MANGA_SHELF_USER_DATA: this.data, MANGA_SHELF_ANILIST_OFF: '1', MANGA_SHELF_INKWELL_OFF: '1', ...this.env, ELECTRON_RENDERER_URL: '' })
    return new Promise((done) => spawn(electronPath, [...QUIET, ROOT, ...files], { env, stdio: 'ignore', windowsHide: true }).once('exit', done))
  }
  asked() { return existsSync(this.log) ? readFileSync(this.log, 'utf8').trim().split('\n').length : 0 }
  pick(path) { return this.app.evaluate((_electron, value) => { process.env.MANGA_SHELF_PICK_TRANSLATION = value }, path) }
  async open(title) {
    await goHome(this.page)
    await this.page.click(`.series-card:has(.work-name:text-is("${title}"))`)
    await this.page.waitForSelector('#shelf-count')
  }
  async read(title, n) {
    await this.open(title)
    await this.page.click(`[data-chapter="${n}"]`)
    await this.page.waitForSelector('#reader-title, #source-reader-title, #novel-title')
  }
  /** The page of a work on its site. */
  async onSite(site = 'Fake Site', title = 'Copper Tower') {
    await goHome(this.page)
    await this.page.click('[data-testid=topbar-browse]')
    await chooseSite(this.page, site)
    await openSiteWork(this.page, title)
    await this.page.waitForSelector('.source-chapter-open')
  }
  /** A chapter of a novel is in Arabic from its first line to its last. The next one hangs below it, as it was written. */
  inArabic() {
    return this.page.waitForFunction(() => [...document.querySelectorAll('#novel article')].some((article) => { const lines = [...article.querySelectorAll('[data-n]')]; return lines.length > 12 && lines.every((line) => /\p{Script=Arabic}/u.test(line.textContent)) }), null, { timeout: 20_000 }).then(() => true, () => false)
  }
  lettered() {
    return this.page.waitForFunction(() => { const layers = [...document.querySelectorAll('#spread .page-translate')]; return layers.length > 0 && layers.every((layer) => layer.dataset.state === 'ready') && layers.some((layer) => layer.querySelector('canvas')) }, null, { timeout: 20_000 }).then(() => true, () => false)
  }
  async translate() {
    await this.page.click('#translate')
    await this.page.waitForFunction(() => document.querySelector('#translate-note')?.dataset.note === 'working')
    await this.page.waitForFunction(() => !document.querySelector('#translate-note'), null, { timeout: 25_000 })
  }
  async view(selector) {
    if (!(await this.page.isVisible('.reader-tools'))) { await this.page.mouse.move(700, 400); await this.page.mouse.move(700, 900); await this.page.click('#reader-view') }
    if (selector) await this.page.click(selector)
  }
  notice() { return this.page.locator('[data-testid=notice]').last().innerText().then((text) => text.replace(/\s+/g, ' ')) }
  /** Until a new notice says this. */
  async told(words) {
    const found = await until(async () => words.test(await this.notice()))
    return ok(found, `${this.name} is told: ${await this.notice().catch(() => 'nothing')}`)
  }
  /** Presses what the newest notice offers. */
  answer(label) { return this.page.locator('[data-testid=notice]').last().locator('[data-testid=notice-action]', { hasText: label }).click() }
  async more(n) {
    await this.page.click(`[data-testid="chapter-more-${n}"]`)
    return (await this.page.locator('[role=menu] button').allTextContents()).join(', ')
  }
  dialog() { return this.page.evaluate(() => document.querySelector('#translation-file-dialog[open]')?.innerText.replace(/\s+/g, ' ') ?? '') }
  async drop(paths, [x, y] = [760, 560]) {
    const cdp = await this.page.context().newCDPSession(this.page)
    for (const type of ['dragEnter', 'dragOver', 'drop']) { await cdp.send('Input.dispatchDragEvent', { type, x, y, data: { items: [], files: paths, dragOperationsMask: 1 } }); await nap(100) }
  }
  marks() { return this.page.locator('.chapter-row:has([data-testid=chapter-translated]) .chapter-button, .source-chapter:has([data-testid=chapter-translated]) .source-chapter-open').evaluateAll((rows) => rows.map((row) => /\d+/.exec(row.textContent)[0]).join()) }
  close() { return this.app.close() }
}
const sent = () => readdirSync(SENT).sort()
const inside = (name) => readFileSync(join(SENT, name), 'utf8')
const files = (folder) => readdirSync(folder, { recursive: true }).map((name) => { const { size, mtimeMs } = statSync(join(folder, name)); return `${name} ${size} ${mtimeMs}` }).join('|')

const parts = []
const part = (name, run) => parts.push([name, run])

/* ---------- one person translates ---------- */
const mona = new Person('mona', { signedIn: true })
const MOON = join(mona.home, 'Manga of Mona', 'Paper Moon')
for (const n of [1, 2, 3]) mona.file(`Manga of Mona/Paper Moon/Chapter ${n} (scan of mona).cbz`, makeZip(pictures(n)))
mona.file('Books/The Quiet Harbour.epub', book('The Quiet Harbour', [1, 2]))
mona.file('Manga of Mona/Ink River/ch1.pdf', pdf(1))
mona.library([
  work('moon', 'Paper Moon', MOON, [1, 2, 3].map((n) => chapter(n, { file: `Chapter ${n} (scan of mona).cbz`, kind: 'zip' }))),
  work('ink', 'Ink River', join(mona.home, 'Manga of Mona', 'Ink River'), [chapter(1, { file: 'ch1.pdf', kind: 'pdf' })]),
  work('tower', 'Copper Tower', TOWER, [1, 2, 3, 4, 5].map((n) => chapter(n, { file: `${TOWER}chapter-${n}/` })), { web: { sourceId: SITE.id, url: TOWER, thumbnail: null, shelved: true, checkedAt: Date.now() } })
])

part('save', async () => {
  await mona.start()
  const { page } = mona
  await mona.read('Paper Moon', 1)
  await page.waitForSelector('#spread .page-host canvas')
  await mona.view()
  ok(await page.locator('#save-translation').count() === 0 && await page.isVisible('#open-translation'), 'without a translation there is only one to open')
  await page.click('#reader-view')
  await mona.translate()
  ok(await mona.lettered(), 'mona translates a chapter')
  await mona.view()
  ok(await page.isVisible('#save-translation') && await page.locator('#open-translation').count() === 0, 'then it can be saved')
  await nap(300)
  await shot(page, 'share-reader-save')
  await page.click('#save-translation')
  await mona.told(/^Saved: Paper Moon 1 Arabic\.mangatranslation Show in folder$/)
  await shot(page, 'share-saved')
  await page.click('#reader-view')
  const one = JSON.parse(inside('Paper Moon 1 Arabic.mangatranslation'))
  ok(one.chapters.length === 1 && one.chapters[0].pages === 8 && one.chapters[0].shapes.length === 8 && one.chapters[0].shapes[3] > 1.3, 'the file holds the chapter with the shapes of its pages')
  ok(one.chapters[0].lines['1'][0].text === 'مرحبا بك في الصفحة', 'and its lines')
  ok(one.names.length === 0, 'a name that is in no line stays at home')

  await mona.read('Paper Moon', 2)
  await page.waitForSelector('#spread .page-host canvas')
  await mona.translate()
  await mona.read('Paper Moon', 3)
  await page.waitForSelector('#spread .page-host canvas')
  await page.click('#translate')
  await page.waitForFunction(() => document.querySelector('#translate-note')?.dataset.note === 'working')
  await mona.open('Paper Moon')
  ok(await until(async () => await mona.marks() === '1,2,3', 30_000), `the list marks what is in Arabic, also a chapter that is finished while nobody reads it (${await mona.marks()})`)
  ok(/Save translation…, Remove translation$/.test(await mona.more(2)), 'a chapter offers its translation in its menu')
  await nap(250)
  await shot(page, 'share-chapter-menu')
  await page.keyboard.press('Escape')
  await page.click('[data-focus-key=work-more]')
  await nap(250)
  await shot(page, 'share-work-menu')
  await page.click('[data-testid=translations-save]')
  await page.waitForSelector('#translation-file-dialog .add-works')
  await nap(300)
  await shot(page, 'share-choose')
  ok(/Save 3 chapters/.test(await mona.dialog()), 'several chapters can be chosen, all at first')
  await page.click('[data-testid=translation-all]')
  ok(await page.isDisabled('#translation-file-dialog button[type=submit]'), 'or none, and then there is nothing to save')
  await page.click('[data-testid=translation-all]')
  await page.locator('#translation-file-dialog .check', { hasText: 'Chapter 1' }).click()
  await page.click('#translation-file-dialog button[type=submit]')
  await mona.told(/^Saved: Paper Moon 2-3 Arabic/)
  ok(await until(async () => await mona.dialog() === ''), 'the window closes by itself')

  await mona.read('Copper Tower', 4)
  await page.waitForFunction(() => [...document.querySelectorAll('.source-reader-image')].some((image) => image.naturalWidth > 0))
  await mona.translate()
  ok(await mona.lettered(), 'a chapter on a site')
  chaptersAsked = 0
  await mona.view('#save-translation')
  await mona.told(/^Saved: Copper Tower 4 Arabic/)
  ok(chaptersAsked === 0, 'the site is not asked for that')
  await page.click('#reader-view')
  const web = JSON.parse(inside('Copper Tower 4 Arabic.mangatranslation'))
  ok(web.chapters[0].url === `${TOWER}chapter-4/` && web.site.url === TOWER && web.chapters[0].shapes.every(Boolean), 'its file knows the address, and the shapes as well')

  await mona.read('Ink River', 1)
  await page.waitForSelector('#spread .page-host canvas')
  await mona.translate()
  await mona.view('#save-translation')
  await mona.told(/^Saved: Ink River 1 Arabic/)
  await page.click('#reader-view')
  ok(JSON.parse(inside('Ink River 1 Arabic.mangatranslation')).chapters[0].shapes.length === 4, 'a PDF, with the shapes of its pages')

  await mona.onSite('Harbour Novels', 'Harbour Lights')
  await page.locator('.source-chapter-open', { hasText: 'Chapter 2' }).click()
  await page.waitForSelector('#novel [data-n]')
  await page.click('#translate')
  ok(await mona.inArabic(), 'the chapter of a novel on a site')
  await page.waitForFunction(() => !document.querySelector('#translate.is-working'))
  await mona.view('#save-translation')
  await mona.told(/^Saved: Harbour Lights 2 Arabic/)
  await page.click('#reader-view')

  // A novel, added like a person does.
  await mona.app.evaluate((_electron, path) => { process.env.MANGA_SHELF_PICK_FILES = path }, join(mona.home, 'Books', 'The Quiet Harbour.epub'))
  await goHome(page)
  await page.click('#add')
  await page.click('[data-testid=choose-files]')
  await page.waitForSelector('[data-testid=scan-summary]')
  await page.click('#add-dialog button[type=submit]')
  await until(async () => await page.locator('.series-card:has-text("The Quiet Harbour")').count() === 1)
  await mona.open('The Quiet Harbour')
  await page.locator('[data-testid=novel-work] .chapter-button').nth(1).click()
  await page.waitForSelector('#novel [data-n]')
  await page.click('#translate')
  ok(await mona.inArabic(), 'and one out of a book')
  await page.waitForFunction(() => !document.querySelector('#translate.is-working'))
  await mona.view('#save-translation')
  await mona.told(/^Saved: The Quiet Harbour 2 Arabic/)
  await page.click('#reader-view')

  const all = sent().map(inside).join('\n')
  ok(sent().length === 6, `six files (${sent().join(', ')})`)
  ok(!/mona|scan of|\.cbz|\.epub|manga:|file:|\b[a-z]:[\\/]|claude|chatgpt|opus|balanced/i.test(all), 'nothing in them tells who made them, where, or with what')
  ok(!/base64|png|jpe?g/i.test(all), 'and there is no picture')
  await mona.close()
})

/* ---------- the other one reads ---------- */
const omar = new Person('omar', { signedIn: false })
const SHELF = join(omar.home, 'Shelf', 'moon')
const setUpOmar = () => {
  // The same scan in another size, a chapter with a page more, and one of another scan. Omar calls the work otherwise.
  omar.file('Shelf/moon/01.cbz', makeZip(pictures(1, { scale: 0.8 })))
  omar.file('Shelf/moon/02.cbz', makeZip(pictures(2)))
  omar.file('Shelf/moon/03.cbz', makeZip(pictures(3, { pages: 9 })))
  omar.file('Shelf/harbour/All of it.epub', book('Harbour', [7, 1, 2]))
  omar.file('Shelf/ink/Ink River - Chapter 1.pdf', pdf(1))
  omar.library([
    work('moon', 'Paper Moon!', SHELF, [1, 2, 3].map((n) => chapter(n, { file: `0${n}.cbz`, kind: 'zip' }))),
    work('ink', 'Ink River', join(omar.home, 'Shelf', 'ink'), [chapter(1, { file: 'Ink River - Chapter 1.pdf', kind: 'pdf' })]),
    work('other', 'Glass Garden', join(omar.home, 'Shelf', 'garden'), [chapter(1, { file: '01.cbz', kind: 'zip' })])
  ])
}
const FILE = (name) => join(SENT, `${name} Arabic.mangatranslation`)

part('files', async () => {
  setUpOmar()
  const before = files(join(omar.home, 'Shelf'))
  await omar.start()
  const { page } = omar

  await omar.read('Paper Moon!', 1)
  await page.waitForSelector('#spread .page-host canvas')
  await page.click('#translate')
  await page.waitForSelector('[data-testid=translate-setup]')
  await nap(300)
  await shot(page, 'share-note')
  await omar.pick(FILE('Paper Moon 1'))
  await page.click('#translate-from-file')
  ok(await omar.lettered(), 'omar has no program, opens the file from the note and reads the chapter in Arabic')
  ok(omar.asked() === 0, 'and nothing was asked for')
  await omar.told(/^Paper Moon!: chapter 1 is in Arabic now\. Undo$/)
  ok(!(await page.isVisible('#translate-note')), 'the note is gone')
  await nap(300)
  await shot(page, 'share-reader-opened')
  await omar.answer('Undo')
  ok(await until(async () => await page.locator('#spread .page-translate canvas').count() === 0), 'Undo takes it away again')
  await omar.view('#open-translation')
  ok(await omar.lettered(), 'and the options of the page bring it back')
  await page.keyboard.press('t')
  ok(await until(async () => await page.locator('#spread .page-translate canvas').count() === 0), 'T shows the original')
  await page.keyboard.press('t')
  await omar.lettered()

  // Nobody is signed in: making it again must not cost the translation that is there.
  await omar.view('#translate-again')
  await page.waitForSelector('[data-testid=translate-setup]')
  await page.click('#translate-note button:has-text("Close")')
  ok(await omar.lettered(), '"Translate again" without a program leaves it alone')

  await goHome(page)
  await omar.drop([FILE('Paper Moon 2-3')])
  await page.waitForSelector('[data-testid=translation-result]')
  await nap(300)
  await shot(page, 'share-result')
  ok(/Chapter 2 is in Arabic now\. Chapter 3 9 pages here, 8 in the file/.test(await omar.dialog()), `dropped on Home: what fits is there, and what does not is said (${await omar.dialog()})`)
  await page.click('#translation-file-dialog button:has-text("Read")')
  ok(await omar.lettered() && await page.textContent('#reader-title') === 'Chapter 2', 'Read opens the chapter')
  await page.keyboard.press('n')
  await page.waitForFunction(() => document.querySelector('#reader-title').textContent === 'Chapter 3')
  await nap(800)
  const [without, open] = [await page.locator('#spread .page-translate[data-state=none]').count(), (await page.getAttribute('#spread', 'data-pages')).split(',').length]
  ok(without === open, `the one with other pages has none (${without} of ${open} pages)`)

  await omar.open('Paper Moon!')
  ok(await until(async () => await omar.marks() === '1,2'), `the list marks them (${await omar.marks()})`)
  await nap(300)
  await shot(page, 'share-list')
  await omar.more(2)
  await page.click('[data-testid=translation-remove]')
  await omar.told(/^The translation of chapter 2 was removed\. Undo$/)
  ok(await until(async () => await omar.marks() === '1'), 'one from somebody else is taken out like any other')
  await omar.answer('Undo')
  ok(await until(async () => await omar.marks() === '1,2'), 'and back again')
  await omar.read('Ink River', 1)
  await page.waitForSelector('#spread .page-host canvas')
  await omar.pick(FILE('Ink River 1'))
  await omar.view('#open-translation')
  ok(await omar.lettered(), 'a PDF goes by the sizes of its pages')
  ok(files(join(omar.home, 'Shelf')) === before, 'nothing in the manga folders changed')

  // The app is closed and opened again.
  await omar.close()
  await omar.start()
  await omar.read('Paper Moon!', 1)
  ok(await omar.lettered(), 'after a restart it is still there')
  await omar.close()
})

part('site', async () => {
  if (!existsSync(join(omar.data, 'library.json'))) setUpOmar()
  await omar.start()
  const { page } = omar
  await omar.drop([FILE('Copper Tower 4')])
  await omar.told(/^Copper Tower: chapter 4 is in Arabic now\. Undo Read$/)
  await shot(page, 'share-dropped')
  await omar.onSite()
  ok(await until(async () => await omar.marks() === '4'), `the page of a work nobody has opened marks the chapter (${await omar.marks()})`)
  await page.locator('.source-chapter-open', { hasText: 'Chapter 4' }).click({ button: 'right' })
  ok(/Save translation…, Remove translation$/.test((await page.locator('[role=menu] button').allTextContents()).join(', ')), 'where its translation can be taken out again')
  await page.keyboard.press('Escape')
  await nap(300)
  await shot(page, 'share-site')
  const inSmall = async (name) => {
    await omar.size([1100, 700])
    await nap(500)
    await shot(page, name)
    const [button, width] = await page.evaluate(() => { const { left, right, width } = document.querySelector('[data-focus-key=work-more]').getBoundingClientRect(); return [[left, right, width], innerWidth] })
    ok(button[2] > 20 && button[0] >= 0 && button[1] <= width, 'the menu is whole in a small window, too')
    await omar.size([1500, 940])
    await nap(300)
  }
  await inSmall('share-site-small')
  await page.locator('.source-chapter-open', { hasText: 'Chapter 4' }).click()
  ok(await omar.lettered(), 'and its first page is in Arabic at once')
  await nap(400)
  await shot(page, 'share-site-reader')
  ok(omar.asked() === 0, 'nothing was asked for')
  // Dropped on the reader: it is a translation, and no comic to add.
  await page.keyboard.press('n')
  await page.waitForFunction(() => document.querySelector('#source-reader-title').textContent === 'Chapter 5')
  await omar.drop([FILE('Copper Tower 4'), join(SHELF, '01.cbz')])
  await omar.told(/^Copper Tower: you have this translation already\.$/)
  ok(await page.locator('#add-dialog[open]').count() === 0, 'a comic that is dropped with it on the reader is left alone, as before')
  await omar.open('Paper Moon!')
  await inSmall('share-work-small')
  await omar.close()
})

/* ---------- the site has put the chapters at other addresses, and the list here knows them by those ---------- */
const lena = new Person('lena', { signedIn: false })
part('renamed', async () => {
  renamed = '-again'
  lena.library([work('tower', 'Copper Tower', TOWER, [1, 2, 3, 4, 5].map((n) => chapter(n, { file: `${TOWER}chapter-${n}-again/` })), { web: { sourceId: SITE.id, url: TOWER, thumbnail: null, shelved: true, checkedAt: Date.now() } })])
  await lena.start()
  await lena.drop([FILE('Copper Tower 4')])
  ok(await until(async () => /Nothing was changed\. Chapter 4 open the chapter first, then this file/.test(await lena.dialog())), `nobody is told that it is in Arabic (${await lena.dialog()})`)
  await lena.page.keyboard.press('Escape')
  await lena.read('Copper Tower', 4)
  await lena.page.waitForFunction(() => [...document.querySelectorAll('.source-reader-image')].some((image) => image.naturalWidth > 0))
  await lena.drop([FILE('Copper Tower 4')])
  ok(await lena.lettered(), 'open in the reader, the chapter shows that it has the same pages')
  await lena.close()
  renamed = ''
})

part('novel', async () => {
  if (!existsSync(join(omar.data, 'library.json'))) setUpOmar()
  await omar.start()
  const { page } = omar
  await omar.app.evaluate((_electron, path) => { process.env.MANGA_SHELF_PICK_FILES = path }, join(omar.home, 'Shelf', 'harbour', 'All of it.epub'))
  await page.click('#add')
  await page.click('[data-testid=choose-files]')
  await page.waitForSelector('[data-testid=scan-summary]')
  await page.fill('#add-dialog input[name=title]', 'My harbour')
  await page.click('#add-dialog button[type=submit]')
  await until(async () => await page.locator('.series-card:has-text("My harbour")').count() === 1)

  // Nothing says that it is this work. On Home it is asked for; on the page of the work it is this one.
  await omar.drop([FILE('The Quiet Harbour 2')])
  await page.waitForSelector('[data-testid=translation-which]')
  await nap(300)
  await shot(page, 'share-which')
  ok(await page.locator('[data-testid=translation-work]').allTextContents().then((works) => works.length === 1 && /^My harbour/.test(works[0])), 'a novel is only looked for among the novels')
  await page.keyboard.press('Escape')
  await omar.open('My harbour')
  // At first a file of somebody who stopped on the way.
  const raw = JSON.parse(inside('The Quiet Harbour 2 Arabic.mangatranslation'))
  raw.chapters[0].text = Object.fromEntries(Object.entries(raw.chapters[0].text).slice(0, 5))
  await omar.pick(put(join(BASE, 'part.mangatranslation'), JSON.stringify(raw)))
  await page.click('[data-focus-key=work-more]')
  await page.click('[data-testid=translation-open]')
  await omar.told(/^My harbour: a part of chapter 2: Night 2 is in Arabic now\. Undo Read$/)
  ok(await until(async () => /^Arabic \d\d%$/.test(await page.textContent('[data-testid=chapter-translated]'))), `the list says how much of it is there (${await page.textContent('[data-testid=chapter-translated]')})`)
  await omar.pick(FILE('The Quiet Harbour 2'))
  await page.click('[data-focus-key=work-more]')
  await page.click('[data-testid=translation-open]')
  await omar.told(/^My harbour: chapter 2: Night 2 is in Arabic now\. Undo Read$/)
  ok(await until(async () => await omar.marks() === '2'), `the chapter is found by its paragraphs, though it is the third in this book (${await omar.marks()})`)
  await nap(300)
  await shot(page, 'share-novel')
  await omar.answer('Read')
  ok(await omar.inArabic(), 'and is read in Arabic from its first line to its last')
  ok(await page.isDisabled('#translate') === false && await page.getAttribute('#translate', 'title') === 'Show original (T)', 'the button knows that it is complete')
  await shot(page, 'share-novel-reader')

  await goHome(page)
  await omar.drop([FILE('Harbour Lights 2')])
  await omar.told(/^Harbour Lights: chapter 2 is in Arabic now\. Undo Read$/)
  await omar.onSite('Harbour Novels', 'Harbour Lights')
  ok(await until(async () => await omar.marks() === '2'), 'a novel on a site nobody has opened marks its chapter')
  await page.locator('.source-chapter-open', { hasText: 'Chapter 2' }).click()
  ok(await omar.inArabic(), 'which opens in Arabic')
  await omar.view('#open-translation').catch(() => {})
  ok(await page.locator('#open-translation').count() === 0 && await page.isVisible('#save-translation'), 'and can be handed on to the next one')
  await page.click('#reader-view')
  await goHome(page)
  ok(omar.asked() === 0, 'nothing was asked for')
  await omar.close()
})

part('doors', async () => {
  setUpOmar()
  rmSync(join(omar.data, 'translations'), { recursive: true, force: true })
  await omar.start()
  const { page } = omar
  await omar.drop([FILE('Paper Moon 1'), FILE('Paper Moon 2-3')])
  await page.waitForSelector('[data-testid=translation-result]', { timeout: 30_000 * Math.min(SLOW, 4) })
  ok(/chapter 1 is in Arabic now/.test(await omar.notice()) && /Chapter 2 is in Arabic now/.test(await omar.dialog()), 'two files that are dropped together come one after the other')
  await page.click('#translation-file-dialog button:has-text("Undo")')
  await omar.app.evaluate((_electron, path) => { process.env.MANGA_SHELF_PICK_FILES = path }, FILE('Copper Tower 4'))
  await page.click('#add')
  await page.click('[data-testid=choose-files]')
  await omar.told(/^Copper Tower: chapter 4 is in Arabic now/)
  ok(await page.locator('#add-dialog[open]').count() === 0, 'chosen under Add it is opened, and nothing is added')
  await omar.pick(FILE('Ink River 1'))
  await page.click('[data-testid=topbar-settings]')
  await page.click('[data-testid=settings-translation]')
  await nap(400)
  await shot(page, 'share-settings')
  await page.click('[data-testid=settings-open-translation]')
  await omar.told(/^Ink River: chapter 1 is in Arabic now/)
  await omar.open('Paper Moon!')
  ok(await until(async () => await omar.marks() === '1'), 'Undo in the window took back what it had added, and nothing else')

  // A friend sends the chapter as well.
  const tower = omar.file('Mail/Copper Tower/Copper Tower - Chapter 4.cbz', makeZip(pictures(4)))
  await goHome(page)
  await omar.drop([FILE('Copper Tower 4'), tower])
  await page.waitForSelector('[data-testid=scan-summary]')
  await nap(1200)
  ok(await page.locator('[data-testid=notice]', { hasText: 'you have this translation already' }).count() === 0 && await omar.dialog() === '', 'dropped together with its chapter, the translation waits')
  if (await page.locator('[data-testid=find-online]').count()) await page.uncheck('[data-testid=find-online]')
  await page.click('#add-dialog button[type=submit]')
  await omar.told(/^Copper Tower: chapter 4 is in Arabic now\. Undo Read$/)
  await omar.open('Copper Tower')
  // A work of a single file may have no list: then the line about the work says it.
  ok(await until(async () => await omar.marks() === '4' || /Arabic/.test(await page.textContent('#shelf-count'))), 'and belongs to the chapter once that is on the shelf')
  await omar.close()
})

part('explorer', async () => {
  setUpOmar()
  rmSync(join(omar.data, 'translations'), { recursive: true, force: true })
  await omar.start([FILE('Paper Moon 1')])
  await omar.told(/^Paper Moon!: chapter 1 is in Arabic now\. Undo Read$/)
  ok(await omar.page.locator('dialog[open]').count() === 0 && await omar.page.locator('.series-card').count() > 0, 'a double click on the file starts the app, and Home says what came')
  await nap(800)
  await omar.given([FILE('Ink River 1')])
  await omar.told(/^Ink River: chapter 1 is in Arabic now\. Undo Read$/)
  ok(omar.app.windows().length === 1, 'while the app runs, it takes the file as well')
  // A chapter that is not in the library, together with its translation.
  const tower = omar.file('Mail/Copper Tower - Chapter 4.cbz', makeZip(pictures(4)))
  await nap(800)
  await omar.given([FILE('Copper Tower 4'), tower])
  ok(await omar.lettered() && /Chapter 4/.test(await omar.page.textContent('#reader-title')), 'opened together with its chapter, the reader shows it in Arabic')
  await nap(400)
  await shot(omar.page, 'share-explorer')
  ok(JSON.parse(readFileSync(join(omar.data, 'library.json'), 'utf8')).series.every(({ title }) => title !== 'Copper Tower'), 'and nothing joined the library')
  await omar.close()
})

/* ---------- somebody who has neither the work nor the site ---------- */
const nora = new Person('nora', { signedIn: false })
part('strangers', async () => {
  nora.sites([])
  await nora.start()
  await nora.drop([FILE('Copper Tower 4')])
  await until(async () => (await nora.dialog()) !== '')
  await nap(300)
  await shot(nora.page, 'share-unknown-site')
  ok(/^Copper Tower × From fake-site\.com, which is not one of your sites\. Open sites$/.test(await nora.dialog()), `with an empty library nora is told where it is from (${await nora.dialog()})`)
  await nora.page.keyboard.press('Escape')
  await nora.drop([FILE('Paper Moon 1')])
  ok(await until(async () => /^Paper Moon × It is not in your library\. Add the same files first, then open this one again\. Close$/.test(await nora.dialog())), `or that it is not there (${await nora.dialog()})`)
  await nora.close()

  // The site under the name of an address it once had.
  nora.sites([{ ...SITE, id: 'custom:once-called.com', name: 'Moved Site' }])
  await nora.start()
  await nora.drop([FILE('Copper Tower 4')])
  await nora.told(/^Copper Tower: chapter 4 is in Arabic now\. Undo Read$/)
  await nora.onSite('Moved Site')
  ok(await until(async () => await nora.marks() === '4'), 'on the same site it fits at once, whatever the site is called there')
  await nora.close()

  // The same work as files: nobody has the site, and the shapes of its pages went along.
  nora.sites([])
  for (const n of [4, 5]) nora.file(`Shelf/Copper Tower ${n}.cbz`, makeZip(pictures(n, { scale: 0.7 })))
  nora.library([work('tower', 'Copper Tower', join(nora.home, 'Shelf'), [4, 5].map((n) => chapter(n, { file: `Copper Tower ${n}.cbz`, kind: 'zip' })))])
  await nora.start()
  await nora.drop([FILE('Copper Tower 4')])
  await nora.told(/^Copper Tower: chapter 4 is in Arabic now\. Undo Read$/)
  await nora.answer('Read')
  ok(await nora.lettered() && await nora.page.locator('#reader-title').count() === 1, 'a translation made on a site is read over files')
  await nora.close()
})

part('own', async () => {
  // Omar has translated page 1 himself; mona's file says something else there, and has the other pages, too.
  const own = join(SENT, 'own.mangatranslation')
  const raw = JSON.parse(inside('Paper Moon 1 Arabic.mangatranslation'))
  raw.chapters[0].lines = { 1: [{ box: [0.3, 0.3, 0.7, 0.4], text: 'سطر من عندي' }] }
  writeFileSync(own, JSON.stringify(raw))
  setUpOmar()
  rmSync(join(omar.data, 'translations'), { recursive: true, force: true })
  await omar.start()
  const { page } = omar
  const kept = () => readdirSync(join(omar.data, 'translations')).filter((name) => /^[a-f0-9]{40}\.json$/.test(name)).map((name) => JSON.parse(readFileSync(join(omar.data, 'translations', name), 'utf8')).pages)
  await omar.drop([own])
  await omar.told(/^Paper Moon!: a part of chapter 1 is in Arabic now\. Undo Read$/)
  await omar.open('Paper Moon!')
  ok(await until(async () => await page.locator('[data-testid=chapter-translated]').allTextContents().then((marks) => marks.join() === 'Arabic 1/8')), 'a chapter with one page of eight is marked as that')
  await nap(300)
  await shot(page, 'share-part')
  await goHome(page)
  await omar.drop([FILE('Paper Moon 1')])
  await page.waitForSelector('[data-testid=translation-clash]')
  await nap(300)
  await shot(page, 'share-clash')
  ok(/You have a translation of chapter 1 already\. Keep mine Replace mine/.test(await omar.dialog()), 'a translation that is there is asked about')
  ok(Object.keys(kept()[0]).join() === '1', 'and nothing has changed yet')
  await page.keyboard.press('Escape')
  await nap(500)
  ok(Object.keys(kept()[0]).join() === '1', 'nor when the question is closed')
  await omar.drop([FILE('Paper Moon 1')])
  await page.click('[data-testid=translation-keep]')
  await until(() => Object.keys(kept()[0]).length === 8)
  ok(kept()[0][1][0].text === 'سطر من عندي' && Object.keys(kept()[0]).length === 8, 'Keep mine keeps it, and takes the pages that were missing')
  await omar.drop([FILE('Paper Moon 1')])
  await page.click('[data-testid=translation-replace]')
  await page.waitForSelector('#translation-file-dialog[open]', { state: 'detached' })
  ok(await until(() => kept()[0][1][0].text === 'مرحبا بك في الصفحة'), 'Replace mine takes the other one')
  await omar.answer('Undo')
  ok(await until(() => kept()[0][1][0].text === 'سطر من عندي'), 'and Undo gives the own one back')
  await omar.close()
})

part('broken', async () => {
  if (!existsSync(join(omar.data, 'library.json'))) setUpOmar()
  const whole = inside('Paper Moon 1 Arabic.mangatranslation')
  const raw = () => JSON.parse(whole)
  const write = (name, text) => put(join(BASE, 'broken', `${name}.mangatranslation`), text)
  const other = raw(); other.title = 'Nobody knows this'; other.also = []
  const evil = raw()
  evil.title = '<img src=x onerror="window.__bad=1">Paper Moon'
  evil.also = ['Paper Moon']
  evil.chapters[0].lines['1'] = [{ box: [0.1, 0.1, 0.9, 0.3], text: '<script>window.__bad=1</script>' }, ...Array.from({ length: 5000 }, () => ({ box: [0, 0, 1, 1], text: 'سطر' }))]
  await omar.start()
  const { page } = omar
  const says = async (path, words, label) => {
    await omar.drop([path])
    ok(await until(async () => words.test(await omar.dialog())), `${label}: ${await omar.dialog()}`)
    await page.keyboard.press('Escape')
    await until(async () => await omar.dialog() === '')
  }
  await says(write('picture', paper(40, 40)), /This is not a Manga Shelf translation/, 'something else')
  await says(write('cut', whole.slice(0, whole.length / 2)), /This file is damaged/, 'one that was cut off')
  await says(write('newer', JSON.stringify({ ...raw(), version: 2 })), /A newer Manga Shelf made this file/, 'one of a newer version')
  await says(write('empty', JSON.stringify({ ...raw(), chapters: [] })), /There is no translation in this file/, 'one without a line')
  await says(write('large', `${whole}${' '.repeat(33 * 1024 * 1024)}`), /This is not a Manga Shelf translation/, 'one that is far too large')
  await says(write('unknown', JSON.stringify(other)), /Which series in your library is it\?/, 'one for a work nobody knows')
  await omar.drop([write('evil', JSON.stringify(evil))])
  await until(async () => /chapter 1/.test(await omar.notice()) || (await omar.dialog()) !== '')
  if (await page.locator('[data-testid=translation-replace]').count()) await page.click('[data-testid=translation-replace]')
  await omar.read('Paper Moon!', 1)
  ok(await omar.lettered(), 'one that covers its page 5,000 times is drawn all the same')
  ok(await page.evaluate(() => window.__bad === undefined && !document.querySelector('.notice img, .notice script')), 'and what is written in it is only text')
  await omar.close()
})

const nina = new Person('nina', { signedIn: false })
/** Remembers what is drawn on canvases as words, with the direction they are drawn in. */
const watchLettering = (page) => page.evaluate(() => {
  window.__drawn = []
  if (window.__watching) return
  window.__watching = true
  const fill = CanvasRenderingContext2D.prototype.fillText
  CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...rest) { window.__drawn.push({ text: String(text), direction: this.direction }); return fill.call(this, text, x, y, ...rest) }
})

part('english', async () => {
  const stored = (person) => readdirSync(join(person.data, 'translations')).filter((name) => /^[a-f0-9]{40}\.json$/.test(name)).map((name) => [name, readFileSync(join(person.data, 'translations', name), 'utf8')])
  const monaArabic = stored(mona)
  const arabicFile = inside('Paper Moon 1 Arabic.mangatranslation')
  await mona.start()
  let { page } = mona
  await page.evaluate(() => window.mangaShelf.setTranslatePrefs({ language: 'en' }))
  await mona.read('Paper Moon', 1)
  await page.waitForSelector('#spread .page-host canvas')
  await watchLettering(page)
  const askedBefore = mona.asked()
  await mona.translate()
  ok(await mona.lettered(), 'mona translates the chapter into English too')
  const enDrawn = await page.evaluate(() => window.__drawn)
  ok(enDrawn.some((entry) => entry.direction === 'ltr' && /TOKIO/.test(entry.text) && entry.text === entry.text.toUpperCase()) && enDrawn.filter((entry) => /[A-Za-z]/.test(entry.text)).every((entry) => entry.direction === 'ltr'), `and its English is lettered left to right, in capitals (${enDrawn.map((entry) => entry.text).join('|')})`)
  ok(await page.evaluate(() => window.mangaShelf.getWorkNames('Paper Moon', 'en')).then((list) => list.some((entry) => entry.name === 'Tokio' && entry.written === 'Tokio')), 'the English names book has the name of the chapter')
  await mona.view('#save-translation')
  await mona.told(/^Saved: Paper Moon 1 English\.mangatranslation Show in folder$/)
  const english = JSON.parse(inside('Paper Moon 1 English.mangatranslation'))
  ok(english.language === 'en' && english.chapters.length === 1 && english.chapters[0].lines['1'].every((line) => line.text === 'Where is Tokio? Tell Tokio'), 'the English file says its language, and keeps its lines in English')
  ok(english.names.length === 1 && english.names[0].name === 'Tokio' && english.names[0].english === 'Tokio' && !('arabic' in english.names[0]), 'with its names under the English key')
  ok(inside('Paper Moon 1 Arabic.mangatranslation') === arabicFile, 'the Arabic file is as it was')
  ok(monaArabic.every(([name, text]) => readFileSync(join(mona.data, 'translations', name), 'utf8') === text), 'the Arabic translation in her data is untouched')
  await page.evaluate(() => { window.__drawn = []; return window.mangaShelf.setTranslatePrefs({ language: 'ar' }) })
  await page.waitForFunction(() => window.__drawn.some((entry) => entry.direction === 'rtl' && /[\u0600-\u06FF]/.test(entry.text)), null, { timeout: 15_000 })
  ok(await mona.lettered(), 'back in Arabic the same chapter shows its Arabic translation')
  ok(mona.asked() === askedBefore + 1, 'and nothing more was asked for')
  ok(monaArabic.every(([name, text]) => readFileSync(join(mona.data, 'translations', name), 'utf8') === text), 'which is untouched')
  await mona.close()

  setUpOmar()
  rmSync(join(omar.data, 'translations'), { recursive: true, force: true })
  await omar.start()
  page = omar.page
  await watchLettering(page)
  await goHome(page)
  await omar.drop([FILE('Paper Moon 1')])
  await omar.told(/^Paper Moon!: chapter 1 is in Arabic now\. Undo Read$/)
  await omar.read('Paper Moon!', 1)
  await page.waitForSelector('#spread .page-host canvas')
  await omar.lettered()
  ok((await page.evaluate(() => window.__drawn)).some((entry) => entry.direction === 'rtl' && /[\u0600-\u06FF]/.test(entry.text)), 'omar reads it in Arabic')
  await goHome(page)
  await omar.drop([join(SENT, 'Paper Moon 1 English.mangatranslation')])
  await omar.told(/^This is a translation into English\. Paper Moon!: chapter 1 is in English now\. Undo Read$/)
  await omar.read('Paper Moon!', 1)
  await page.waitForSelector('#spread .page-host canvas')
  await page.evaluate(() => { window.__drawn = [] })
  await page.evaluate(() => window.mangaShelf.setTranslatePrefs({ language: 'en' }))
  await page.waitForFunction(() => window.__drawn.some((entry) => entry.direction === 'ltr' && /TOKIO/.test(entry.text) && entry.text === entry.text.toUpperCase()), null, { timeout: 15_000 })
  ok(await omar.lettered(), 'in English the chapter from the file is lettered left to right')
  await omar.open('Paper Moon!')
  await page.waitForSelector('[data-testid=names-book] .novel-name')
  ok((await page.textContent('#names-title')) === 'Names in English', 'the English names of the file are on the page of the work')
  await page.fill('[data-testid=names-book] input[aria-label="Tokio in English"]', 'Tokyo')
  await page.keyboard.press('Enter')
  await until(async () => (await page.evaluate(() => window.mangaShelf.getWorkNames('Paper Moon!', 'en'))).some((entry) => entry.name === 'Tokio' && entry.written === 'Tokyo'))
  await page.evaluate(() => { window.__drawn = [] })
  await omar.read('Paper Moon!', 1)
  await page.waitForSelector('#spread .page-host canvas')
  await page.waitForFunction(() => window.__drawn.some((entry) => entry.direction === 'ltr' && /TOKYO/.test(entry.text) && entry.text === entry.text.toUpperCase()) && window.__drawn.every((entry) => !/TOKIO/.test(entry.text)), null, { timeout: 15_000 })
  ok(true, 'a name corrected in the English book is corrected in the chapter of the file')
  await page.evaluate(() => { window.__drawn = []; return window.mangaShelf.setTranslatePrefs({ language: 'ar' }) })
  await page.waitForFunction(() => window.__drawn.some((entry) => entry.direction === 'rtl' && /[\u0600-\u06FF]/.test(entry.text)), null, { timeout: 15_000 })
  ok(await omar.lettered(), 'back in Arabic the chapter shows its Arabic translation from the other file')
  ok(omar.asked() === 0, 'and nothing was asked for')
  await omar.close()

  nina.sites([])
  await nina.start()
  await nina.drop([join(SENT, 'Paper Moon 1 English.mangatranslation')])
  ok(await until(async () => /^Paper Moon × This is a translation into English\. It is not in your library\. Add the same files first, then open this one again\./.test(await nina.dialog())), `the window that opens it says that it is an English one: ${await nina.dialog()}`)
  await nina.close()
})

const wanted = process.argv.slice(2)
try {
  for (const [name, run] of parts) {
    if (wanted.length && !wanted.includes(name)) continue
    console.log(`--- ${name}`)
    await run()
  }
} finally {
  await mona.app?.close().catch(() => {})
  await omar.app?.close().catch(() => {})
  await nora.app?.close().catch(() => {})
  await lena.app?.close().catch(() => {})
  await nina.app?.close().catch(() => {})
  server.close()
}
ok(errors.length === 0, `no page errors (${errors.join('; ')})`)
