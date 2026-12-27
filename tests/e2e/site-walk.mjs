// The page of a series from a site without a connection, and with a site that is down: what it says, and what can be pressed.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { launchApp, ROOT } from './harness.mjs'
import { keptWork, range, SITES, startWorld, urlOf } from './site-work-sites.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const BASE = resolve(ROOT, '.tmp/site-walk')
rmSync(BASE, { recursive: true, force: true })
const world = await startWorld()
const DAY = 86_400_000
const at = (chapterKey, page = 3) => ({ chapterKey: String(chapterKey), page, variant: null, updatedAt: Date.now() - 5 * DAY })

async function scene(name, { library, sites = {} } = {}) {
  Object.assign(world, { silent: new Set(['road']), down: new Set(), slow: {}, aniListAfter: 0 }, sites)
  const userData = join(BASE, name)
  mkdirSync(userData, { recursive: true })
  writeFileSync(join(userData, 'library.json'), JSON.stringify({ version: 1, series: [], progress: {}, read: {}, bookmarks: {}, followed: [], readerPrefs: { mode: 'single', fit: 'height', zoom: 1 }, ...(library.series ? {} : { intentionalEmpty: true }), ...library }))
  writeFileSync(join(userData, 'sites.json'), JSON.stringify(SITES))
  writeFileSync(join(userData, 'settings.json'), JSON.stringify({ version: 1, autoUpdate: false }))
  const { app, page } = await launchApp({ userData, env: {
    MANGA_SHELF_FAKE_SITE: world.address, MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0',
    MANGA_SHELF_WATCH: 'off', MANGA_SHELF_CALENDAR_OFF: '1', MANGA_SHELF_ANILIST_OFF: '1', MANGA_SHELF_AHEAD_FIRST_MS: '600000'
  } })
  page.setDefaultTimeout(15_000)
  return { app, page }
}

async function look(page) {
  await page.waitForTimeout(4500)
  return page.evaluate(() => ({
    text: document.querySelector('#scene > section')?.innerText.replace(/\s+/g, ' ').trim() ?? '',
    buttons: [...document.querySelectorAll('#scene button, #scene a.reader-control, #scene a.button')].filter((one) => {
      const box = one.getBoundingClientRect()
      return box.width > 0 && box.height > 0 && getComputedStyle(one).visibility !== 'hidden'
    }).map((one) => (one.getAttribute('aria-label') || one.innerText || '').replace(/\s+/g, ' ').trim())
  }))
}

async function openLibraryPage(page) {
  await page.waitForSelector('.rail')
  await page.click('#home')
  await page.locator('.series-card').first().waitFor()
  await page.locator('.series-card').first().click()
  await page.waitForSelector('#shelf')
  await page.click('#work-more')
  await page.click('[data-testid=site-page]')
  await page.waitForSelector('#source-manga')
}

async function openFollowing(page) {
  await page.waitForSelector('.following-card')
  await page.click('.following-card')
  await page.waitForSelector('#source-manga')
}

const offlineInWindow = (page) => page.evaluate(() => { window.__onLine = false; Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => window.__onLine }); window.dispatchEvent(new Event('offline')) })
const shelf = { series: [keptWork('road', 'Silver Road', 'comic', 'silver-road', range(27, 89))], progress: { road: at(27) }, read: { road: ['27'] } }
const followed = [{ sourceId: 'custom:fake-site.com', url: urlOf('comic', 'silver-road'), title: 'Silver Road', thumbnail: null, followedAt: 5, checkedAt: Date.now() }]

for (const [name, kind] of [['offline-shelf', 'shelf'], ['offline-followed', 'followed']]) {
  const { app, page } = await scene(name, { library: kind === 'shelf' ? shelf : { followed }, sites: { silent: new Set(['all']) } })
  await offlineInWindow(page)
  if (kind === 'shelf') await openLibraryPage(page); else await openFollowing(page)
  const { text, buttons } = await look(page)
  ok(text.includes('No connection. This page loads by itself once you are back online.'), `${name}: says there is no connection, and that the page loads by itself`)
  ok(!buttons.some((one) => /^Try .* again$/.test(one) || one === 'Try again'), `${name}: offers no Try again that cannot help (${buttons.join(' / ')})`)
  ok(buttons.includes('Open in browser'), `${name}: leaves Open in browser (${buttons.join(' / ')})`)
  ok(!text.includes('None of those that answered has it'), `${name}: says nothing of sites that did not answer`)
  await app.close()
}

for (const [name, kind] of [['down-shelf', 'shelf'], ['down-followed', 'followed']]) {
  const { app, page } = await scene(name, { library: kind === 'shelf' ? shelf : { followed }, sites: { down: new Set(['all']) } })
  if (kind === 'shelf') await openLibraryPage(page); else await openFollowing(page)
  const { text, buttons } = await look(page)
  ok(text.includes('Paper Moon is down or being repaired.'), `${name}: says the site is down (${text.slice(0, 120)})`)
  ok(buttons.includes('Try Paper Moon again'), `${name}: keeps a way to ask the site again (${buttons.join(' / ')})`)
  ok(text.includes('No other site answered') && !text.includes('None of those that answered has it'), `${name}: says that the other sites did not answer (${text.slice(-160)})`)
  await app.close()
}

world.close()
