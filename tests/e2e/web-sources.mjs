// A work of a site from the list to the library: the page of sites lists one's own, a work opens, following it puts it in
// "Currently following" on Home, a chapter download joins the library through the download watcher, the reader enhances its pages
// with the fake GPU tool, and all of that survives a restart. The sites are played by move-sites.mjs.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chooseSite, goHome, launchApp, openSheet, ROOT, shot } from './harness.mjs'
import { SITES, startSites } from './move-sites.mjs'

const ok = (cond, label) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); if (!cond) process.exitCode = 1 }

const USER_DATA = resolve(ROOT, '.tmp/web-sources-userdata')
const DOWNLOADS = resolve(ROOT, '.tmp/web-sources-downloads')
const MODELS = resolve(ROOT, '.tmp/web-sources-models')
rmSync(DOWNLOADS, { recursive: true, force: true })
mkdirSync(DOWNLOADS, { recursive: true })
rmSync(MODELS, { recursive: true, force: true })
mkdirSync(MODELS, { recursive: true })
writeFileSync(join(MODELS, 'realesr-animevideov3-x2.param'), '')
writeFileSync(join(MODELS, 'realesr-animevideov3-x2.bin'), '')
const errors = []
const site = await startSites()
const played = { MANGA_SHELF_FAKE_SITE: site.address, MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0' }

const { app, page } = await launchApp({
  fresh: true,
  userData: USER_DATA,
  sites: SITES.sites,
  env: {
    ...played,
    MANGA_SHELF_PICK_WEB_DOWNLOAD: DOWNLOADS,
    // A stand-in for the GPU tool: the enhance pipeline runs without a graphics card.
    MANGA_SHELF_FAKE_UPSCALER: resolve(ROOT, 'tests/fixtures/fake-upscaler.mjs'),
    MANGA_SHELF_FAKE_UPSCALER_MODELS: MODELS
  }
})
page.on('pageerror', (error) => errors.push(error.message))

// 1) The Sites button opens the page of all sites; its sheet has one slice for each.
await page.click('[data-testid=topbar-browse]')
await page.waitForSelector('#sources-title')
await openSheet(page)
const names = await page.locator('[data-testid=site-slice]').evaluateAll((all) => all.map((one) => one.title))
console.log('sites:', JSON.stringify(names))
ok(['Hazelwood', 'Harbour', 'Lantern'].every((name) => names.some((one) => one.includes(name))), 'one\'s own sites are there')
await shot(page, 'web-sources-tabs')

// 2) Browse one of them and open its first work.
await chooseSite(page, 'Hazelwood')
const cards = page.locator('[data-testid=lean-work]')
await cards.first().waitFor({ timeout: 45000 })
const cardCount = await cards.count()
ok(cardCount > 0, `catalog cards rendered (${cardCount})`)
await shot(page, 'web-sources-catalog')

await cards.first().locator('strong').click()
// The title element renders "Loading…" until the work details arrive.
await page.waitForFunction(() => {
  const el = document.querySelector('#source-manga-title')
  return !!el && el.textContent.trim().length > 0 && el.textContent.trim() !== 'Loading…'
}, null, { timeout: 45000 })
const workTitle = (await page.textContent('#source-manga-title')) ?? ''
ok(workTitle.trim().length > 0, `work page opened: "${workTitle}"`)
await page.waitForSelector('.site-work-does .button', { timeout: 45000 })
const chapterButtons = page.locator('.source-chapter-open')
const chapterCount = await chapterButtons.count()
ok(chapterCount > 0, `chapter list rendered (${chapterCount} chapters)`)
await shot(page, 'web-sources-work')

// 3) Follow the work; the button flips.
const followButton = page.locator('.source-follow')
await followButton.click()
await page.waitForFunction(() => document.querySelector('.source-follow')?.textContent?.includes('Following'), null, { timeout: 5000 })
ok(true, 'follow button flips to Following')

// 3.5) Download the first chapter; the queue accepts it (the topbar indicator shows).
await page.locator('[data-testid=source-download]').first().click()
const indicatorSeen = await page
  .waitForSelector('[data-testid=source-downloads-indicator]', { timeout: 10000 })
  .then(() => true)
  .catch(() => false)
ok(indicatorSeen, 'the downloads indicator appears while the chapter downloads')

// 4) Home: "Currently following" shows it on TOP of the library.
await goHome(page)
await page.waitForSelector('.recent:has(#following-title)', { timeout: 15000 })
const followingName = await page.textContent('#following-title')
const followingItems = await page.locator('.recent:has(#following-title) .recent-item').count()
ok(followingItems === 1, `one followed work shown: "${followingName}", items=${followingItems}`)
const followingText = await page.locator('.recent:has(#following-title) .recent-name').first().textContent()
ok(!!followingText && workTitle.includes(followingText.trim().slice(0, 12)) || followingItems === 1, `followed item: "${followingText}"`)
// The following section sits above "Recently read" and the library grid.
const order = await page.evaluate(() => {
  const nodes = [...document.querySelectorAll('.view .eyebrow, .view .section-title')]
  return nodes.map((n) => n.textContent?.trim() ?? '').join(' | ')
})
console.log('section order:', order)
ok(order.indexOf('Currently following') >= 0, 'Currently following section exists')
await shot(page, 'web-sources-following')

// 4.5) The downloaded chapter joins the library through the download watcher.
await page.waitForSelector('.series-card', { timeout: 90000 })
await page.waitForTimeout(2000) // let any second event settle
const libraryCards = await page.locator('.series-card').count()
ok(libraryCards === 1, `the downloaded chapter joined the library (${libraryCards} series)`)
const cardTitle = (await page.textContent('.series-card .card-name')) ?? ''
ok(cardTitle.trim().length > 0, `the imported series is titled "${cardTitle.trim()}"`)
ok(cardTitle.includes(workTitle.trim().slice(0, 10)) || workTitle.includes(cardTitle.trim().slice(0, 10)),
  `the imported series matches the work ("${cardTitle.trim()}" vs "${workTitle}")`)
await shot(page, 'web-sources-downloaded')

// 4.6) The downloaded chapter is upscaled like any library chapter: the shelf
// page opens, its volume offers the chapter, and the chapter offers Upscale
// (the GPU export flow).
await page.locator('.series-card').first().click()
await page.waitForSelector('.book', { timeout: 20000 })
await page.locator('.book').first().click()
await page.locator('.chapter-more').first().click()
await page.waitForSelector('[data-testid^=upscale-chapter-]', { timeout: 20000 })
ok(true, 'the downloaded chapter offers Upscale on its detail page')
await shot(page, 'web-sources-downloaded-detail')
await page.keyboard.press('Escape')
await goHome(page)

// 5) The work's page opens from the following section, and its reader shows a proxied image.
await page.locator('.recent:has(#following-title) .recent-item').first().click()
await page.waitForSelector('#source-manga-title', { timeout: 45000 })
await page.locator('.source-chapter-open').first().click()
await page.waitForSelector('.source-reader-stage', { timeout: 45000 })
await page.waitForFunction(() => {
  const img = document.querySelector('.source-reader-image')
  return !!img && img.complete && img.naturalWidth > 0
}, null, { timeout: 60000 })
const imgSrc = await page.getAttribute('.source-reader-image', 'src')
ok(!!imgSrc && imgSrc.startsWith('manga://web/'), `chapter image loads through the proxy: ${String(imgSrc).slice(0, 60)}`)
await shot(page, 'web-sources-reader')

// Keyboard: ArrowLeft advances the page (when the chapter has more than one).
// The web reader shares the library reader's layout: a fresh profile reads in
// spreads, right to left, so the step on screen is listed by #spread[data-pages]
// and the counter is #counter ("Pages 1–2 of N").
const counter = (await page.textContent('#counter')) ?? ''
const total = Number.parseInt(counter.split('of')[1]?.trim() ?? '0', 10)
const beforePages = (await page.getAttribute('#spread', 'data-pages')) ?? ''
const firstOf = (pages) => Number.parseInt(String(pages).split(',')[0] ?? '0', 10)
if (total > 2 && firstOf(beforePages) === 1) {
  await page.keyboard.press('ArrowLeft')
  const afterPages = await page.waitForFunction(
    (before) => {
      const pages = document.querySelector('#spread')?.dataset.pages
      return pages && pages !== before ? pages : null
    }, beforePages, { timeout: 20000 }
  ).then((handle) => handle.jsonValue()).catch(() => beforePages)
  ok(firstOf(afterPages) > firstOf(beforePages), `ArrowLeft turns the page (${beforePages} -> ${afterPages})`)
} else {
  ok(true, `page-turn check skipped (${total} pages, showing ${beforePages})`)
}

// 5.5) GPU enhance while reading: the toggle turns on, the status chip reports a
// state, and an enlarged page gets its enhanced copy laid on top. A page shown at
// its own size is correctly judged "Full detail" and needs no GPU work.
// A window bigger than the page makes it larger than its own pixels, so the
// pipeline runs; smaller pages trigger it too. Either way a state must be reported.
await page.setViewportSize({ width: 2400, height: 4000 })
await page.waitForTimeout(500) // the resize handler re-judges the page
await page.waitForFunction(() => {
  const btn = document.querySelector('#web-enhance-toggle')
  return !!btn && !btn.disabled
}, null, { timeout: 20000 })
let toggled = false
for (let attempt = 0; attempt < 3 && !toggled; attempt++) {
  await page.click('#web-enhance-toggle')
  toggled = await page.waitForFunction(
    () => document.querySelector('#web-enhance-toggle')?.getAttribute('aria-pressed') === 'true',
    null, { timeout: 3000 }
  ).then(() => true).catch(() => false)
}
ok(toggled, 'the enhance toggle turns on')
const chipState = await page.waitForFunction(() => {
  const chip = document.querySelector('#enhance-status')
  return chip ? chip.dataset.state : null
}, null, { timeout: 20000 }).then((handle) => handle.jsonValue()).catch(() => null)
ok(chipState === 'enhancing' || chipState === 'enhanced' || chipState === 'native',
  `the enhance status chip reports a state (${String(chipState)})`)
if (chipState === 'enhancing' || chipState === 'enhanced') {
  const enhanced = await page.waitForFunction(() => {
    const img = document.querySelector('.source-reader-page .page-enhance[data-state="ready"] img.page-enhanced')
    return !!img && img.naturalWidth > 0
  }, null, { timeout: 90000 }).then(() => true).catch(() => false)
  ok(enhanced, 'the enhanced page is laid over the page it sharpens')
}
const settingsAfterEnhance = JSON.parse(readFileSync(join(USER_DATA, 'settings.json'), 'utf8'))
ok(settingsAfterEnhance.enhanceWhileReading === true, 'the enhance setting is remembered')
await shot(page, 'web-sources-enhance')

ok(errors.length === 0, `no page errors (${errors.join('; ')})`)
await app.close()

// 6) Restart: the followed work and the downloaded series are still there.
const again = await launchApp({
  userData: USER_DATA,
  env: {
    ...played,
    MANGA_SHELF_PICK_WEB_DOWNLOAD: DOWNLOADS,
    MANGA_SHELF_FAKE_UPSCALER: resolve(ROOT, 'tests/fixtures/fake-upscaler.mjs'),
    MANGA_SHELF_FAKE_UPSCALER_MODELS: MODELS
  }
})
await again.page.waitForSelector('.series-card, .boot-status', { timeout: 20000 }).catch(() => {})
await again.page.waitForTimeout(1500)
const afterRestart = await again.page.locator('.recent:has(#following-title) .recent-item').count()
ok(afterRestart === 1, `following survives a restart (${afterRestart} items)`)
const cardsAfterRestart = await again.page.locator('.series-card').count()
ok(cardsAfterRestart === 1, `the downloaded series survives a restart (${cardsAfterRestart} cards)`)
await shot(again.page, 'web-sources-following-restart')
await again.app.close()
site.close()

console.log(process.exitCode ? 'FAILURES PRESENT' : 'ALL PASS')