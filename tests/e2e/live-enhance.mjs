// "Enhance while reading" end to end with a FAKE upscaler (no GPU needed): the toggle and its
// shortcut, the enhanced page over the visible page, look-ahead prefetch in one batched run,
// cached pages on page turns (also through the 3D flip), vertical mode, toggle off, the
// setting being remembered, clearing the cache, engine failure falling back to normal pages,
// and the toggle disabled when the upscaler is not available.
// The test library lives in .tmp and is only read; userData is its own .tmp folder.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { launchApp, ROOT, shot, goHome, pageView, openSettings, SLOW } from './harness.mjs'
import { makePng } from './fixtures.mjs'
import { BOOKS } from './books.mjs'

const ok = (cond, label) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); if (!cond) process.exitCode = 1 }
const BASE = resolve(ROOT, '.tmp/live-enhance')
const SERIES = join(BASE, 'library', 'Enhance Test')
const USER_DATA = join(BASE, 'userdata')
const CACHE = join(USER_DATA, 'enhance-cache')
const MODELS = join(BASE, 'fake-models')
const NO_MODELS = join(BASE, 'no-models')
const FAIL = join(BASE, 'fail-now')
const LOG = join(BASE, 'runs.jsonl')
const FAKE = resolve(ROOT, 'tests/fixtures/fake-upscaler.mjs')
const DELAY_MS = 1200
const SOURCE = BOOKS

const cached = () => (existsSync(CACHE) ? readdirSync(CACHE).filter((name) => /^[a-f0-9]{40}\.jpg$/.test(name)) : [])
const runs = () => (existsSync(LOG) ? readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)) : [])
const settingsFile = () => JSON.parse(readFileSync(join(USER_DATA, 'settings.json'), 'utf8'))
const until = async (check, label, timeout = 30_000) => {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    if (await check()) return
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error(`timed out: ${label}`)
}
const snapshot = (dir) => {
  const out = []
  const walk = (d) => {
    for (const name of readdirSync(d).sort()) {
      const full = join(d, name)
      const stat = statSync(full)
      out.push(`${full.slice(dir.length)}|${stat.size}|${stat.mtimeMs}`)
      if (stat.isDirectory()) walk(full)
    }
  }
  walk(dir)
  return out.join('\n')
}

rmSync(BASE, { recursive: true, force: true })
for (const dir of [SERIES, USER_DATA, MODELS, NO_MODELS]) mkdirSync(dir, { recursive: true })
writeFileSync(join(MODELS, 'realesr-animevideov3-x2.param'), '')
writeFileSync(join(MODELS, 'realesr-animevideov3-x2.bin'), '')
// Small pages (300×430) are always shown larger than their own pixels, so they need enhancing.
for (const [chapter, color] of [['Chapter 1', [200, 60, 40]], ['Chapter 2', [30, 80, 200]]]) {
  mkdirSync(join(SERIES, chapter))
  for (let i = 1; i <= 10; i++) writeFileSync(join(SERIES, chapter, `${String(i).padStart(2, '0')}.png`), makePng(300, 430, color))
}
const pdfName = existsSync(SOURCE)
  ? readdirSync(SOURCE).filter((name) => /^ch\d+\.pdf$/.test(name)).map((name) => ({ name, size: statSync(join(SOURCE, name)).size })).sort((a, b) => a.size - b.size)[0]?.name
  : null
if (pdfName) copyFileSync(join(SOURCE, pdfName), join(SERIES, 'ch03.pdf'))
const libraryBefore = snapshot(SERIES)

const env = (extra = {}) => ({
  MANGA_SHELF_FAKE_UPSCALER: FAKE,
  MANGA_SHELF_FAKE_UPSCALER_MODELS: MODELS,
  MANGA_SHELF_FAKE_UPSCALER_FAIL: FAIL,
  MANGA_SHELF_FAKE_UPSCALER_LOG: LOG,
  MANGA_SHELF_FAKE_UPSCALER_DELAY_MS: String(DELAY_MS),
  ...extra
})

const visiblePages = async (page) => (await page.getAttribute('#spread', 'data-pages')).split(',').filter(Boolean).map(Number)
const enhancedPages = (page) => page.evaluate(() =>
  [...document.querySelectorAll('#spread .page-enhance[data-state="ready"]')]
    .filter((layer) => layer.querySelector('img.page-enhanced')?.naturalWidth > 0)
    .map((layer) => Number(layer.dataset.page)))
