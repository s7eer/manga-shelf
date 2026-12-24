// MangaDex volume splits, fully offline: a fake MangaDex API answers /aggregate.
// Checks the automatic split for an imported series without Wikipedia data (the
// Choujin X case: 17 books, not 7 default guesses), the "Volumes: from MangaDex"
// source, that a hand-edited split is never replaced, the Series settings action
// (old vs new counts, apply, Undo), smart add, a quiet offline answer, and that a
// split made when only the first chapters were there repairs itself after a start.
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { launchApp, ROOT, shot, goHome, openSettings } from './harness.mjs'
import { makePng, makeZip } from './fixtures.mjs'
import { startFakeMangaDex } from './fake-mangadex.mjs'

const ok = (cond, label) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); if (!cond) process.exitCode = 1 }
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
const BASE = resolve(ROOT, '.tmp/mangadex-volumes')
const USER_DATA = join(BASE, 'userdata')
const OFFLINE_DATA = join(BASE, 'offline-userdata')
const FROZEN_DATA = join(BASE, 'frozen-userdata')
const IMPORT = join(BASE, 'import')
const STAGING = join(BASE, 'staging')
const SMART = join(BASE, 'smart', 'Choujin Smart')
const QUIET = join(BASE, 'quiet', 'Choujin Quiet')
const FIXTURES = resolve(ROOT, 'tests/fixtures/lookup')

const text = async (page, selector) => (await page.textContent(selector).catch(() => null)) ?? ''
const waitText = (page, selector, pattern, timeout = 20000) => page.waitForFunction(
  ([sel, source]) => new RegExp(source).test(document.querySelector(sel)?.textContent ?? ''), [selector, pattern.source], { timeout }
).catch(() => {})
const inputValue = async (page, selector) => (await page.inputValue(selector).catch(() => '')) ?? ''
const waitNotice = (page, pattern, timeout = 45000) => page.waitForFunction(
  ([source]) => [...document.querySelectorAll('[data-testid=notice]')].some((node) => new RegExp(source).test(node.textContent ?? '')),
  [pattern.source], { timeout }
).then(() => true).catch(() => false)
const notice = (page, contains) => page.locator('[data-testid=notice]').filter({ hasText: contains }).last()
const action = (page, noticeText, label) => notice(page, noticeText).locator('[data-testid=notice-action]', { hasText: label })
const savedLibrary = () => JSON.parse(readFileSync(join(USER_DATA, 'library.json'), 'utf8'))
const offlineLibrary = () => JSON.parse(readFileSync(join(OFFLINE_DATA, 'library.json'), 'utf8'))

/** Poll the saved library until `check` accepts it. */
async function waitLibrary(read, check, timeout = 45000, label = 'library condition') {
  const end = Date.now() + timeout
  let latest = null
  while (Date.now() < end) {
    try { latest = read() } catch { /* not saved yet */ }
    if (latest && check(latest)) return latest
    await sleep(250)
  }
  console.log(`  (timed out waiting for ${label}; series: ${latest?.series?.map((s) => `${s.title}(${s.volumeMap})`).join(' | ') ?? 'none'})`)
  return latest
}

function writeChapters(folder, numbers) {
  mkdirSync(folder, { recursive: true })
  for (const number of numbers) {
    const pages = [
      { name: '001.png', data: makePng(80, 120, [200, 60, 40]) },
      { name: '002.png', data: makePng(80, 120, [30, 80, 200]) }
    ]
    writeFileSync(join(folder, `ch${number}.cbz`), makeZip(pages))
  }
}

if (!existsSync('D:/Manga/TokyoGhoulRe')) {
  console.log('SKIP  no manga folder at D:/Manga/TokyoGhoulRe')
  process.exit(0)
}

