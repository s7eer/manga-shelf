// MangaDex per-volume covers, fully offline: a local fake API answers the app.
// Checks the automatic fill after the ComicVine step (ComicVine lists only volume 1),
// that existing covers are never replaced, the manual "Find missing covers" counts,
// and that an offline MangaDex stays quiet.
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { launchApp, ROOT, shot } from './harness.mjs'
import { startFakeMangaDex } from './fake-mangadex.mjs'

const ok = (cond, label) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); if (!cond) process.exitCode = 1 }
const SOURCE = 'D:/Manga/TokyoGhoulRe'
const FIXTURES = resolve(ROOT, 'tests/fixtures/lookup')
const WORK = resolve(ROOT, '.tmp/mangadex-covers')
const USER_DATA = resolve(WORK, 'userdata')
const FIXTURE_COPY = resolve(WORK, 'fixtures')
const SCRATCH = resolve(WORK, 'scratch')
const COVERS = resolve(WORK, 'covers')
const KEY = 'abcdef0123456789abcdef0123456789abcdef01'
const text = async (page, selector) => (await page.textContent(selector).catch(() => null)) ?? ''
const waitText = (page, selector, pattern, timeout = 20000) => page.waitForFunction(
  ([sel, source]) => new RegExp(source).test(document.querySelector(sel)?.textContent ?? ''), [selector, pattern.source], { timeout }
).catch(() => {})
const readJson = (name) => JSON.parse(readFileSync(join(USER_DATA, name), 'utf8'))
const coverFiles = () => (existsSync(join(USER_DATA, 'covers')) ? readdirSync(join(USER_DATA, 'covers')) : [])
const savedLibrary = async (page) => { await page.waitForTimeout(1000); return readJson('library.json') }

if (!existsSync(SOURCE)) {
  console.log('SKIP  no manga folder at', SOURCE)
  process.exit(0)
}

// A lookup fixture set whose ComicVine volume lists only issue 1 (the real
// ComicVine problem this feature fixes), and small scratch series folders.
rmSync(WORK, { recursive: true, force: true })
mkdirSync(SCRATCH, { recursive: true })
mkdirSync(COVERS, { recursive: true })
cpSync(FIXTURES, FIXTURE_COPY, { recursive: true })
const issuesFile = join(FIXTURE_COPY, 'comicvine-issues-103466.json')
const issues = JSON.parse(readFileSync(issuesFile, 'utf8'))
const firstIssue = issues.results.find((issue) => String(issue.issue_number) === '1')
issues.results = firstIssue ? [firstIssue] : []
issues.number_of_page_results = issues.results.length
issues.number_of_total_results = issues.results.length
writeFileSync(issuesFile, JSON.stringify(issues))

const pdfs = readdirSync(SOURCE).filter((name) => /^ch\d+\.pdf$/i.test(name))
  .map((name) => ({ name, size: statSync(join(SOURCE, name)).size })).sort((a, b) => a.size - b.size)
const copyPdfs = (folder, count) => {
  const target = join(SCRATCH, folder)
  mkdirSync(target, { recursive: true })
  for (const pdf of pdfs.slice(0, count)) copyFileSync(join(SOURCE, pdf.name), join(target, pdf.name))
  return target
}
const choujinFolder = copyPdfs('Choujin X', 3)
const quietFolder = copyPdfs('Quiet Offline', 2)
copyFileSync(resolve(FIXTURES, 'images/re-01.png'), join(COVERS, 'vol01.png'))

const server = await startFakeMangaDex()
const env = {
  MANGA_SHELF_LOOKUP_FIXTURES: FIXTURE_COPY,
  MANGA_SHELF_MANGADEX_API: server.endpoint,
  MANGA_SHELF_MANGADEX_OFF: '',
  MANGA_SHELF_MANGADEX_MIN_INTERVAL_MS: '0',
  MANGA_SHELF_MANGADEX_BACKOFF_MS: '100',
  MANGA_SHELF_OPEN_EXTERNAL: 'off'
}

// ---------- 1) Automatic: ComicVine gives volume 1, MangaDex fills 2..16.
let { app, page } = await launchApp({ fresh: true, userData: USER_DATA, pick: SOURCE, env })
await page.click('[data-testid=topbar-settings]')
await page.fill('[data-testid=comicvine-key]', KEY)
await page.click('[data-testid=test-key]')
await waitText(page, '[data-testid=key-message]', /works and is saved/)
ok((await text(page, '[data-testid=key-message]')).includes('works and is saved'), 'the fake ComicVine key is saved')
await page.keyboard.press('Escape')

