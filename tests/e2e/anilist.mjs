// AniList, fully offline: a local fake GraphQL server answers the app.
// Checks metadata in the detail view (and its cover), the low-confidence picker,
// connecting with a fake token, one progress mutation per finished chapter,
// the offline queue retrying, and disconnect.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { launchApp, ROOT, shot, goHome, openSettings, openSeriesSettings } from './harness.mjs'
import { startFakeAniList } from './fake-anilist.mjs'
import { BOOKS, needed } from './books.mjs'

const ok = (cond, label) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); if (!cond) process.exitCode = 1 }
const SOURCE = needed(BOOKS)
const USER_DATA = resolve(ROOT, '.tmp/anilist-userdata')
const SCRATCH = resolve(ROOT, '.tmp/anilist-scratch')
const TOKEN = 'fake.anilist.token.for.the.end.to.end.test.1234567890'
const text = async (page, selector) => (await page.textContent(selector).catch(() => null)) ?? ''
const waitText = (page, selector, pattern, timeout = 15000) => page.waitForFunction(
  ([sel, source]) => new RegExp(source).test(document.querySelector(sel)?.textContent ?? ''), [selector, pattern.source], { timeout }
).catch(() => {})
const rendered = (page) => page.waitForFunction(() => {
  const boxes = [...document.querySelectorAll('#spread .page-button:not(.end-card)')]
  return boxes.length > 0 && boxes.every((b) => b.querySelector('.page-host canvas'))
}, null, { timeout: 25000 })
const readJson = (dir, name) => JSON.parse(readFileSync(join(dir, name), 'utf8'))

async function waitFor(check, timeout = 20000) {
  const start = Date.now()
  while (Date.now() - start < timeout) {
    if (await check()) return true
    await new Promise((resolveWait) => setTimeout(resolveWait, 200))
  }
  return false
}

async function finishChapter(page, key) {
  await page.click(`[data-chapter="${key}"]`)
  await rendered(page)
  await page.keyboard.press('End')
  await page.waitForTimeout(450)
  await page.keyboard.press('ArrowLeft') // moves into the "End of chapter" step when needed
  await page.waitForTimeout(450)
}

// A scratch series with one real chapter file (copied, never modified).
const smallest = readdirSync(SOURCE).filter((f) => /^ch\d+\.pdf$/.test(f))
  .map((f) => ({ f, size: statSync(join(SOURCE, f)).size })).sort((a, b) => a.size - b.size)[0].f
rmSync(SCRATCH, { recursive: true, force: true })
mkdirSync(SCRATCH, { recursive: true })
copyFileSync(join(SOURCE, smallest), join(SCRATCH, smallest))

const server = await startFakeAniList()
const env = {
  MANGA_SHELF_ANILIST_API: server.endpoint,
  MANGA_SHELF_ANILIST_OFF: '',
  MANGA_SHELF_ANILIST_MIN_INTERVAL_MS: '0',
  MANGA_SHELF_ANILIST_DEBOUNCE_MS: '150',
  MANGA_SHELF_ANILIST_RETRY_MS: '400',
  MANGA_SHELF_OPEN_EXTERNAL: 'off'
}

// ---------- 1) Metadata without an account, cover only when none is custom.
let { app, page } = await launchApp({ fresh: true, userData: USER_DATA, pick: SOURCE, env })
await page.click('#add')
await page.click('[data-testid=choose-folder]')
await page.waitForSelector('[data-testid=scan-summary]')
await page.fill('input[name=title]', 'Tokyo Ghoul:re')
await page.uncheck('[data-testid=find-online]')
await page.click('#add-dialog button[type=submit]')
await page.waitForSelector('.card-meta')
await page.click('.series-card')
await page.click('.book:nth-child(1)')
await page.waitForSelector('[data-testid=anilist-info]', { timeout: 20000 }).catch(() => {})
ok(await page.locator('[data-testid=anilist-info]').count() === 1, 'AniList info appears in the detail view automatically')
const synopsisBefore = await text(page, '[data-testid=anilist-synopsis]')
const isCut = () => page.locator('[data-testid=anilist-synopsis]').evaluate((node) => node.scrollHeight > node.clientHeight + 2)
ok(synopsisBefore.includes('Ken Kaneki') && await isCut(), `synopsis starts collapsed: "${synopsisBefore.slice(0, 60)}…"`)
ok(await page.locator('[data-testid=anilist-more]').count() === 1, '"More" is offered for a long synopsis')
await page.click('[data-testid=anilist-more]')
ok((await text(page, '[data-testid=anilist-synopsis]')).includes('identity') && !(await isCut()), '"More" shows the rest of the synopsis')
ok((await text(page, '[data-testid=anilist-author]')) === 'Sui Ishida, 2014', `author, and the year: ${await text(page, '[data-testid=anilist-author]')}`)
const facts = await text(page, '[data-testid=anilist-facts]')
ok(facts.includes('Finished') && !facts.includes('2014') && facts.includes('84%'), `the other facts: ${facts}`)
const genres = await page.locator('[data-testid=anilist-genres] li').allTextContents()
ok(genres.includes('Action') && genres.includes('Horror'), `genres: ${genres.join(', ')}`)
ok(await page.locator('[data-testid=anilist-link]').count() === 1, 'the AniList link is shown')
await shot(page, 'anilist-detail')

