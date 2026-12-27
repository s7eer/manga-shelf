// The parts of the app together, on the roads a person takes: a library from 1.9.3 that learns what it was missing, books
// from files, a novel of a site, a manhwa from files and from a site, a download beside a work of almost the same name,
// reading without a connection, light mode, and every screen in a small window. The sites are played by
// together-sites.mjs, the translator by a stand-in, and Windows has an English voice that says nothing. Nothing leaves this computer.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { epubFiles, windows1256 } from '../fixtures/books.ts'
import { makePlain7z, makeRar5 } from '../fixtures/archives.ts'
import { ARABIC, ENGLISH } from '../fixtures/novel-story.mjs'
import { makePng, makeZip } from './fixtures.mjs'
import { chooseSite as chooseSiteOn, goHome, launchApp, openAddSite, openSeriesSettings, openSettings, ROOT, shot } from './harness.mjs'
import { HAZELWOOD, LARKSPUR, larkName } from './made-up-sites.mjs'
import { KNIGHT, LETTERS, NOVEL, paper, piece, startSites } from './together-sites.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const nap = (ms) => new Promise((done) => setTimeout(done, ms))
const until = async (check, ms = 20_000) => { for (const end = Date.now() + ms; Date.now() < end;) { try { if (await check()) return true } catch { /* not there yet */ } await nap(100) } return false }
const near = (a, b, room = 2) => Math.abs(a - b) <= room

const BASE = resolve(ROOT, '.tmp/together')
const DATA = join(BASE, 'userdata')
const FILES = join(BASE, 'files')
const DOWNLOADS = join(BASE, 'downloads')
const INBOX = join(BASE, 'inbox')
rmSync(BASE, { recursive: true, force: true })
for (const folder of [DATA, FILES, DOWNLOADS, INBOX]) mkdirSync(folder, { recursive: true })
const put = (path, bytes) => { mkdirSync(join(path, '..'), { recursive: true }); writeFileSync(path, bytes); return path }

/* ---------- the files a person has ---------- */
const lines = (arabic, from, count) => Array.from({ length: count }, (_, index) => { const all = arabic ? ARABIC : ENGLISH; return all[(from + index) % all.length] })
const html = (list) => list.map((line) => `<p>${line.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>`).join('\n')
const harbour = (volume) => makeZip(epubFiles({
  title: `The Quiet Harbour, Vol. ${volume}`, version: 3, cover: 'images/cover.png',
  pictures: [{ file: 'images/cover.png', data: makePng(300, 450, volume === 1 ? [30, 60, 110] : [110, 50, 40]) }, { file: 'images/map.png', data: makePng(900, 560, [90, 120, 80]) }],
  pages: [{ file: 'cover.xhtml', html: '<img src="images/cover.png"/>' }, ...[1, 2, 3].map((n) => ({ file: `c${n}.xhtml`, html: `<h1>Chapter ${n}: A Night Without Wind</h1>${html(lines(false, n * 3, 24))}${n === 1 ? '<p><img src="images/map.png" alt="The harbour"/></p>' : ''}${html(lines(false, n * 5, 40))}` }))],
  contents: [['Cover', 'cover.xhtml'], ...[1, 2, 3].map((n) => [`Chapter ${n}: A Night Without Wind`, `c${n}.xhtml`])]
}))
const HARBOUR = [1, 2].map((volume) => put(join(FILES, 'books', `The Quiet Harbour v0${volume}.epub`), harbour(volume)))
const LETTERS_HOME = put(join(FILES, 'texts', 'Letters Home.txt'), [1, 2, 3].map((n) => `Chapter ${n}\n\n${lines(false, n * 2, 25).join('\n\n')}\n\n`).join(''))
const WINTER = put(join(FILES, 'texts', 'رسائل الشتاء.txt'), windows1256([1, 2, 3].map((n) => `الفصل ${n}\r\n\r\n${lines(true, n * 2, 25).join('\r\n\r\n')}\r\n\r\n`).join('')))
const GULF = join(FILES, 'منارة الخليج')
put(join(GULF, 'منارة الخليج.epub'), makeZip(epubFiles({
  title: 'منارة الخليج', language: 'ar', version: 3, cover: 'cover.png', pictures: [{ file: 'cover.png', data: makePng(300, 450, [20, 100, 100]) }],
  pages: [1, 2, 3].map((n) => ({ file: `p${n}.xhtml`, html: `<h1>الفصل ${n}: ليلة بلا ريح</h1>${html(lines(true, n * 4, 30))}` })), contents: [1, 2, 3].map((n) => [`الفصل ${n}: ليلة بلا ريح`, `p${n}.xhtml`])
})))
const TOWER = join(FILES, 'Iron Tower')
let height = 0
const strip = (...sizes) => sizes.map(([width, tall], index) => { height += tall; return { name: `${String(index + 1).padStart(3, '0')}.png`, data: piece(width, tall, height - tall) } })
put(join(TOWER, 'Chapter 1.cbr'), makeRar5(strip([800, 2400], [800, 3000], [690, 1600]).map((page) => ({ ...page, packed: true }))))
put(join(TOWER, 'Chapter 2.cb7'), makePlain7z(strip([800, 2600], [800, 2800])))
put(join(TOWER, 'Chapter 3.cbz'), makeZip(strip([800, 2600], [800, 2800], [800, 2000])))
const MOON = join(FILES, 'Paper Moon')
for (const n of [1, 2]) put(join(MOON, `Chapter ${n}.cbz`), makeZip(Array.from({ length: 8 }, (_, index) => ({ name: `${index + 1}.png`, data: paper(700, 1000, [236 - n * 8, 232, 222 - index * 4]) }))))
const page1 = paper(700, 1000)
for (const n of [1, 2, 3]) for (const page of [1, 2, 3]) put(join(INBOX, 'Silver Road re', `Chapter ${n}`, `${page}.png`), page1)

