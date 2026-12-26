// "Drop a folder and walk away": auto-import + automatic online lookup, fully offline.
// The lookup answers come from tests/fixtures/lookup. Two small chapter PDFs are copied
// into scratch folders (renamed into the watched folder in one step, like a real drop);
// the real manga folder is only read.
import {
  copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync
} from 'node:fs'
import { join, resolve } from 'node:path'
import { launchApp, ROOT, shot, openSettings } from './harness.mjs'
import { BOOKS, needed } from './books.mjs'

const ok = (cond, label) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); if (!cond) process.exitCode = 1 }
const SOURCE = needed(BOOKS)
const FIXTURES = resolve(ROOT, 'tests/fixtures/lookup')
const KEY = 'abcdef0123456789abcdef0123456789abcdef01'
const EXPECTED = [10, 12, 12, 11, 11, 11, 11, 12, 11, 11, 11, 11, 11, 11, 11, 12]
const IMPORT = resolve(ROOT, '.tmp/automation-import')
const STAGING = resolve(ROOT, '.tmp/automation-staging')
const OFFLINE_IMPORT = resolve(ROOT, '.tmp/automation-offline-import')
const OFFLINE_STAGING = resolve(ROOT, '.tmp/automation-offline-staging')
const USER_DATA = resolve(ROOT, '.tmp/automation-userdata')
const OFFLINE_DATA = resolve(ROOT, '.tmp/automation-offline-userdata')
const readJson = (dir, name) => JSON.parse(readFileSync(join(dir, name), 'utf8'))
const coverFiles = (dir) => (existsSync(join(dir, 'covers')) ? readdirSync(join(dir, 'covers')).filter((f) => !f.endsWith('.tmp')) : [])
const text = async (page, selector) => (await page.textContent(selector).catch(() => null)) ?? ''
const waitText = (page, selector, pattern, timeout = 15000) => page.waitForFunction(
  ([sel, source]) => new RegExp(source).test(document.querySelector(sel)?.textContent ?? ''), [selector, pattern.source], { timeout }
).catch(() => {})
const waitNotice = (page, pattern, timeout = 30000) => page.waitForFunction(
  ([source]) => [...document.querySelectorAll('[data-testid=notice]')].some((node) => new RegExp(source).test(node.textContent ?? '')),
  [pattern.source], { timeout }
).then(() => true).catch(() => false)
const notice = (page, contains) => page.locator('[data-testid=notice]').filter({ hasText: contains }).last()
const action = (page, noticeText, label) => notice(page, noticeText).locator('[data-testid=notice-action]', { hasText: label })
const savedLibrary = async (page, dir) => {
  await page.waitForTimeout(900) // debounced library save
  return readJson(dir, 'library.json')
}

const SOURCE_FILES = readdirSync(SOURCE).filter((f) => /^ch\d+\.pdf$/.test(f))
  .map((f) => ({ f, size: statSync(join(SOURCE, f)).size })).sort((a, b) => a.size - b.size).slice(0, 2).map((x) => x.f)

/** Copy the two small chapters into a staging folder; rename it into the watched folder in one step. */
function dropSeries(target, name, staging) {
  rmSync(staging, { recursive: true, force: true })
  const staged = join(staging, name)
  mkdirSync(staged, { recursive: true })
  for (const file of SOURCE_FILES) copyFileSync(join(SOURCE, file), join(staged, file))
  const dropped = join(target, name)
  rmSync(dropped, { recursive: true, force: true })
  renameSync(staged, dropped)
  return dropped
}

async function enableAutoImport(page) {
  await openSettings(page, 'library')
  await page.waitForSelector('[data-testid=choose-auto-import]')
  await page.click('[data-testid=choose-auto-import]')
  await page.waitForSelector('[data-testid=auto-import-path]:has-text("automation-import")')
}

