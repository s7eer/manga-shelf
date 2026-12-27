// Calendar: when the next chapters come. The person's works, two weeks by day, a search, reminders, and what it says when
// nobody answers. AniList, MangaUpdates and the magazines are played by a server here.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { addDays, hereFrom, LAST_ISSUE, localDay, NEXT_ISSUE, OWN_DAY, SHOP_DAY, startFakeCalendar, tokyoToday } from './fake-calendar.mjs'
import { makePng, makeZip } from './fixtures.mjs'
import { launchApp, ROOT, shot } from './harness.mjs'
import { HAZELWOOD } from './made-up-sites.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const until = async (check, ms = 12_000) => { for (const end = Date.now() + ms; Date.now() < end;) { try { if (await check()) return true } catch { /* not there yet */ } await new Promise((done) => setTimeout(done, 80)) } return false }

const BASE = resolve(ROOT, '.tmp/calendar-suite'), DATA = join(BASE, 'userdata')
rmSync(BASE, { recursive: true, force: true }); mkdirSync(DATA, { recursive: true })
const fake = await startFakeCalendar()
const now = Date.now(), HOUR = 3_600_000, DAY = 24 * HOUR
const about = (id, title, status, chapters = null) => ({ anilist: { id, title, romaji: title, english: title, native: null, synonyms: [], description: null, genres: [], tags: [], staff: [], startYear: 2020, status, chapters, volumes: null, averageScore: null, siteUrl: `https://anilist.co/manga/${id}`, coverUrl: null, updatedAt: now, confidence: 100, more: { country: 'JP', bannerUrl: null, color: null, strip: false, alike: [] } } })
const make = (id, title, more = {}) => {
  const rootPath = join(BASE, 'books', id); mkdirSync(rootPath, { recursive: true })
  writeFileSync(join(rootPath, 'Chapter 1.cbz'), makeZip([1, 2, 3].map((n) => ({ name: `${n}.png`, data: makePng(300, 450, [40 * n, 90, 160]) }))))
  return { id, title, rootPath, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: now - 90 * DAY, chapters: [{ key: '1', number: 1, label: 'Chapter 1', file: 'Chapter 1.cbz', kind: 'zip', pageCount: 3, widePages: [], variants: [] }], ...more }
}
const SITE = 'https://hazelwood.example/manga/black-sword/'
const series = [
  make('voyage', 'Grand Voyage', { aliases: ['الرحلة الكبرى'], ...about(30013, 'Grand Voyage', 'RELEASING') }),
  make('sword', 'Black Sword', { ...about(30002, 'Black Sword', 'RELEASING'), rootPath: SITE, web: { sourceId: 'hazelwood', url: SITE, thumbnail: null, shelved: true, checkedAt: now }, chapters: [{ key: '1', number: 1, label: 'Chapter 1', file: `${SITE}1/`, variants: [] }] }),
  make('curse', 'Curse School', about(101517, 'Curse School', 'FINISHED', 271)),
  make('copper', 'Copper Machine', about(120980, 'Copper Machine', 'RELEASING')),
  make('stranger', 'Nobody Knows It')
]
const library = (news = []) => ({ version: 1, series, progress: { voyage: { chapterKey: '1', page: 2, variant: null, updatedAt: now - HOUR } }, read: {}, bookmarks: {}, readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 }, followed: [], news, generation: 1, seriesCount: series.length })
const settings = (autoLookupOnline) => writeFileSync(join(DATA, 'settings.json'), JSON.stringify({ autoLookupOnline, autoUpdate: false }))
writeFileSync(join(DATA, 'library.json'), JSON.stringify(library()))
settings(true)