/* ---------- the library 1.9.3 left behind ---------- */
const DAY = 24 * 60 * 60_000
const old = Date.now() - 20 * DAY
const chapter = (key, more) => ({ key: String(key), number: Number(key), label: `Chapter ${key}`, variants: [], ...more })
writeFileSync(join(DATA, 'library.json'), JSON.stringify({
  version: 1,
  series: [
    { id: 'knight', title: 'Silver Knight', rootPath: KNIGHT, volumeMap: [0, 0, 10, 10, 10], volumeMapSource: 'known', spreadOffset: false, readingDirection: 'rtl', addedAt: old,
      // One chapter for each number: 1.9.3 left fifteen of the lettered ones out.
      chapters: Array.from({ length: 31 }, (_, n) => chapter(n, { file: `${KNIGHT}${n ? n : '0a'}/`, ...(n === 12 ? { pageCount: 4 } : {}) })),
      web: { sourceId: 'hazelwood', url: KNIGHT, thumbnail: 'https://hazelwood.example/covers/3.png', shelved: true, checkedAt: old } },
    { id: 'moon', title: 'Paper Moon', rootPath: MOON, volumeMap: null, spreadOffset: true, readingDirection: 'rtl', addedAt: old, aliases: ['Moon of Paper'], preferredVariants: { 1: null },
      chapters: [1, 2].map((n) => chapter(n, { file: `Chapter ${n}.cbz`, kind: 'zip', pageCount: 8, widePages: [] })) },
    { id: 'road-re', title: 'Silver Road:re', rootPath: join(INBOX, 'Silver Road re'), volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: old,
      downloadSource: { folder: INBOX, layout: 'series', name: 'Silver Road re' }, chapters: [1, 2, 3].map((n) => chapter(n, { file: `Chapter ${n}`, kind: 'images', pageCount: 3, widePages: [] })), newChapters: ['3'] }
  ],
  progress: {
    knight: { chapterKey: '12', page: 3, variant: null, updatedAt: old + 3000 }, moon: { chapterKey: '1', page: 4, variant: null, updatedAt: old + 2000 }, 'road-re': { chapterKey: '2', page: 2, variant: null, updatedAt: old + 1000 }
  },
  read: { knight: ['0', '1', '2', '11'], 'road-re': ['1'] },
  bookmarks: { knight: [{ id: 'mark-1', chapterKey: '0', page: 2, variant: null, createdAt: old }], moon: [{ id: 'mark-2', chapterKey: '2', page: 5, variant: null, createdAt: old }] },
  readerPrefs: { mode: 'spread', fit: 'original', zoom: 1.19 }, followed: [], generation: 7, savedAt: old, seriesCount: 3
}))
writeFileSync(join(DATA, 'settings.json'), JSON.stringify({ autoLookupOnline: false, autoUpdate: false, enhanceWhileReading: false, downloadFolders: [{ path: INBOX, layout: 'series' }] }))

