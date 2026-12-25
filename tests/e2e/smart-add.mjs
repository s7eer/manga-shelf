// Smart add, fully offline: the online lookup answers from tests/fixtures/lookup
// (MANGA_SHELF_LOOKUP_FIXTURES). Checks the ComicVine key settings, the review panel
// (candidates, volume split, editing, progress, cancel, apply) and a simulated network
// failure that still lets the manga be added. The manga folder is only read.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { launchApp, ROOT, shot, openSettings } from './harness.mjs'
import { BOOKS, needed } from './books.mjs'

const ok = (cond, label) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); if (!cond) process.exitCode = 1 }
const FOLDER = needed(BOOKS)
const FIXTURES = resolve(ROOT, 'tests/fixtures/lookup')
const EXPECTED = [10, 12, 12, 11, 11, 11, 11, 12, 11, 11, 11, 11, 11, 11, 11, 12]
const EDITED = [10, 12, 12, 11, 11, 11, 11, 12, 11, 11, 11, 11, 11, 11, 23]
const KEY = 'abcdef0123456789abcdef0123456789abcdef01'
const USER_DATA = resolve(ROOT, '.tmp/smartadd-userdata')
const OFFLINE_DATA = resolve(ROOT, '.tmp/smartadd-offline-userdata')
const readJson = (dir, name) => JSON.parse(readFileSync(join(dir, name), 'utf8'))
const coverFiles = (dir) => (existsSync(join(dir, 'covers')) ? readdirSync(join(dir, 'covers')).filter((f) => !f.endsWith('.tmp')) : [])
const text = async (page, selector) => (await page.textContent(selector).catch(() => null)) ?? ''
const waitText = (page, selector, pattern, timeout = 15000) => page.waitForFunction(
  ([sel, source]) => new RegExp(source).test(document.querySelector(sel)?.textContent ?? ''), [selector, pattern.source], { timeout }
).catch(() => {})
const savedLibrary = async (page, dir) => {
  await page.waitForTimeout(700) // debounced library save
  return readJson(dir, 'library.json')
}

async function startAdd(page, title) {
  await page.click('#add')
  await page.click('[data-testid=choose-folder]')
  await page.waitForSelector('[data-testid=scan-summary]')
  await page.fill('input[name=title]', title)
}

// ---------- 1) Online, no key yet: the Wikipedia split is offered, covers need a key.
let { app, page } = await launchApp({
  fresh: true, userData: USER_DATA, pick: FOLDER,
  env: { MANGA_SHELF_LOOKUP_FIXTURES: FIXTURES, MANGA_SHELF_LOOKUP_DELAY_MS: '120', MANGA_SHELF_CLEAR_COVERS_MS: '200' }
})
await startAdd(page, 'Tokyo Ghoul:re')
ok(await page.isChecked('[data-testid=find-online]'), '"Find covers & volumes online" is on by default')
await page.click('#add-dialog button[type=submit]')
await page.waitForSelector('[data-testid=online-review]')
await page.waitForSelector('[data-testid=split-source]', { timeout: 15000 }).catch(() => {})
ok((await text(page, '[data-testid=covers-need-key]')).includes('free ComicVine key'), 'without a key the panel says covers need a free key')
ok(await page.inputValue('[data-testid=split-text]') === EXPECTED.join(', '), `volume split from Wikipedia: ${await page.inputValue('[data-testid=split-text]')}`)
ok((await text(page, '[data-testid=split-source]')).includes('List of Tokyo Ghoul chapters'), `split source: ${await text(page, '[data-testid=split-source]')}`)
ok(await page.isChecked('[data-testid=use-split]'), '"Use this volume split" is checked')
await shot(page, 'smartadd-nokey')
await page.click('[data-testid=online-apply]')
await page.waitForSelector('.card-meta')
ok(await text(page, '.card-meta') === '16 volumes · 180 chapters', `added with the split: ${await text(page, '.card-meta')}`)
let library = await savedLibrary(page, USER_DATA)
ok(JSON.stringify(library.series[0].volumeMap) === JSON.stringify(EXPECTED), 'library.json has the volume map')

// ---------- 2) Settings: ComicVine key (bad key, good key, stored encrypted).
await openSettings(page, 'accounts')
await waitText(page, '[data-testid=key-status]', /No key saved yet/)
ok((await text(page, '[data-testid=key-status]')).includes('No key saved yet'), 'Settings shows no key saved')
ok(await page.locator('[data-testid=get-key]').count() === 1, 'Settings has a "Get a free key" link')
await page.fill('[data-testid=comicvine-key]', '0'.repeat(40))
await page.click('[data-testid=test-key]')
await waitText(page, '[data-testid=key-message]', /did not accept/)
ok((await text(page, '[data-testid=key-message]')).includes('did not accept'), `bad key: ${await text(page, '[data-testid=key-message]')}`)
await page.fill('[data-testid=comicvine-key]', KEY)
await page.click('[data-testid=test-key]')
await waitText(page, '[data-testid=key-message]', /works and is saved/)
ok((await text(page, '[data-testid=key-message]')).includes('works and is saved'), `good key: ${await text(page, '[data-testid=key-message]')}`)
ok((await text(page, '[data-testid=key-status]')).includes('A key is saved'), 'status: a key is saved')
ok(await page.inputValue('[data-testid=comicvine-key]') === '', 'the key field is cleared (the key is never shown again)')
const settingsRaw = readFileSync(join(USER_DATA, 'settings.json'), 'utf8')
ok(typeof JSON.parse(settingsRaw).comicVineKey === 'string' && !settingsRaw.includes(KEY), 'settings.json stores the key encrypted, not in plain text')
await shot(page, 'smartadd-settings')
await page.keyboard.press('Escape')