rmSync(BASE, { recursive: true, force: true })
mkdirSync(IMPORT, { recursive: true })
mkdirSync(STAGING, { recursive: true })
// 20 whole chapters and the 12.5 extra: the aggregate only collects 1..18.
writeChapters(join(STAGING, 'Choujin X'), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 12.5, 13, 14, 15, 16, 17, 18, 19, 20])
writeChapters(SMART, [1, 2, 3, 4, 5, 6])
writeChapters(QUIET, [1, 2])

const server = await startFakeMangaDex()
const onlineEnv = {
  MANGA_SHELF_LOOKUP_FIXTURES: FIXTURES,
  MANGA_SHELF_MANGADEX_API: server.endpoint,
  MANGA_SHELF_MANGADEX_OFF: '',
  MANGA_SHELF_MANGADEX_MIN_INTERVAL_MS: '0',
  MANGA_SHELF_MANGADEX_BACKOFF_MS: '100',
  MANGA_SHELF_PICK_AUTO_IMPORT: IMPORT,
  MANGA_SHELF_AUTO_IMPORT_DEBOUNCE: '300',
  MANGA_SHELF_OPEN_EXTERNAL: 'off'
}

// ---------- 1) Auto-import: no Wikipedia data, so the MangaDex split applies.
let { app, page } = await launchApp({ fresh: true, userData: USER_DATA, env: onlineEnv })
await openSettings(page, 'library')
await page.waitForSelector('[data-testid=choose-auto-import]')
await page.click('[data-testid=choose-auto-import]')
await page.waitForSelector('[data-testid=auto-import-path]:has-text("import")')
await page.keyboard.press('Escape')

renameSync(join(STAGING, 'Choujin X'), join(IMPORT, 'Choujin X'))
ok(await page.waitForSelector('.series-card:has-text("Choujin X")', { timeout: 30000 }).then(() => true).catch(() => false),
  'the imported Choujin X series is added')
ok(await waitNotice(page, /Added Choujin X/), `the automatic lookup reports: ${(await page.locator('[data-testid=notice]').allTextContents()).join(' | ')}`)
const appliedNotice = await notice(page, 'Choujin X').textContent().catch(() => '')
ok(/3 volumes/.test(appliedNotice), `the notice mentions the MangaDex split (${appliedNotice})`)

let library = await waitLibrary(savedLibrary, (lib) => lib.series?.some((series) => series.title === 'Choujin X' && series.volumeMapSource === 'mangadex'))
let series = library?.series.find((entry) => entry.title === 'Choujin X')
ok(JSON.stringify(series?.volumeMap) === JSON.stringify([6, 6, 6]),
  `library.json has the MangaDex split, not 7 guessed volumes (${JSON.stringify(series?.volumeMap)})`)
ok(series?.volumeMapSource === 'mangadex' && series.volumesByNumber === true, `the split source is recorded, and that it goes by chapter number (${series?.volumeMapSource})`)
ok(series?.chapters.length === 21, `all 21 chapter files are present (${series?.chapters.length})`)

await page.click('.series-card:has-text("Choujin X")')
await page.waitForSelector('.book', { timeout: 15000 })
ok(await page.locator('.book').count() === 4,
  `the shelf shows 3 collected volumes plus the uncollected 19-20 (${await page.locator('.book').count()})`)
ok(await page.locator('.book.has-art').count() === 3,
  `MangaDex filled the covers of the new split (${await page.locator('.book.has-art').count()})`)
await shot(page, 'mangadex-volumes-shelf')

await page.click('button:has-text("Series settings")')
ok((await text(page, '[data-testid=volume-source]')).includes('Volumes: from MangaDex'),
  `Series settings shows the source: ${await text(page, '[data-testid=volume-source]')}`)
ok((await inputValue(page, '#settings-dialog textarea')) === '6, 6, 6', 'Series settings shows the MangaDex map')
await page.keyboard.press('Escape')
await page.waitForTimeout(300)