await page.click('#add')
await page.click('[data-testid=choose-folder]')
await page.waitForSelector('[data-testid=scan-summary]')
await page.fill('input[name=title]', 'Tokyo Ghoul:re')
await page.click('#add-dialog button[type=submit]')
await page.waitForSelector('[data-testid=online-review]')
await page.waitForSelector('[data-testid=volumes-found]', { timeout: 20000 }).catch(() => {})
await waitText(page, '[data-testid=volumes-found]', /volume cover/)
ok((await text(page, '[data-testid=volumes-found]')).startsWith('1 volume cover found'), `ComicVine has only volume 1: ${await text(page, '[data-testid=volumes-found]')}`)
await page.click('[data-testid=online-apply]')
await page.waitForFunction(() => !document.querySelector('#add-dialog')?.open, null, { timeout: 40000 }).catch(() => {})
await page.waitForSelector('.series-card', { timeout: 15000 })
await page.waitForTimeout(800)
await page.click('.series-card')
await page.waitForSelector('.spine', { timeout: 15000 })
ok(await page.locator('.spine').count() === 16, `the split made 16 volumes (${await page.locator('.spine').count()})`)
ok(await page.locator('.spine.has-art').count() === 16, `every spine got a cover (${await page.locator('.spine.has-art').count()})`)
await shot(page, 'mangadex-shelf')

let library = await savedLibrary(page)
let series = library.series.find((entry) => entry.title === 'Tokyo Ghoul:re')
let covers = series?.customCovers ?? {}
ok(Object.keys(covers).length === 16, `library maps 16 covers (${Object.keys(covers).length})`)
ok(Object.values(covers).every((name) => coverFiles().includes(name)), 'every mapped cover exists in userData/covers')
ok(!Object.keys(covers).some((volume) => Number(volume) < 1 || Number(volume) > 16), 'no cover outside the 16 volumes')
const mangaDexImages = server.images.filter((image) => image.mangaId === 'a1b2c3d4-1111-2222-3333-444455556666')
const filledVolumes = mangaDexImages.map((image) => Number(/v(\d+)-/.exec(image.fileName)?.[1])).sort((a, b) => a - b)
ok(JSON.stringify(filledVolumes) === JSON.stringify([...Array(15)].map((_, i) => i + 2)),
  `MangaDex filled exactly volumes 2..16 and never volume 1 (${filledVolumes.join(', ')})`)
ok(mangaDexImages.every((image) => image.size === '512'), 'the 512 px variants were used')
ok(mangaDexImages.every((image) => image.fileName.includes('-ja')), 'the Japanese (original) cover was chosen over English')
ok(server.requests.every((request) => /^MangaShelf\/[\d.]+$/.test(request.userAgent)),
  `MangaDex only sees a generic User-Agent (${server.requests[0]?.userAgent ?? 'none'})`)

// The manual button on a fully covered series reports no more covers and asks nothing.
await page.click('button:has-text("Series settings")')
await page.click('[data-testid=find-missing-covers]')
await waitText(page, '[data-testid=mangadex-covers-message]', /No more covers found/, 10000)
ok((await text(page, '[data-testid=mangadex-covers-message]')).includes('No more covers found'),
  `manual on a full series: ${await text(page, '[data-testid=mangadex-covers-message]')}`)
await page.keyboard.press('Escape')
await app.close()

// ---------- 2) Manual: a custom volume-1 cover stays, volumes 2 and 3 are added.
;({ app, page } = await launchApp({
  userData: USER_DATA, pick: choujinFolder,
  env: { ...env, MANGA_SHELF_PICK_COVERS: COVERS }
}))
await page.click('#add')
await page.click('[data-testid=choose-folder]')
await page.waitForSelector('[data-testid=scan-summary]')
await page.fill('input[name=title]', 'Choujin X')
await page.uncheck('[data-testid=find-online]')
await page.click('#add-dialog button[type=submit]')
await page.waitForSelector('.series-card:has-text("Choujin X")')

await page.click('.series-card:has-text("Choujin X")')
await page.click('button:has-text("Series settings")')
await page.fill('#settings-dialog textarea', '1, 1, 1')
await page.click('#settings-dialog button[type=submit]')
await page.waitForFunction(() => !document.querySelector('#settings-dialog')?.open, null, { timeout: 10000 })