const errors = []
let app, page
const start = async () => {
  ;({ app, page } = await launchApp({ userData: DATA, sites: [HAZELWOOD], env: { MANGA_SHELF_ANILIST_OFF: '', MANGA_SHELF_ANILIST_API: `${fake.url}/graphql`, MANGA_SHELF_ANILIST_MIN_INTERVAL_MS: '0', MANGA_SHELF_ANILIST_BACKOFF_MS: '10', MANGA_SHELF_CALENDAR_API: fake.url, MANGA_SHELF_CALENDAR_GAP_MS: '0', MANGA_SHELF_FAKE_SITE: fake.url, MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_WATCH: 'off', MANGA_SHELF_OPEN_EXTERNAL: 'off' } }))
  page.setDefaultTimeout(12_000)
  page.on('pageerror', (error) => errors.push(error.message))
  // What would stand in Windows' own corner.
  await app.evaluate(({ Notification }) => { globalThis.told = []; Notification.prototype.show = function () { globalThis.told.push(`${this.title}: ${this.body}`) } })
  await app.evaluate(({ BrowserWindow }) => { const window = BrowserWindow.getAllWindows()[0]; window.unmaximize(); window.setContentSize(1600, 1000) })
  await page.waitForSelector('.rail')
}
const told = () => app.evaluate(() => globalThis.told)
const text = async (selector) => (await page.locator(selector).first().textContent()).replace(/\s+/g, ' ').trim()
const open = async () => { await page.click('[data-testid=topbar-calendar]'); await page.waitForSelector('#calendar-title') }
const settled = () => until(async () => /^Looked/.test(await text('[data-testid=cal-status]')))
const own = (title) => page.locator('[data-testid=own-work]', { hasText: title })
const day = (iso) => page.locator(`[data-testid=cal-day][data-day="${iso}"]`)
const reminders = () => JSON.parse(readFileSync(join(DATA, 'reminders.json'), 'utf8')).works
const inWords = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '')
const nextHere = hereFrom(NEXT_ISSUE)

/* ---------- the page ---------- */
await start()
await page.waitForTimeout(2500)
ok(fake.state.asked.length === 0 && !existsSync(join(DATA, 'calendar.json')), 'the start asks nobody for the calendar')
ok((await page.locator('.rail-nav .rail-label').allTextContents()).join(' ') === 'Home Sites Calendar Downloads', 'it has its place on the rail, after Sites')
await open()
ok(await settled(), 'the famous works and their days come by themselves')
const under = await page.evaluate(() => document.querySelector('#yours-title').getBoundingClientRect().top - document.querySelector('#calendar-title').getBoundingClientRect().bottom)
ok(under >= 20, `the name of the page has room under it (${Math.round(under)} px)`)
ok(await until(async () => (await own('Grand Voyage').textContent()).includes(`${inWords(nextHere)}, in Weekly Shonen Jump, if it takes no break`)), `a day an official page prints, on this clock: ${await own('Grand Voyage').locator('[data-testid=own-when]').textContent()}`)
ok(/^No fixed day\. Last translated on \d+ \w+( \d{4})?$/.test(await own('Black Sword').locator('[data-testid=own-when]').textContent()), 'a work that comes seldom gets no day, but the one of the chapter that was noted last')
ok(await page.locator('[data-testid=own-work]').count() === 3, 'finished works and strangers are not among yours')
/** What stands in a number: the picture one looks through it into, or nothing but its own white. */
const inkOf = (title) => own(title).locator('.pic-no').evaluate((one) => { const { backgroundImage, color } = getComputedStyle(one); return { isPicture: backgroundImage.includes('url('), isClear: color === 'rgba(0, 0, 0, 0)' } })
ok(await until(async () => (await inkOf('Copper Machine')).isPicture) && (await inkOf('Copper Machine')).isClear, `on the day itself one looks through its number into the picture: ${await own('Copper Machine').locator('[data-testid=own-when]').textContent()}`)
ok(!(await inkOf('Grand Voyage')).isPicture && !(await inkOf('Grand Voyage')).isClear, 'a day that lies ahead is white')
const days = await page.locator('[data-testid=cal-day]').evaluateAll((rows) => rows.map((row) => row.dataset.day))
ok(days[0] === localDay(now) && days.length > 2 && [...days].sort().join() === days.join(), `the days stand in order, today first (${days.join(' ')})`)
ok((await day(nextHere).locator('.work-name').allTextContents()).join() === 'Grand Voyage,Sword Bee' && await day(nextHere).locator('.mark').first().textContent() === 'Yours', 'on one day the own work stands first')
const weekday = hereFrom(addDays(tokyoToday(), 3))
ok((await day(weekday).textContent()).includes('Its day on Shonen Jump+, perhaps not every week'), 'a web magazine gives its works a weekday')
const card = (title) => page.locator('[data-testid=cal-card]', { hasText: title })
ok(await day(hereFrom(OWN_DAY)).count() === 1 && (await day(hereFrom(OWN_DAY)).textContent()).includes('On Shonen Jump+') && await card('Family Mission').count() === 1, `the page of a work prints its next day itself: ${(await card('Family Mission').textContent()).trim()}`)
const likely = page.locator('[data-testid=cal-card]', { hasText: 'Tall Boys' })
ok((await likely.textContent()).includes('Probably'), 'where only past chapters speak it says probably')
ok((await day(hereFrom(SHOP_DAY)).textContent()).includes('In Weekly Shonen Magazine') && (await page.locator('[data-testid=cal-silent]').getAttribute('title')).includes('Weekly Shonen Magazine'), 'a page that was rebuilt costs only its own days: the shop stands in')
ok(!/AniList|MangaUpdates|Fujisan/.test(await text('.cal-origins')), 'the foot of the page says how fresh it is and names no sources: Settings does')
ok(await page.locator('[data-testid=cal-card]', { hasText: 'Reader of Worlds' }).count() === 0, 'a famous work without a day is left out, not given one')
ok((await page.locator('[data-testid=cal-card]', { hasText: 'Ninja Returns' }).textContent()).includes(`Begins in ${new Date().getFullYear() + 1}`), 'new works that have not begun are named with their year')
await shot(page, 'calendar')