// ---------- 2) A split edited by hand is never replaced by the bulk lookup.
/** Opens Series settings and types a split, once the field shows the one there is. */
const typeSplit = async (shown, typed) => {
  await page.click('button:has-text("Series settings")')
  await page.waitForFunction((value) => document.querySelector('#settings-dialog')?.open && document.querySelector('#settings-dialog textarea')?.value === value, shown, { timeout: 10000 })
  await page.fill('#settings-dialog textarea', typed)
}
await typeSplit('6, 6, 6', '5, 5, 5, 5')
await page.click('#settings-dialog button[type=submit]')
await page.waitForFunction(() => !document.querySelector('#settings-dialog')?.open, null, { timeout: 10000 })
library = await waitLibrary(savedLibrary, (lib) => JSON.stringify(lib.series.find((entry) => entry.title === 'Choujin X')?.volumeMap) === '[5,5,5,5]')
ok(library.series.find((entry) => entry.title === 'Choujin X')?.volumeMapSource === 'manual', 'a hand-edited split is marked as manual')

await openSettings(page, 'library')
await page.waitForSelector('[data-testid=find-online-all-button]')
await page.click('[data-testid=find-online-all-button]')
ok(await waitNotice(page, /Online info:/), `the bulk lookup finishes: ${(await page.locator('[data-testid=notice]').allTextContents()).join(' | ')}`)
await page.keyboard.press('Escape')
await page.waitForTimeout(1200)
series = savedLibrary().series.find((entry) => entry.title === 'Choujin X')
ok(JSON.stringify(series?.volumeMap) === JSON.stringify([5, 5, 5, 5]) && series?.volumeMapSource === 'manual',
  `the bulk lookup left the edited split alone (${JSON.stringify(series?.volumeMap)}, ${series?.volumeMapSource})`)

// ---------- 3) Series settings action: counts, apply, Undo.
await typeSplit('5, 5, 5, 5', '')
await page.click('#settings-dialog button[type=submit]')
await page.waitForFunction(() => !document.querySelector('#settings-dialog')?.open, null, { timeout: 10000 })
ok(await page.locator('.book').count() === 2, `the default guess made 2 volumes (${await page.locator('.book').count()})`)

await page.click('button:has-text("Series settings")')
ok((await text(page, '[data-testid=volume-source]')).includes('edited by you'), 'the cleared map is still the reader\'s choice')
await page.click('[data-testid=update-volume-split]')
await page.waitForSelector('[data-testid=volume-split-proposal]', { timeout: 30000 }).catch(() => {})
const proposal = await text(page, '[data-testid=volume-split-proposal]')
ok(/Current split: 2 volumes/.test(proposal) && /From MangaDex: 4 volumes/.test(proposal),
  `the action shows the old and new counts before applying: ${proposal}`)
await shot(page, 'mangadex-volumes-proposal')

await page.click('[data-testid=use-mangadex-split]')
ok(await waitText(page, '[data-testid=volume-split-message]', /Volume split updated from MangaDex/, 30000),
  `the split is applied: ${await text(page, '[data-testid=volume-split-message]')}`)
ok(await waitNotice(page, /Volume split updated from MangaDex/), 'the notice offers an Undo for the new split')
library = await waitLibrary(savedLibrary, (lib) => JSON.stringify(lib.series.find((entry) => entry.title === 'Choujin X')?.volumeMap) === '[6,6,6]')
series = library.series.find((entry) => entry.title === 'Choujin X')
ok(series?.volumeMapSource === 'mangadex', `the applied split records MangaDex (${series?.volumeMapSource})`)
ok((await inputValue(page, '#settings-dialog textarea')) === '6, 6, 6', 'the settings field follows the applied split')
await page.keyboard.press('Escape')
await page.waitForTimeout(400)