/* ---------- the app ---------- */
const sites = await startSites()
const env = {
  MANGA_SHELF_FAKE_SITE: sites.address, MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0', MANGA_SHELF_LOOKUP_FAIL: '1',
  MANGA_SHELF_PICK_WEB_DOWNLOAD: DOWNLOADS, MANGA_SHELF_DOWNLOAD_DEBOUNCE: '150', MANGA_SHELF_DOWNLOAD_POLL: '400', MANGA_SHELF_DOWNLOAD_STABLE_MS: '800',
  MANGA_SHELF_FAKE_CLAUDE: resolve(ROOT, 'tests/fixtures/fake-claude.mjs'), MANGA_SHELF_FAKE_CODEX: resolve(ROOT, 'tests/fixtures/fake-codex.mjs'), FAKE_NOVEL_DELAY: '200', ANTHROPIC_API_KEY: 'must-not-be-used'
}
const errors = []
let app, page
const size = async (width, tall) => { await app.evaluate(({ BrowserWindow }, box) => { const window = BrowserWindow.getAllWindows()[0]; window.unmaximize(); window.setContentSize(...box) }, [width, tall]); await page.waitForTimeout(250) }
const setEnv = (name, value) => app.evaluate((_electron, [key, text]) => { process.env[key] = text }, [name, value])
const start = async ([width, tall] = [1600, 1000]) => {
  ;({ app, page } = await launchApp({ userData: DATA, env, sites: [HAZELWOOD, LARKSPUR] }))
  page.on('pageerror', (error) => errors.push(error.message))
  await page.waitForSelector('.series-card, #add')
  await size(width, tall)
}
const library = () => JSON.parse(readFileSync(join(DATA, 'library.json'), 'utf8'))
const named = (title) => library().series.find((series) => series.title === title)
const words = async (selector) => (await page.locator(selector).first().textContent()).replace(/\s+/g, ' ').trim()
/** Home shows all kinds again: the tab that was open last is remembered. */
const everything = async () => { await goHome(page); const all = page.locator('.switcher button:has-text("All")').first(); if (await all.count()) await all.click() }
const openCard = async (title) => { await everything(); await page.click(`.series-card:has(.work-name:text-is("${title}"))`); await page.waitForSelector('#shelf-count') }
const openSites = async () => { await goHome(page); await page.click('[data-testid=topbar-browse]'); await page.waitForSelector('[data-testid=sites-plate]') }
const chooseSite = async (name) => { await chooseSiteOn(page, name); await page.locator('[data-testid=lean-work]').first().waitFor() }
const openWork = async (title) => { await page.locator(`.lean:has(strong:text-is("${title}")) strong`).first().click(); await page.locator('.source-chapter-open').first().waitFor() }

/** What does not fit on a screen: the page is wider than the window, something to press lies outside it, or its words are cut without a sign. */
const misfits = () => page.evaluate(() => {
  const found = []
  if (document.documentElement.scrollWidth > innerWidth + 1) found.push(`the page is ${document.documentElement.scrollWidth} px wide`)
  const top = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document
  if (top !== document && top.scrollWidth > top.clientWidth + 1) found.push(`the dialog "${(top.querySelector('h2')?.textContent ?? top.id).trim().slice(0, 40)}" scrolls sideways`)
  for (const element of top.querySelectorAll('button, a[href], input, h1, h2, h3, .mark')) {
    const box = element.getBoundingClientRect()
    if (!box.width || !box.height || !element.checkVisibility({ visibilityProperty: true, opacityProperty: true }) || element.closest('.sr-only, [aria-hidden=true], .hero-book, .volume-shelf, .lean-row.is-long, .page-button')) continue
    const name = `${element.tagName.toLowerCase()} "${(element.textContent || element.getAttribute('aria-label') || element.id).trim().slice(0, 40)}"`
    if (box.left < -1 || box.right > innerWidth + 1) found.push(`${name} lies outside`)
    const style = getComputedStyle(element)
    if (element.scrollWidth > element.clientWidth + 2 && style.overflowX !== 'visible' && style.textOverflow !== 'ellipsis' && element.tagName !== 'INPUT') found.push(`${name} is cut`)
  }
  return [...new Set(found)]
})
const seen = []
/** A screen in the usual window and in a small one: photographed, and nothing may be cut off. */
const look = async (name) => {
  await page.waitForTimeout(500)
  await shot(page, `together-${name}`)
  await size(1100, 700)
  await page.waitForTimeout(350)
  const wrong = await misfits()
  await shot(page, `together-${name}-small`)
  seen.push(name)
  if (wrong.length) ok(false, `${name} in a window of 1100 x 700: ${wrong.join('; ')}`)
  await size(1600, 1000)
}
const drag = async (files) => {
  const cdp = await page.context().newCDPSession(page)
  const send = (type) => cdp.send('Input.dispatchDragEvent', { type, x: 700, y: 500, data: { items: [], files, dragOperationsMask: 1 } })
  await send('dragEnter')
  await send('dragOver')
  // Files are only taken where the page has said so.
  await page.waitForSelector('[data-testid=drop-here]')
  // Home may have moved under the mouse meanwhile. Windows tells of a mouse that rests, too, so a last look comes right before every drop.
  await send('dragOver')
  await send('drop')
}
const finishAdding = async (title) => {
  await page.waitForSelector('[data-testid=scan-summary]')
  if (await page.locator('[data-testid=find-online]').count()) await page.uncheck('[data-testid=find-online]')
  await page.click('#add-dialog button[type=submit]')
  await until(() => named(title))
}
const addFiles = async (files, title) => { await setEnv('MANGA_SHELF_PICK_FILES', files.join('|')); await goHome(page); await page.click('#add'); await page.click('[data-testid=choose-files]'); await finishAdding(title) }
const addFolder = async (folder, title) => { await setEnv('MANGA_SHELF_PICK', folder); await goHome(page); await page.click('#add'); await page.click('[data-testid=choose-folder]'); await finishAdding(title) }