/* ---------- a press ---------- */
await day(nextHere).locator('.work', { hasText: 'Grand Voyage' }).click()
ok(await until(() => page.locator('#shelf').count()), 'a press on an own work opens it')
await page.click('[data-back]')
await page.waitForSelector('#calendar-title')
await page.locator('[data-testid=cal-card] .work', { hasText: 'Sword Bee' }).click()
await page.waitForSelector('#calendar-work[open]')
ok(await text('#calendar-work [data-testid=cal-when]') === `${inWords(nextHere)}, in Weekly Shonen Jump, if it takes no break` && !/the page of|Fujisan|stands on/.test(await text('#calendar-work')), 'any other shows its sentence, and no word about where it is known from')
ok(await page.evaluate(() => document.activeElement?.getAttribute('data-testid')) === 'find-on-sites', 'the next press is the way to read it, and not a link to a Japanese page')
await shot(page, 'calendar-work')
await page.click('[data-testid=find-on-sites]')
ok(await until(async () => await page.locator('#site-search').inputValue() === 'Sword Bee'), 'and is looked for on all sites')
await page.click('[data-testid=topbar-calendar]')

/* ---------- where an anime stopped ---------- */
const stopOf = (id, title, native) => page.evaluate(async ([id, title, native]) => (await window.mangaShelf.animeStop({ title, names: [], kind: 'manga', last: 271, entry: { id, title, romaji: title, native, names: [], country: 'JP', year: 2020 } }))?.ends.map(({ chapter, page, name }) => [chapter, page, name].filter(Boolean).join(' ')).join(' | '), [id, title, native])
/** What was asked for it since the last time. The sites may still be asked for the work that was looked for above. */
const askedFor = () => { const own = fake.state.asked.filter((one) => /^anilist about|^api\.mangaupdates/.test(one)); fake.state.asked.length = 0; return own.join(', ') }
let stop, asked
askedFor()
;[stop, asked] = [await stopOf(30002, 'Black Sword', '黒い剣'), askedFor()]
ok(stop === '40 Season 1' && asked === 'anilist about', `the entry of a work on the calendar says where its anime stopped, and is not read a second time (${asked})`)
;[stop, asked] = [await stopOf(101517, 'Curse School', '呪いの学校'), askedFor()]
ok(stop === '63 Season 1 | 181 14 Season 2' && asked.split(', ').length === 3, `that of a finished one is looked for: ${asked}`)
;[stop, asked] = [await stopOf(101517, 'Curse School', '呪いの学校'), askedFor()]
ok(stop === '63 Season 1 | 181 14 Season 2' && !asked && existsSync(join(DATA, 'anime.json')), 'once: from then on it is kept')

