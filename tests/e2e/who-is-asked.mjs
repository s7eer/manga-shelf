// PRIVACY.md says whom the app asks, and how to stop it. Here every way out ends at a proxy on this computer, which notes the name of the
// server and refuses. A server that is new here belongs on that page first, in both languages, and then into LOOK_UPS.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import { makePng, makeZip } from './fixtures.mjs'
import { goHome, launchApp, ROOT } from './harness.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const WORK = resolve(ROOT, '.tmp/who-is-asked'), DATA = join(WORK, 'user'), WORKS = join(WORK, 'works'), NEW = join(WORK, 'new', 'Paper Moon Rising')
rmSync(WORK, { recursive: true, force: true })
mkdirSync(DATA, { recursive: true })
const pages = Array.from({ length: 4 }, (_, index) => ({ name: `00${index + 1}.png`, data: makePng(700, 1000) }))
for (const folder of [join(WORKS, 'Harbour Nine'), join(WORKS, 'Silver Road'), NEW]) {
  mkdirSync(folder, { recursive: true })
  for (const number of [1, 2]) writeFileSync(join(folder, `Chapter ${number}.cbz`), makeZip(pages))
}

const asked = new Set()
const proxy = createServer((request, response) => { asked.add(request.url); response.writeHead(502).end() })
proxy.on('connect', (request, socket) => { asked.add(request.url.replace(/:443$/, '')); socket.on('error', () => {}); socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n') })
await new Promise((done) => proxy.listen(0, '127.0.0.1', done))
/** Who was asked since the last time this was called. */
const names = () => { const list = [...asked].sort(); asked.clear(); return list }

const place = (host) => host.split('.').slice(-2).join('.')
const MAGAZINES = ['pages', 'work-pages', 'issue-pages'].flatMap((name) => [...readFileSync(resolve(ROOT, `src/shared/calendar/${name}.ts`), 'utf8').matchAll(/https:\/\/([\w.-]+)/g)].map(([, host]) => host))

async function start(autoLookupOnline, env = {}) {
  asked.clear()
  writeFileSync(join(DATA, 'settings.json'), JSON.stringify({ autoImportFolder: WORKS, autoLookupOnline, autoUpdate: true }))
  await page.waitForFunction(() => document.querySelectorAll('.series-card').length >= 2, null, { timeout: 60_000 })
  // The last thing the app looks up by itself begins 20 seconds after the start (state/volume-checks.ts).
  await page.waitForTimeout(24_000)
  const sites = await page.evaluate(async () => (await window.mangaShelf.listSources()).map(({ baseUrl }) => new URL(baseUrl).hostname))
  return { app, page, isSite: (host) => sites.some((site) => place(site) === place(host)) }
}

/* ---------- "Look up new series online" is off ---------- */
let { app, page, isSite } = await start(false)
let who = names()
ok(!who.length, `with look-ups off nobody is asked after the start: ${who.join(', ') || 'nobody'}`)

await page.locator('.series-card', { hasText: 'Silver Road' }).first().click()
await page.waitForTimeout(2500)
await goHome(page)
await page.click('[data-testid=topbar-calendar]')
await page.waitForTimeout(4000)
who = names()
ok(!who.length, `nor by the page of a work or the calendar: ${who.join(', ') || 'nobody'}`)

/** Where its anime stopped, as a page of a work asks for it: one that is linked to AniList, and one on a site. */
const askForAnime = () => page.evaluate(async () => {
  const entry = { id: 101517, title: 'Jujutsu Kaisen', romaji: 'Jujutsu Kaisen', native: '呪術廻戦', names: [], country: 'JP', year: 2018 }, work = { title: 'Silver Road', names: [], kind: 'manga', last: 12, entry: null }
  return Promise.all([work, { ...work, title: 'Jujutsu Kaisen', entry }].map((one) => window.mangaShelf.animeStop(one)))
})
ok((await askForAnime()).every((stop) => stop === null) && !(who = names()).length, `nor to know where an anime stopped: ${who.join(', ') || 'nobody'}`)

await goHome(page)
await page.click('#add')
await page.click('[data-testid=choose-folder]')
await page.waitForSelector('[data-testid=scan-summary]')
ok(!(await page.locator('[data-testid=find-online]').isChecked()), '"Find covers & volumes online" is not ticked when a work is added')
await page.uncheck('[data-testid=find-online]')
await page.click('#add-dialog button[type=submit]')
await page.waitForTimeout(4000)
who = names()
ok(!who.length, `and nobody hears of a work that is added by hand: ${who.join(', ') || 'nobody'}`)

await page.click('[data-testid=topbar-browse]')
await page.waitForTimeout(6000)
who = names()
ok(who.length > 0 && who.every(isSite), `the page Sites asks the sites in the app and nobody else: ${who.join(', ')}`)
await app.close()

/* ---------- off again, with a small cover from an earlier look-up ---------- */
mkdirSync(join(DATA, 'covers'), { recursive: true })
writeFileSync(join(DATA, 'covers', 'small_v01_0123456789ab.jpg'), Buffer.from('ffd8ffc0000b08030002000101110000ffd9', 'hex'))
const file = join(DATA, 'library.json'), library = JSON.parse(readFileSync(file, 'utf8'))
library.series.find(({ title }) => title === 'Silver Road').customCovers = { 1: 'small_v01_0123456789ab.jpg' }
writeFileSync(file, JSON.stringify(library))
;({ app, page, isSite } = await start(false))
await page.locator('.series-card', { hasText: 'Silver Road' }).first().click()
await page.waitForTimeout(4000)
who = names()
ok(!who.length, `nobody is asked for a larger copy of a cover: ${who.join(', ') || 'nobody'}`)
await app.close()

/* ---------- on, as it is after installing ---------- */
;({ app, page, isSite } = await start(true))
await page.click('[data-testid=topbar-calendar]')
await page.waitForTimeout(6000)
await page.click('[data-testid=topbar-browse]')
await page.waitForTimeout(6000)
await askForAnime()
who = names()
const strangers = who.filter((host) => !LOOK_UPS.includes(host) && !MAGAZINES.includes(host) && !isSite(host))
ok(who.includes('graphql.anilist.co'), 'with look-ups on AniList is asked')
ok(who.includes('api.mangaupdates.com'), 'and MangaUpdates, also for where an anime stopped')
ok(!strangers.length, `everybody who is asked stands in PRIVACY.md${strangers.length ? `, but not ${strangers.join(', ')}` : ''}`)
await app.close()

/* ---------- cookies ---------- */
const cookies = []
const aniList = createServer((request, response) => {
  cookies.push(request.headers.cookie ?? '')
  response.writeHead(200, { 'Content-Type': 'application/json', 'Set-Cookie': 'known=1; Max-Age=86400' }).end('{"data":{"Page":{"media":[]}}}')
})
await new Promise((done) => aniList.listen(0, '127.0.0.1', done))
;({ app, page, isSite } = await start(true, { MANGA_SHELF_ANILIST_API: `http://127.0.0.1:${aniList.address().port}` }))
ok(cookies.length > 1 && !cookies.some(Boolean), `AniList never gets a cookie back that it has set (${cookies.length} questions)`)
await app.close()
aniList.close()
proxy.close()