/** In a novel: the paragraph at the line where the place is kept. */
const paragraph = () => page.evaluate(() => {
  const found = [...document.querySelectorAll('#novel [data-n]')].find((entry) => Number(entry.dataset.n) > 0 && entry.getBoundingClientRect().bottom > 88)
  return found ? `${found.closest('[data-chapter]').dataset.chapter} ${found.dataset.n}` : null
})
/** In a strip: which picture is on the reading line, and how far down it. */
const line = () => page.evaluate(() => {
  const root = document.querySelector('.reader-viewport')
  const at = root.getBoundingClientRect().top + root.clientHeight * 0.35
  for (const box of document.querySelectorAll('.vpage')) {
    const { top, bottom, width } = box.getBoundingClientRect()
    const chapter = box.closest('.strip-chapter')
    if (at >= top && at < bottom) return { place: `${chapter.getAttribute('aria-label')} ${[...chapter.querySelectorAll('.vpage')].indexOf(box) + 1}`, share: (at - top) / (bottom - top), width: Math.round(width), natural: box.querySelector('img')?.naturalWidth }
  }
  return null
})
const still = async (what = line) => { for (let before = '', turn = 0; turn < 60; turn++) { const now = JSON.stringify(await what()); if (now === before && now !== 'null') return; before = now; await page.waitForTimeout(120) } }
const inText = () => page.waitForSelector('#novel .novel-chunk [data-n]', { timeout: 15_000 })
const press = async (key, times = 1) => { for (let turn = 0; turn < times; turn++) { await page.keyboard.press(key); await page.waitForTimeout(120) } }
const menuWords = async () => (await page.locator('[role=menu] button').allTextContents()).map((text) => text.trim())