/* ---------- a search ---------- */
const before = fake.state.asked.length
await page.fill('#calendar-search', 'الرحلة')
ok(await until(async () => await text('#cal-work-title') === 'Grand Voyage'), 'a work of the library is found by its Arabic name while typing')
await page.fill('#calendar-search', 'curse')
ok(await until(async () => await text('[data-testid=cal-when]') === 'Finished, 271 chapters'), 'a finished one says so')
await page.fill('#calendar-search', 'nobody')
ok(await until(async () => await text('#cal-work-title') === 'Nobody Knows It') && await text('[data-testid=cal-when]') === 'No day is known', 'and one AniList does not know, too')
ok(fake.state.asked.length === before, 'all that without asking anybody')
await page.fill('#calendar-search', 'hunt and hunt')
await page.keyboard.press('Enter')
ok(await until(async () => await text('#cal-work-title') === 'Hunt and Hunt' && await text('[data-testid=cal-when]') === 'On a break'), 'Enter asks AniList for the others: one on a break')
await page.fill('#calendar-search', 'zzzzz')
ok(await until(async () => (await text('[data-testid=cal-nothing]')).startsWith('Nothing here is called “zzzzz”')), 'while typing it only says what it looked through')
await page.keyboard.press('Enter')
ok(await until(async () => (await text('[data-testid=cal-nothing]')).startsWith('Nothing was found for “zzzzz”')), 'a search that finds nothing says so')
await page.fill('#calendar-search', 'stele alchemist')
ok(await until(async () => await text('#cal-work-title') === 'Steel Alchemist' && await text('[data-testid=cal-when]') === 'Finished, 116 chapters'), 'a famous finished work is found while typing, with a slip')
await page.fill('#calendar-search', 'الخيميائي الفولاذي')
ok(await until(async () => await text('#cal-work-title') === 'Steel Alchemist'), 'and by what Arabic readers call it')
await page.fill('#calendar-search', '???')
ok(await until(() => page.locator('[data-testid=cal-nothing]').count()) && await page.locator('[data-testid=cal-best]').count() === 0, 'signs without a letter find nothing, and not everything')
await page.fill('#calendar-search', 'quiet garden')
await page.keyboard.press('Enter')
ok(await until(async () => await text('#cal-work-title') === 'Quiet Garden'), 'a work that is neither famous nor in the library')
await page.locator('[data-testid=cal-best] [data-testid=remind]').click()
await until(() => reminders().some(({ id }) => id === 800_001))
await page.focus('#calendar-search')
await page.keyboard.press('Escape')
ok(await until(() => page.locator('[data-testid=cal-day]').count()), 'Escape empties the field and the days are back')
const quiet = own('Quiet Garden').locator('[data-testid=remind]')
ok(await quiet.getAttribute('aria-checked') === 'true' && await quiet.getAttribute('aria-label') === 'Remind me of Quiet Garden', 'a bell on a stranger stands among yours, and its switch says itself that it is on')
await own('Quiet Garden').locator('.own-tile').click()
ok(await until(async () => await text('#cal-sheet-title') === 'Quiet Garden'), 'a press on it shows what is known of it')
await page.keyboard.press('Escape')
await quiet.click()
ok(await until(async () => !(await own('Quiet Garden').count())) && !reminders().length, 'switched off it is gone')

