// Works that share their name on AniList ("Orange" is five of them), with what it really answered (tests/fixtures/
// anilist-names.json): the right one is taken, or the person is asked, and a wrong one can be put right. Works are made
// here, under .tmp/anilist-names; the AniList they are looked up at is made here too.
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, resolve } from 'node:path'
import { launchApp, ROOT, shot, openSeriesSettings } from './harness.mjs'
import { drawPng, makeZip } from './fixtures.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const nap = (ms) => new Promise((done) => setTimeout(done, ms))
const range = (from, to) => Array.from({ length: Math.max(0, to - from + 1) }, (_, index) => from + index)
const BASE = resolve(ROOT, '.tmp/anilist-names')
rmSync(BASE, { recursive: true, force: true })
mkdirSync(BASE, { recursive: true })
async function until(check, patience = 10_000) {
  const end = Date.now() + patience
  for (;;) {
    try { if (await check()) return true } catch { /* not yet */ }
    if (Date.now() > end) return false
    await nap(100)
  }
}

/* ---------- AniList, as it answered ---------- */
const answers = JSON.parse(readFileSync(resolve(import.meta.dirname, '../fixtures/anilist-names.json'), 'utf8'))
const rows = new Map(Object.values(answers).flat().map((row) => [row[0], row]))
const covers = new Map()
/** Every entry has a cover of its own colour. */
const coverOf = (id) => { if (!covers.has(id)) covers.set(id, drawPng(230, 330, (x, y) => (x < 10 || y < 10 || x > 219 || y > 319 ? [255, 255, 255] : [(id * 67) % 200, (id * 31) % 200, (id * 131) % 200]))); return covers.get(id) }
const asked = []
const server = createServer((req, res) => {
  const picture = /\/cover\/(\d+)/.exec(req.url ?? '')
  if (picture) { res.writeHead(200, { 'content-type': 'image/png' }); res.end(coverOf(Number(picture[1]))); return }
  const media = ([id, english, romaji, synonyms, chapters, popularity, year, country, by]) => ({
    id, title: { english, romaji, native: null }, synonyms, chapters, popularity, volumes: null, format: 'MANGA', status: 'FINISHED', startDate: { year }, averageScore: 70, countryOfOrigin: country,
    description: `The story of ${romaji} by ${by}.`, siteUrl: `https://anilist.co/manga/${id}`, genres: ['Drama'], tags: [], staff: { edges: [{ role: 'Story & Art', node: { name: { full: by } } }] }, recommendations: { nodes: [] }, bannerImage: null,
    coverImage: { extraLarge: `http://127.0.0.1:${server.address().port}/cover/${id}.png`, large: null }
  })
  let raw = ''
  req.on('data', (chunk) => { raw += chunk })
  req.on('end', () => {
    const { query = '', variables = {} } = JSON.parse(raw || '{}')
    if (variables.search !== undefined || (variables.id && !query.includes('mediaListEntry'))) asked.push(variables.search ?? variables.id)
    const list = Object.entries(answers).find(([name]) => name.toLowerCase() === String(variables.search).toLowerCase())?.[1] ?? []
    const data = query.includes('Page(') ? { Page: { media: variables.ids ? [] : list.map(media) } } : { Media: rows.has(Number(variables.id)) ? media(rows.get(Number(variables.id))) : null }
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ data }))
  })
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const ENV = { MANGA_SHELF_ANILIST_OFF: '', MANGA_SHELF_ANILIST_API: `http://127.0.0.1:${server.address().port}/graphql`, MANGA_SHELF_ANILIST_MIN_INTERVAL_MS: '0', MANGA_SHELF_OPEN_EXTERNAL: 'off', MANGA_SHELF_LOOKUP_FAIL: 'offline', MANGA_SHELF_LOOKUP_FIXTURES: join(BASE, 'none'), MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_CALENDAR_OFF: '1' }