ok(await action(page, 'Volume split updated from MangaDex', 'Undo').count() === 1, 'the notice has exactly one Undo')
await action(page, 'Volume split updated from MangaDex', 'Undo').click()
library = await waitLibrary(savedLibrary, (lib) => lib.series.find((entry) => entry.title === 'Choujin X')?.volumeMap === null)
series = library.series.find((entry) => entry.title === 'Choujin X')
ok(series?.volumeMapSource === 'manual', `Undo restores the reader's split and its source (${series?.volumeMapSource})`)
await page.waitForTimeout(400)
ok(await page.locator('.book').count() === 2, `Undo brings the default 2 volumes back (${await page.locator('.book').count()})`)
await shot(page, 'mangadex-volumes-undone')

// ---------- 4) Smart add: the review offers the MangaDex split before adding.
await app.evaluate((_electron, value) => { process.env.MANGA_SHELF_PICK = value }, SMART)
await goHome(page)
await page.waitForSelector('.series-card')
await page.click('#add')
await page.click('[data-testid=choose-folder]')
await page.waitForSelector('[data-testid=scan-summary]', { timeout: 15000 })
await page.fill('input[name=title]', 'Choujin Smart')
await page.click('#add-dialog button[type=submit]')
await page.waitForSelector('[data-testid=online-review]', { timeout: 20000 })
const splitReady = await page.waitForFunction(
  () => (document.querySelector('[data-testid=split-text]')?.value ?? '') !== '', null, { timeout: 30000 }
).then(() => true).catch(() => false)
ok(splitReady && (await inputValue(page, '[data-testid=split-text]')) === '6',
  `smart add prefilled the MangaDex split (${await inputValue(page, '[data-testid=split-text]')})`)
ok((await text(page, '[data-testid=split-source]')).includes('MangaDex'),
  `smart add names the source: ${await text(page, '[data-testid=split-source]')}`)
await page.click('[data-testid=online-apply]')
library = await waitLibrary(savedLibrary, (lib) => lib.series?.some((entry) => entry.title === 'Choujin Smart' && entry.volumeMapSource === 'mangadex'))
series = library.series.find((entry) => entry.title === 'Choujin Smart')
ok(JSON.stringify(series?.volumeMap) === JSON.stringify([6]), `smart add saved the MangaDex split (${JSON.stringify(series?.volumeMap)})`)
ok(await page.locator('[data-testid=error-fallback]').count() === 0, 'no error screen')
await shot(page, 'mangadex-volumes-smart')
await app.close()

// ---------- 5) Offline: the action explains itself and changes nothing.
;({ app, page } = await launchApp({
  fresh: true, userData: OFFLINE_DATA, pick: QUIET,
  env: {
    MANGA_SHELF_LOOKUP_FIXTURES: FIXTURES,
    MANGA_SHELF_MANGADEX_API: server.endpoint,
    MANGA_SHELF_MANGADEX_OFF: '',
    MANGA_SHELF_MANGADEX_MIN_INTERVAL_MS: '0',
    MANGA_SHELF_MANGADEX_BACKOFF_MS: '100',
    MANGA_SHELF_OPEN_EXTERNAL: 'off'
  }
}))
await page.click('#add')
await page.click('[data-testid=choose-folder]')
await page.waitForSelector('[data-testid=scan-summary]', { timeout: 15000 })
// A spin-off: Wikipedia only finds the list of its parent.
await page.fill('input[name=title]', 'Tokyo Ghoul Jack')
await page.click('#add-dialog button[type=submit]')
await waitText(page, '[data-testid=split-source]', /List of Tokyo Ghoul chapters/, 30000)
ok(/another name/.test(await text(page, '[data-testid=online-review]')) && !(await page.isChecked('[data-testid=use-split]')), 'a list that is called like another work is shown, and not chosen')
await sleep(500)
await shot(page, 'mangadex-volumes-spinoff')
await page.locator('.review-actions button', { hasText: 'Back' }).click()
await page.fill('input[name=title]', 'Choujin Quiet')
await page.uncheck('[data-testid=find-online]')
await page.click('#add-dialog button[type=submit]')
await page.waitForSelector('.series-card:has-text("Choujin Quiet")')
await page.click('.series-card:has-text("Choujin Quiet")')
await page.click('button:has-text("Series settings")')