const allEnhanced = async (page) => {
  const visible = await visiblePages(page)
  const enhanced = await enhancedPages(page)
  return visible.length > 0 && visible.every((p) => enhanced.includes(p))
}
const rendered = (page) => page.waitForFunction(() => {
  const boxes = [...document.querySelectorAll('#spread .page-button:not(.end-card)')]
  return boxes.length > 0 && boxes.every((b) => b.querySelector('.page-host canvas'))
}, null, { timeout: 20000 })
const openChapter = async (page, key) => {
  await goHome(page)
  await page.waitForSelector('.series-card')
  await page.click('.series-card')
  await page.waitForSelector('.book')
  await page.click('.book:nth-child(1)')
  await page.waitForSelector(`[data-chapter="${key}"]`)
  await page.click(`[data-chapter="${key}"]`)
  await page.waitForSelector('#reader')
}

let { app, page } = await launchApp({ fresh: true, userData: USER_DATA, pick: SERIES, env: env() })
try {
  // Add the test series.
  await page.click('#add')
  await page.click('[data-testid=choose-folder]')
  await page.waitForSelector('[data-testid=scan-summary]')
  await page.fill('input[name=title]', 'Enhance Test')
  await page.uncheck('[data-testid=find-online]')
  await page.click('#add-dialog button[type=submit]')
  await page.waitForSelector('.card-meta')

  // 1) The volume page keeps chapter upscaling, but inside "More".
  await page.click('.series-card')
  await page.waitForSelector('.book')
  await page.click('.book:nth-child(1)')
  await page.waitForSelector('#detail-more')
  ok(!(await page.isVisible('[data-testid=upscale-volume]')), '"Upscale volume" is tucked into the More menu')
  await page.click('#detail-more')
  ok(await page.isVisible('[data-testid=upscale-volume]'), 'More opens and shows "Upscale whole volume"')
  await page.click('#detail-more')

  // 2) Reader: the toggle is ready (fake engine) and off by default.
  await page.click('[data-chapter="1"]')
  await page.waitForSelector('#reader')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await rendered(page)
  await page.waitForSelector('#enhance-toggle:not([disabled])', { timeout: 20_000 })
  ok(await page.getAttribute('#enhance-toggle', 'aria-pressed') === 'false', 'Enhance is off by default')
  ok(await page.locator('#enhance-status').count() === 0, 'no status chip while Enhance is off')
  ok(await page.locator('#upscale-chapter').count() === 1 && !(await page.isVisible('#upscale-chapter')), 'reader keeps "Upscale whole chapter" inside Page view')
  const keys = await page.evaluate(() => [...document.querySelectorAll('#reader-help kbd')].map((kbd) => kbd.textContent.trim()))
  ok(keys.includes('E'), 'the shortcut sheet lists E')

  // 3) E turns it on: the visible pages are enhanced and the next spread is prefetched.
  const firstVisible = await visiblePages(page)
  await page.keyboard.press('e')
  await page.waitForSelector('#enhance-toggle[aria-pressed="true"]')
  await until(() => settingsFile().enhanceWhileReading === true, 'setting saved')
  ok(true, 'the toggle is remembered in settings.json')
  await page.waitForSelector('#enhance-status', { timeout: 5000 })
  const chipEarly = await page.getAttribute('#enhance-status', 'data-state')
  ok(chipEarly === 'enhancing', `status chip says Enhancing… while the upscaler runs (${chipEarly})`)
  await until(() => allEnhanced(page), 'visible pages enhanced')
  ok(true, `enhanced image appears for the visible pages ${firstVisible.join(',')}`)
  ok(await page.getAttribute('#enhance-status', 'data-state') === 'enhanced', 'status chip says Enhanced')
  ok((await page.textContent('#enhance-status')).trim() === 'Upscaled', 'chip text is "Upscaled"')
  ok(await page.evaluate(() => [...document.querySelectorAll('#spread .page-button:not(.end-card)')].every((b) => b.querySelector('.page-host canvas'))),
    'the normal page canvas stays underneath the enhanced copy')
  await until(() => cached().length >= firstVisible.length + 2, 'look-ahead pages cached')
  ok(true, `look-ahead pages are prefetched (${cached().length} pages cached)`)
  const allRuns = runs().sort((a, b) => a.start - b.start)
  ok(allRuns.some((run) => run.folder && run.pages >= 2), `pages are batched into one tool run (${JSON.stringify(allRuns.map((r) => r.pages))})`)
  ok(allRuns.every((run, i) => i === 0 || run.start >= allRuns[i - 1].end), 'never more than one upscaler process at a time')
  const src = await page.getAttribute('#spread .page-enhance img', 'src')
  ok(/^manga:\/\/enhanced\/[a-f0-9]{40}\.jpg$/.test(src ?? ''), `served through manga://enhanced (${src})`)
  ok(await page.evaluate(async () => (await fetch('manga://enhanced/..%2F..%2Fsettings.json')).status) === 400, 'the enhanced host refuses path traversal')
  await shot(page, 'live-enhance-on')

  // 4) Turning the page uses the cached look-ahead: enhanced at once, through the flip, no empty frame.
  await page.evaluate(() => {
    const log = { emptyPage: 0, frames: 0 }
    window.__enhanceLog = log
    const tick = () => {
      log.frames++
      for (const host of document.querySelectorAll('#spread .page-button:not(.end-card) .page-host')) if (!host.querySelector('canvas')) log.emptyPage++
      if (!window.__enhanceStop) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  await page.keyboard.press('ArrowLeft')
  await page.waitForFunction((before) => document.querySelector('#spread')?.getAttribute('data-pages') !== before, firstVisible.join(','))
  const turnedAt = Date.now()
  await until(() => allEnhanced(page), 'turned spread enhanced', 5000)
  const turnMs = Date.now() - turnedAt
  ok(turnMs < DELAY_MS * SLOW, `the next spread shows enhanced pages from the cache (${turnMs} ms, a tool run takes > ${DELAY_MS} ms)`)
  await page.waitForFunction(() => !document.querySelector('.flip-leaf'), null, { timeout: 5000 })
  const turnLog = await page.evaluate(() => { window.__enhanceStop = true; return window.__enhanceLog })
  ok(turnLog.emptyPage === 0, `no empty page frame during the turn with Enhance on (${turnLog.frames} frames)`)

  // 5) Zoom and vertical mode keep working with Enhance on.
  await page.keyboard.press('+')
  await page.keyboard.press('+')
  await page.waitForTimeout(400)
  ok(await allEnhanced(page), 'zooming keeps the enhanced pages')
  await page.keyboard.press('0')
  await page.click('button:has-text("Vertical scroll")')
  await page.waitForSelector('.vpage')
  await until(() => page.evaluate(() => document.querySelectorAll('.vpage .page-enhance[data-state="ready"] img').length > 0), 'vertical pages enhanced', 30_000)
  ok(true, 'vertical mode shows enhanced pages')
  await page.click('button:has-text("Double page")')
  await rendered(page)

  // 6) Toggle off: normal pages only; the setting is cleared.
  await page.click('#enhance-toggle')
  await page.waitForSelector('#enhance-toggle[aria-pressed="false"]')
  await page.waitForTimeout(200)
  ok(await page.locator('#spread .page-enhance img').count() === 0, 'toggle off shows the normal pages')
  ok(await page.locator('#enhance-status').count() === 0, 'toggle off hides the chip')
  await until(() => settingsFile().enhanceWhileReading === undefined, 'setting cleared')
  ok(true, 'toggle off is remembered')

  // 7) On again; restart: the toggle is remembered and cached pages show without a new run.
  await page.keyboard.press('e')
  await until(() => settingsFile().enhanceWhileReading === true, 'setting saved again')
  await until(() => allEnhanced(page), 'enhanced again')
  await app.close()
  ;({ app, page } = await launchApp({ userData: USER_DATA, env: env() }))
  await page.waitForSelector('#resume', { timeout: 20_000 })
  await page.click('#resume')
  await page.waitForSelector('#enhance-toggle[aria-pressed="true"]', { timeout: 20_000 })
  ok(true, 'after a restart the reader opens with Enhance on')
  await rendered(page)
  const reopenedAt = Date.now()
  await until(() => allEnhanced(page), 'enhanced after restart', 10_000)
  const reopenMs = Date.now() - reopenedAt
  ok(reopenMs < DELAY_MS * SLOW, `cached pages are shown after a restart without a new tool run (${reopenMs} ms)`)

  // 8) PDF chapter: rendered by the window, enhanced only when shown larger than native.
  if (pdfName) {
    await openChapter(page, '3')
    await rendered(page)
    await page.waitForTimeout(800)
    const chip = await page.getAttribute('#enhance-status', 'data-state').catch(() => null)
    ok(chip === 'native' || chip === 'enhancing' || chip === 'enhanced', `PDF chapter chip: ${chip}`)
    await pageView(page, 'button:has-text("Original")')
    for (let i = 0; i < 8; i++) await page.keyboard.press('+')
    await until(() => page.evaluate(() => document.querySelectorAll('#spread .page-enhance[data-state="ready"] img').length > 0), 'PDF page enhanced', 60_000)
    ok(true, 'a zoomed-in PDF page is rendered by the window and enhanced')
    await page.keyboard.press('0')
    await pageView(page, 'button:has-text("Fit height")')
  } else {
    console.log('SKIP  PDF check (real manga folder not found)')
  }

  // 9) Clear the cache from Settings.
  await goHome(page)
  await page.waitForSelector('.series-card')
  await openSettings(page, 'reading')
  await page.waitForSelector('[data-testid=enhance-cache-size]')
  await until(async () => /pages?$/.test((await page.textContent('[data-testid=enhance-cache-size]')) ?? ''), 'cache size shown')
  const sizeText = await page.textContent('[data-testid=enhance-cache-size]')
  ok(/ of 1\.5 GB · \d+ pages?$/.test(sizeText), `Settings shows the cache size: "${sizeText}"`)
  await page.click('[data-testid=clear-enhance-cache]')
  await until(async () => (await page.textContent('[data-testid=enhance-cache-size]'))?.startsWith('Empty'), 'cache cleared')
  ok(cached().length === 0, 'Clear enhance cache removes the cached pages')
  ok(await page.isDisabled('[data-testid=clear-enhance-cache]'), 'the clear button is disabled when the cache is empty')
  await page.keyboard.press('Escape')

  // 9b) Many chapters in one sitting, then a chapter opened anew: its pages are still asked for.
  await openChapter(page, '1')
  await rendered(page)
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('End')
    for (let k = 0; k < 2; k++) { await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(500) }
    await page.keyboard.press('Home')
    await page.keyboard.press('ArrowRight')
    await page.waitForTimeout(500)
  }
  await goHome(page)
  await openSettings(page, 'reading')
  await page.waitForSelector('[data-testid=clear-enhance-cache]')
  if (!(await page.isDisabled('[data-testid=clear-enhance-cache]'))) {
    await page.click('[data-testid=clear-enhance-cache]')
    await until(async () => (await page.textContent('[data-testid=enhance-cache-size]'))?.startsWith('Empty'), 'cache cleared again')
  }
  await page.keyboard.press('Escape')
  await openChapter(page, '1')
  await rendered(page)
  await until(() => allEnhanced(page), 'pages enhanced after a long sitting', 15_000)
  ok(true, 'a chapter opened after a long sitting is enhanced')

  // 10) Engine failure: pages stay normal and readable, one small notice.
  writeFileSync(FAIL, '1')
  await openChapter(page, '2')
  await rendered(page)
  await until(async () => (await page.getAttribute('#enhance-status', 'data-state').catch(() => null)) === 'original', 'failure chip', 20_000)
  ok(true, 'a failed page falls back to the normal page ("Not upscaled")')
  ok(await page.locator('#spread .page-enhance img').count() === 0, 'no enhanced image after a failure')
  for (let i = 0; i < 2; i++) {
    await page.keyboard.press('ArrowLeft')
    await page.waitForTimeout(700)
  }
  await rendered(page)
  ok(!(await page.isVisible('[data-testid=reader-render-error]')), 'reading continues without an error banner')
  await page.waitForTimeout(DELAY_MS + 500)
  const notices = await page.locator('[data-testid=notice]', { hasText: 'Upscaling could not' }).count()
  ok(notices === 1, `exactly one small notice about the failure (${notices})`)
  rmSync(FAIL, { force: true })
  await app.close()

  // 11) No usable upscaler: the toggle is disabled with the friendly reason.
  ;({ app, page } = await launchApp({ userData: USER_DATA, env: env({ MANGA_SHELF_FAKE_UPSCALER_MODELS: NO_MODELS }) }))
  await page.waitForSelector('#resume', { timeout: 20_000 })
  await page.click('#resume')
  await page.waitForSelector('#enhance-toggle[disabled]', { timeout: 20_000 })
  await page.waitForFunction(() => /model files are missing/i.test(document.querySelector('#enhance-toggle')?.getAttribute('title') ?? ''), null, { timeout: 20_000 }).catch(() => {})
  const reason = await page.getAttribute('#enhance-toggle', 'title')
  ok(/model files are missing/i.test(reason ?? ''), `toggle disabled with the reason: "${reason}"`)
  ok(await page.locator('#enhance-status').count() === 0, 'no chip without an upscaler')
  await rendered(page)
  ok(await page.locator('#spread .page-enhance img').count() === 0, 'pages read normally without an upscaler')

  ok(libraryBefore === snapshot(SERIES), 'nothing inside the manga folder was written, renamed or moved')
} catch (error) {
  console.error(`FAIL  ${error instanceof Error ? error.message : error}`)
  await shot(page, 'live-enhance-failure').catch(() => {})
  process.exitCode = 1
} finally {
  await app.close().catch(() => {})
}