/* ---------- files and the app ---------- */
const page1 = drawPng(200, 300, (x, y) => ((x >> 5) + (y >> 5)) % 2 ? [60, 60, 60] : [240, 240, 240])
const cbz = makeZip([{ name: '001.png', data: page1 }, { name: '002.png', data: page1 }])
function lay(name, count) {
  const folder = join(BASE, 'works', name)
  mkdirSync(folder, { recursive: true })
  for (const n of range(1, count)) writeFileSync(join(folder, `Chapter ${n}.cbz`), cbz)
  return folder
}
const errors = []
async function open(name, files = {}) {
  const userData = join(BASE, `userdata-${name}`)
  mkdirSync(join(userData, 'covers'), { recursive: true })
  writeFileSync(join(userData, 'settings.json'), JSON.stringify({ autoLookupOnline: true, autoUpdate: false, enhanceWhileReading: false, anilistUserId: 7, anilistUserName: 'Reader' }))
  for (const [file, content] of Object.entries(files)) writeFileSync(join(userData, file), Buffer.isBuffer(content) ? content : JSON.stringify(content))
  const { app, page } = await launchApp({ userData, env: ENV })
  page.on('pageerror', (error) => errors.push(error.message))
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1366, 768))
  await page.waitForSelector('#home')
  const file = () => JSON.parse(readFileSync(join(userData, 'library.json'), 'utf8'))
  const add = async (folder) => {
    await app.evaluate((_, path) => { process.env.MANGA_SHELF_PICK = path }, folder)
    await page.click('#home')
    await page.click('#add')
    await page.click('[data-testid=choose-folder]')
    await page.waitForSelector('[data-testid=scan-summary]')
    await page.locator('[data-testid=find-online]').uncheck()
    await page.click('#add-dialog button[type=submit]')
    await until(async () => !(await page.locator('#add-dialog[open]').count()))
  }
  const work = async (title) => { await page.click('#home'); await page.locator('.series-card').filter({ hasText: title }).first().click(); await page.waitForSelector('#shelf-title') }
  return { app, page, file, add, work, userData, close: () => app.close() }
}
const text = async (page, selector) => ((await page.locator(selector).count()) ? (await page.locator(selector).first().innerText()).replace(/\s+/g, ' ').trim() : '')
const picker = async (page) => { await until(async () => !(await page.locator('#anilist-picker-dialog .micro[role=status]').count())); return (await page.locator('[data-testid=anilist-candidate]').allInnerTexts()).map((entry) => entry.replace(/\s+/g, ' ')) }
const search = async (page, name) => { await page.fill('[data-testid=anilist-search-name]', name); await page.click('[data-testid=anilist-search-again]'); await nap(200); return picker(page) }

/* ---------- 1) The right one of several ---------- */
{
  const t = await open('taken')
  await t.add(lay('Orange', 22))
  ok(await until(() => t.file().series[0].anilist?.id === 65573), 'five works are called Orange: the one by Ichigo Takano is taken, by its readers and its length')
  await t.add(lay('Ares', 40))
  ok(await until(() => t.file().series[1].anilist?.id === 31076), 'a folder “Ares” is the manhwa of that name, not “Area”, which is also called so')
  await t.add(lay('Monster (1994)', 12))
  ok(await until(() => t.file().series[2].anilist?.id === 30001), 'a year behind the name does not hide the work, and says which one it is')
  await t.add(lay('Hero', 20))
  ok(await until(async () => (await t.page.locator('.notice', { hasText: 'Hero' }).filter({ hasText: 'Choose AniList entry' }).count()) > 0), 'where nobody can know which one it is, the person is asked')
  ok(await until(() => t.file().series.length === 4) && t.file().series[3].anilist === undefined, 'and nothing is taken')
  const LONG = 'the_orange_house_(2021)_(digital)_(a_group_with_a_long_name)'
  await t.add(lay(LONG, 2))
  await until(() => t.file().series.length === 5)
  await t.work(LONG)
  await openSeriesSettings(t.page)
  await t.page.click('[data-testid=choose-anilist]')
  await t.page.waitForSelector('[data-testid=anilist-picker-message]')
  const [wide, room] = await t.page.locator('#anilist-picker-dialog').evaluate((dialog) => [dialog.scrollWidth, dialog.clientWidth])
  ok(wide <= room, `a name without blanks does not push the dialog out of its frame (${wide} of ${room} px)`)
  await t.close()
}