server.setOffline(true)
await page.click('[data-testid=update-volume-split]')
await waitText(page, '[data-testid=volume-split-message]', /offline/i, 30000)
const offlineMessage = await text(page, '[data-testid=volume-split-message]')
ok(/offline/i.test(offlineMessage), `offline stays quiet: ${offlineMessage}`)
ok(await page.locator('[data-testid=volume-split-proposal]').count() === 0, 'offline offers no split to apply')
await sleep(800)
const quietSeries = offlineLibrary().series.find((entry) => entry.title === 'Choujin Quiet')
ok(!quietSeries?.volumeMap && !quietSeries?.volumeMapSource, 'offline leaves the split unchanged')
ok(await page.locator('[data-testid=error-fallback]').count() === 0, 'offline shows no error screen')
await shot(page, 'mangadex-volumes-offline')
server.setOffline(false)
await page.keyboard.press('Escape')
await app.close()

// ---------- 6) The app was there when the first two chapters arrived, kept [2] and guessed the rest.
{
  const old = savedLibrary()
  old.series = old.series.filter((entry) => entry.title === 'Choujin X').map(({ volumesByNumber: _, ...entry }) => ({ ...entry, volumeMap: [2], volumeMapSource: 'mangadex' }))
  delete old.seriesCount
  mkdirSync(FROZEN_DATA, { recursive: true })
  cpSync(join(USER_DATA, 'covers'), join(FROZEN_DATA, 'covers'), { recursive: true })
  writeFileSync(join(FROZEN_DATA, 'library.json'), JSON.stringify(old))
}
const frozenLibrary = () => JSON.parse(readFileSync(join(FROZEN_DATA, 'library.json'), 'utf8'))
;({ app, page } = await launchApp({ userData: FROZEN_DATA, env: { ...onlineEnv, MANGA_SHELF_PICK_AUTO_IMPORT: '' } }))
// Series settings is open meanwhile, and only the title is changed there.
await page.click('.series-card:has-text("Choujin X")')
await page.click('button:has-text("Series settings")')
ok(await waitNotice(page, /The chapters of Choujin X now stand in their real volumes/), `an old split repairs itself after the start: ${(await page.locator('[data-testid=notice]').allTextContents()).join(' | ')}`)
library = await waitLibrary(frozenLibrary, (lib) => JSON.stringify(lib.series[0]?.volumeMap) === '[6,6,6]')
ok(library.series[0].volumesByNumber === true && library.series[0].chapters.length === 21, 'by chapter number, and every chapter stays')
ok((await inputValue(page, '#settings-dialog textarea')) === '6, 6, 6', 'the settings that are open show it at once')
await page.fill('#settings-dialog input[type=text] >> nth=0', 'Choujin X by me')
await page.click('#settings-dialog button[type=submit]')
library = await waitLibrary(frozenLibrary, (lib) => lib.series[0]?.title === 'Choujin X by me')
ok(library.series[0].volumeMapSource === 'mangadex' && JSON.stringify(library.series[0].volumeMap) === '[6,6,6]', 'and Save does not bring the old split back')
await action(page, 'real volumes', 'Undo').click()
library = await waitLibrary(frozenLibrary, (lib) => JSON.stringify(lib.series[0]?.volumeMap) === '[2]')
ok(library.series[0].volumeMapSource === 'mangadex' && !('volumesByNumber' in library.series[0]), 'Undo brings the old split back')
const again = await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('manga-shelf:volume-checks') ?? '{}')))
ok(again.length === 1 && again[0] > Date.now() * 100, 'and the app does not try it again')
await app.close()

await server.close()
rmSync(BASE, { recursive: true, force: true })