// ---------- 3) Series settings → Find online…: candidates, edit split, cancel, apply.
await page.click('.series-card')
await page.click('button:has-text("Series settings")')
await page.click('[data-testid=find-online-series]')
await page.waitForSelector('#online-dialog [data-testid=candidate]', { timeout: 15000 }).catch(() => {})
ok(await page.locator('#online-dialog [data-testid=candidate]').count() === 5, `5 candidates shown (${await page.locator('#online-dialog [data-testid=candidate]').count()})`)
const thumbs = await page.locator('#online-dialog img.candidate-thumb').evaluateAll((els) => els.map((e) => e.getAttribute('src') ?? ''))
ok(thumbs.length === 4 && thumbs.every((src) => src.startsWith('data:image/png;base64,')), `candidate thumbnails are data: URLs (${thumbs.length})`)
await waitText(page, '#online-dialog [data-testid=volumes-found]', /volume covers? found/)
ok((await text(page, '#online-dialog [data-testid=volumes-found]')).startsWith('16 volume covers found'), `volumes: ${await text(page, '#online-dialog [data-testid=volumes-found]')}`)
ok(await page.isChecked('#online-dialog [data-testid=use-covers]'), '"Use these covers" is checked')
await shot(page, 'smartadd-review')
await page.fill('#online-dialog [data-testid=split-text]', EDITED.join(', '))
ok((await text(page, '#online-dialog label:has([data-testid=use-split])')).includes('15 volumes'), 'editing the split updates the volume count')

await page.click('#online-dialog [data-testid=online-apply]')
await waitText(page, '[data-testid=download-progress]', /Downloading covers [1-9]\d*\/15/)
const progress = await text(page, '[data-testid=download-progress]')
ok(/Downloading covers \d+\/15/.test(progress), `progress shown: ${progress}`)
await page.click('[data-testid=cancel-download]')
await waitText(page, '#online-dialog [data-testid=review-message]', /Cancelled/)
ok((await text(page, '#online-dialog [data-testid=review-message]')).includes('nothing was changed'), 'cancel says nothing was changed')
for (let tries = 0; tries < 30 && coverFiles(USER_DATA).length; tries++) await page.waitForTimeout(100)
ok(coverFiles(USER_DATA).length === 0, `cancel removes downloaded files (${coverFiles(USER_DATA).length} left)`)
library = await savedLibrary(page, USER_DATA)
ok(!library.series[0].customCovers || !Object.keys(library.series[0].customCovers).length, 'cancel leaves the library unchanged')

await page.click('#online-dialog [data-testid=online-apply]')
await page.waitForFunction(() => !document.querySelector('#online-dialog')?.open, null, { timeout: 30000 }).catch(() => {})
const settingsMessage = await text(page, '#settings-dialog .settings-row .micro')
ok(settingsMessage.includes('15 covers set') && settingsMessage.includes('volume split updated'), `applied: ${settingsMessage}`)
ok(await page.inputValue('#settings-dialog textarea') === EDITED.join(', '), 'the settings field shows the new split')
await page.click('#settings-dialog button[type=submit]')
await page.waitForTimeout(900)
ok(await page.locator('.book').count() === 15 && await page.locator('.book.has-art').count() === 15,
  `shelf shows 15 volumes with official covers (${await page.locator('.book.has-art').count()}/${await page.locator('.book').count()})`)
library = await savedLibrary(page, USER_DATA)
const covers = library.series[0].customCovers ?? {}
ok(JSON.stringify(library.series[0].volumeMap) === JSON.stringify(EDITED), 'library.json has the edited map')
ok(Object.keys(covers).length === 15 && Object.values(covers).every((name) => coverFiles(USER_DATA).includes(name)), `library.json maps 15 covers to stored files (${Object.keys(covers).length})`)
await shot(page, 'smartadd-shelf')
await app.close()

// ---------- 4) Network failure: friendly message, the manga can still be added.
;({ app, page } = await launchApp({
  fresh: true, userData: OFFLINE_DATA, pick: FOLDER,
  env: { MANGA_SHELF_LOOKUP_FIXTURES: FIXTURES, MANGA_SHELF_LOOKUP_FAIL: 'offline' }
}))
await startAdd(page, 'Tokyo Ghoul:re')
await page.click('#add-dialog button[type=submit]')
await page.waitForSelector('[data-testid=split-error]', { timeout: 15000 }).catch(() => {})
const failure = await text(page, '[data-testid=split-error]')
ok(failure.includes('offline') && failure.includes('still add'), `friendly offline message: ${failure}`)
ok(await page.locator('[data-testid=online-retry]').count() === 1, '"Try again" is offered')
await shot(page, 'smartadd-offline')
const skip = await text(page, '[data-testid=online-skip]')
ok(skip === 'Add to library', `the main button adds without online info (${skip})`)
await page.click('[data-testid=online-skip]')
await page.waitForSelector('.card-meta', { timeout: 10000 }).catch(() => {})
ok(await text(page, '.card-meta') === '16 volumes · 180 chapters', `added offline: ${await text(page, '.card-meta')}`)
ok(await page.locator('[data-testid=error-fallback]').count() === 0, 'no error screen')
await app.close()
