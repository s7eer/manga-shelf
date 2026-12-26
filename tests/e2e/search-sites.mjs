// The page of a search over every site: the work that fits best large, each site with the chapters it has, the others as strips, and what
// it does while sites are still answering. Twelve made-up sites answer in the place of the connection, each at the pace a check asks for.
import { createServer } from 'node:http'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { drawPng } from './fixtures.mjs'
import { launchApp, ROOT, shot } from './harness.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const nap = (ms) => new Promise((done) => setTimeout(done, ms))
const USER_DATA = resolve(ROOT, '.tmp/search-sites-userdata')
rmSync(USER_DATA, { recursive: true, force: true }); mkdirSync(USER_DATA, { recursive: true })

/* ---------- the sites and their works ---------- */
const site = (id, language, extra = {}) => ({ id: `custom:${id.toLowerCase()}-fake-site.com`, name: id, baseUrl: `https://${id.toLowerCase()}-fake-site.com`, language, hasSearch: true, ...extra })
const SITES = [
  site('North', 'ar'), site('South', 'ar'), site('Dune', 'ar'), site('Palm', 'ar'), site('East', 'en'), site('West', 'en'), site('Moor', 'en'), site('Late', 'en'), site('Fjord', 'en'),
  site('World', 'multi', { everyName: true }), site('Scroll', 'ar', { novels: true }), site('Quill', 'ar', { novels: true })
]
const idOf = (name) => SITES.find((one) => one.name === name).id
const chapters = (...spans) => spans.flatMap(([from, to]) => Array.from({ length: to - from + 1 }, (_, at) => from + at)).reverse().map((number) => ({ url: `https://pictures-fake-site.com/c/${number}`, title: `Chapter ${number}`, number, dateText: null }))
const picture = (name) => `https://pictures-fake-site.com/${name}.png`
const work = (name, title, extra = {}) => ({ sourceId: idOf(name), url: `https://${name.toLowerCase()}-fake-site.com/work/${encodeURIComponent(title)}`, title, thumbnail: picture('cover'), latestChapter: null, ...extra })
const pageOf = (item, list, extra = {}) => ({ description: null, author: null, artist: null, genres: [], status: 'ongoing', ...item, chapters: list, ...extra })
/** Salt Road, on six sites; and others with the word in their name. */
function saltRoad() {
  const has = { North: chapters([1, 78]), South: chapters([1, 15], [17, 26]), East: chapters([1, 327]), West: [{ ...chapters([328, 328])[0], locked: true }, ...chapters([1, 327])], Late: chapters([1, 327]), World: chapters([216, 327]) }
  const items = Object.fromEntries(Object.keys(has).map((name) => [name, work(name, 'Salt Road')])), search = {}, pages = {}
  for (const [name, item] of Object.entries(items)) { search[idOf(name)] = [item]; pages[item.url] = pageOf(item, has[name], name === 'World' ? { language: 'en' } : {}) }
  const other = (name, title, extra) => { const item = work(name, title, extra); (search[idOf(name)] ??= []).push(item); pages[item.url] = pageOf(item, chapters([1, 40])); return item }
  other('Dune', 'Old Salt Road', { latestChapter: '41' }); other('East', 'Salt Road Tales'); other('West', 'Salt Road Tales'); other('Scroll', 'Salt Road', { kind: 'novel' })
  return { search, pages, media: { title: 'Salt Road', description: 'Two sisters carry salt over the mountains. '.repeat(14), staff: [{ role: 'Story & Art', name: 'Mira Vale' }], startYear: 1998, status: 'RELEASING', chapters: null } }
}