/* ---------- a reminder ---------- */
const bell = own('Grand Voyage').locator('[data-testid=remind]')
await bell.click()
ok(await until(async () => await bell.getAttribute('aria-checked') === 'true') && reminders()[0]?.id === 30013, 'the switch on a work is kept in a file of its own')
await own('Black Sword').locator('[data-testid=remind]').click()
ok(await until(() => reminders().length === 2 && reminders().find(({ id }) => id === 30002)?.site === SITE), 'a work on a site remembers its page')
await app.close()
// The day of one work passed while the app was closed, and of the other a chapter was found on its site.
const kept = JSON.parse(readFileSync(join(DATA, 'reminders.json'), 'utf8'))
const goneDay = hereFrom(LAST_ISSUE)
for (const one of kept.works) one.since = now - 9 * DAY
kept.works.find(({ id }) => id === 30013).next = { at: Date.parse(`${LAST_ISSUE}T00:00:00+09:00`), day: goneDay, sure: 'printed', place: 'Weekly Shonen Jump' }
writeFileSync(join(DATA, 'reminders.json'), JSON.stringify(kept))
writeFileSync(join(DATA, 'library.json'), JSON.stringify(library([{ sourceId: 'hazelwood', work: SITE, workTitle: 'Black Sword', thumbnail: null, url: `${SITE}2/`, title: 'Chapter 2', seenAt: now - HOUR }])))
fake.state.asked.length = 0
await start()
ok(await until(async () => (await told()).length === 2, 15_000), 'what came while the app was closed is told at the next start')
const said = (await told()).sort()
ok(said[0] === 'Black Sword: Chapter 2 is out on Hazelwood' && said[1] === `Grand Voyage: Came out on ${inWords(goneDay)} in Weekly Shonen Jump, if it took no break`, `by Windows: ${said.join(' | ')}`)
ok((await page.locator('[data-testid=notice]').allTextContents()).some((note) => note.includes('Chapter 2 is out on')), 'and in the app')
ok(await text('#hero-coming') === `New chapter on ${inWords(nextHere)}` && await page.locator('#hero-coming').count() === 1, `Home has one quiet line for the work in front: ${await text('#hero-coming')}`)
ok(await text('[data-testid=notice]:has-text("Black Sword") [data-testid=notice-action]') === 'Show', 'to somebody who has not read so far the button shows the work, not the new chapter')
await page.locator('[data-testid=notice]', { hasText: 'Grand Voyage' }).locator('[data-testid=notice-action]').click()
ok(await until(() => page.locator('#shelf').count()), 'its button leads to the work')
await open()
await settled()
ok(await own('Grand Voyage').locator('[data-testid=remind]').getAttribute('aria-checked') === 'true', 'the switch is still on')
ok(!fake.state.asked.some((one) => one.includes('shonenjump')), 'and the pages are not asked a second time on one day')
await page.click('#home')
await page.waitForSelector('#hero-coming')
/** What is wrong with the line of Home on the longest day, with the longest sentence there is. */
const wrongWithLine = () => page.evaluate(() => {
  const [day, words, title, resume, book] = ['.lead-day', '#hero-coming', '#hero-title', '#resume', '.hero-book, .hero-cover'].map((one) => document.querySelector(one))
  const box = (one) => one.getBoundingClientRect()
  day.querySelector('b').textContent = 'Wednesday'
  ;[...day.querySelectorAll('b')].at(-1).nextSibling.textContent = ' 30 September'
  words.textContent = 'New chapter on Wednesday 30 September or a week later'
  const range = document.createRange()
  range.selectNodeContents(words)
  const text = box(range), { fontSize, lineHeight } = getComputedStyle(title), stood = [box(title).top, box(resume).top].join()
  const letters = box(title).top + (parseFloat(lineHeight) - parseFloat(fontSize) * 0.734) / 2
  words.style.display = 'none'
  const isStill = [box(title).top, box(resume).top].join() === stood
  words.style.display = ''
  return Object.entries({
    'in several rows': new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size > 1, 'out of the window': text.top < 0, cut: words.scrollWidth > words.clientWidth,
    'over the name': text.bottom > letters, 'over the book': text.right > box(book).left, 'moves the page when it comes': !isStill
  }).flatMap(([what, isSo]) => (isSo ? [`${what} at ${innerWidth}`] : []))
})
const wrong = []
for (const size of [[870, 640], [1000, 700], [1366, 728], [1680, 1000], [1920, 1040]]) {
  await app.evaluate(({ BrowserWindow }, [wide, high]) => BrowserWindow.getAllWindows()[0].setContentSize(wide, high), size)
  await page.waitForTimeout(500)
  wrong.push(...await wrongWithLine())
}
ok(!wrong.length, `the line can be read in windows of every width ${wrong.join(', ')}`)
await app.close()
await start()
await page.waitForTimeout(8000)
ok((await told()).length === 0, 'nothing is told twice')
await app.close()