// A new series is saved when nothing changes for a moment, and the pages of its chapters are still being counted.
await waitFor(() => existsSync(join(USER_DATA, 'library.json')) && readJson(USER_DATA, 'library.json').series.some((entry) => entry.anilist))
let library = readJson(USER_DATA, 'library.json')
let series = library.series.find((entry) => entry.title === 'Tokyo Ghoul:re')
ok(series?.anilist?.id === 30013 && series.anilist.genres.includes('Action'), 'library.json stores the AniList metadata')
ok(!!series?.customCovers?.['1'], `the AniList cover is used when the reader has none (${series?.customCovers?.['1'] ?? 'none'})`)

// ---------- 2) Connect an account with the fake token.
await openSettings(page, 'accounts')
await page.fill('[data-testid=anilist-client-id]', '12345')
await page.click('[data-testid=anilist-save-client]')
await waitText(page, '[data-testid=anilist-message]', /Client ID saved/)
await page.click('[data-testid=anilist-authorize]')
await waitText(page, '[data-testid=anilist-message]', /Approve Manga Shelf/)
ok((await text(page, '[data-testid=anilist-message]')).includes('Approve Manga Shelf'), 'the approval page is offered (opening is disabled in the test)')
await page.fill('[data-testid=anilist-token]', TOKEN)
await page.click('[data-testid=anilist-connect]')
await waitText(page, '[data-testid=anilist-status]', /Signed in as Test Otaku/)
ok((await text(page, '[data-testid=anilist-status]')).includes('Signed in as Test Otaku'), `connected: ${await text(page, '[data-testid=anilist-status]')}`)
const settingsRaw = readFileSync(join(USER_DATA, 'settings.json'), 'utf8')
const settings = JSON.parse(settingsRaw)
ok(settings.anilistClientId === '12345' && settings.anilistUserName === 'Test Otaku', 'the client ID and account name are saved')
ok(typeof settings.anilistToken === 'string' && !settingsRaw.includes(TOKEN), 'the token is stored encrypted, never in plain text')
await shot(page, 'anilist-settings')
await page.keyboard.press('Escape')

// ---------- 3) Finishing a chapter sends exactly one mutation with the right progress.
await finishChapter(page, '1')
ok(await waitFor(() => server.mutations.length >= 1, 20000), 'finishing chapter 1 sends a progress update')
ok(server.mutations.length === 1 && server.mutations[0].progress === 1 && server.mutations[0].status === 'CURRENT',
  `one mutation, progress 1 (${JSON.stringify(server.mutations)})`)
await page.keyboard.press('Escape')
await page.waitForTimeout(600)
library = readJson(USER_DATA, 'library.json')
series = library.series.find((entry) => entry.title === 'Tokyo Ghoul:re')
ok((series?.anilist?.noSync !== true), 'sync is on for this series')

// ---------- 4) Offline: the update waits, then retries when the network returns.
server.setOffline(true)
await finishChapter(page, '2')
await page.waitForTimeout(1800)
ok(server.mutations.length === 1, 'offline keeps the update queued (no successful mutation)')
await goHome(page)
await openSettings(page, 'accounts')
await waitText(page, '[data-testid=anilist-pending]', /waiting to sync/)
ok(/waiting to sync/.test(await text(page, '[data-testid=anilist-pending]')), `Settings says: ${await text(page, '[data-testid=anilist-pending]')}`)
await page.keyboard.press('Escape')
server.setOffline(false)
ok(await waitFor(() => server.mutations.length >= 2, 25000), 'the queued update retries by itself')
ok(server.mutations[1]?.progress === 2 && server.mutations[1]?.status === 'CURRENT',
  `retry sends progress 2 (${JSON.stringify(server.mutations[1])})`)
await shot(page, 'anilist-synced')