// ---------- 1) Confident match: added, covers downloaded, split applied, Undo works.
rmSync(IMPORT, { recursive: true, force: true })
rmSync(STAGING, { recursive: true, force: true })
mkdirSync(IMPORT, { recursive: true })
let { app, page } = await launchApp({
  fresh: true,
  userData: USER_DATA,
  env: {
    MANGA_SHELF_LOOKUP_FIXTURES: FIXTURES,
    MANGA_SHELF_PICK_AUTO_IMPORT: IMPORT,
    MANGA_SHELF_AUTO_IMPORT_DEBOUNCE: '300'
  }
})
await enableAutoImport(page)
ok(await page.isChecked('[data-testid=auto-lookup-online]'), 'automatic online lookup is on by default')
await page.click('[data-testid=settings-accounts]')
await page.fill('[data-testid=comicvine-key]', KEY)
await page.click('[data-testid=test-key]')
await waitText(page, '[data-testid=key-message]', /works and is saved/)
ok((await text(page, '[data-testid=key-message]')).includes('works and is saved'), 'ComicVine key saved')
await page.keyboard.press('Escape')

dropSeries(IMPORT, 'TokyoGhoulRe', STAGING)
await page.waitForFunction(() => (document.querySelector('.card-meta')?.textContent ?? '').includes('2 chapters'), null, { timeout: 30000 }).catch(() => {})
ok((await text(page, '.card-meta')).includes('2 chapters'), `auto-import added the series: ${await text(page, '.card-meta')}`)
ok(await waitNotice(page, /1 cover, 16 volumes/), 'notice says the online info was applied automatically')
const appliedNotice = await notice(page, 'TokyoGhoulRe').textContent().catch(() => '')
ok(appliedNotice.includes('Added TokyoGhoulRe') && appliedNotice.includes('16 volumes') && !appliedNotice.includes('Review online info'),
  `applied notice: ${appliedNotice}`)
ok(await action(page, 'TokyoGhoulRe', 'Undo').count() === 1, 'the notice offers Undo')
await shot(page, 'automation-applied')

let library = await savedLibrary(page, USER_DATA)
ok(library.series.length === 1 && library.series[0].title === 'TokyoGhoulRe', 'library.json has the auto-added series')
ok(JSON.stringify(library.series[0].volumeMap) === JSON.stringify(EXPECTED), 'the known 16-volume split was applied')
ok(Object.keys(library.series[0].customCovers ?? {}).length === 1 && !!library.series[0].customCovers['1'],
  `official cover applies to volume 1 of the partial folder (${JSON.stringify(library.series[0].customCovers)})`)
ok(coverFiles(USER_DATA).length === 1, `one cover file was stored (${coverFiles(USER_DATA).length})`)

await action(page, 'TokyoGhoulRe', 'Without online info').click()
await page.waitForTimeout(900)
library = await savedLibrary(page, USER_DATA)
ok(!library.series[0].customCovers || Object.keys(library.series[0].customCovers).length === 0, '"Without online info" removes the applied covers, and the work stays')
// The copy of the library from a moment ago still names that cover, and going back to it has to find it (docs/library-safety.md).
const pictures = () => coverFiles(USER_DATA).filter((file) => file !== 'replaced.json')
const letGo = () => (existsSync(join(USER_DATA, 'covers', 'replaced.json')) ? readJson(join(USER_DATA, 'covers'), 'replaced.json') : [])
ok(pictures().length === 1 && letGo().join() === pictures().join(), `and lets go of the downloaded cover, which stays only as long as a copy of the library names it (${pictures().length} there, ${letGo().length} to go)`)
ok(JSON.stringify(library.series[0].volumeMap) === JSON.stringify(EXPECTED), 'and the previous volume map is there again')
await shot(page, 'automation-undone')

// ---------- 2) Not confident: still added, with a gentle review prompt.
dropSeries(IMPORT, 'Automation Mystery', STAGING)
await page.waitForFunction(() => document.querySelectorAll('.card-name').length === 2, null, { timeout: 30000 }).catch(() => {})
ok(await page.locator('.card-name').count() === 2, 'the unmatched series is still added')
ok(await waitNotice(page, /Automation Mystery · Review online info/), 'an unmatched series gets the review prompt')
const reviewNotice = await notice(page, 'Automation Mystery').textContent().catch(() => '')
ok(reviewNotice.includes('Added Automation Mystery · Review online info'), `review notice: ${reviewNotice}`)
await action(page, 'Automation Mystery', 'Review').click()
await page.waitForSelector('#online-review-dialog[open] [data-testid=online-review]', { timeout: 15000 }).catch(() => {})
ok(await page.locator('#online-review-dialog[open] [data-testid=online-review]').count() === 1, 'the prompt opens the existing review panel')
ok((await text(page, '#online-review-dialog .dialog-head h2')).includes('Automation Mystery'), 'the review panel is for the right series')
await shot(page, 'automation-review')
await page.keyboard.press('Escape')
await page.waitForTimeout(300)