/* ---------- somebody else answers ---------- */
const forget = (change) => { const known = JSON.parse(readFileSync(join(DATA, 'calendar.json'), 'utf8')); change(known); writeFileSync(join(DATA, 'calendar.json'), JSON.stringify(known)) }
forget((known) => { known.famous.at = 0; known.pages = {} })
fake.state.portal = true; fake.state.broken = true
await start(); await open()
ok(await until(async () => /No answer from AniList, .*Weekly Shonen/.test(await text('[data-testid=cal-status]'))) && await page.locator('[data-testid=cal-day]').count() > 0, `behind the sign-in page of a hotel the famous works stay, and it is said who is missing: ${await text('[data-testid=cal-status]')}`)
ok(/or a week later|usual day/.test(await own('Grand Voyage').locator('[data-testid=own-when]').textContent()), `without the page of its magazine a day is called what it is: ${await own('Grand Voyage').locator('[data-testid=own-when]').textContent()}`)
fake.state.portal = false; fake.state.broken = false; fake.state.asked.length = 0
await page.locator('[data-testid=cal-status] button').click()
ok(await until(async () => (await own('Grand Voyage').textContent()).includes(`${inWords(nextHere)}, in Weekly Shonen Jump`)), 'signed in, "Try again" asks the pages again')
ok(fake.state.asked.some((one) => one === 'anilist famous') && !/No answer from AniList/.test(await text('[data-testid=cal-status]')), 'and AniList, too')
await app.close()

/* ---------- nobody answers ---------- */
fake.state.offline = true
const cache = JSON.parse(readFileSync(join(DATA, 'calendar.json'), 'utf8'))
cache.famous.at = 0; cache.pages.jump.triedAt = 0; cache.pages.jump.at = now - 9 * DAY
for (const one of Object.values(cache.works)) one.at = 0
writeFileSync(join(DATA, 'calendar.json'), JSON.stringify(cache))
await start(); await open()
ok(await until(async () => (await text('[data-testid=cal-status]')).startsWith('You seem to be offline. What is shown here was read')), `without a connection it says so: ${await text('[data-testid=cal-status]')}`)
ok((await own('Grand Voyage').textContent()).includes(inWords(nextHere)), 'and shows what it knew')
await page.fill('#calendar-search', 'grand')
await page.keyboard.press('Enter')
ok(await until(async () => (await text('[data-testid=cal-search-status]')).startsWith('AniList could not be reached')) && await text('#cal-work-title') === 'Grand Voyage', 'a search then has what is known here')
await app.close()
rmSync(join(DATA, 'calendar.json'))
await start(); await open()
ok(await until(async () => (await text('[data-testid=cal-empty]')).startsWith('Popular series could not be loaded yet')), 'on the first day without a connection it explains itself')
ok((await page.locator('.cal').textContent()).split('You seem to be offline').length === 2, 'and says once that there is no connection')
ok(/usual day of Weekly Shonen Jump/.test(await own('Grand Voyage').locator('[data-testid=own-when]').textContent()) && await page.locator('[data-testid=cal-day]').count() > 0, `and works of the library have their usual day all the same: ${await own('Grand Voyage').locator('[data-testid=own-when]').textContent()}`)
await app.close()

/* ---------- looking up is switched off ---------- */
fake.state.offline = false; fake.state.asked.length = 0
settings(false)
await start(); await open()
ok(await until(async () => (await text('[data-testid=cal-empty]')).startsWith('“Look up new series online” is off')) && fake.state.asked.length === 0, 'with "Look up new series online" off it asks nobody')
await page.click('[data-testid=look-now]')
ok(await until(() => page.locator('[data-testid=cal-day]').count()), 'until somebody presses the button')
ok(errors.length === 0, `no errors in the window ${errors.join(' | ')}`)
await app.close()
await fake.close()
