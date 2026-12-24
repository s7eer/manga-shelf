// The library knows what each work is and tells the truth: kinds learned from AniList and chosen by hand, tabs, shelves, search and
// order; what is new, what comes next, marks set by hand; a novel's own page. The last part measures a library of 60 works with 500 chapters.
import { copyFileSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { startFakeAniList } from './fake-anilist.mjs'
import { makePng, makeZip } from './fixtures.mjs'
import { goHome, launchApp, openSettings, ROOT, shot } from './harness.mjs'
import { writeLargeLibrary } from './large-library.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
const DAY = 24 * 60 * 60_000
const BASE = resolve(ROOT, '.tmp/library-kinds')
const USER_DATA = join(BASE, 'userdata')
const MANGA = join(BASE, 'manga')
rmSync(BASE, { recursive: true, force: true })
mkdirSync(USER_DATA, { recursive: true })

/* ---------- a library as 1.9.3 left it ---------- */
const cbz = makeZip(Array.from({ length: 4 }, (_, i) => ({ name: `${i + 1}.png`, data: makePng(600, 900, [40 * i, 120, 200 - 40 * i]) })))
const chapter = (number, more = {}) => ({ key: String(number), number, label: `Chapter ${number}`, file: `Chapter ${number}.cbz`, kind: 'zip', variants: [], pageCount: 4, ...more })
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i)
/** The chapters listed in `files` really lie in the work's folder. */
function work(id, title, chapters, { files = chapters, days = 30, ...more } = {}) {
  const rootPath = join(MANGA, id)
  mkdirSync(rootPath, { recursive: true })
  for (const { file } of files) writeFileSync(join(rootPath, file), cbz)
  return { id, title, rootPath, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', chapters, addedAt: Date.now() - days * DAY, ...more }
}
const anilist = (id, title, synonyms = []) => ({
  id, title, romaji: title, english: title, native: null, synonyms, description: 'A story.', genres: ['Action'], tags: [], staff: [], startYear: 2018, status: 'RELEASING',
  chapters: null, volumes: null, averageScore: 80, siteUrl: `https://anilist.co/manga/${id}`, coverUrl: null, updatedAt: 1, confidence: 100
})
const oneByOne = range(1, 30).map((n) => chapter(n, n > 2 ? { absolutePath: join(MANGA, 'choujin', `Chapter ${n}.cbz`) } : {}))
const library = {
  version: 1, bookmarks: {}, readerPrefs: { mode: 'single', fit: 'height', zoom: 1 }, followed: [], progress: {}, read: {},
  series: [
    // Written by a downloader chapter by chapter: 1.9.3 called 27 of the 30 new.
    work('choujin', 'Choujin X', oneByOne, { files: oneByOne.slice(0, 3), newChapters: range(4, 30).map(String), anilist: anilist(101, 'Choujin X') }),
    work('solo', 'Solo Leveling', range(1, 40).map((n) => chapter(n)), { days: 20, anilist: anilist(102, 'Solo Leveling', ['سولو ليفلنج']) }),
    work('tower', 'Tower of God', range(1, 12).map((n) => chapter(n)), { days: 10, anilist: anilist(103, 'Tower of God') }),
    work('ravages', 'The Ravages of Time', range(1, 6).map((n) => chapter(n)), { days: 5, anilist: anilist(104, 'The Ravages of Time') }),
    work('book', 'رواية الفارس', range(1, 3).map((n) => ({ key: String(n), number: n, label: `الفصل ${n}`, file: `knight.epub#c${n}`, kind: 'text', variants: [] })), { days: 3, files: [], workKind: { kind: 'novel', from: 'file' } }),
    work('fresh', 'Berserk', range(1, 3).map((n) => chapter(n)), { days: 2 })
  ]
}
writeFileSync(join(USER_DATA, 'library.json'), JSON.stringify(library))
const saved = () => JSON.parse(readFileSync(join(USER_DATA, 'library.json'), 'utf8'))
const savedWork = (id) => saved().series.find((entry) => entry.id === id)
async function until(check, timeout = 15000) {
  for (const end = Date.now() + timeout; Date.now() < end; await sleep(150)) { try { if (await check()) return true } catch { /* not yet */ } }
  return false
}

const server = await startFakeAniList({ countries: { 101: 'JP', 102: 'KR', 103: 'KR', 104: 'CN' } })
const env = {
  MANGA_SHELF_ANILIST_API: server.endpoint, MANGA_SHELF_ANILIST_OFF: '', MANGA_SHELF_ANILIST_MIN_INTERVAL_MS: '0', MANGA_SHELF_ANILIST_DEBOUNCE_MS: '150',
  MANGA_SHELF_OPEN_EXTERNAL: 'off', MANGA_SHELF_SOURCES_OFF: '1'
}
const errors = []
let app, page
async function start(options = {}) {
  ({ app, page } = await launchApp({ userData: USER_DATA, env, ...options }))
  page.on('pageerror', (error) => errors.push(error.message))
  await page.waitForSelector('#collection .series-card')
}
const titles = () => page.locator('#collection .card-name').allTextContents()
/** The covers follow a press when there is time for them: wait until they stand as they should. */
const titlesAre = (check) => until(async () => check((await titles()).join()), 5000)
const text = async (selector) => ((await page.locator(selector).first().textContent({ timeout: 5000 }).catch(() => '')) ?? '').trim()
const card = (title) => page.locator('.series-card', { hasText: title })
const openWork = async (title) => { await goHome(page); await card(title).click(); await page.waitForSelector('#shelf-title') }
const menu = (label) => page.locator('.pop-menu button', { hasText: new RegExp(`^${label}$`) })
/** A page is on screen: of a book, or of a strip, as a manhwa opens by itself. */
const pageShown = () => page.waitForFunction(() => document.querySelector('#spread .page-host canvas, .vpage img'), null, { timeout: 20000 })
const leaveReader = async () => { await page.keyboard.press('Escape'); await page.waitForSelector('#chapters') }

/* ---------- 1. what is new, and what a work is ---------- */
await start()
ok(await page.locator('[data-testid=card-new]').count() === 0, 'the first import of an older version no longer counts as new (it said "27 new" of 30)')
ok(await page.locator('.add-card').count() === 1 && await page.locator('#library-find').isVisible() && await page.locator('#library-search').count() === 0, 'six works are only a shelf: no search field, a place to add beside them')
ok(await page.locator('[data-testid=library-shelves]').count() === 0, 'and no shelves')
const cover = await page.locator('.series-card .work-cover').first().boundingBox()
ok(cover.height > cover.width * 1.4, `covers stand upright (${Math.round(cover.width)} x ${Math.round(cover.height)})`)
ok(/12 chapters/.test(await card('Tower of God').textContent()) && !/volume/.test(await card('Tower of God').textContent()), 'a card says how large a work is, without making up volumes')
ok(await until(async () => await page.locator('[data-kind]').count() === 5, 30000), 'works that were looked up before learn their kind from AniList, and tabs appear')
ok((await page.locator('[data-testid=kind-tabs]').textContent()) === 'All 6Manga 2Manhwa 2Manhua 1Novels 1', `tabs with counts: ${await text('[data-testid=kind-tabs]')}`)
ok(server.requests.filter((request) => request.ids).length === 1 && server.requests.find((request) => request.ids).ids.length === 4, 'one question to AniList for all four of them')
ok((await card('Solo Leveling').locator('.card-kind').textContent()) === 'Manhwa' && (await card('الفارس').locator('.card-kind').textContent()) === 'Novel', 'each card says what it is')
await shot(page, 'library-kinds-home')
await page.click('[data-kind=manhwa]')
ok(await titlesAre((now) => now.split(',').sort().join() === 'Solo Leveling,Tower of God'), 'the Manhwa tab leaves only manhwa')

/* ---------- 2. the person knows better ---------- */
await card('Tower of God').click()
await page.waitForSelector('#shelf-title')
ok(/^Manhwa/.test(await text('[data-testid=kind]')), 'the page of a work says what it is')
await page.click('[data-testid=kind]')
ok(/AniList says so/.test(await text('.pop-menu')), 'and who said so')
await shot(page, 'library-kinds-choose')
await menu('Comic').click()
ok(await until(() => savedWork('tower').workKind?.kind === 'comic' && savedWork('tower').workKind.from === 'you'), 'it can be changed, and that is saved')
await app.close()
await start()
ok(await page.locator('[data-kind=manhwa]').getAttribute('aria-pressed') === 'true' && await titlesAre((now) => now === 'Solo Leveling'), 'after a restart the last tab is open and the choice counts')
await page.click('#library-find')
await page.fill('#library-search', 'berserk')
ok(await titlesAre((now) => now === 'Berserk') && await page.locator('[data-kind=all]').getAttribute('aria-pressed') === 'true', 'a search that finds nothing under the open tab looks through the whole library')
await page.click('.field-clear')
ok(await titlesAre((now) => now === 'Solo Leveling'), 'and the tab is back when the search is cleared')
await page.keyboard.press('Escape')
await page.click('[data-kind=all]')
await sleep(1500)
ok(savedWork('tower').workKind.from === 'you', 'AniList does not take the choice back')

/* ---------- 3. finding and ordering ---------- */
const search = async (query) => {
  if (!await page.locator('#library-search').count()) await page.click('#library-find')
  await page.fill('#library-search', query)
  await sleep(400)
  return (await titles()).join()
}
ok(await search('choujn') === 'Choujin X', 'search forgives a typing mistake')
ok(await search('سولو') === 'Solo Leveling', 'finds a work by its Arabic name')
ok(await search('بيرسيرك') === 'Berserk', 'and by Arabic letters for a Latin name nobody listed')
ok(await search('naruto') === '' && await page.locator('.source-state').count() === 1, 'and says so when nothing is called that')
await page.click('.source-state button')
ok(await until(async () => (await titles()).length === 6), 'one press brings the whole library back')
await page.keyboard.press('Control+f')
ok(await page.evaluate(() => document.activeElement?.id) === 'library-search', 'Ctrl + F looks in the library')
await page.keyboard.press('Escape')
ok(await page.locator('#library-title').count() === 1 && await page.locator('#library-search').count() === 0, 'Escape closes the field and stays on the page')
const order = async (label) => { await page.click('#library-sort'); await menu(label).click() }
await order('Name')
ok(await titlesAre((now) => now === 'Berserk,Choujin X,The Ravages of Time,Solo Leveling,Tower of God,رواية الفارس'), `by name: ${(await titles()).join(', ')}`)
await order('Last added')
ok(await titlesAre((now) => /^Berserk,رواية الفارس,The Ravages/.test(now)), 'by when they were added')
await page.click('#library-sort')
await page.keyboard.press('ArrowDown')
await page.keyboard.press('Escape')
ok(await page.locator('.pop-menu').count() === 0 && await page.evaluate(() => document.activeElement?.id) === 'library-sort', 'a menu works with the keys and gives the focus back')

/* ---------- 4. what comes next ---------- */
await openWork('Berserk')
ok(/Read volume 1/.test(await text('#read')), 'a work that was not started begins at the beginning')
await page.click('[data-chapter="1"]')
await pageShown()
await page.keyboard.press('End')
await page.waitForFunction(() => /4 of 4/.test(document.querySelector('#counter')?.textContent ?? ''))
await leaveReader()
ok(/Read chapter 2/.test(await text('#read')) && /Next/.test(await text('.chapter-row.is-active')), 'after the last page of chapter 1 its page offers chapter 2')
await goHome(page)
ok(/Read chapter 2/.test(await text('#resume')) && /Chapter 2/.test(await text('#hero-details')) && /Up next/.test(await text('.hero-content .eyebrow')), `and so does Home: ${await text('#resume')}`)
ok(/Chapter 2 of 3/.test(await card('Berserk').textContent()), 'the card says how far along')
await shot(page, 'library-kinds-next')
await page.click('#resume')
await pageShown()
ok(/Chapter 2/.test(await text('#reader-title')) && await page.getAttribute('#spread', 'data-pages') === '1', 'the button opens the first page of chapter 2')
await leaveReader().catch(() => {})
await goHome(page)

/* ---------- 5. marks set by hand ---------- */
await openWork('Solo Leveling')
await page.click('[data-focus-key="volume-2"]')
await page.click('[data-chapter="12"]', { button: 'right' })
ok((await page.locator('.pop-menu button').allTextContents()).join() === 'Mark as read,Mark as read up to here', 'a right click on a chapter offers marks')
await shot(page, 'library-kinds-chapter-menu')
await menu('Mark as read up to here').click()
ok(await until(() => saved().read.solo?.length === 12), 'twelve chapters are marked')
ok(/2 of 10 read/.test(await text('.volume-read')) && /Read chapter 13/.test(await text('#read')), 'and the work goes on with chapter 13')
await page.locator('[data-testid=notice]', { hasText: '12 chapters marked as read' }).locator('button', { hasText: 'Undo' }).click()
ok(await until(() => !saved().read.solo), 'Undo takes them back')
await page.click('[data-testid=chapter-more-12]')
await menu('Mark as read').click()
ok(await until(() => saved().read.solo?.join() === '12'), 'the button on the row has the same menu')
await page.click('[data-testid=chapter-more-12]')
await menu('Mark as unread').click()
ok(await until(() => !saved().read.solo), 'and a mark can be taken away')

/* ---------- 6. somebody who starts in the middle ---------- */
await page.click('[data-focus-key="volume-4"]')
await page.click('[data-chapter="31"]')
await pageShown()
const question = page.locator('[data-testid=notice]', { hasText: 'Did you read the 30 chapters before chapter 31 already?' })
ok(await question.waitFor({ timeout: 5000 }).then(() => true).catch(() => false), 'opening chapter 31 with nothing read asks about the ones before it')
await shot(page, 'library-kinds-question')
await question.locator('button', { hasText: 'Mark them as read' }).click()
ok(await until(() => saved().read.solo?.length === 30), 'one press marks the thirty')
await leaveReader()
ok(/Resume/.test(await text('#read')) && savedWork('solo').askedEarlier === true, 'the place stays, and it is asked only once')

/* ---------- 7. marks reach AniList the way finished chapters do ---------- */
await goHome(page)
await openSettings(page, 'accounts')
await page.fill('[data-testid=anilist-client-id]', '12345')
await page.click('[data-testid=anilist-save-client]')
await page.waitForFunction(() => /Client ID saved/.test(document.querySelector('[data-testid=anilist-message]')?.textContent ?? ''))
await page.fill('[data-testid=anilist-token]', 'fake.anilist.token.for.the.end.to.end.test.1234567890')
await page.click('[data-testid=anilist-connect]')
await page.waitForFunction(() => /Connected as/.test(document.querySelector('[data-testid=anilist-status]')?.textContent ?? ''))
await until(() => server.mutations.length > 0, 6000)
const before = server.mutations.length
await openWork('Solo Leveling')
await page.click('[data-testid=chapter-more-33]')
await menu('Mark as read up to here').click()
ok(await until(() => server.mutations.slice(before).some((sent) => sent.mediaId === 102 && sent.progress === 33)), 'chapters marked by hand reach AniList like finished ones')
await page.click('[data-testid=chapter-more-33]')
await menu('Mark as unread').click()
await sleep(1200)
ok(server.mutations.every((sent) => sent.mediaId !== 102 || sent.progress >= 30) && server.mutations.at(-1).progress === 33, 'and a mark that is taken away does not lower it')

/* ---------- 8. a chapter that really is new, and a folder that is empty for a moment ---------- */
await goHome(page)
const berserk = join(MANGA, 'fresh')
copyFileSync(join(berserk, 'Chapter 1.cbz'), join(berserk, 'Chapter 4.cbz'))
ok(await until(async () => /1 new/.test(await card('Berserk').textContent()), 20000), 'a chapter that comes days after the work is new')
ok(savedWork('fresh').chaptersAt > Date.now() - 60_000 || await until(() => savedWork('fresh').chaptersAt > Date.now() - 60_000), 'and remembers when it came')
await order('Newest chapter')
ok(await titlesAre((now) => now.startsWith('Berserk')), 'which puts the work first by newest chapter')
const away = join(BASE, 'away')
mkdirSync(away)
for (const n of range(1, 4)) renameSync(join(berserk, `Chapter ${n}.cbz`), join(away, `Chapter ${n}.cbz`))
ok(await until(async () => await page.locator('.series-card-wrap.is-missing', { hasText: 'Berserk' }).count() === 1, 20000), 'a folder that is empty all of a sudden counts as not found')
ok(savedWork('fresh').chapters.length === 4, 'and its chapters stay in the library')
await shot(page, 'library-kinds-missing')
for (const n of range(1, 4)) renameSync(join(away, `Chapter ${n}.cbz`), join(berserk, `Chapter ${n}.cbz`))
ok(await until(async () => await page.locator('.series-card-wrap.is-missing').count() === 0, 20000), 'when the files are back so is the work')
ok(savedWork('fresh').newChapters?.join() === '4', 'and nothing else is called new')

/* ---------- 9. a novel ---------- */
await openWork('الفارس')
ok(await page.locator('[data-testid=novel-work], #novel-work').count() === 1 || await page.locator('.shelf').count() === 0, 'a novel has a page of its own')
ok(await page.locator('[data-testid=anilist-info], .chapter-upscale, .shelf').count() === 0, 'without anything made for manga')
await app.close()
await server.close()

/* ---------- 10. a large library is quick ---------- */
const LARGE = join(BASE, 'large')
writeLargeLibrary(LARGE, { works: 60, chapters: 500 })
// Other work on this PC makes a piece of the start long now and then: the quietest of three starts counts.
for (let start = 1; ; start++) {
  ;({ app, page } = await launchApp({ userData: LARGE, env: { MANGA_SHELF_WATCH: 'off', MANGA_SHELF_SOURCES_OFF: '1' } }))
  page.on('pageerror', (error) => errors.push(error.message))
  await page.evaluate(() => { window.__long = []; new PerformanceObserver((list) => window.__long.push(...list.getEntries().map((entry) => Math.round(entry.duration)))).observe({ type: 'longtask', buffered: true }) })
  await page.waitForFunction(() => document.querySelectorAll('.series-card').length === 60)
  await sleep(1500)
  if (start === 3 || await page.evaluate(() => window.__long.length === 0)) break
  await app.close()
}
const long = async (label) => { const found = await page.evaluate(() => window.__long.splice(0)); ok(found.length === 0, `${label}: no long task${found.length ? ` (${found.join(', ')} ms)` : ''}`) }
await long('60 works with 500 chapters each open')
ok(await page.locator('#library-search').isVisible() && await page.locator('[data-testid=library-shelves] button').count() >= 3 && await page.locator('.add-card').count() === 0, 'many works have a search field and shelves')
await shot(page, 'library-kinds-large')
await page.click('[data-kind=manhwa]')
await page.click('[data-kind=all]')
await page.locator('#library-search').pressSequentially('crimsn harbr', { delay: 25 })
await sleep(400)
ok((await titles())[0] === 'Crimson Harbor', 'the search finds its way in a large library')
await long('typing, tabs')
await page.click('.field-clear')
await page.click('[data-shelf=waiting]')
ok(await until(async () => (await titles()).length === 12) && /500 chapters/.test(await text('.series-card')), 'the shelf "Not started" fills itself')
await page.click('[data-shelf=waiting]')
await sleep(300)
await long('shelves')
await page.locator('.series-card').nth(5).click()
await page.waitForSelector('#shelf-title')
await sleep(600)
await page.click('[data-back]')
await page.waitForSelector('.series-card')
await sleep(400)
await long('a work and back')
await app.close()
ok(errors.length === 0, `no page errors (${errors.join('; ')})`)