/* ---------- 2) A wrong one from before, put right ---------- */
{
  const folder = lay('Orange', 22)
  const sign = (bytes) => createHash('sha1').update(bytes).digest('hex').slice(0, 10)
  const wrongCover = `orange_v1_${sign(coverOf(174080))}.png`
  const rightCover = `orange_v1_${sign(coverOf(65573))}.png`
  const [id, , title, synonyms, chapters, , year, , by] = rows.get(174080)
  const entry = { id, title, romaji: title, english: null, native: null, synonyms, description: 'The wrong one.', genres: [], tags: [], staff: [{ name: by, role: 'Story & Art' }], startYear: year, status: 'FINISHED', chapters, volumes: null, averageScore: 60, siteUrl: `https://anilist.co/manga/${id}`, coverUrl: `http://127.0.0.1:${server.address().port}/cover/${id}.png`, updatedAt: Date.now(), confidence: 100, noSync: true }
  const series = { id: 'orange', title: 'Orange', rootPath: folder, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, anilist: entry, customCovers: { 1: wrongCover }, chapters: range(1, 22).map((n) => ({ key: String(n), number: n, label: `Chapter ${n}`, file: `Chapter ${n}.cbz`, kind: 'zip', variants: [] })) }
  const t = await open('right', {
    'library.json': { version: 1, series: [series], progress: {}, read: { orange: range(1, 10).map(String) }, bookmarks: {}, followed: [], news: [], readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 }, generation: 1, seriesCount: 1 },
    'anilist-sync.json': { version: 1, accountId: 7, queue: [], synced: { orange: { mediaId: 174080, progress: 10, status: 'CURRENT', accountId: 7, at: 1 } }, lastError: null, lastSyncedAt: 1 },
    [`covers/${wrongCover}`]: coverOf(174080)
  })
  const { page } = t
  const now = () => t.file().series[0]
  await t.work('Orange')
  ok(/Hanainu/.test(await text(page, '[data-testid=anilist-author]')), 'a library in which the wrong Orange was taken')
  await openSeriesSettings(page)
  await page.click('[data-testid=choose-anilist]')
  await page.waitForSelector('[data-testid=anilist-candidate]')
  const list = await picker(page)
  ok(list.length === 9 && /Ichigo Takano/.test(list[0]), `“Choose AniList entry…” lists all of them with their authors, the likeliest first: ${list[0]}`)
  ok(list.filter((line) => /\(now\)/.test(line)).join().includes('Hanainu'), 'and says which one it is now')
  await shot(page, 'anilist-names-picker')
  await page.keyboard.press('Escape')
  ok(await page.locator('#anilist-picker-dialog[open]').count() === 0 && await page.locator('#settings-dialog[open]').count() === 1, 'Escape closes it at once, and only it')
  await page.click('[data-testid=choose-anilist]')
  await page.waitForSelector('[data-testid=anilist-candidate]')
  await picker(page)
  ok((await search(page, 'Bastard'))[0].includes('Carnby Kim'), 'another name can be typed')
  ok((await search(page, 'https://anilist.co/manga/31076/Ares/')).join().includes('Geum-Cheol Ryu'), 'or the address of the entry')
  await search(page, 'zzz')
  ok(/AniList has no manga called “zzz”/.test(await text(page, '[data-testid=anilist-picker-message]')), 'a name nobody has says so, and what to do')
  await search(page, 'Orange')
  await page.click('[data-testid=anilist-pick-65573]')
  ok(await until(() => now().anilist.id === 65573 && now().anilist.manual === true), 'the right one is chosen')
  ok(await until(async () => (await page.locator('.notice', { hasText: '“ORANGE” is still in your list on AniList, at chapter 10' }).count()) > 0), 'a notice says what was written for the wrong one')
  ok(now().customCovers['1'] === rightCover && existsSync(join(t.userData, 'covers', rightCover)), 'its cover comes with it')
  ok(now().anilist.noSync === true, '“Don’t sync my progress” stays as it was')
  const before = asked.length
  await page.click('[data-testid=refresh-anilist]')
  ok(await until(async () => /info saved/.test(await text(page, '[data-testid=anilist-settings-message]'))), '“Refresh info” updates it')
  ok(now().anilist.id === 65573 && now().anilist.manual === true && JSON.stringify(asked.slice(before)) === '[65573]', `the same entry is asked for, and the choice stays (${JSON.stringify(asked.slice(before))})`)
  await page.keyboard.press('Escape')
  ok(await until(async () => /Ichigo Takano/.test(await text(page, '[data-testid=anilist-author]'))), 'the page of the work names the right author')
  await shot(page, 'anilist-names-right')
  await t.close()
}
ok(!errors.length, `no errors in the window${errors.length ? `: ${errors.slice(0, 3).join(' | ')}` : ''}`)
server.close()
