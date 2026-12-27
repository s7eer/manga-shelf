// Web reader parity: a chapter read from a site has the library reader's toolbar,
// layouts (spread / single page / vertical scroll), fit and zoom, direction,
// fullscreen, shortcut sheet, page scrubber and chapter navigation, and keeps the
// view with the work. The site is played by move-sites.mjs.
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chooseSite, launchApp, pageView, ROOT, shot } from './harness.mjs'
import { SITES, startSites } from './move-sites.mjs'

const ok = (cond, label) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); if (!cond) process.exitCode = 1 }
const USER_DATA = resolve(ROOT, '.tmp/web-reader-userdata')
const errors = []

const site = await startSites()
const { app, page } = await launchApp({ fresh: true, userData: USER_DATA, sites: SITES.sites, env: { MANGA_SHELF_FAKE_SITE: site.address, MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0' } })
page.on('pageerror', (error) => errors.push(error.message))
await page.setViewportSize({ width: 1500, height: 950 })

const text = (selector) => page.textContent(selector).then((value) => (value ?? '').trim())
const pages = () => page.getAttribute('#spread', 'data-pages')
const firstOf = (value) => Number.parseInt(String(value).split(',')[0] ?? '0', 10)
const imagesLoaded = () => page.waitForFunction(
  () => [...document.querySelectorAll('.source-reader-image')].some((img) => img.complete && img.naturalWidth > 0),
  null, { timeout: 60000 }
)
/** The view kept with the only work that was opened. */
const savedView = async () => {
  await page.waitForTimeout(1500) // the library saves after a short debounce
  return JSON.parse(readFileSync(join(USER_DATA, 'library.json'), 'utf8')).series[0].view ?? {}
}

// 1) Open a work with several chapters and read one from the middle of its list.
await page.click('[data-testid=topbar-browse]')
await chooseSite(page, 'Hazelwood')
const cards = page.locator('[data-testid=lean-work]')
await cards.first().waitFor({ timeout: 45000 })
let chapterCount = 0
const candidates = Math.min(4, await cards.count())
for (let index = 0; index < candidates && chapterCount < 3; index++) {
  if (index > 0) { await page.click('[data-testid=topbar-browse]'); await cards.first().waitFor({ timeout: 45000 }) }
  await cards.nth(index).locator('strong').click()
  await page.waitForSelector('.source-chapter-open', { timeout: 45000 })
  await page.waitForTimeout(1500) // the chapter list can arrive in parts
  chapterCount = await page.locator('.source-chapter-open').count()
  console.log(`work ${index}: ${chapterCount} chapters`)
}
ok(chapterCount >= 3, `a work with several chapters (${chapterCount})`)
await page.locator('.source-chapter-open').nth(1).click()
await page.waitForSelector('.source-reader-stage', { timeout: 45000 })
await imagesLoaded()
// A manhwa opens as a strip: this suite looks at the pages.
await page.waitForTimeout(3000)
if (await page.locator('.vertical-pages').count()) await page.click('[aria-label=Layout] button:has-text("Double page")')
await page.waitForFunction(() => !!document.querySelector('#spread'), null, { timeout: 20000 })

// 2) The same toolbar and bottom bar as the library reader.
const groups = await page.locator('.reader-tools .seg, .reader-bottom .dock-group').evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')))
ok(['Layout', 'Fit', 'Zoom'].every((name) => groups.includes(name)), `toolbar groups: ${groups.join(', ')}`)
ok(await page.locator('.reader-chrome #reader-chapters').count() === 1, 'the top bar has the list of chapters')
ok(await page.locator('.reader-chrome button:has-text("Fullscreen")').count() === 1, 'the top bar has Fullscreen')
ok(await page.locator('#reader-help-button').count() === 1, 'toolbar has the shortcut sheet button')
ok(await page.locator('.reader-bottom #next').count() === 1 && await page.locator('.reader-bottom #previous').count() === 1, 'bottom bar has Next / Previous')
ok(await page.locator('.reader-bottom .page-scrubber-input').count() === 1, 'bottom bar has the page scrubber')
ok((await page.getAttribute('.source-reader-image', 'src') ?? '').startsWith('manga://web/'), 'pages load through the proxy')
const chapterTitle = await text('#source-reader-title')
ok(/^Chapter /.test(chapterTitle) || chapterTitle.length > 0, `chapter heading: ${chapterTitle}`)
await shot(page, 'web-reader-spread')

// 3) A fresh profile reads in spreads, right to left: ArrowLeft is next.
const total = Number.parseInt((await text('#counter')).split('of')[1] ?? '0', 10)
ok(total > 0, `counter shows the page count (${await text('#counter')})`)
const start = await pages()
await page.keyboard.press('ArrowLeft')
await page.waitForFunction((before) => document.querySelector('#spread')?.dataset.pages !== before, start, { timeout: 20000 }).catch(() => {})
ok(firstOf(await pages()) > firstOf(start), `ArrowLeft turns forward (${start} -> ${await pages()})`)
await page.keyboard.press('Home')
await page.waitForTimeout(300)
ok(firstOf(await pages()) === 1, 'Home goes to the first page')

// 4) Single page: one page per step, and the choice is kept with the work.
await page.click('[aria-label=Layout] button:has-text("Single page")')
await page.waitForTimeout(500)
ok(!String(await pages()).includes(','), `single page shows one page (${await pages()})`)
ok((await savedView()).mode === 'single', 'the layout is saved with the work')

// 5) Fit width fills the reading area; zoom keys change and reset the zoom.
await pageView(page, '.reader-tools [aria-label=Fit] button:has-text("Fit width")')
await page.waitForTimeout(500)
const widths = await page.evaluate(() => ({
  box: document.querySelector('#spread .page-button')?.getBoundingClientRect().width ?? 0,
  viewport: document.querySelector('.reader-viewport')?.clientWidth ?? 0
}))
ok(Math.abs(widths.box - widths.viewport) <= 2, `fit width fills the area (${Math.round(widths.box)} of ${widths.viewport})`)
await shot(page, 'web-reader-fit-width')
await pageView(page, '.reader-tools [aria-label=Fit] button:has-text("Fit height")')
await page.keyboard.press('+')
await page.waitForTimeout(200)
ok(await text('.zoom-value') === '110%', `+ zooms in (${await text('.zoom-value')})`)
ok((await savedView()).zoom > 1, 'and so is the zoom')
await page.keyboard.press('0')
await page.waitForTimeout(200)
ok(await text('.zoom-value') === '100%', '0 resets the zoom')

// 6) The page scrubber jumps to a page.
if (total >= 3) {
  await page.evaluate(() => {
    const input = document.querySelector('.page-scrubber-input')
    input.value = '3'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await page.waitForTimeout(400)
  ok(await pages() === '3', `the scrubber jumps to page 3 (${await pages()})`)
}

// 7) Reading direction flips the arrow keys.
await pageView(page, '.reader-tools button:has-text("Left to right")')
await page.waitForTimeout(200)
ok(await text('.reader-tools [aria-label="Reading direction"] [aria-pressed=true]') === 'Left to right', 'direction switches to left to right')
const beforeRight = await pages()
await page.keyboard.press('ArrowRight')
await page.waitForFunction((before) => document.querySelector('#spread')?.dataset.pages !== before, beforeRight, { timeout: 20000 }).catch(() => {})
ok(firstOf(await pages()) > firstOf(beforeRight), `left to right: ArrowRight is next (${beforeRight} -> ${await pages()})`)
await pageView(page, '.reader-tools button:has-text("Right to left")')

// 8) Fullscreen hides the app chrome; Esc leaves fullscreen but stays in the reader.
await page.keyboard.press('f')
await page.waitForSelector('.shell.is-fullscreen', { timeout: 5000 }).catch(() => {})
ok(await page.locator('.shell.is-fullscreen').count() === 1, 'F enters fullscreen')
ok(!(await page.locator('.rail').isVisible()) && !(await page.locator('.reader-tools').isVisible()), 'fullscreen hides the side rail and the toolbar')
await shot(page, 'web-reader-fullscreen')
await page.keyboard.press('Escape')
await page.waitForTimeout(600)
ok(await page.locator('.shell.is-fullscreen').count() === 0 && await page.locator('.source-reader-stage').count() === 1, 'Esc leaves fullscreen, the reader stays open')

// 9) The shortcut sheet lists the reader keys (bookmarks included).
await page.keyboard.press('Shift+Slash')
await page.waitForSelector('#reader-help[open]', { timeout: 3000 }).catch(() => {})
const keys = (await page.locator('#reader-help kbd').allTextContents()).map((key) => key.trim())
ok(['F', 'E', '0', 'Home', 'End'].every((key) => keys.includes(key)) && keys.includes('B'), `shortcut sheet keys: ${keys.join(' ')}`)
await page.keyboard.press('Escape')
await page.waitForSelector('#reader-help:not([open])', { state: 'attached', timeout: 3000 }).catch(() => {})

// 10) Vertical scroll lays out every page of the chapter as images.
await page.click('[aria-label=Layout] button:has-text("Vertical scroll")')
await page.waitForSelector('.vertical-pages', { timeout: 5000 })
await page.waitForFunction(() => [...document.querySelectorAll('.vpage .source-reader-image')].some((img) => img.complete && img.naturalWidth > 0), null, { timeout: 30000 }).catch(() => {})
ok(await page.locator('.strip-chapter').first().locator('.vpage').count() === total, `vertical mode lays out all ${total} pages`)
ok(await page.locator('.vpage .source-reader-image').count() > 0, 'vertical pages show the chapter images')
await shot(page, 'web-reader-vertical')
await page.click('[aria-label=Layout] button:has-text("Double page")')
await page.waitForTimeout(400)

// 11) Chapter navigation: the list of chapters, and reading past the last page.
await page.click('#reader-chapters')
const hasNext = !(await page.locator('#next-chapter').isDisabled())
const hasPrevious = !(await page.locator('#previous-chapter').isDisabled())
ok(await page.locator('.panel-chapter').count() >= 3, `the list has the chapters of the work (${await page.locator('.panel-chapter').count()})`)
ok(hasNext || hasPrevious, 'chapter buttons are available')
if (hasPrevious) {
  const titleBefore = await text('#source-reader-title')
  await page.click('#previous-chapter')
  await page.waitForFunction((before) => document.querySelector('#source-reader-title')?.textContent?.trim() !== before, titleBefore, { timeout: 30000 }).catch(() => {})
  await imagesLoaded()
  ok(await text('#source-reader-title') !== titleBefore, `Previous chapter opens the chapter before (${titleBefore} -> ${await text('#source-reader-title')})`)
  // From its last page, the next step is the end card, then the chapter we came from.
  await page.keyboard.press('End')
  await page.waitForTimeout(600)
  // A lone last page shares its spread with the card; otherwise the card is the next step.
  if (await page.locator('#spread .end-card').count() === 0) { await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(900) }
  ok(await page.locator('#spread .end-card').count() === 1, 'the end-of-chapter card follows the last page')
  ok((await text('#spread .end-card .end-title')).includes(titleBefore), `the end card names the next chapter (${await text('#spread .end-card .end-title')})`)
  await page.keyboard.press('ArrowLeft')
  await page.waitForFunction((before) => document.querySelector('#source-reader-title')?.textContent?.trim() === before, titleBefore, { timeout: 30000 }).catch(() => {})
  ok(await text('#source-reader-title') === titleBefore, 'reading on from the end card opens the next chapter')
}

// 12) Esc leaves the reader for the work page.
await page.keyboard.press('Escape')
await page.waitForSelector('#source-manga-title', { timeout: 10000 }).catch(() => {})
ok(await page.locator('#source-manga-title').count() === 1, 'Esc goes back to the work page')

ok(errors.length === 0, `no page errors (${errors.join('; ')})`)
await app.close()
site.close()
console.log(process.exitCode ? 'FAILURES PRESENT' : 'ALL PASS')