await page.click('button:has-text("Series settings")')
await page.click('[data-testid=covers-from-folder]')
await waitText(page, '#settings-dialog', /1 cover set/, 15000)
ok((await text(page, '#settings-dialog')).includes('1 cover set'), 'a custom cover was set for volume 1')
await page.keyboard.press('Escape')
let before = await savedLibrary(page)
const customBefore = before.series.find((entry) => entry.title === 'Choujin X')?.customCovers?.['1']
ok(!!customBefore, `volume 1 has the custom cover (${customBefore ?? 'none'})`)

await page.click('button:has-text("Series settings")')
await page.click('[data-testid=find-missing-covers]')
await waitText(page, '[data-testid=mangadex-covers-message]', /Added 2 covers/, 20000)
ok((await text(page, '[data-testid=mangadex-covers-message]')) === 'Added 2 covers',
  `manual fill reports: ${await text(page, '[data-testid=mangadex-covers-message]')}`)
await shot(page, 'mangadex-manual')
let after = await savedLibrary(page)
series = after.series.find((entry) => entry.title === 'Choujin X')
covers = series?.customCovers ?? {}
ok(JSON.stringify(Object.keys(covers).map(Number).sort((a, b) => a - b)) === '[1,2,3]',
  `three covers are stored (${Object.keys(covers).join(', ')})`)
ok(covers['1'] === customBefore, 'the custom volume 1 cover is untouched')
const choujinImages = server.images.filter((image) => image.mangaId === 'b2c3d4e5-2222-3333-4444-555566667777')
ok(JSON.stringify(choujinImages.map((image) => image.fileName).sort()) === JSON.stringify(['choujin-v2-ja.png', 'choujin-v3-ja.png']),
  `only the missing volumes were downloaded (${choujinImages.map((image) => image.fileName).join(', ')})`)

await page.click('[data-testid=find-missing-covers]')
await waitText(page, '[data-testid=mangadex-covers-message]', /No more covers found/, 10000)
ok((await text(page, '[data-testid=mangadex-covers-message]')).includes('No more covers found'),
  'a second manual run finds nothing left')
await page.keyboard.press('Escape')
await app.close()

// ---------- 3) Offline: a quiet message, no change, then a working retry.
;({ app, page } = await launchApp({ userData: USER_DATA, pick: quietFolder, env }))
await page.click('#add')
await page.click('[data-testid=choose-folder]')
await page.waitForSelector('[data-testid=scan-summary]')
await page.fill('input[name=title]', 'Quiet Offline')
await page.uncheck('[data-testid=find-online]')
await page.click('#add-dialog button[type=submit]')
await page.waitForSelector('.series-card:has-text("Quiet Offline")')
await page.click('.series-card:has-text("Quiet Offline")')
await page.click('button:has-text("Series settings")')
await page.fill('#settings-dialog textarea', '1, 1')
await page.click('#settings-dialog button[type=submit]')
await page.waitForFunction(() => !document.querySelector('#settings-dialog')?.open, null, { timeout: 10000 })
await page.click('button:has-text("Series settings")')

server.setOffline(true)
await page.click('[data-testid=find-missing-covers]')
await waitText(page, '[data-testid=mangadex-covers-message]', /offline/i, 20000)
const offlineMessage = await text(page, '[data-testid=mangadex-covers-message]')
ok(/offline/i.test(offlineMessage) && !/Added/.test(offlineMessage), `offline stays quiet: ${offlineMessage}`)
await page.waitForTimeout(800)
library = readJson('library.json')
ok(!library.series.find((entry) => entry.title === 'Quiet Offline')?.customCovers, 'offline leaves the series unchanged')
ok(await page.locator('[data-testid=error-fallback]').count() === 0, 'no error screen')
await shot(page, 'mangadex-offline')

server.setOffline(false)
await page.click('[data-testid=find-missing-covers]')
await waitText(page, '[data-testid=mangadex-covers-message]', /Added 2 covers/, 20000)
ok((await text(page, '[data-testid=mangadex-covers-message]')) === 'Added 2 covers',
  `the retry after the network returns fills the covers: ${await text(page, '[data-testid=mangadex-covers-message]')}`)
await page.keyboard.press('Escape')
await app.close()

const cacheFile = join(USER_DATA, 'mangadex-cache.json')
ok(existsSync(cacheFile), 'MangaDex responses are cached in userData')
if (existsSync(cacheFile)) {
  const cache = JSON.parse(readFileSync(cacheFile, 'utf8'))
  ok(cache.version === 1 && Object.keys(cache.searches ?? {}).length > 0, 'the cache has the searches')
}

await server.close()
rmSync(WORK, { recursive: true, force: true })