library = await savedLibrary(page, USER_DATA)
const mystery = library.series.find((series) => series.title === 'Automation Mystery')
ok(!!mystery && !mystery.volumeMap && !mystery.customCovers, 'nothing was applied to the unmatched series')

// ---------- 3) Existing series: "Find online info for all series" runs the same rules with progress.
await openSettings(page, 'library')
await page.waitForSelector('[data-testid=find-online-all-button]')
await page.click('[data-testid=find-online-all-button]')
const progressSeen = await waitText(page, '[data-testid=find-online-progress]', /Looking up|updated/, 10000).then(() => true).catch(() => false)
ok(progressSeen, `Settings shows progress for the bulk lookup: ${await text(page, '[data-testid=find-online-progress]')}`)
ok(await waitNotice(page, /Online info: 1 series updated · 1 need review/, 45000), 'bulk lookup reports updated and review counts')
await page.keyboard.press('Escape')
await page.waitForTimeout(600)
library = await savedLibrary(page, USER_DATA)
const updated = library.series.find((series) => series.title === 'TokyoGhoulRe')
ok(Object.keys(updated.customCovers ?? {}).length === 1, 'the bulk lookup applied covers to the series without covers')
ok(pictures().includes(updated.customCovers['1']) && !letGo().includes(updated.customCovers['1']), 'and the cover it uses is not one of those that go')
await app.close()

// ---------- 4) Offline: added without errors, and it says that the rest comes with a connection.
rmSync(OFFLINE_IMPORT, { recursive: true, force: true })
rmSync(OFFLINE_STAGING, { recursive: true, force: true })
mkdirSync(OFFLINE_IMPORT, { recursive: true })
;({ app, page } = await launchApp({
  fresh: true,
  userData: OFFLINE_DATA,
  env: {
    MANGA_SHELF_LOOKUP_FIXTURES: FIXTURES,
    MANGA_SHELF_LOOKUP_FAIL: 'offline',
    MANGA_SHELF_PICK_AUTO_IMPORT: OFFLINE_IMPORT,
    MANGA_SHELF_AUTO_IMPORT_DEBOUNCE: '300'
  }
}))
await openSettings(page, 'library')
await page.waitForSelector('[data-testid=choose-auto-import]')
await page.click('[data-testid=choose-auto-import]')
await page.waitForSelector('[data-testid=auto-import-path]:has-text("automation-offline-import")')
await page.keyboard.press('Escape')

dropSeries(OFFLINE_IMPORT, 'TokyoGhoulRe', OFFLINE_STAGING)
await page.waitForFunction(() => (document.querySelector('.card-meta')?.textContent ?? '').includes('2 chapters'), null, { timeout: 30000 }).catch(() => {})
ok((await text(page, '.card-meta')).includes('2 chapters'), 'offline: the series is still added')
ok(await waitNotice(page, /Its covers and information come when there is a connection/), 'offline: it says that covers and information come with a connection')
await page.click('.series-card')
await page.click('button:has-text("Series settings")')
await page.click('#settings-dialog button:has-text("Find online")')
await page.waitForSelector('#online-dialog[open] [data-testid=split-error]', { timeout: 15000 }).catch(() => {})
const offlineMessage = await text(page, '#online-dialog [data-testid=split-error]')
ok(offlineMessage.toLowerCase().includes('offline'), `offline message is friendly: ${offlineMessage}`)
ok(await page.locator('[data-testid=error-fallback]').count() === 0, 'offline: no error screen')
await shot(page, 'automation-offline')
await page.waitForTimeout(900)
const offlineLibrary = readJson(OFFLINE_DATA, 'library.json')
await app.close()

ok(offlineLibrary.series.length === 1 && offlineLibrary.series[0].title === 'TokyoGhoulRe', 'offline: library.json has the auto-added series')
ok(JSON.stringify(offlineLibrary.series[0].volumeMap) === JSON.stringify(EXPECTED), 'offline: the built-in split is still applied')

rmSync(IMPORT, { recursive: true, force: true })
rmSync(STAGING, { recursive: true, force: true })
rmSync(OFFLINE_IMPORT, { recursive: true, force: true })
rmSync(OFFLINE_STAGING, { recursive: true, force: true })