/* ---------- the pictures ---------- */
const face = (x, y, size) => ((x / size / 0.36) ** 2 + (y / size / 0.45) ** 2 < 1 ? [245, 215, 190] : (x / size / 0.5) ** 2 + ((y + size * 0.1) / size / 0.6) ** 2 < 1 ? [40, 30, 50] : null)
const PICTURES = { stamp: drawPng(110, 160, (x, y) => face(x - 57, y - 63, 63) ?? [120, 60, 90]), front: drawPng(460, 660, (x, y) => face(x - 230, y - 260, 250) ?? [70, 130, 90]), cover: drawPng(330, 480, (x, y) => face(x - 170, y - 190, 190) ?? [40, 90 + y / 6, 150]), art: drawPng(1900, 400, (x, y) => face(x - 820, y - 170, 230) ?? [200 - x / 14, 150, 90 + y / 6]) }
const server = createServer((request, response) => {
  const name = /([a-z]+)\.png$/.exec(new URL(request.url, 'http://x').pathname)?.[1]
  if (!PICTURES[name]) { response.writeHead(404); return response.end() }
  response.writeHead(200, { 'content-type': 'image/png' }); response.end(PICTURES[name])
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
writeFileSync(resolve(USER_DATA, 'sites.json'), JSON.stringify({ version: 1, sites: [{ id: 'custom:pictures-fake-site.com', name: 'Pictures', baseUrl: 'https://pictures-fake-site.com', language: 'en', recipe: { render: [], works: 'work/*', list: '/?page={n}', search: null } }] }))
/** Two works of the library, on North: one that is being read, and one that was read to its end. */
const kept = (id, title, last) => { const url = `https://north-fake-site.com/work/${encodeURIComponent(title)}`; return { id, title, rootPath: url, volumeMap: [], customCovers: {}, addedAt: 1, chapters: Array.from({ length: last }, (_, at) => ({ key: String(at + 1), number: at + 1, label: `Chapter ${at + 1}`, file: `https://pictures-fake-site.com/c/${at + 1}`, variants: [] })), web: { sourceId: idOf('North'), url, thumbnail: picture('cover'), shelved: true, checkedAt: Date.now() } } }
const upTo = (count) => Array.from({ length: count }, (_, at) => String(at + 1))
writeFileSync(resolve(USER_DATA, 'library.json'), JSON.stringify({
  version: 1, intentionalEmpty: true, bookmarks: {}, readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 }, news: [], followed: [],
  series: [kept('paper-moon', 'Paper Moon', 20), kept('red-gate', 'Red Gate', 5)], read: { 'paper-moon': upTo(11), 'red-gate': upTo(5) },
  progress: { 'paper-moon': { chapterKey: '12', page: 7, variant: null, updatedAt: Date.now() - 3_600_000 }, 'red-gate': { chapterKey: '5', page: 9, variant: null, updatedAt: Date.now() - 7_200_000 } }
}))

/* ---------- the app ---------- */
const errors = []
const { app, page } = await launchApp({ userData: USER_DATA, env: { MANGA_SHELF_FAKE_SITE: `http://127.0.0.1:${server.address().port}`, MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_WATCH: 'off' } })
page.on('pageerror', (error) => errors.push(error.message))
await app.evaluate(({ ipcMain }) => {
  const play = globalThis.play = { asked: [], running: 0, most: 0 }, wait = (ms) => new Promise((done) => setTimeout(done, ms))
  const put = (name, answer) => { ipcMain.removeHandler(name); ipcMain.handle(name, (_event, ...given) => answer(...given)) }, fail = (error) => ({ ok: false, error, message: 'The site could not be reached.' })
  /** Held back until the check lets it go. */
  const held = async (what, id) => { while (play.hold?.[what]?.includes(id)) await wait(20) }
  put('sources:list', () => play.sites)
  put('sources:search', async (id, query) => { play.asked.push(`search ${id} ${query}`); await wait(20); await held('search', id); const found = play.search[id]; return found === 'silent' ? fail('timeout') : { ok: true, value: { items: typeof found === 'object' && !Array.isArray(found) ? found[query] ?? [] : found ?? [], hasMore: false, page: 1 } } })
  put('sources:manga', async (id, url) => { play.asked.push(`page ${id} ${url}`); play.most = Math.max(play.most, ++play.running); await wait(40); await held('pages', id); play.running--; const found = play.pages[url]; return found === 'explicit' ? fail('explicit') : found ? { ok: true, value: found } : fail('timeout') })
  put('anilist:lookup', async ({ title }) => { play.asked.push(`anilist ${title}`); await wait(play.mediaWait ?? 30); return { ok: true, value: { match: play.media, candidates: [] } } })
  put('anilist:more', () => ({ ok: true, value: {} }))
  put('feed:get', () => ({ works: play.out ?? [], sites: play.sites.map(({ id }) => ({ sourceId: id, state: 'here', at: Date.now() })), more: false, at: Date.now() }))
})
const media = ({ title, ...more }) => ({ id: 7, title, romaji: title, english: title, native: null, synonyms: [], genres: [], tags: [], volumes: null, averageScore: null, siteUrl: 'https://anilist.co/manga/7', coverUrl: null, updatedAt: 1, confidence: 100, ...more, more: { country: 'JP', bannerUrl: 'https://s4.anilist.co/file/art.png', color: null, strip: false, alike: [] } })
const play = (scene) => app.evaluate((_electron, given) => { Object.assign(globalThis.play, { search: {}, pages: {}, media: null, mediaWait: 30, hold: {}, asked: [], most: 0 }, given) }, { sites: SITES, ...scene, media: scene.media ? media(scene.media) : null })
const hold = (given) => app.evaluate((_electron, given) => { globalThis.play.hold = given }, given)
const change = (given) => app.evaluate((_electron, given) => { Object.assign(globalThis.play, given) }, given)
const asked = (kind) => app.evaluate((_electron, kind) => globalThis.play.asked.filter((one) => one.startsWith(kind)), kind)
const size = async (wide, high) => { await app.evaluate(({ BrowserWindow }, [w, h]) => { const window = BrowserWindow.getAllWindows()[0]; window.unmaximize(); window.setContentSize(w, h) }, [wide, high]); await page.waitForFunction((w) => Math.abs(innerWidth - w) < 20, wide); await nap(200) }
const words = async (selector) => ((await page.locator(selector).first().textContent({ timeout: 4000 }).catch(() => null)) ?? '(nothing)').replace(/\s+/g, ' ').trim()
const all = async (selector) => (await page.locator(selector).allTextContents()).map((text) => text.replace(/\s+/g, ' ').trim())
const until = (check, given, timeout = 8000) => page.waitForFunction(check, given, { timeout }).then(() => true, () => false)
const search = async (query) => { await page.fill('#site-search', query); await page.press('#site-search', 'Enter') }
const settled = async () => { await page.waitForSelector('[data-testid=found-status][data-done]', { timeout: 15000 }); await until(() => !document.querySelector('.found-line.is-asking')); await nap(500) }
/** Every line of a column: "North 1 to 78". */
const lines = async (language) => all(`.found-places section[data-language=${language}] .found-line`)
/** Where everything stands. */
const places = () => page.evaluate(() => [...document.querySelectorAll('.found-name, .found-art, .found-go, .found-line b, .found-also, .lean')].map((one) => { const { left, top } = one.getBoundingClientRect(); return `${one.textContent.slice(0, 24)} ${Math.round(left)} ${Math.round(top + scrollY)}` }).join('\n'))

await play({})
await page.reload()
await size(1600, 1000)
await page.click('[data-testid=topbar-browse]')
await page.waitForSelector('#site-search')

/** What came out last, on the page around the search. */
const minutes = (count) => Date.now() - count * 60_000
const AGO = [7, 5, 6, 4 * 24 * 60]
await change({ out: ['Winter Lamp', 'Glass Orchard', 'Tall Harbour', 'Old Lighthouse'].map((title, at) => ({ id: `out-${at}`, title, thumbnail: picture('cover'), kind: at ? 'manga' : 'novel', places: [{ sourceId: idOf('East'), url: work('East', title).url, language: 'en', latestChapter: String(30 + at), latestAt: minutes(AGO[at]) }], latestChapter: String(30 + at), latestAt: minutes(AGO[at]), time: minutes(AGO[at]), fame: 5 - at, known: true })) })
await page.click('[data-testid=topbar-calendar]'); await page.click('[data-testid=topbar-browse]'); await page.waitForSelector('#site-search')

/* ---------- while the sites answer ---------- */
await play({ ...saltRoad(), hold: { search: SITES.map(({ id }) => id) } })
await search('salt road')
ok(await until(() => document.querySelector('#sources-title').textContent === 'Looking' && document.querySelectorAll('.found-asked .is-waits').length === 12), `at first the page says that it looks, with a stroke for each site (${await words('[data-testid=found-status]')})`)
ok(await page.evaluate(() => document.activeElement.id) === 'site-search' && await page.locator('.found .bone').count() > 4, 'the field keeps the focus, and the shape of the work stands there')
await shot(page, 'search-1-looking')
const SLOW = ['South', 'Dune', 'West', 'Late', 'Moor', 'Palm', 'Fjord'].map(idOf)
await hold({ search: SLOW, pages: [idOf('World'), idOf('East')] })
await page.waitForSelector('.found-name')
await until(() => document.querySelectorAll('.found-line.is-here').length === 1)
await nap(1800)
ok((await all('[data-testid=found-language]')).join() === 'Read in Arabic →North, up to chapter 78' && (await lines('ar'))[0] === 'North1 to 78' && !/chapters/.test(await words('.found-facts')), `while one site alone has said what it has, nobody calls that all: ${(await all('[data-testid=found-language]')).join()}; ${(await lines('ar'))[0]}; ${await words('.found-facts')}`)
await hold({ search: SLOW, pages: [idOf('World')] })
await until(() => document.querySelectorAll('.found-line.is-here').length === 2)
ok(await words('#sources-title') === '3 sites so far' && await words('[data-testid=found-status]') === '5 of 12 sites have answered', `then on how many sites the work is so far: ${await words('#sources-title')}, ${await words('[data-testid=found-status]')}`)
ok((await lines('ar')).join('; ') === 'North1 to 78; SouthLooking; DuneLooking' && (await lines('en')).join('; ') === 'East1 to 327; World; WestLooking; MoorLooking', `each language has the sites that have it, and the next ones that are asked: ${(await lines('ar')).join('; ')} | ${(await lines('en')).join('; ')}`)
ok((await all('[data-testid=found-language]')).join(' | ') === 'Read in Arabic →North, up to chapter 78 | Read in EnglishEast, up to chapter 327', `the buttons are there as soon as one site of a language has said what it has: ${(await all('[data-testid=found-language]')).join(' | ')}`)
await shot(page, 'search-2-so-far')

/* ---------- nothing moves any more ---------- */
await hold({ search: [idOf('Late')] })
ok(await until(() => document.querySelectorAll('.found-also .lean').length === 3), 'the others stand below once most sites have answered, also while one still looks')
await nap(1800)
const before = await places()
await hold({})
await settled()
const names = (text) => text.split('\n').filter((line) => !line.startsWith('Late'))
ok(names(await places()).join('\n') === names(before).join('\n') && before.includes('\nLate '), 'a site that comes late takes the line that said so, and nothing else moves')
ok(await words('#sources-title') === 'On 6 sites' && await words('[data-testid=found-status]') === 'All 12 sites have answered', `at the end: ${await words('#sources-title')}, ${await words('[data-testid=found-status]')}`)

/* ---------- what each site has ---------- */
ok((await lines('ar')).join('; ') === 'North1 to 78; South1 to 2616 is missing', `what the Arabic sites have, the fullest first: ${(await lines('ar')).join('; ')}`)
ok((await lines('en')).sort().join('; ') === 'EastAll 327; LateAll 327; WestAll 327; World216 to 327', `and the English ones, without a chapter that is for sale: ${(await lines('en')).sort().join('; ')}`)
ok((await asked('page')).length === 6 && new Set(await asked('page')).size === 6 && await app.evaluate(() => globalThis.play.most) <= 3, `only the pages of this work were asked for, each once and at most three at a time (${(await asked('page')).length}, ${await app.evaluate(() => globalThis.play.most)} at once)`)
ok(await page.locator('.found-places [data-testid=ruler]').count() === 6 && await page.locator('.found-places .ruler-here.is-part').count() === 1, 'each has a ruler, and the missing chapter shows on it')
ok(/^Two sisters carry salt/.test(await words('.found-story p')) && await words('.found-facts') === 'Mira Vale, since 1998. 327 chapters', `the work says what it is about and by whom: ${await words('.found-facts')}`)
await page.click('.found-story button')
ok(await page.evaluate(() => { const text = document.querySelector('.found-story p'); return text.scrollHeight <= text.clientHeight + 1 }) && await words('.found-story button') === 'Less', 'the whole story opens')
await page.click('.found-story button')
ok(await until(() => document.querySelector('.found-key img')?.naturalWidth === 1900 && document.querySelector('.closed-book-cover img')?.naturalWidth === 330), 'its wide picture lies behind its closed book')
const lies = await page.evaluate(() => { const box = document.querySelector('.found-key'), image = box.querySelector('img'), a = box.getBoundingClientRect(), b = image.getBoundingClientRect(), book = document.querySelector('.closed-book').getBoundingClientRect(), face = b.left + 820 / 1900 * b.width; return { gap: b.left > a.left + 1 || b.right < a.right - 1 || b.bottom < a.bottom - 1, face: face > a.left && face < book.left } })
ok(!lies.gap && lies.face, 'and the face in it stands in the gap before the book')
ok((await all('.found-also .lean strong')).join(', ') === 'Salt Road, Salt Road Tales, Old Salt Road' && /Novel, Scroll/.test(await words('.found-also .lean')) && await words('.found-also .lean .cut-number') === '41', `the novel of the same name and works with the words in theirs: ${(await all('.found-also .lean')).join(' | ')}`)
const strips = await page.evaluate(() => [...document.querySelectorAll('.found-also .lean')].map((one) => { const box = (part) => one.querySelector(part).getBoundingClientRect(); return { name: Math.round(box('strong').top), foot: Math.round(box('.lean-art').bottom), number: !!one.querySelector('.cut-number') } }))
ok(new Set(strips.map(({ name }) => name)).size === 1 && new Set(strips.map(({ number }) => number)).size === 2 && strips.every(({ name, foot, number }) => (name - foot < 16) === !number), `the names of a row stand on one line, with a number above them or a longer picture: ${JSON.stringify(strips)}`)
await shot(page, 'search-3-found')

/* ---------- to a work and back ---------- */
const many = (await asked('search')).length + (await asked('page')).length
await page.focus('[data-testid=found-place]:has-text("West")')
const down = await page.evaluate(() => { scrollTo(0, 90); return Math.round(scrollY) })
await page.keyboard.press('Enter')
await page.waitForSelector('#source-manga-title')
ok(await until(() => /Salt Road/.test(document.querySelector('#source-manga-title')?.textContent ?? '')) && (await asked('page')).at(-1).includes('west'), 'a line opens the page of the work on its site')
await page.keyboard.press('Escape')
await page.waitForSelector('.found-name')
const back = await page.evaluate(() => ({ y: Math.round(scrollY), focus: document.activeElement?.textContent, strips: document.querySelectorAll('.lean').length }))
ok(down > 60 && back.y === down && /^West/.test(back.focus) && back.strips === 3, `coming back, the page stands where it was left (${back.y} px, on ${back.focus?.slice(0, 4)})`)
await nap(500)
const then = (await asked('search')).length + (await asked('page')).length
ok(then === many + 1 && await places() !== '', `and no site is asked again (${then - many - 1} more questions)`)
await page.evaluate(() => scrollTo(0, 0))
await page.click('[data-testid=found-language]:has-text("English")')
await page.waitForSelector('#source-manga-title')
ok(/east|west|late/.test((await asked('page')).at(-1)), 'a language button leads to the best site for it')
await page.click('[data-back]')

/* ---------- another work ---------- */
await page.focus('.lean:has-text("Salt Road Tales")')
await page.keyboard.press('ArrowRight')
ok(/Old Salt Road/.test(await page.evaluate(() => document.activeElement.textContent)), 'the arrow keys go from strip to strip')
await page.locator('.lean:has-text("Salt Road Tales") .lean-words').click()
await until(() => document.querySelector('.found-name').getAttribute('aria-label') === 'Salt Road Tales')
await nap(700)
ok(await words('#sources-title') === 'On 2 sites' && (await all('.found-also .lean strong')).join(', ') === 'Salt Road, Salt Road, Old Salt Road' && await page.evaluate(() => scrollY < 5 && document.activeElement.getAttribute('aria-label') === 'Salt Road Tales'), `one on two sites comes up large, and the first one takes its place: ${(await all('.found-also .lean strong')).join(', ')}`)
await page.locator('.lean:has-text("Old Salt Road") .lean-words').click()
ok(await until(() => /Old Salt Road/.test(document.querySelector('#source-manga-title')?.textContent ?? '')), 'one on a single site opens there')
await page.click('[data-back]')
ok(await until(() => document.querySelector('.found-name')?.getAttribute('aria-label') === 'Salt Road Tales'), 'and back again the chosen one is still large')

/* ---------- somebody who presses everything twice ---------- */
const twins = { search: {}, pages: {} }
for (const title of ['Twin Harbour', 'Twin Lakes']) for (const name of ['North', 'East']) { const item = work(name, title); (twins.search[idOf(name)] ??= []).push(item); twins.pages[item.url] = pageOf(item, chapters([1, 12]), { description: 'Two of a kind.' }) }
await play(twins)
await search('twin')
await settled()
const large = () => page.evaluate(() => document.querySelector('.found-name')?.getAttribute('aria-label')), [one, other] = [await large(), (await all('.found-also .lean strong'))[0]]
await page.evaluate(() => scrollTo(0, 0))
const strip = await page.locator('.found-also .lean-art').first().boundingBox(), at = [strip.x + strip.width / 2, strip.y + 60]
await page.mouse.click(...at); await nap(90); await page.mouse.click(...at, { clickCount: 2 })
await nap(900)
ok(one !== other && await large() === other, `a double click on another work brings it up, and not back again (${one}, then ${await large()})`)

/* ---------- a work that is being read ---------- */
const moon = { search: {}, pages: {} }
for (const [name, list] of [['North', chapters([1, 20])], ['Dune', chapters([1, 30])], ['East', chapters([1, 30])]]) { const item = work(name, 'Paper Moon'); moon.search[idOf(name)] = [item]; moon.pages[item.url] = pageOf(item, list, { description: 'A lamp goes out.' }) }
await play(moon)
await search('paper moon')
await settled()
ok((await all('.found-goes button')).join(' | ') === 'Resume chapter 12 →North | Read in EnglishEast, all 30' && await page.locator('.found-goes .button').count() === 1, `the first button goes on where reading stopped: ${(await all('.found-goes button')).join(' | ')}`)
ok(/^North/.test((await lines('ar'))[0]) && await page.locator('.found-line:has-text("North") .found-line-home').count() === 1 && await page.locator('.found-places .ruler-place').count() === 3, 'its site stands first, and the red line shows on every ruler')
await shot(page, 'search-4-reading')
const gate = work('North', 'Red Gate')
await play({ search: { [idOf('North')]: [gate] }, pages: { [gate.url]: pageOf(gate, chapters([1, 5])) } })
await search('red gate')
await settled()
ok((await all('.found-goes button')).join(' | ') === 'Read in Arabic →North, all 5 | Read chapter 5 againNorth' && await words('.found-goes .button') === 'Read in Arabic →North, all 5', `one that was read to its end is only offered again: ${(await all('.found-goes button')).join(' | ')}`)

/* ---------- an Arabic name ---------- */
const lamp = { search: {}, pages: {} }
for (const name of ['World', 'East', 'West']) { const item = work(name, 'Night Lamp', name === 'World' ? { names: ['Night Lamp', 'مصباح الليل'] } : {}); lamp.search[idOf(name)] = name === 'World' ? [item] : { 'Night Lamp': [item] }; lamp.pages[item.url] = pageOf(item, chapters([1, 9]), { language: 'en' }) }
{ const item = work('North', 'مصباح الليل'); lamp.search[idOf('North')] = [item]; lamp.pages[item.url] = pageOf(item, chapters([1, 5]), { description: 'مصباح لا ينطفئ. '.repeat(30) }) }
await play(lamp)
await search('مصباح الليل')
await settled()
ok(await words('#sources-title') === 'On 4 sites' && (await asked('search')).includes(`search ${idOf('East')} Night Lamp`), `a name typed in Arabic finds the work on English sites, too: ${await words('#sources-title')}`)
ok((await asked('anilist')).join() === 'anilist Night Lamp', `and AniList is asked by the name it understands: ${await asked('anilist')}`)
await shot(page, 'search-5-arabic')

/* ---------- explicit, silent, nothing, no connection ---------- */
const grey = { search: {}, pages: {} }
for (const [name, title, state] of [['North', 'Red Curtain', 'explicit'], ['East', 'Red Curtain', 'explicit'], ['West', 'Red Curtain Falls', null]]) { const item = work(name, title); grey.search[idOf(name)] = [item]; grey.pages[item.url] = state ?? pageOf(item, chapters([1, 8])) }
await play(grey)
await search('red curtain')
await settled(); await nap(900)
ok(await words('#sources-title') === 'On 1 site' && await page.evaluate(() => document.querySelector('.found-name').getAttribute('aria-label')) === 'Red Curtain Falls' && !(await page.locator('.lean').count()), `an explicit work leaves the page, and the next one comes up: ${await words('.found-name')}`)
const mute = saltRoad(); mute.search[idOf('South')] = 'silent'; mute.search[idOf('Fjord')] = 'silent'
await play(mute)
await search('salt road')
await settled()
ok(await words('[data-testid=found-status]') === '10 of 12 answered, South and Fjord did not' && (await lines('ar')).at(-1) === 'SouthNo answerAsk again', `sites that did not answer are named, in their language as well: ${(await lines('ar')).join('; ')}`)
await shot(page, 'search-6-silent')
await change({ search: saltRoad().search, asked: [] })
const stood = names(await places()).filter((line) => !/^(South|Fjord)/.test(line)).join('\n')
await page.click('[data-testid=search-again]')
await settled()
ok((await asked('search')).sort().join() === [`search ${idOf('Fjord')} salt road`, `search ${idOf('South')} salt road`].sort().join() && await words('#sources-title') === 'On 6 sites', `asked again, only they are asked: ${(await asked('search')).length} questions, ${await words('#sources-title')}`)
ok(names(await places()).filter((line) => !/^(South|Fjord)/.test(line)).join('\n') === stood, 'and what is here stays where it is')
// It was found, but the lists of its chapters do not come: they are asked for once more with the next search, and not only a quarter of an hour later.
await play({ ...saltRoad(), pages: {} })
await page.reload(); await page.click('[data-testid=topbar-browse]'); await page.waitForSelector('#site-search')
await search('salt road')
await settled()
ok((await lines('ar')).join('; ') === 'NorthNo answer; SouthNo answer' && (await all('[data-testid=found-language]')).join(' | ') === 'Read in Arabic →North | Read in EnglishEast', `without a list the buttons still lead there: ${(await lines('ar')).join('; ')}`)
await change({ pages: saltRoad().pages })
await search('salt road')
await settled()
ok((await lines('ar')).join('; ') === 'North1 to 78; South1 to 2616 is missing', `and the next search asks for the lists again: ${(await lines('ar')).join('; ')}`)
await play({ search: { [idOf('Moor')]: 'silent' } })
await search('nowhere to be found')
await settled()
ok(await words('#sources-title') === 'No site has it' && (await all('[data-testid=found-nothing] button')).join(' | ') === 'Clear the search | Ask Moor again', `nothing found: ${await words('[data-testid=found-nothing]')}`)
ok(await words('#just-out-title') === 'Just out' && (await all('[data-testid=just-out] .lean')).join(' | ') === '31Glass Orchard5 min, East | 32Tall Harbour6 min, East | 30Winter Lamp7 min, East', `with what came out last below it, the newest first and nothing old: ${(await all('[data-testid=just-out] .lean')).join(' | ')}`)
await shot(page, 'search-7-nothing')
await play({ search: Object.fromEntries(SITES.map(({ id }) => [id, 'silent'])) })
await search('salt road')
await settled()
ok(await words('#sources-title') === 'No site answered' && (await all('[data-testid=found-nothing] button')).join() === 'Try again', `no connection: ${await words('[data-testid=found-nothing]')}`)
// The app has more sites than this suite: a stroke for each of twenty.
const room = () => page.evaluate(() => {
  const row = document.querySelector('.found-asked'), more = Array.from({ length: 20 - row.querySelectorAll('i').length }, () => row.insertBefore(row.querySelector('i').cloneNode(), row.firstChild))
  const free = document.querySelector('#site-search').closest('form').getBoundingClientRect().left - row.querySelector('i:last-of-type').getBoundingClientRect().right
  for (const one of more) one.remove()
  return Math.round(free)
})
await size(1094, 620)
await page.waitForTimeout(400)
const over = await page.locator('#sources-title').evaluate((title) => title.scrollWidth - title.clientWidth)
ok(over <= 1 && await room() > 0, `on a small laptop the strokes of twenty sites stand between the heading and the search field (${over} px of the heading under them, ${await room()} px free)`)
await size(1500, 940)
await change(saltRoad())
await page.click('[data-testid=search-again]')
await settled()
ok(await words('#sources-title') === 'On 6 sites', 'and Try again finds it once the connection is back')
await page.locator('.field-clear').click()
await page.fill('#site-search', 'salt road')
await page.click('.sites-field svg')
await settled()
ok(await words('#sources-title') === 'On 6 sites', 'a press on the magnifier looks for it like Enter')
await play({ search: Object.fromEntries(SITES.map(({ id }) => [id, 'silent'])) })
await search('salt road')
await settled()
await change(saltRoad())
await page.evaluate(() => window.dispatchEvent(new Event('online')))
ok(await until(() => document.querySelector('#sources-title').textContent === 'On 6 sites', null, 4000), `by itself as well, when Windows says that the connection is back: ${await words('#sources-title')}`)
await settled()

/* ---------- AniList answers after all sites ---------- */
const lane = work('East', 'Quiet Lane')
await play({ search: { [idOf('East')]: [lane] }, pages: { [lane.url]: pageOf(lane, chapters([1, 9])) }, media: media({ title: 'Quiet Lane', description: 'A lane nobody leaves.', staff: [{ role: 'Story & Art', name: 'Ira Holm' }], startYear: 2001, status: 'FINISHED', chapters: 40 }), mediaWait: 3500 })
await search('quiet lane')
await until(() => document.querySelectorAll('.found-line.is-here').length === 1)
await nap(1800)
ok((await lines('en'))[0] === 'East1 to 9' && !/chapters/.test(await words('.found-facts')), `while AniList is still asked nobody says that nine chapters are all: ${(await lines('en'))[0]}; ${await words('.found-facts')}`)
ok(await until(() => document.querySelector('.found-story p')?.textContent === 'A lane nobody leaves.') && await words('.found-facts') === 'Ira Holm, 2001. Finished, 40 chapters' && (await all('[data-testid=found-language]')).join() === 'Read in English →East, up to chapter 9', `its answer comes to the page by itself: ${await words('.found-facts')}; ${(await all('[data-testid=found-language]')).join()}`)

const pier = work('East', 'Quiet Pier')
await play({ search: { [idOf('East')]: [pier] }, pages: { [pier.url]: pageOf(pier, chapters([1, 9])) }, media: media({ title: 'Quiet Pier', description: 'A pier nobody leaves.', staff: [], startYear: 2002, status: 'FINISHED', chapters: 40 }), mediaWait: 400 })
await search('quiet pier')
await until(() => document.querySelectorAll('.found-line.is-here').length === 1)
ok(await until(() => document.querySelector('.found-story p')?.textContent === 'A pier nobody leaves.', null, 900), 'and at once, not when something else happens to the page')

/* ---------- a finished work, of which AniList counts the extras as well ---------- */
const mill = { search: {}, pages: {}, media: media({ title: 'Quiet Mill', description: 'A mill nobody leaves.', staff: [], startYear: 2005, status: 'FINISHED', chapters: 224 }), mediaWait: 400, hold: { pages: [idOf('North'), idOf('East'), idOf('West')] } }
for (const [name, list] of [['North', chapters([136, 220])], ['East', chapters([1, 220])], ['West', chapters([1, 220])]]) { const item = work(name, 'Quiet Mill'); mill.search[idOf(name)] = [item]; mill.pages[item.url] = pageOf(item, list) }
await play(mill)
await page.evaluate(() => { window.said = new Set(); const look = () => { const isIt = document.querySelector('.found-name')?.getAttribute('aria-label') === 'Quiet Mill'; for (const [, count] of (isIt && document.querySelector('.found-facts')?.textContent.matchAll(/(\d+) chapters/g)) || []) window.said.add(count); window.looking = requestAnimationFrame(look) }; look() })
await search('quiet mill')
await until(() => /Finished/.test(document.querySelector('.found-facts')?.textContent ?? ''))
await hold({}); await settled()
ok((await lines('en')).join('; ') === 'EastAll 220; WestAll 220' && await words('.found-facts') === '2005. Finished, 220 chapters' && (await page.evaluate(() => { cancelAnimationFrame(window.looking); return [...window.said].join() })) === '220', `where the sites agree on the last chapter nobody misses the extras: ${(await lines('en')).join('; ')}; ${await words('.found-facts')}`)

/* ---------- a cover hardly larger than a stamp ---------- */
const stamp = { search: {}, pages: {}, media: { title: 'Quiet Stamp', description: 'A stamp.', staff: [], startYear: 2005, status: 'RELEASING', chapters: null, coverUrl: 'https://s4.anilist.co/file/front.png' }, mediaWait: 900, hold: { search: [idOf('East')] } }
for (const [name, cover] of [['North', 'stamp'], ['East', 'cover']]) { const item = work(name, 'Quiet Stamp', { thumbnail: picture(cover) }); stamp.search[idOf(name)] = [item]; stamp.pages[item.url] = pageOf(item, chapters([1, 9])) }
await play(stamp)
await page.evaluate(() => { window.books = []; const look = () => { const wide = document.querySelector('.found-name')?.getAttribute('aria-label') === 'Quiet Stamp' && document.querySelector('.closed-book img')?.naturalWidth; if (wide && window.books.at(-1) !== wide) window.books.push(wide); window.looking = requestAnimationFrame(look) }; look() })
await search('quiet stamp')
await until(() => window.books.length > 0); await hold({}); await settled(); await nap(900)
ok(await page.evaluate(() => { cancelAnimationFrame(window.looking); return window.books.join() }) === '110,460', `it gives way to the sharp one of AniList, whichever site answers meanwhile (${await page.evaluate(() => window.books.join(', '))} px wide)`)

/* ---------- nobody knows what it is about ---------- */
const reef = work('East', 'Quiet Reef')
await play({ search: { [idOf('East')]: [reef] }, pages: { [reef.url]: pageOf(reef, chapters([1, 9])) }, mediaWait: 1200, hold: { pages: [idOf('East')] } })
await search('quiet reef')
await page.waitForSelector('.found-name')
const stands = () => page.evaluate(() => ['.found-name', '.found-facts', '.found-art'].map((one) => Math.round(document.querySelector(one).getBoundingClientRect().top)).join())
const atFirst = [await stands(), await page.locator('.found-story .bone').count()]
await hold({}); await settled(); await nap(1300)
ok(atFirst[1] === 3 && await page.locator('.found-story .bone').count() === 0 && await stands() === atFirst[0], `without a story the name stays where it was: ${atFirst[0]}, then ${await stands()}`)

/* ---------- a work that nearly every site has ---------- */
const MORE = ['Ash', 'Bay', 'Cove', 'Dell', 'Elm', 'Fen'].map((name) => site(name, 'en')), comics = [...SITES.filter(({ novels }) => !novels), ...MORE], common = { search: {}, pages: {} }
// The first one has lost its cover.
comics.forEach(({ id, name }, at) => { const url = `https://${name.toLowerCase()}-fake-site.com/work/tide`, item = { sourceId: id, url, title: 'Tide', thumbnail: at ? picture('cover') : picture('lost'), latestChapter: null }; common.search[id] = [item]; common.pages[url] = pageOf(item, chapters([1, 60 - at]), name === 'World' ? { language: 'en' } : {}) })
await play({ ...common, sites: [...SITES, ...MORE] })
await page.reload(); await page.click('[data-testid=topbar-browse]'); await page.waitForSelector('#site-search')
await search('tide')
await settled()
const folded = await lines('en')
ok(await words('#sources-title') === 'On 16 sites' && folded.length === 8 && folded.at(-1) === '5 more sites', `a work on many sites shows the fullest ones, and the others behind one line: ${folded.join('; ')}`)
ok(await until(() => document.querySelector('.closed-book-cover img')?.naturalWidth === 330), 'where the first site has lost its cover, the next one has it')
await page.locator('[data-testid=found-more]').dblclick()
await nap(400)
ok((await lines('en')).length === 12 && await page.evaluate(() => [...document.querySelectorAll('[data-language=en] .found-line')].indexOf(document.activeElement)) === 7, 'a press shows all of them, and the first of these is next')
await page.keyboard.press('Enter'); await page.waitForSelector('#source-manga-title'); await page.click('[data-back]'); await page.waitForSelector('.found-name')
ok((await lines('en')).length === 12, 'coming back they are still open')
await play(saltRoad())
await page.reload(); await page.click('[data-testid=topbar-browse]'); await page.waitForSelector('#site-search')
await search('salt road')
await settled()

/* ---------- every window ---------- */
const long = 'The Unfinished Letters of a Lighthouse Keeper and the Bird That Would Not Leave: Second Winter'
for (const [wide, high] of [[1600, 1000], [1100, 700], [920, 680], [720, 560], [2560, 1400]]) {
  await size(wide, high)
  const wrong = await page.evaluate(() => {
    const edge = document.documentElement.clientWidth, found = document.documentElement.scrollWidth > edge ? ['the page scrolls sideways'] : [], box = (one) => one.getBoundingClientRect()
    for (const one of document.querySelectorAll('.found-name, .found-go, .found-line, #site-search, .found-story, .found-head h2')) if (box(one).right > edge + 1 || box(one).width < 20) found.push(`${one.className || one.id} ends at ${Math.round(box(one).right)} of ${edge}`)
    const words = box([...document.querySelectorAll('.found-go')].at(-1)), art = box(document.querySelector('.found-art'))
    if (Math.abs(words.bottom - art.bottom) > 1.5) found.push(`the words end at ${Math.round(words.bottom)}, the picture at ${Math.round(art.bottom)}`)
    return found
  })
  ok(!wrong.length, `${wide} x ${high}: everything has room${wrong.length ? `, but ${wrong.join('; ')}` : ''}`)
  await shot(page, `search-8-${wide}`)
}
await size(720, 560)
const narrow = await page.evaluate(() => { const at = (one) => Math.round(document.querySelector(one).getBoundingClientRect().bottom); return { goes: at('.found-goes'), window: innerHeight, field: Math.round(document.querySelector('#site-search').form.getBoundingClientRect().right) } })
ok(narrow.goes < narrow.window - 40, `in the smallest window where to read it is seen without scrolling (${narrow.goes} of ${narrow.window})`)
// Somebody who reads it has a longer button first, and both do not fit beside each other.
await play({ ...moon, hold: { search: SITES.map(({ id }) => id) } })
await search('paper moon')
await page.waitForSelector('.found-name-bone')
ok(await page.evaluate(() => { const tops = [...document.querySelectorAll('.found-go-bone')].map((one) => Math.round(one.getBoundingClientRect().top)); return tops.length === 2 && tops[0] === tops[1] }), 'the shapes of the buttons stand beside each other there, as the buttons will')
await hold({}); await settled()
const beside = await page.evaluate(() => { const at = (one) => { const { top, bottom } = document.querySelector(one).getBoundingClientRect(); return [Math.round(top), Math.round(bottom)] }; return { story: at('.found-rest')[0], picture: at('.found-art'), window: innerHeight } })
ok(beside.picture[0] - beside.story <= 1 && beside.picture[1] < beside.window, `the picture begins beside the story, also under a longer button (${JSON.stringify(beside)})`)
{ const item = work('North', 'مصباح الليل الطويل'); await play({ search: { [idOf('North')]: [item] }, pages: { [item.url]: pageOf(item, chapters([1, 5])) } }) }
await search('مصباح الليل الطويل')
await settled()
const side = await page.evaluate(() => { const { left, right } = document.querySelector('.found-name').getBoundingClientRect(); return { left: Math.round(left), right: Math.round(right) } })
ok(side.right <= narrow.field + 1 && side.left >= 90, `an Arabic name keeps to the margins there (${side.left} to ${side.right}, the field ends at ${narrow.field})`)
await size(1100, 700)
const far = { search: {}, pages: {} }
{ const item = work('North', long, { thumbnail: null }); far.search[idOf('North')] = [item]; far.pages[item.url] = pageOf(item, chapters([1, 3])) }
await play(far)
await search('lighthouse keeper')
await settled()
const set = await page.evaluate(() => { const name = document.querySelector('.found-name'), words = document.querySelector('.found-words').getBoundingClientRect(); return { lines: name.children.length, right: name.getBoundingClientRect().right <= words.right + 1, title: name.title, book: document.querySelector('.closed-book .is-printed') !== null } })
ok(set.lines === 3 && set.right && set.title === long && set.book, `a very long name takes three lines, says all of itself when it is pointed at, and is printed on the book of a work without a cover (${JSON.stringify(set)})`)
await shot(page, 'search-9-long')

/* ---------- a contrast theme ---------- */
const mixed = saltRoad(); mixed.search[idOf('Fjord')] = 'silent'
await play({ ...mixed, hold: { search: [idOf('Quill')] } })
await search('salt road')
await page.waitForSelector('.found-line.is-here .ruler-here')
await until(() => document.querySelector('.found-asked .is-silent') && document.querySelector('.found-asked .is-waits'))
await page.emulateMedia({ forcedColors: 'active', colorScheme: 'dark' })
await nap(500)
const plain = await page.evaluate(() => { const colour = (one, name = 'backgroundColor') => getComputedStyle(document.querySelector(one))[name]; return { page: colour('body'), has: colour('.found-asked .is-has'), no: colour('.found-asked .is-no'), silent: colour('.found-asked .is-silent'), ruler: colour('.found-line .ruler-here') } })
ok(new Set([plain.page, plain.has, plain.no, plain.silent]).size === 4 && plain.ruler !== plain.page, `with a contrast theme the strokes and the rulers are seen as well (${JSON.stringify(plain)})`)
await page.emulateMedia({ forcedColors: 'none', colorScheme: null })
await hold({}); await settled()

/* ---------- a slow PC, and nobody who may be asked ---------- */
await page.evaluate(() => document.documentElement.setAttribute('data-light', ''))
await play({ ...saltRoad(), hold: { search: [idOf('East')] } })
await search('salt road')
await until(() => document.querySelectorAll('.found-also .lean').length > 1)
await page.evaluate(() => { window.moved = 0; const { animate } = Element.prototype; Element.prototype.animate = function (...given) { window.moved++; return animate.apply(this, given) } })
await hold({}); await settled()
ok(await page.evaluate(() => window.moved) === 0, 'in light mode nothing glides')
await page.evaluate(() => { document.documentElement.removeAttribute('data-light'); return window.mangaShelf.setAutoLookupOnline?.(false) })
const harbour = { search: {}, pages: {}, media: { title: 'Quiet Harbour', description: 'no', staff: [], startYear: 1, status: null, chapters: null } }
for (const [name, last, language] of [['East', 4], ['World', 2, 'fr']]) { const item = work(name, 'Quiet Harbour'); harbour.search[idOf(name)] = [item]; harbour.pages[item.url] = pageOf(item, chapters([1, last]), { description: '<p>A harbour.</p>', author: 'Ada', language }) }
await play(harbour)
await search('quiet harbour')
await settled()
ok(!(await asked('anilist')).length && await words('.found-story p') === 'A harbour.' && await words('.found-facts') === 'Ada. 4 chapters', `without "Look up new series online" nobody but the sites is asked, and theirs is the story: ${await words('.found-facts')}`)
ok((await lines('en')).join('; ') === 'EastAll 4; WorldFrench1 to 2' && (await all('.found-goes button')).join() === 'Read in English →East, all 4' && (await all('.found-nowhere')).join() === 'Not found', `another language is named beside its site and has no button: ${(await lines('en')).join('; ')}`)

await app.close()
server.closeAllConnections(); server.close()
ok(errors.length === 0, `no page errors (${errors.join('; ')})`)