// ---------- 5) Disconnect: no token, no further updates.
await openSettings(page, 'accounts')
await waitText(page, '[data-testid=anilist-status]', /Signed in as Test Otaku/)
await page.click('[data-testid=anilist-disconnect]')
await waitText(page, '[data-testid=anilist-status]', /Not signed in/)
ok((await text(page, '[data-testid=anilist-status]')).includes('Not signed in'), 'disconnect returns to Not signed in')
const afterDisconnect = JSON.parse(readFileSync(join(USER_DATA, 'settings.json'), 'utf8'))
ok(!afterDisconnect.anilistToken && !afterDisconnect.anilistUserName, 'the token and account name are removed')
await page.keyboard.press('Escape')
const before = server.mutations.length
// Whatever view Escape left us on, go back through the shelf.
await goHome(page)
await page.waitForTimeout(400)
await page.click('.series-card')
await openSeriesSettings(page)
await page.waitForSelector('[data-testid=anilist-settings]', { timeout: 10000 }).catch(() => {})
ok((await text(page, '[data-testid=anilist-current]')).includes('Tokyo Ghoul:re'), `Series settings shows the AniList entry: ${await text(page, '[data-testid=anilist-current]')}`)
await page.click('[data-testid=refresh-anilist]')
await waitText(page, '[data-testid=anilist-settings-message]', /AniList info saved/, 20000)
ok((await text(page, '[data-testid=anilist-settings-message]')).includes('info saved'), '"Refresh info" updates the metadata')
await page.check('[data-testid=anilist-no-sync]')
await page.waitForTimeout(800)
library = readJson(USER_DATA, 'library.json')
ok(library.series.find((entry) => entry.title === 'Tokyo Ghoul:re')?.anilist?.noSync === true, '"Don\'t sync" is saved for the series')
await page.uncheck('[data-testid=anilist-no-sync]')
await page.waitForTimeout(800)
library = readJson(USER_DATA, 'library.json')
ok(library.series.find((entry) => entry.title === 'Tokyo Ghoul:re')?.anilist?.noSync !== true, 'sync can be turned back on')
await page.keyboard.press('Escape')
await page.waitForTimeout(400)
if (await page.locator('.book').count() === 0) {
  await goHome(page)
  await page.waitForTimeout(400)
  await page.click('.series-card')
}
await page.click('.book:nth-child(1)')
await finishChapter(page, '3')
await page.waitForTimeout(1500)
ok(server.mutations.length === before, 'after disconnecting, finishing a chapter sends nothing')
await app.close()

// ---------- 6) Low confidence: the manual picker.
;({ app, page } = await launchApp({ userData: USER_DATA, pick: SCRATCH, env }))
await page.click('#add')
await page.click('[data-testid=choose-folder]')
await page.waitForSelector('[data-testid=scan-summary]')
await page.fill('input[name=title]', 'Ambiguous Title')
await page.uncheck('[data-testid=find-online]')
await page.click('#add-dialog button[type=submit]')
await page.waitForSelector('.card-meta')
await page.waitForSelector('[data-testid=notice-action]', { timeout: 20000 }).catch(() => {})
const action = (await page.locator('[data-testid=notice-action]').allTextContents()).find((label) => label.includes('Choose AniList entry'))
ok(!!action, `a low-confidence lookup offers the picker (${action ?? 'no action'})`)
await shot(page, 'anilist-low-confidence-notice')
if (action) await page.click('[data-testid=notice-action]:has-text("Choose AniList entry")')
await page.waitForSelector('#anilist-picker-dialog [data-testid=anilist-candidate]', { timeout: 15000 }).catch(() => {})
ok(await page.locator('#anilist-picker-dialog [data-testid=anilist-candidate]').count() >= 1, 'the picker lists AniList candidates')
await shot(page, 'anilist-picker')
await page.click('#anilist-picker-dialog [data-testid=anilist-pick-9]')
await page.waitForTimeout(900)
library = readJson(USER_DATA, 'library.json')
const ambiguous = library.series.find((entry) => entry.title === 'Ambiguous Title')
ok(ambiguous?.anilist?.id === 9 && ambiguous.anilist.manual === true, 'the chosen AniList entry is stored as a manual pick')
await page.click('.series-card:has-text("Ambiguous Title")')
await page.click('.book:nth-child(1)')
await page.waitForSelector('[data-testid=anilist-info]', { timeout: 10000 }).catch(() => {})
ok((await text(page, '[data-testid=anilist-synopsis]')).includes('partial name match'), 'the chosen entry shows in the detail view')
await shot(page, 'anilist-picked')
await app.close()

await server.close()
rmSync(SCRATCH, { recursive: true, force: true })
if (existsSync(join(USER_DATA, 'anilist-cache.json'))) console.log('anilist cache:', readFileSync(join(USER_DATA, 'anilist-cache.json'), 'utf8').length, 'bytes')
