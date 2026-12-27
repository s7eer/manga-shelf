// The walk that only looks, shared by the two look suites: 125 %, 150 % and the contrast theme in one, the light designs
// in the other. At every place words are not cut off, controls do not lie on each other, nothing lies outside the window,
// every word can be read at 4.5 : 1 or more, and in a contrast theme every control has an edge or a colour of its own.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { startFakeCalendar } from './fake-calendar.mjs'
import { makeZip } from './fixtures.mjs'
import { auditPage, BASE, clearMarks, DATA, focusStart, PICTURES, shot, startKeys, startSites, writeData } from './keyboard-walk.mjs'

const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
const LOOK = new Set(['text', 'overlap', 'outside', 'contrast', 'forced-edge'])

export async function runLook(variants) {
  const started = Date.now()
  const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
  const report = (label, lines) => {
    if (lines.length) {
      for (const one of lines.slice(0, 12)) console.log(`   ${one.kind}: ${one.detail}`)
      if (lines.length > 12) console.log(`   ... and ${lines.length - 12} more`)
    }
    ok(lines.length === 0, `${label}${lines.length ? ` (${lines.length})` : ''}`)
  }
  const press = async (page, key, ms = 30) => { await page.keyboard.press(key); if (ms) await page.waitForTimeout(ms) }
  async function tabTo(page, selector, max = 260) {
    for (let i = 0; i < max; i++) {
      if (await page.evaluate((sel) => !!document.activeElement?.matches?.(sel), selector)) return true
      await page.keyboard.press('Tab')
      await page.waitForTimeout(2)
    }
    throw new Error(`Tab never reached ${selector}`)
  }
  const enter = async (page, selector) => { await tabTo(page, selector); await press(page, 'Enter', 80) }
  const typeInto = async (page, selector, text) => { await tabTo(page, selector); await page.keyboard.type(text, { delay: 10 }); await page.waitForTimeout(60) }

  /** One place, looked at and kept as a picture. */
  async function look(page, place, variant, { forced = false } = {}) {
    await page.waitForTimeout(120)
    const found = await auditPage(page, { label: place, contrast: true, forced })
    const lines = found.problems.filter((one) => LOOK.has(one.kind))
    await shot(page, `${place}-${variant}`)
    report(`${place} at ${variant}`, lines)
  }

  async function home(page) {
    for (let i = 0; i < 6; i++) {
      if (await page.locator('#reader, #source-reader, #novel').count()) { await press(page, 'Escape', 220); continue }
      if (await page.locator('dialog[open]').count()) { await press(page, 'Escape', 150); continue }
      break
    }
    await focusStart(page)
    await tabTo(page, '#home')
    await press(page, 'Enter', 150)
    await page.waitForSelector('.lead', { timeout: 15000 })
    await page.waitForTimeout(250)
  }
  async function railTo(page, selector) {
    await focusStart(page)
    await tabTo(page, selector, 300)
    await press(page, 'Enter', 120)
  }

  rmSync(BASE, { recursive: true, force: true }); mkdirSync(DATA, { recursive: true })
  writeData(DATA)
  const libraryFile = join(DATA, 'library.json')
  const baseLibrary = readFileSync(libraryFile, 'utf8')
  const backupFile = join(BASE, 'drop', 'Roundtrip.mangashelf')
  mkdirSync(join(BASE, 'drop'), { recursive: true })
  writeFileSync(backupFile, makeZip([
    { name: 'backup.json', data: Buffer.from(JSON.stringify({ app: 'Manga Shelf', format: 1, version: '1.9.9', savedAt: Date.now() })) },
    { name: 'library.json', data: Buffer.from(JSON.stringify({ version: 1, series: [], progress: {}, read: {}, bookmarks: {}, readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 }, followed: [] })) }
  ]))
  const settingsOf = (design) => writeFileSync(join(DATA, 'settings.json'), JSON.stringify({ autoLookupOnline: false, autoUpdate: false, enhanceWhileReading: false, ...(design ? { look: { design } } : {}) }))

  const fake = await startFakeCalendar()
  const sites = await startSites({ calendarUrl: () => fake.url })
  for (const variant of variants) {
    settingsOf(variant.design)
    writeFileSync(libraryFile, baseLibrary)
    const env = variant.scale ? { MANGA_SHELF_FLAGS: `--proxy-server=127.0.0.1:9 --force-device-scale-factor=${variant.scale}` } : {}
    let app, page
    try {
      ;({ app, page } = await startKeys(sites, fake, { env, size: [1024, 640] }))
      const opts = { forced: !!variant.forced }
      await page.waitForSelector('.lead', { timeout: 20000 })
      await page.waitForTimeout(600)
      if (variant.forced) { await page.emulateMedia({ forcedColors: 'active' }); await page.waitForTimeout(250) }
      await look(page, 'home', variant.name, opts)

      /* ---------- A series out of files, its names book and the Find online dialog ---------- */
      await page.evaluate(() => window.mangaShelf.setWorkName('Copper Gate', 'Silver', 'فضي', 'ar'))
      await clearMarks(page); await focusStart(page)
      await enter(page, '[data-focus-key="series-gate"]')
      await page.waitForSelector('#shelf-title'); await page.waitForTimeout(500)
      await page.waitForSelector('[data-testid=names-book]', { timeout: 5000 }).catch(() => {})
      await look(page, 'series', variant.name, opts)
      if (await page.locator('[data-testid=names-book]').count()) {
        await page.locator('[data-testid=names-book]').scrollIntoViewIfNeeded(); await page.waitForTimeout(200)
        await look(page, 'names-book', variant.name, opts)
      }
      await focusStart(page)
      await enter(page, '#work-more')
      await page.waitForSelector('[data-testid=pop-menu]')
      for (let i = 0; i < 10 && !(await page.evaluate(() => document.activeElement?.dataset.testid === 'series-settings')); i++) await press(page, 'ArrowDown', 20)
      await press(page, 'Enter', 150)
      await page.waitForSelector('#settings-dialog[open]')
      await clearMarks(page); await enter(page, '[data-testid=find-online-series]')
      await page.waitForSelector('#online-dialog[open]', { timeout: 8000 }); await page.waitForTimeout(500)
      await look(page, 'find-online', variant.name, opts)
      await press(page, 'Escape', 150); await press(page, 'Escape', 150)

      /* ---------- Sites: the page, a search, the sheet, a site's list, a work, moving it, its reader ---------- */
      await railTo(page, '[data-testid=topbar-browse]')
      await page.waitForSelector('#sources-title')
      await page.waitForSelector('[data-testid=lean-work], .source-state', { timeout: 15000 }).catch(() => {})
      await page.waitForTimeout(500)
      await look(page, 'sites', variant.name, opts)
      await clearMarks(page); await focusStart(page)
      await typeInto(page, '#site-search', 'Silver'); await press(page, 'Enter', 250)
      await page.waitForSelector('[data-testid=found-best], [data-testid=found-nothing]', { timeout: 12000 }).catch(() => {})
      await page.waitForTimeout(400)
      await look(page, 'sites-search', variant.name, opts)
      await tabTo(page, '#site-search'); await page.keyboard.press('Control+a'); await page.keyboard.press('Delete'); await press(page, 'Enter', 250); await page.waitForTimeout(500)
      await clearMarks(page); await focusStart(page); await enter(page, '[data-testid=sites-plate]')
      await page.waitForSelector('[data-testid=site-sheet]'); await page.waitForTimeout(250)
      await look(page, 'sites-sheet', variant.name, opts)
      await clearMarks(page); await tabTo(page, '[data-testid=add-site]'); await press(page, 'Enter', 200)
      await page.waitForSelector('#add-site-dialog[open]'); await page.waitForTimeout(200)
      await look(page, 'add-site-dialog', variant.name, opts)
      await press(page, 'Escape', 150)
      await clearMarks(page); await enter(page, '[data-testid=sites-plate]'); await page.waitForSelector('[data-testid=site-sheet]')
      await clearMarks(page); await tabTo(page, '[data-testid=site-slice]'); await press(page, 'Enter', 150); await press(page, 'Escape', 150); await page.waitForTimeout(500)
      await look(page, 'sites-list', variant.name, opts)
      await clearMarks(page); await focusStart(page); await tabTo(page, '[data-testid=lean-work]'); await press(page, 'Enter', 200)
      await page.waitForSelector('#source-manga', { timeout: 15000 }); await page.waitForTimeout(800)
      await look(page, 'source-work', variant.name, opts)
      await clearMarks(page); await focusStart(page); await enter(page, '.source-follow'); await page.waitForTimeout(200)
      if (await page.locator('[data-testid=other-site]').count()) {
        await clearMarks(page); await focusStart(page); await tabTo(page, '[data-testid=other-site]'); await press(page, 'Enter', 250)
        await page.waitForSelector('#move-dialog[open]', { timeout: 8000 }); await page.waitForTimeout(350)
        await look(page, 'move-dialog', variant.name, opts)
        await press(page, 'Escape', 150)
      }
      await clearMarks(page); await focusStart(page); await tabTo(page, '.source-chapter-open'); await press(page, 'Enter', 250)
      await page.waitForSelector('#source-reader'); await page.waitForSelector('.source-reader-image', { timeout: 15000 }); await page.waitForTimeout(500)
      await look(page, 'source-reader', variant.name, opts)
      await clearMarks(page); await focusStart(page); await enter(page, '#reader-view'); await page.waitForSelector('#reader-tools:not([hidden])'); await page.waitForTimeout(200)
      await look(page, 'source-reader-tools', variant.name, opts)
      await press(page, 'Escape', 150)

      /* ---------- Calendar ---------- */
      await home(page)
      await railTo(page, '[data-testid=topbar-calendar]')
      await page.waitForSelector('#calendar-title'); await page.waitForTimeout(1000)
      if (await page.locator('[data-testid=look-now]').count()) {
        await clearMarks(page); await focusStart(page); await enter(page, '[data-testid=look-now]')
      }
      await page.waitForSelector('[data-testid=cal-day], .cal-card .work', { timeout: 15000 }).catch(() => {})
      await page.waitForTimeout(1500)
      await look(page, 'calendar', variant.name, opts)
      const card = await page.locator('.cal-card .work').count() ? '.cal-card .work' : '.own-tile'
      if (await page.locator(card).count()) {
        await clearMarks(page); await focusStart(page); await tabTo(page, card); await press(page, 'Enter', 200)
        await page.waitForSelector('#calendar-work[open]', { timeout: 6000 }); await page.waitForTimeout(200)
        await look(page, 'calendar-sheet', variant.name, opts)
        await press(page, 'Escape', 150)
      }

      /* ---------- Settings, every pane, and a design of one's own ---------- */
      await railTo(page, '[data-testid=topbar-settings]')
      await page.waitForSelector('#settings-title')
      for (const pane of ['translation', 'look', 'reading', 'library', 'upscaling', 'accounts', 'updates', 'about']) {
        await clearMarks(page); await focusStart(page); await enter(page, `[data-testid=settings-${pane}]`); await page.waitForTimeout(450)
        await look(page, `settings-${pane}`, variant.name, opts)
        if (pane === 'look') {
          await clearMarks(page); await focusStart(page); await enter(page, '[data-testid=make-mine]'); await page.waitForSelector('[data-testid=look-mine]'); await page.waitForTimeout(350)
          await look(page, 'look-own', variant.name, opts)
          await clearMarks(page); await focusStart(page); await enter(page, '[data-testid=own-delete]'); await page.waitForTimeout(250)
        }
      }

      /* ---------- The reader of files: its bars, chapter list, all pages, options, shortcuts ---------- */
      await home(page)
      await clearMarks(page); await focusStart(page); await enter(page, '[data-focus-key="book-road"]')
      await page.waitForSelector('#reader .page-button', { timeout: 15000 }); await page.waitForTimeout(400)
      await look(page, 'reader', variant.name, opts)
      await clearMarks(page); await focusStart(page); await press(page, 'c', 200); await page.waitForSelector('#reader-chapter-list'); await page.waitForTimeout(200)
      await look(page, 'reader-chapters', variant.name, opts); await press(page, 'Escape', 150)
      await clearMarks(page); await focusStart(page); await press(page, 'g', 250); await page.waitForSelector('#reader-all-pages'); await page.waitForTimeout(200)
      await look(page, 'reader-pages', variant.name, opts); await press(page, 'Escape', 150)
      await clearMarks(page); await focusStart(page); await enter(page, '#reader-view'); await page.waitForSelector('#reader-tools:not([hidden])'); await page.waitForTimeout(200)
      await look(page, 'reader-tools', variant.name, opts); await press(page, 'Escape', 150)
      await clearMarks(page); await focusStart(page); await enter(page, '#reader-help-button'); await page.waitForSelector('#reader-help[open]'); await page.waitForTimeout(200)
      await look(page, 'shortcuts', variant.name, opts); await press(page, 'Escape', 150)

      /* ---------- The novel: its page, the reader and its contents ---------- */
      await home(page)
      await clearMarks(page); await focusStart(page); await enter(page, '[data-focus-key="series-light"]')
      await page.waitForSelector('[data-testid=novel-work]'); await page.waitForTimeout(350)
      await look(page, 'novel-work', variant.name, opts)
      await clearMarks(page); await focusStart(page); await enter(page, '#read')
      await page.waitForSelector('#novel'); await page.waitForSelector('.novel-chunk [data-n]', { timeout: 15000 }); await page.waitForTimeout(500)
      await look(page, 'novel', variant.name, opts)
      await clearMarks(page); await focusStart(page); await enter(page, '#reader-chapters')
      await page.waitForSelector('#novel-contents-dialog[open]'); await page.waitForTimeout(200)
      await look(page, 'novel-contents', variant.name, opts); await press(page, 'Escape', 150)

      /* ---------- The dialogs: adding, a backup ---------- */
      await home(page)
      await clearMarks(page); await focusStart(page); await enter(page, '#add')
      await page.waitForSelector('#add-dialog[open]'); await page.waitForTimeout(200)
      await look(page, 'add-dialog', variant.name, opts)
      await press(page, 'Escape', 150)
      const cdp = await page.context().newCDPSession(page)
      for (const type of ['dragEnter', 'dragOver', 'drop']) { await cdp.send('Input.dispatchDragEvent', { type, x: 500, y: 400, data: { items: [], files: [backupFile], dragOperationsMask: 1 } }); await sleep(180) }
      await page.waitForSelector('#bring-back-dialog[open]', { timeout: 8000 })
      await page.waitForFunction(() => { const button = document.querySelector('#bring-back-dialog [data-testid=backup-bring]'); return !!button && !button.disabled }, null, { timeout: 20000 }).catch(() => {})
      await page.waitForTimeout(250)
      await look(page, 'backup-dialog', variant.name, opts)
      await press(page, 'Escape', 150)
    } catch (error) {
      console.log(`ERROR at ${variant.name}:`, error?.stack ?? error)
      console.log('   state:', await page?.evaluate(() => ({
        view: document.querySelector('#scene .view')?.id, lead: !!document.querySelector('.lead'),
        reader: !!document.querySelector('#reader'), buttons: document.querySelectorAll('#spread .page-button').length,
        error: document.querySelector('[data-testid=reader-error]')?.textContent ?? '', active: document.activeElement?.id || document.activeElement?.className || document.activeElement?.tagName,
        dialogs: [...document.querySelectorAll('dialog[open]')].map((one) => one.id)
      })).catch(() => null))
      process.exitCode = 1
    } finally {
      await app?.close().catch(() => {})
    }
  }
  await sites.close(); await fake.close()
  console.log(`pictures are in ${PICTURES} (${Math.round((Date.now() - started) / 1000)} s)`)
}