try {
  /* ---------- 1. the old library learns what it was missing ---------- */
  await start()
  await page.waitForTimeout(1200)
  ok(await words('#hero-title') === 'Silver Knight' && /Chapter 12/.test(await words('#hero-details')), `an old library opens where reading stopped: ${await words('#hero-details')}`)
  await openCard('Silver Knight')
  await until(() => named('Silver Knight').chapters.length === 46)
  const knight = named('Silver Knight')
  ok(knight.chapters.map((entry) => entry.label).slice(0, 18).join() === ['A', ...LETTERS].map((letter) => `Chapter 0${letter} - The Beginning`).concat('Chapter 1', 'Chapter 2').join(), `the fifteen chapters 1.9.3 left out stand in their order (${knight.chapters.length} chapters, the last one ${knight.chapters.at(-1).label})`)
  ok(knight.chapters[0].key === '0' && knight.chapters.filter((entry) => /^\d+$/.test(entry.key)).length === 31, 'every chapter that was known kept its key')
  ok(JSON.stringify([library().progress.knight.chapterKey, library().progress.knight.page, library().read.knight, library().bookmarks.knight[0].chapterKey]) === '["12",3,["0","1","2","11"],"0"]' && knight.chapters.find((entry) => entry.key === '12').pageCount === 4, 'place, read marks, bookmark and page counts are where they were')
  ok(!knight.newChapters?.length && await page.locator('[data-testid=shelf-new-count]').count() === 0, 'and what was always there is not called new')
  await look('old-work')
  await page.click('#read')
  await page.waitForSelector('#source-reader')
  ok(/Chapter 12/.test(await words('#source-reader-title')) && await until(async () => (await page.getAttribute('#spread', 'data-pages'))?.includes('3')), 'Resume opens the page it stopped at')
  await goHome(page)

  /* ---------- 2. books from files ---------- */
  await addFiles(HARBOUR, 'The Quiet Harbour')
  ok(/^The Quiet Harbour is in your library\./.test(await words('[data-testid=notice]')), `the app says what was added: ${await words('[data-testid=notice] .notice-text')}`)
  await goHome(page)
  await drag([WINTER])
  await finishAdding('رسائل الشتاء')
  await addFolder(GULF, 'منارة الخليج')
  await addFiles([LETTERS_HOME], 'Letters Home')
  await goHome(page)
  await page.click('.switcher button:has-text("Novels")')
  await page.waitForTimeout(300)
  const novels = await page.locator('.series-card').evaluateAll((cards) => cards.map((card) => card.innerText.replace(/\s+/g, ' ')))
  ok(novels.length === 4 && novels.every((text) => / Novel /.test(text)), `chosen, dropped and from a folder, English and Arabic: they stand under Novels (${novels.join(' | ')})`)
  await page.locator('#library-title').scrollIntoViewIfNeeded()
  await look('novels-tab')
  await page.click('.series-card:has-text("The Quiet Harbour")')
  await page.waitForSelector('[data-testid=novel-work]')
  const about = await words('[data-testid=novel-work]')
  await look('novel-work')
  await openSeriesSettings(page)
  await page.waitForSelector('#settings-dialog[open]')
  const settings = await words('#settings-dialog')
  await look('novel-settings')
  ok(!/AniList|cover|volume split|per volume|spreads|Edition|Find online|Upscale/i.test(`${about} ${settings}`), 'nothing made for manga shows: no AniList, no covers by volume, no split, no enlarging')
  await press('Escape')
  await page.click('#read')
  await inText()
  await page.evaluate(() => document.querySelector('#novel img').scrollIntoView({ block: 'center' }))
  ok(await until(() => page.evaluate(() => document.querySelector('#novel img').naturalWidth === 900)), 'the text has its picture')
  await look('novel-reader')
  // Closed a moment after reading on: every step counts, also the last one.
  await still(paragraph)
  await page.waitForTimeout(900)
  await press('Space')
  await still(paragraph)
  await press('Space')
  await still(paragraph)
  const stopped = await paragraph()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await app.waitForEvent('close').catch(() => {})
  await start([1100, 700])
  ok(await words('#hero-title') === 'The Quiet Harbour', 'after the restart Home goes on with the book')
  await page.click('#resume')
  await inText()
  await still(paragraph)
  ok(await paragraph() === stopped, `at the very paragraph, in a smaller window (${stopped}, now ${await paragraph()})`)
  await size(1600, 1000)
  // Arabic, and a voice for it that Windows does not have.
  await page.evaluate(() => {
    window.__said = []
    const voices = { getVoices: () => [{ name: 'Microsoft Zira - English (United States)', lang: 'en-US', voiceURI: 'zira', localService: true }], speak: (text) => { window.__said.push(text.text); setTimeout(() => text.onstart?.(), 5) }, cancel() {}, addEventListener() {}, removeEventListener() {} }
    Object.defineProperty(window, 'speechSynthesis', { value: voices, configurable: true })
  })
  // With the Arabic keyboard on, Windows sends the Arabic letter of the key.
  await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ف', code: 'KeyT', bubbles: true, cancelable: true })))
  ok(await until(() => page.evaluate(() => { const shown = [...document.querySelectorAll('#novel [data-n]')].filter((entry) => { const box = entry.getBoundingClientRect(); return box.bottom > 100 && box.top < innerHeight - 150 }); return shown.length > 0 && shown.every((entry) => /[\u0600-\u06ff]/.test(entry.textContent)) })), 'T brings the Arabic, also while the Arabic keyboard is on')
  await still(paragraph)
  const before = await paragraph()
  await press('r')
  await page.waitForSelector('[data-testid=no-voice]')
  ok(/Windows has no Arabic voice yet/.test(await words('[data-testid=no-voice]')) && await paragraph() === before && (await page.evaluate(() => window.__said.length)) === 0, `read aloud says honestly that there is no Arabic voice, and the page stays: ${await words('[data-testid=no-voice]')}`)
  await look('novel-no-voice')
  await press('Escape')
  await page.waitForTimeout(250)
  ok(await page.locator('[data-testid=no-voice]').count() === 0 && await page.locator('#novel').count() === 1, 'Escape closes that note, and not the book')

  /* ---------- 3. a novel of a site ---------- */
  await openSites()
  await page.click('.pick button:has-text("Novels")')
  await chooseSite('Larkspur')
  await look('novel-site')
  await openWork(NOVEL)
  await page.click('.source-follow')
  await page.click('#source-to-library')
  await look('novel-site-work')
  await page.locator('.source-chapter-open').nth(2).click({ button: 'right' })
  ok((await menuWords()).join() === 'Mark as read,Mark as read up to here', `a right click on a chapter offers here what it offers in the library (${(await menuWords()).join(', ')})`)
  await press('Escape')
  await page.locator('.source-chapter-open').nth(1).click()
  await inText()
  ok((await words('#novel-title')).includes(larkName(2)) && /الفقرة 0 من الفصل 2/.test(await page.textContent('#novel')), 'a chapter of the site opens in the same reader')
  await press('n')
  ok(await until(async () => (await words('#novel-title')).includes(larkName(3)) && /من الفصل 3/.test(await page.textContent('#novel'))), 'N goes on to the next chapter')
  await still(paragraph)
  await press('Space', 2)
  await still(paragraph)
  const onSite = await paragraph()
  await page.waitForTimeout(700)
  await app.close()

  // Without a connection, and then with two chapters more.
  sites.silent = true
  await start()
  await page.click('#resume')
  await inText()
  await still(paragraph)
  ok(await paragraph() === onSite, `without a connection the chapter that was read opens again, at its place (${onSite})`)
  await press('p')
  ok(await until(async () => (await words('#novel-title')).includes(larkName(2))) && await page.locator('.novel-trouble').count() === 0, 'and so does the one before')
  await app.close()
  sites.silent = false
  sites.novelChapters = 42
  const looked = library()
  for (const work of looked.followed) work.checkedAt -= 7 * 60 * 60_000
  for (const series of looked.series) if (series.web) series.web.checkedAt -= 7 * 60 * 60_000
  writeFileSync(join(DATA, 'library.json'), JSON.stringify(looked))
  await start()
  await page.waitForSelector('[data-testid=news-badge]', { timeout: 40_000 })
  await openSites()
  const row = page.locator(`[data-testid=since-row] .lean:has(.is-new):has-text("${NOVEL}")`)
  ok(/, chapter 42, 2 new/.test(await row.getAttribute('aria-label')), `new chapters stand first: ${await row.getAttribute('aria-label')}`)
  await look('sites-news')
  await row.locator('.lean-no').click()
  await inText()
  // The look back into chapter 2 was only a look: the place is in chapter 3.
  ok((await words('#novel-title')).includes(larkName(3)), `and a press goes on where the reader is, not at the new ones (${await words('#novel-title')})`)

  /* ---------- 4. a manhwa from files, and one from a site ---------- */
  await addFolder(TOWER, 'Iron Tower')
  await openCard('Iron Tower')
  await page.click('[data-chapter="1"]')
  await page.waitForSelector('.vertical-pages.is-strip')
  ok(await until(async () => (await line())?.natural === 800), 'a CBR of tall pictures opens as one strip by itself')
  const sharp = await page.evaluate(() => [...document.querySelectorAll('.vpage')].map((box) => Math.round(box.getBoundingClientRect().width)))
  ok(sharp.every((width) => width === 800), `in one width, as wide as its pictures (${sharp.join()})`)
  ok(named('Iron Tower').workKind?.kind === 'manhwa' || await until(() => named('Iron Tower').workKind?.kind === 'manhwa', 5000), 'and is known as a manhwa from then on')
  await page.mouse.move(800, 450)
  for (let turn = 0; turn < 40 && !/Chapter 2/.test(await words('#reader-title')); turn++) { await page.keyboard.press('Space'); await page.waitForTimeout(330) }
  await press('Space', 2)
  await still()
  ok(/Chapter 2 1/.test((await line()).place) && (await line()).natural === 800, `the next chapter flows on, out of a CB7 (${(await line()).place})`)
  const gaps = await page.evaluate(() => { const boxes = [...document.querySelectorAll('.strip-chapter')].map((entry) => [...entry.querySelectorAll('.vpage')].map((box) => box.getBoundingClientRect())); return boxes.flatMap((pages) => pages.slice(1).map((box, index) => Math.abs(box.top - pages[index].bottom))) })
  ok(gaps.every((gap) => gap < 0.6), `without a gap between two pictures (${gaps.map((gap) => gap.toFixed(1)).join()})`)
  await look('strip')
  const place = await line()
  await size(1300, 760)
  await still()
  ok((await line()).place === place.place && near((await line()).share, place.share, 0.002), 'the place survives another window size')
  await page.waitForTimeout(600)
  await app.close()
  await start([1240, 820])
  await page.click('#resume')
  await page.waitForSelector('.vertical-pages.is-strip')
  await until(async () => (await line())?.natural === 800)
  await still()
  ok((await line()).place === place.place && near((await line()).share, place.share, 0.002), `and a restart (${(await line()).place} at ${(await line()).share.toFixed(3)}, before ${place.share.toFixed(3)})`)
  await size(1600, 1000)
  // Its options and its menus, by keyboard and mouse.
  await page.mouse.move(800, 990)
  await page.click('#reader-view')
  await look('strip-view')
  await press('Escape')
  ok(!await page.locator('.reader-tools').isVisible().catch(() => false) && await page.locator('#reader').count() === 1, 'Escape closes the options, and not the reader')
  await page.mouse.click(800, 400, { button: 'right' })
  const stripMenu = await menuWords()
  await press('Escape')
  await page.click('#reader-view')
  await page.click('.reader-tools button:has-text("+")')
  await press('Escape')
  await press('Escape')
  await page.waitForSelector('#reader', { state: 'detached' })
  await openCard('Paper Moon')
  await page.click('#read')
  await page.waitForSelector('#spread .page-button canvas')
  await page.waitForTimeout(500)
  ok(await page.locator('.vertical-pages').count() === 0 && !named('Paper Moon').view && JSON.stringify(library().readerPrefs) === '{"mode":"spread","fit":"original","zoom":1.19}', 'the manga beside it still opens as pages, in the size that was chosen in 1.9.3')
  await page.mouse.click(1000, 450, { button: 'right' })
  const pageMenu = await menuWords()
  ok(pageMenu.length === stripMenu.length && pageMenu.at(-1) === stripMenu.at(-1), `a right click offers the same in both (${stripMenu.join(', ')} / ${pageMenu.join(', ')})`)
  await press('Escape')
  await look('manga')
  await press('Escape')

  await openSites()
  await openAddSite(page)
  await page.fill('[data-testid=site-address]', 'fake-site.com')
  await page.click('[data-testid=site-check]')
  await page.waitForSelector('[data-testid=site-ready]', { timeout: 30_000 })
  await page.fill('[data-testid=site-name]', 'My Site')
  await look('add-site')
  await page.click('[data-testid=site-accept]')
  await chooseSite('My Site')
  await openWork('Copper Tower')
  await page.click('#source-to-library')
  await look('site-work')
  await page.locator('.source-chapter-open:has-text("Chapter 1")').click()
  await page.waitForSelector('.vertical-pages.is-strip')
  ok(await until(async () => (await line())?.natural === 800), 'the manhwa of a site opens as one strip too')
  ok(await until(() => named('Copper Tower').workKind?.kind === 'manhwa', 6000), 'and is known as one')
  await page.mouse.move(800, 450)
  for (let turn = 0; turn < 40 && !/Chapter 2/.test(await words('#source-reader-title')); turn++) { await page.keyboard.press('Space'); await page.waitForTimeout(330) }
  await press('Space', 2)
  await still()
  const siteLine = await line()
  ok(/Chapter 2/.test(siteLine.place), `its next chapter flows on (${siteLine.place})`)
  await page.waitForTimeout(900)
  await goHome(page)
  await page.waitForTimeout(300)
  ok(await page.locator('.switcher button:has-text("Manhwa")').count() === 1 && /Manhwa ?2/.test(await words('.switcher button:has-text("Manhwa")')), 'both manhwa stand under their own tab')

  /* ---------- 5. a download beside a work of almost the same name ---------- */
  await openSites()
  await chooseSite('My Site')
  await openWork('Silver Road')
  await page.click('[data-testid=download-menu]')
  await page.click('[data-testid=download-all]')
  await until(async () => await page.locator('.source-chapter-dl.is-done').count() === 2, 30_000)
  await until(() => named('Silver Road'))
  await page.waitForTimeout(1500)
  ok(named('Silver Road').chapters.length === 2 && named('Silver Road').id !== 'road-re' && named('Silver Road:re').chapters.length === 3, 'a work that is downloaded beside one of almost the same name is a work of its own')
  // The same through a folder that another program fills.
  for (const n of [1, 2]) for (const number of [1, 2]) put(join(INBOX, 'Silver Road re 2', `Chapter ${n}`, `${number}.png`), page1)
  await page.waitForSelector('#download-match-dialog[open]', { timeout: 30_000 })
  ok(await page.getAttribute('[data-testid=download-match-new]', 'aria-pressed') === 'true', 'a folder of a similar name is asked about, with "A new series" chosen beforehand')
  await look('which-series')
  await page.click('[data-testid=download-match-confirm]')
  ok(await until(() => named('Silver Road re 2')?.chapters.length === 2) && named('Silver Road:re').chapters.length === 3 && library().progress['road-re'].chapterKey === '2', 'the answer makes it a work of its own, and the other keeps its chapters and its place')

  /* ---------- 6. without a connection, light mode, and nothing lost ---------- */
  await openCard('Copper Tower')
  await page.waitForTimeout(700)
  await app.close()
  sites.silent = true
  await start()
  await openCard('Copper Tower')
  await page.click('#read')
  await page.waitForSelector('.vertical-pages.is-strip')
  ok(await until(async () => (await line())?.natural === 800) && (await line()).place === siteLine.place, `without a connection the strip that was read opens again at its place (${(await line())?.place})`)
  // The reader lies over the rail: whoever wants the settings leaves it first.
  await goHome(page)
  await openSettings(page, 'reading')
  await page.click('[data-testid=light-on]')
  await until(() => page.evaluate(() => document.documentElement.hasAttribute('data-light')))
  ok(await page.evaluate(() => document.documentElement.hasAttribute('data-light')), 'light mode can be turned on')
  await look('light-settings')
  await goHome(page)
  await look('light-home')
  await openCard('Paper Moon')
  await page.click('#read')
  await page.waitForSelector('#spread .page-button canvas')
  await press('ArrowLeft')
  ok(await until(async () => /[56]/.test(await page.getAttribute('#spread', 'data-pages'))), 'and pages turn in it')
  await press('ArrowRight')
  await until(async () => /4/.test(await page.getAttribute('#spread', 'data-pages')))
  await page.waitForTimeout(700)
  await goHome(page)
  await page.waitForTimeout(700)
  await app.close()

  const kept = library()
  cpSync(join(DATA, 'library.json'), join(BASE, 'before-restart.json'))
  await start()
  await page.waitForTimeout(2500)
  await app.close()
  const again = library()
  const essence = ({ series, progress, read, bookmarks, readerPrefs, followed }) => JSON.stringify([series.map(({ id, title, rootPath, aliases, volumeMap, spreadOffset, readingDirection, workKind, view, customCovers, downloadSource, chapters }) => [id, title, rootPath, aliases, volumeMap, spreadOffset, readingDirection, workKind, view, customCovers, downloadSource, chapters.map(({ key, label, number, file, kind, pageCount, variants }) => [key, label, number, file, kind, pageCount, variants])]), progress, read, bookmarks, readerPrefs, followed])
  ok(essence(again) === essence(kept), `opened and closed again, nothing changed in the ${kept.series.length} works`)
  const [moon, road] = ['moon', 'road-re'].map((id) => again.series.find((series) => series.id === id))
  // Pages 4 and 5 lie open together, and the end of chapter 12 was on screen: that much was read since.
  ok(moon.aliases.join() === 'Moon of Paper' && moon.spreadOffset === true && again.bookmarks.moon.length === 1 && [4, 5].includes(again.progress.moon.page) && road.chapters.length === 3 && again.read['road-re'].join() === '1' && again.bookmarks.knight[0].page === 2 && again.read.knight.join() === '0,1,2,11,12', 'and what the old version had left is all there: names, places, read marks, bookmarks')

  /* ---------- 7. the rest of the screens ---------- */
  sites.silent = false
  await start()
  await everything()
  await look('home')
  await openCard('Paper Moon')
  await look('manga-work')
  await page.click('#detail-more')
  const partMenu = await menuWords()
  await shot(page, 'together-volume-menu')
  await press('Escape')
  ok(partMenu.length >= 3 && await page.locator('[role=menu]').count() === 0 && await page.locator('#shelf-count').count() === 1, `the menu of a volume closes with Escape, and the page stays (${partMenu.join(', ')})`)
  await page.click('[data-chapter="1"]', { button: 'right' })
  const chapterMenu = await menuWords()
  await look('chapter-menu')
  await press('Escape')
  await openCard('Iron Tower')
  await look('manhwa-work')
  await openCard('رسائل الشتاء')
  await page.click('[data-testid=novel-work] [data-chapter]', { button: 'right' })
  const novelMenu = await menuWords()
  ok(novelMenu.length > 0 && novelMenu.join() === chapterMenu.filter((word) => word !== 'Upscale').join(), `a chapter of a novel has the same menu as one of a manga, and nothing to upscale (${chapterMenu.join(', ')})`)
  await press('Escape')
  await look('arabic-text-work')
  await page.click('[data-focus-key=read]')
  await inText()
  await press('c')
  await page.waitForTimeout(400)
  await look('novel-contents')
  await press('Escape')
  await press('?')
  await page.waitForTimeout(300)
  await look('novel-keys')
  await press('Escape')
  ok(await page.locator('#novel').count() === 1, 'the contents and the keys close with Escape, one after the other')
  for (const section of ['reading', 'translation', 'upscaling', 'library', 'accounts']) {
    await goHome(page)
    await openSettings(page, section)
    await page.waitForTimeout(250)
    await look(`settings-${section}`)
  }
  await goHome(page)
  await page.click('#add')
  await look('add')
  await press('Escape')
  ok(seen.length >= 28, `${seen.length} screens were looked at in both window sizes`)
  ok(errors.length === 0, `no page errors (${errors.join('; ')})`)
} catch (error) {
  ok(false, `stopped: ${error.stack.split('\n').slice(0, 4).join(' ')}`)
  await shot(page, 'together-error').catch(() => {})
} finally {
  await app.close().catch(() => {})
  sites.close()
}
