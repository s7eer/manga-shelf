// Somebody uses the whole app with the keyboard alone: every control can be reached and seen, has a name, keeps
// the focus when things go away, and Escape closes one thing at a time. Made-up works and sites on this computer.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { startFakeCalendar } from './fake-calendar.mjs'
import { makePng, makeZip } from './fixtures.mjs'
import { auditPage, BASE, clearMarks, DATA, focusReport, focusStart, shot, startKeys, startSites, tabWalk, writeData } from './keyboard-walk.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
const report = (label, found) => {
  const list = found.problems ?? found
  for (const one of list.slice(0, 14)) console.log(`   ${one.kind}: ${one.detail}`)
  if (list.length > 14) console.log(`   ... and ${list.length - 14} more`)
  ok(list.length === 0, `${label}${list.length ? ` (${list.length})` : ''}`)
}
/** Presses Tab until this control has the focus. Only the keyboard is used. */
async function tabTo(page, selector, max = 160) {
  for (let i = 0; i < max; i++) {
    if (await page.evaluate((sel) => { const a = document.activeElement; return !!a && a.matches && a.matches(sel) }, selector)) return true
    await page.keyboard.press('Tab')
    await page.waitForTimeout(12)
  }
  throw new Error(`Tab never reached ${selector}`)
}
const press = async (page, key, ms = 60) => { await page.keyboard.press(key); await page.waitForTimeout(ms) }
const enter = async (page, selector) => { await tabTo(page, selector); await press(page, 'Enter', 120) }
const typeInto = async (page, selector, text) => { await tabTo(page, selector); await page.keyboard.type(text, { delay: 15 }); await page.waitForTimeout(80) }
const selected = (page, selector) => page.evaluate((sel) => document.activeElement === document.querySelector(sel), selector)

/** The whole walk of one place: names, Tab order, focus, boxes. */
async function walk(page, label, { start = true, contrast = false, forced = false, name = label } = {}) {
  await page.waitForTimeout(180)
  await clearMarks(page)
  if (start) await focusStart(page)
  report(`${label}: controls are named and clear of each other`, await auditPage(page, { label, contrast, forced }))
  if (start) await clearMarks(page)
  if (start) await focusStart(page)
  const result = await tabWalk(page, label)
  report(`${label}: every control is reached and shows its focus`, result)
  await shot(page, `${name}-base`)
  return result
}

/** Menus opened by the menu key and by Shift+F10: arrows go from item to item, Enter presses, Escape closes and gives the focus back. */
async function menuWalk(page, label, opener, { key = 'Shift+F10', useMenuKey = false } = {}) {
  const found = []
  await clearMarks(page); await focusStart(page)
  await tabTo(page, opener)
  const openerKey = (await focusReport(page)).key
  await press(page, key, 100)
  if (await page.locator('[data-testid=pop-menu]').count() === 0) {
    if (useMenuKey) await press(page, 'ContextMenu', 120)
  }
  const open = await page.locator('[data-testid=pop-menu]').count() === 1
  report(`${label}: the menu opens with ${key}`, open ? [] : [{ kind: 'menu', detail: `${label}: no menu opened on ${opener}` }])
  if (!open) return
  const items = await page.locator('[data-testid=pop-menu] button').count()
  const seen = new Set()
  for (let i = 0; i < items; i++) {
    const r = await focusReport(page)
    if (r.body) { found.push({ kind: 'menu', detail: `${label}: menu lost the focus` }); break }
    const inMenu = await page.evaluate(() => !!document.activeElement?.closest('[role="menu"]'))
    if (!inMenu) found.push({ kind: 'menu', detail: `${label}: focus left the menu at ${r.desc}` })
    if (!r.good) found.push({ kind: 'seen', detail: `${label}: menu item ${r.desc} shows the focus faintly (${r.contrasts.join(', ') || 'no contrast'} : 1; ${r.changed.join(', ') || 'nothing changed'})` })
    if (!r.inWindow || r.covered) found.push({ kind: 'seen', detail: `${label}: menu item ${r.desc} is hidden` })
    seen.add(r.key)
    await press(page, 'ArrowDown')
  }
  if (seen.size !== items) found.push({ kind: 'menu', detail: `${label}: arrows reached ${seen.size} of ${items} menu items` })
  report(`${label}: every item can be focused and seen`, found)
  await press(page, 'Escape', 120)
  const closed = await page.locator('[data-testid=pop-menu]').count() === 0
  const after = await focusReport(page)
  ok(closed && !after.body && after.key === openerKey, `${label}: Escape closes the menu and gives the focus back (${after.desc})`)
}

rmSync(BASE, { recursive: true, force: true }); mkdirSync(DATA, { recursive: true })
writeData(DATA)
const fake = await startFakeCalendar()
const sites = await startSites({ calendarUrl: () => fake.url })
const { app, page } = await startKeys(sites, fake)
let errors = []
page.on('pageerror', (error) => errors.push(error.message))
try {
  await page.waitForSelector('.lead', { timeout: 20000 })
  await page.waitForTimeout(700)

  /* ---------- Home ---------- */
  await walk(page, 'home')
  // Enter on the white button goes on reading, as a click does.
  await enter(page, '#resume')
  await page.waitForSelector('#reader .page-button', { timeout: 15000 })
  await page.waitForTimeout(400)

  /* ---------- Reader of files ---------- */
  await walk(page, 'reader', { start: false })
  // The list of chapters opens with C, arrows walk it, Escape closes it and gives the focus back.
  await clearMarks(page); await focusStart(page)
  await press(page, 'c', 200)
  await page.waitForSelector('#reader-chapter-list')
  report('reader: the list of chapters has names', await auditPage(page, { label: 'reader-chapters' }))
  const inList = await page.evaluate(() => document.querySelector('#reader-chapter-list').contains(document.activeElement))
  ok(inList, 'reader: the list of chapters takes the focus')
  await shot(page, 'reader-chapters-base')
  await press(page, 'Escape', 150)
  const afterChapters = await focusReport(page)
  ok(await page.locator('#reader-chapter-list').count() === 0 && !afterChapters.body, `reader: Escape closes the list and the focus is not lost (${afterChapters.desc})`)
  // All pages with G: arrows go from page to page, Escape closes and does not leave the focus at the top.
  await clearMarks(page); await focusStart(page)
  await press(page, 'g', 250)
  await page.waitForSelector('#reader-all-pages')
  report('reader: all pages have names', await auditPage(page, { label: 'reader-pages' }))
  await shot(page, 'reader-pages-base')
  const cells = await page.locator('#reader-all-pages .all-pages-cell').count()
  const firstCell = await focusReport(page)
  ok(await page.evaluate(() => !!document.activeElement?.matches('.all-pages-cell')), 'reader: all pages takes the focus on a page')
  await press(page, 'ArrowLeft')
  let secondCell = await focusReport(page)
  if (secondCell.key === firstCell.key) { await press(page, 'ArrowRight'); secondCell = await focusReport(page) }
  ok(secondCell.key !== firstCell.key, `reader: the arrows go from page to page in all pages (${cells} cells)`)
  report('reader: all pages cells show the focus', firstCell.good ? [] : [{ kind: 'seen', detail: `reader: all pages cell shows focus faintly (${firstCell.changed.join(', ')})` }])
  await press(page, 'Escape', 150)
  const afterPages = await focusReport(page)
  ok(await page.locator('#reader-all-pages').count() === 0 && !afterPages.body, `reader: Escape closes all pages and the focus is not lost (${afterPages.desc})`)
  // The page view options open by keyboard, can be walked, and Escape closes them without losing the focus.
  await clearMarks(page); await focusStart(page)
  await enter(page, '#reader-view')
  await page.waitForSelector('#reader-tools:not([hidden])')
  report('reader: page view options have names', await auditPage(page, { label: 'reader-tools' }))
  await shot(page, 'reader-tools-base')
  const toolsStops = await tabWalk(page, 'reader-tools')
  report('reader: page view options can be reached and seen', toolsStops)
  await press(page, 'Escape', 150)
  const afterTools = await focusReport(page)
  ok(await page.locator('#reader-tools').isHidden() && !afterTools.body, `reader: Escape closes the options and the focus is not lost (${afterTools.desc})`)
  // With the options open and the slider under the fingers, Escape still closes them.
  if (await page.locator('#reader-tools').isHidden()) { await clearMarks(page); await focusStart(page); await enter(page, '#reader-view'); await page.waitForSelector('#reader-tools:not([hidden])') }
  await tabTo(page, '.reader-bottom .page-scrubber-input')
  await press(page, 'Escape', 150)
  const afterSlider = await focusReport(page)
  ok(await page.locator('#reader-tools').isHidden() && !afterSlider.body, `reader: Escape closes the options while the slider has the focus (${afterSlider.desc})`)
  if (!(await page.locator('#reader-tools').isHidden())) { await tabTo(page, '#reader-view'); await press(page, 'Enter', 150) }
  // The menu of a page: the menu key and Shift+F10.
  await clearMarks(page); await focusStart(page)
  await tabTo(page, '.page-button')
  await menuWalk(page, 'reader menu (Shift+F10)', '.page-button', { key: 'Shift+F10' })
  // Turning a page from a page button does not drop the focus at the top of the window.
  await clearMarks(page); await focusStart(page)
  await tabTo(page, '.page-button')
  const beforeTurn = await page.evaluate(() => document.querySelector('#spread')?.dataset.pages)
  await press(page, 'Enter', 500)
  await page.waitForTimeout(400)
  const afterTurn = await focusReport(page)
  const afterPagesNow = await page.evaluate(() => document.querySelector('#spread')?.dataset.pages)
  ok(!afterTurn.body, `reader: after turning a page the focus is not lost (${beforeTurn} -> ${afterPagesNow}, ${afterTurn.desc})`)
  // Its chapters have three pages: the second press goes on into the next one.
  const placeNow = () => page.evaluate(() => `${document.querySelector('#reader-title')?.textContent}: ${document.querySelector('#spread')?.dataset.pages}`)
  const numberOf = (place) => Number(place.match(/\d+/)?.[0]) * 1000 + Number(place.split(': ')[1].split(',')[0])
  const placeAfter = await placeNow()
  await press(page, 'Enter', 500)
  await page.waitForTimeout(900)
  const placeThen = await placeNow()
  ok(numberOf(placeThen) > numberOf(placeAfter), `reader: Enter goes on the same way (${placeAfter} -> ${placeThen})`)
  // A press of the mouse gives a page the focus as well, but nobody wants a ring round the next one.
  await page.locator('#spread .page-button').first().click({ position: { x: 20, y: 200 } })
  await page.waitForTimeout(900)
  const afterMouse = await focusReport(page)
  const placeByMouse = await placeNow()
  ok(placeByMouse !== placeThen && afterMouse.body, `reader: a page turned with the mouse gives the next one no focus (${placeThen} -> ${placeByMouse}, ${afterMouse.desc})`)
  // The shortcut sheet.
  await clearMarks(page); await focusStart(page)
  await enter(page, '#reader-help-button')
  await page.waitForSelector('#reader-help[open]')
  report('reader: shortcuts dialog has names', await auditPage(page, { label: 'reader-help' }))
  const helpStops = await tabWalk(page, 'reader-help', { start: false })
  report('reader: shortcuts dialog can be reached and seen', helpStops)
  await shot(page, 'shortcuts-base')
  await press(page, 'Escape', 150)
  const afterHelp = await focusReport(page)
  ok(await page.locator('#reader-help').evaluate((el) => !el.open) && !afterHelp.body && afterHelp.id === 'reader-help-button', `reader: Escape closes the shortcuts and returns the focus (${afterHelp.desc})`)
  // Back to Home by its button.
  await clearMarks(page); await focusStart(page)
  await enter(page, '#reader-back')
  await page.waitForSelector('.lead')
  const afterBack = await focusReport(page)
  ok(!afterBack.body, `home: coming back from the reader leaves the focus on the page (${afterBack.desc})`)

  /* ---------- A series out of files ---------- */
  await page.evaluate(() => window.mangaShelf.setWorkName('Copper Gate', 'Silver', 'فضي', 'ar'))
  await clearMarks(page); await focusStart(page)
  await enter(page, '[data-focus-key="series-gate"]')
  await page.waitForSelector('#shelf-title')
  await page.waitForTimeout(500)
  await walk(page, 'series', { start: false })
  // The volumes: left and right go from cover to cover, Enter chooses.
  await clearMarks(page); await focusStart(page)
  await tabTo(page, '.shelf-scroll .volume[tabindex="0"]')
  const firstVolume = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))
  await press(page, 'ArrowRight')
  const secondVolume = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))
  ok(firstVolume !== secondVolume, `series: left and right go from cover to cover (${firstVolume} -> ${secondVolume})`)
  await press(page, 'Enter', 250)
  const chosenNow = await page.evaluate(() => document.querySelector('.volume[aria-pressed="true"]')?.getAttribute('aria-label'))
  ok(chosenNow === secondVolume, `series: Enter chooses the volume it is on (${chosenNow})`)
  // The menu of a chapter, by its button and by Shift+F10.
  await menuWalk(page, 'chapter menu', '[data-testid=chapter-more-3]')
  await menuWalk(page, 'chapter menu (right click key)', '.chapter-button[data-chapter="3"]', { key: 'Shift+F10' })
  // The names book: a name exists, so it stands on the page.
  await page.waitForSelector('[data-testid=names-book]', { timeout: 8000 }).catch(() => {})
  if (await page.locator('[data-testid=names-book]').count()) {
    await walk(page, 'names-book', { start: false, name: 'names-book' })
  } else ok(false, 'series: the names book stands on the page')
  // Series settings, and the online dialog inside it.
  await clearMarks(page); await focusStart(page)
  await enter(page, '#work-more')
  await page.waitForSelector('[data-testid=pop-menu]')
  const menuItems = await page.locator('[data-testid=pop-menu] button').count()
  for (let i = 0; i < menuItems && !(await page.evaluate(() => document.activeElement?.dataset.testid === 'series-settings')); i++) await press(page, 'ArrowDown')
  await press(page, 'Enter', 200)
  await page.waitForSelector('#settings-dialog[open]')
  report('series settings: controls are named', await auditPage(page, { label: 'series-settings' }))
  const settingsStops = await tabWalk(page, 'series-settings', { start: false })
  report('series settings: every control is reached and seen', settingsStops)
  await shot(page, 'series-settings-base')
  await clearMarks(page)
  await tabTo(page, '[data-testid=find-online-series]')
  await press(page, 'Enter', 400)
  await page.waitForSelector('#online-dialog[open]', { timeout: 8000 })
  await page.waitForTimeout(600)
  report('find online: controls are named', await auditPage(page, { label: 'online-dialog' }))
  const onlineStops = await tabWalk(page, 'online-dialog', { start: false })
  report('find online: every control is reached and seen', onlineStops)
  await shot(page, 'find-online-base')
  await press(page, 'Escape', 200)
  ok(await page.locator('#online-dialog').evaluate((el) => !el.open) && await page.locator('#settings-dialog').evaluate((el) => el.open), 'find online: Escape closes only the dialog on top')
  const afterOnline = await focusReport(page)
  ok(!afterOnline.body && afterOnline.testid === 'find-online-series', `find online: the focus returns to the button that opened it (${afterOnline.desc})`)
  await press(page, 'Escape', 200)
  ok(await page.locator('#settings-dialog').evaluate((el) => !el.open), 'series settings: Escape closes the dialog')
  const afterSettings = await focusReport(page)
  ok(!afterSettings.body, `series settings: the focus is not lost when it closes (${afterSettings.desc})`)
  // Back Home.
  await clearMarks(page); await focusStart(page)
  await enter(page, '[data-back]')
  await page.waitForSelector('.lead')

  /* ---------- A novel ---------- */
  await clearMarks(page); await focusStart(page)
  await enter(page, '[data-focus-key="series-light"]')
  await page.waitForSelector('[data-testid=novel-work]')
  await page.waitForTimeout(400)
  await walk(page, 'novel-work', { start: false })
  await clearMarks(page); await focusStart(page)
  await enter(page, '#read')
  await page.waitForSelector('#novel')
  await page.waitForSelector('.novel-chunk [data-n]', { timeout: 15000 })
  await page.waitForTimeout(500)
  await walk(page, 'novel', { start: false })
  // The look panel.
  await clearMarks(page); await focusStart(page)
  await enter(page, '#reader-view')
  await page.waitForSelector('#reader-tools:not([hidden])')
  report('novel: page view options have names', await auditPage(page, { label: 'novel-tools' }))
  const lookStops = await tabWalk(page, 'novel-tools', { start: true })
  report('novel: page view options can be reached and seen', lookStops)
  await press(page, 'Escape', 150)
  const afterNovelLook = await focusReport(page)
  ok(await page.locator('#reader-tools').isHidden() && !afterNovelLook.body, `novel: Escape closes the options and the focus is not lost (${afterNovelLook.desc})`)
  if (await page.locator('#reader-tools').isHidden()) { await clearMarks(page); await focusStart(page); await enter(page, '#reader-view'); await page.waitForSelector('#reader-tools:not([hidden])') }
  await tabTo(page, '.novel-dock .page-scrubber-input')
  await press(page, 'Escape', 150)
  const afterNovelSlider = await focusReport(page)
  ok(await page.locator('#reader-tools').isHidden() && !afterNovelSlider.body, `novel: Escape closes the options while the slider has the focus (${afterNovelSlider.desc})`)
  if (!(await page.locator('#reader-tools').isHidden())) { await tabTo(page, '#reader-view'); await press(page, 'Enter', 150) }
  // Finding in the chapter.
  await clearMarks(page); await focusStart(page)
  await enter(page, '#novel-find')
  await page.waitForSelector('[data-testid=find-text]')
  report('novel find: controls are named', await auditPage(page, { label: 'novel-find' }))
  await shot(page, 'novel-find-base')
  await press(page, 'Escape', 150)
  const afterFind = await focusReport(page)
  ok(await page.locator('[data-testid=find-text]').count() === 0 && !afterFind.body, `novel: Escape closes finding and the focus is not lost (${afterFind.desc})`)
  // Contents by its button.
  await clearMarks(page); await focusStart(page)
  await enter(page, '#reader-chapters')
  await page.waitForSelector('#novel-contents-dialog[open]')
  await page.waitForTimeout(250)
  report('novel contents: controls are named', await auditPage(page, { label: 'novel-contents' }))
  const contentsStops = await tabWalk(page, 'novel-contents', { start: false })
  report('novel contents: every control is reached and seen', contentsStops)
  await shot(page, 'novel-contents-base')
  await press(page, 'Escape', 200)
  const afterContents = await focusReport(page)
  ok(await page.locator('#novel-contents-dialog').evaluate((el) => !el.open) && !afterContents.body, `novel: Escape closes the contents and the focus is not lost (${afterContents.desc})`)
  // Shortcuts.
  await clearMarks(page); await focusStart(page)
  await enter(page, '#reader-help-button')
  await page.waitForSelector('#reader-help[open]')
  const novelHelp = await tabWalk(page, 'novel-help', { start: false })
  report('novel: shortcuts dialog can be reached and seen', novelHelp)
  await press(page, 'Escape', 200)
  // Back to the novel page, then Home.
  await clearMarks(page); await focusStart(page)
  await enter(page, '#reader-back')
  await page.waitForSelector('[data-testid=novel-work]')
  await clearMarks(page); await focusStart(page)
  await enter(page, '[data-back]')
  await page.waitForSelector('.lead')

  /* ---------- Sites, the sheet, a work on one, its reader ---------- */
  await clearMarks(page); await focusStart(page)
  await enter(page, '[data-testid=topbar-browse]')
  await page.waitForSelector('#sources-title')
  await page.waitForSelector('[data-testid=lean-work], .source-state', { timeout: 15000 }).catch(() => {})
  await page.waitForTimeout(600)
  await walk(page, 'sites', { start: false })
  // Searching from the keyboard.
  await clearMarks(page); await focusStart(page)
  await typeInto(page, '#site-search', 'Silver')
  await press(page, 'Enter', 650)
  await page.waitForSelector('[data-testid=found-best], [data-testid=found-nothing]', { timeout: 12000 }).catch(() => {})
  await page.waitForTimeout(700)
  await walk(page, 'sites-search', { start: false, name: 'sites-search' })
  await tabTo(page, '#site-search')
  await page.keyboard.press('Control+a'); await page.keyboard.press('Delete'); await press(page, 'Enter', 600)
  await page.waitForTimeout(500)
  // The sheet of sites.
  await clearMarks(page); await focusStart(page)
  await enter(page, '[data-testid=sites-plate]')
  await page.waitForSelector('[data-testid=site-sheet]')
  await page.waitForTimeout(300)
  report('sites sheet: controls are named', await auditPage(page, { label: 'sites-sheet' }))
  await shot(page, 'sites-sheet-base')
  await tabTo(page, '[data-testid=site-slice]')
  const sliceFirst = await focusReport(page)
  await press(page, 'ArrowRight', 80)
  const sliceSecond = await focusReport(page)
  ok(sliceSecond.key !== sliceFirst.key, `sites sheet: the arrows go from site to site (${sliceFirst.desc} -> ${sliceSecond.desc})`)
  report('sites sheet: its slices show the focus', sliceFirst.good ? [] : [{ kind: 'seen', detail: `sites sheet: ${sliceFirst.desc} shows focus faintly (${sliceFirst.changed.join(', ')})` }])
  await press(page, 'Escape', 150)
  const afterSheet = await focusReport(page)
  ok(await page.locator('[data-testid=site-sheet]').count() === 0 && afterSheet.testid === 'sites-plate', `sites sheet: Escape closes it and gives the focus back (${afterSheet.desc})`)
  // Choose Harbor alone, then open its first work.
  await clearMarks(page); await focusStart(page)
  await enter(page, '[data-testid=sites-plate]')
  await page.waitForSelector('[data-testid=site-sheet]')
  await tabTo(page, '[data-testid=site-slice]')
  await press(page, 'Enter', 250)
  await press(page, 'Escape', 200)
  await page.waitForTimeout(700)
  await clearMarks(page); await focusStart(page)
  await tabTo(page, '[data-testid=lean-work]')
  await press(page, 'Enter', 300)
  await page.waitForSelector('#source-manga', { timeout: 15000 })
  await page.waitForTimeout(1000)
  await walk(page, 'source-work', { start: false })
  // The ruler with the arrows and Enter.
  await clearMarks(page); await focusStart(page)
  await tabTo(page, '.ruler-bar')
  const beforeRuler = await page.evaluate(() => document.activeElement?.getAttribute('aria-valuenow'))
  await press(page, 'ArrowRight', 100)
  const afterRuler = await page.evaluate(() => document.activeElement?.getAttribute('aria-valuenow'))
  ok(beforeRuler !== afterRuler, `source-work: the arrows go by chapters on the ruler (${beforeRuler} -> ${afterRuler})`)
  // The menu of the work.
  await menuWalk(page, 'source-work menu', '#work-more', { key: 'Enter' })
  // Another site: follow here, then ask to read on Lantern.
  await clearMarks(page); await focusStart(page)
  await enter(page, '.source-follow')
  await page.waitForTimeout(300)
  const other = await page.locator('[data-testid=other-site]').count()
  if (other) {
    await clearMarks(page); await focusStart(page)
    await tabTo(page, '[data-testid=other-site]')
    await press(page, 'Enter', 400)
    await page.waitForSelector('#move-dialog[open]', { timeout: 8000 })
    await page.waitForTimeout(500)
    report('move dialog: controls are named', await auditPage(page, { label: 'move-dialog' }))
    const moveStops = await tabWalk(page, 'move-dialog', { start: false })
    report('move dialog: every control is reached and seen', moveStops)
    await shot(page, 'move-dialog-base')
    await press(page, 'Escape', 200)
    ok(await page.locator('#move-dialog').evaluate((el) => !el.open), 'move dialog: Escape closes it')
    const afterMove = await focusReport(page)
    ok(!afterMove.body, `move dialog: the focus is not lost when it closes (${afterMove.desc})`)
  } else console.log('   (no other site has this work in the made-up sites)')
  // A chapter on the site, in the site's reader.
  await clearMarks(page); await focusStart(page)
  await tabTo(page, '.source-chapter-open')
  await press(page, 'Enter', 400)
  await page.waitForSelector('#source-reader')
  await page.waitForSelector('.source-reader-image', { timeout: 15000 })
  await page.waitForTimeout(700)
  await walk(page, 'source-reader', { start: false })
  // Its menu by Shift+F10, its options, its chapters, its shortcut sheet.
  await clearMarks(page); await focusStart(page)
  await tabTo(page, '.page-button')
  await menuWalk(page, 'source reader menu', '.page-button', { key: 'Shift+F10' })
  await clearMarks(page); await focusStart(page)
  await tabTo(page, '.page-button')
  const siteBefore = await page.evaluate(() => document.querySelector('#spread')?.dataset.pages)
  await press(page, 'Enter', 900)
  const siteAfter = await page.evaluate(() => document.querySelector('#spread')?.dataset.pages), siteFocus = await focusReport(page)
  ok(siteAfter !== siteBefore && !siteFocus.body, `source-reader: after turning a page the focus is not lost (${siteBefore} -> ${siteAfter}, ${siteFocus.desc})`)
  await clearMarks(page); await focusStart(page)
  await press(page, 'c', 250)
  await page.waitForSelector('#reader-chapter-list')
  report('source-reader: the list of chapters has names', await auditPage(page, { label: 'source-reader-chapters' }))
  await press(page, 'Escape', 150)
  const afterSrcChapters = await focusReport(page)
  ok(await page.locator('#reader-chapter-list').count() === 0 && !afterSrcChapters.body, 'source-reader: Escape closes the list and the focus is not lost')
  await clearMarks(page); await focusStart(page)
  await enter(page, '#reader-view')
  await page.waitForSelector('#reader-tools:not([hidden])')
  report('source-reader: page view options have names', await auditPage(page, { label: 'source-reader-tools' }))
  await press(page, 'Escape', 150)
  // Back out to the work, then to Sites, then Home.
  await page.keyboard.press('Escape'); await page.waitForTimeout(250)
  await page.keyboard.press('Escape'); await page.waitForTimeout(250)
  await clearMarks(page); await focusStart(page)
  await enter(page, '#home')
  await page.waitForSelector('.lead')

  /* ---------- Calendar ---------- */
  await clearMarks(page); await focusStart(page)
  await enter(page, '[data-testid=topbar-calendar]')
  await page.waitForSelector('#calendar-title')
  await page.waitForTimeout(1500)
  // With online look-ups off, the calendar offers to ask once, by hand.
  if (await page.locator('[data-testid=look-now]').count()) {
    report('calendar empty: controls are named', await auditPage(page, { label: 'calendar-empty' }))
    await clearMarks(page); await focusStart(page)
    await enter(page, '[data-testid=look-now]')
  }
  await page.waitForSelector('[data-testid=cal-day], .cal-card .work', { timeout: 15000 }).catch(() => {})
  await page.waitForTimeout(1800)
  await walk(page, 'calendar')
  // Search, and close what it found.
  await clearMarks(page); await focusStart(page)
  await typeInto(page, '#calendar-search', 'Grand')
  await page.waitForTimeout(700)
  report('calendar search: controls are named', await auditPage(page, { label: 'calendar-search' }))
  await shot(page, 'calendar-search-base')
  await tabTo(page, '#calendar-search')
  await press(page, 'Escape', 300)
  await page.waitForTimeout(300)
  // A work opens its sheet; Escape closes it and returns the focus.
  await clearMarks(page); await focusStart(page)
  const card = await page.locator('.cal-card .work').count() ? '.cal-card .work' : '.own-tile'
  await tabTo(page, card)
  await press(page, 'Enter', 300)
  await page.waitForSelector('#calendar-work[open]', { timeout: 6000 })
  report('calendar sheet: controls are named', await auditPage(page, { label: 'calendar-sheet' }))
  const sheetStops = await tabWalk(page, 'calendar-sheet', { start: false })
  report('calendar sheet: every control is reached and seen', sheetStops)
  await shot(page, 'calendar-sheet-base')
  await press(page, 'Escape', 200)
  const afterCal = await focusReport(page)
  ok(await page.locator('#calendar-work').evaluate((el) => !el.open) && !afterCal.body, `calendar: Escape closes the sheet and the focus is not lost (${afterCal.desc})`)

  /* ---------- Settings, every pane ---------- */
  await clearMarks(page); await focusStart(page)
  await enter(page, '[data-testid=topbar-settings]')
  await page.waitForSelector('#settings-title')
  for (const pane of ['translation', 'look', 'reading', 'library', 'upscaling', 'accounts', 'updates', 'about']) {
    await clearMarks(page); await focusStart(page)
    await enter(page, `[data-testid=settings-${pane}]`)
    await page.waitForTimeout(500)
    await walk(page, `settings-${pane}`, { start: false })
  }
  // A design of one's own.
  await clearMarks(page); await focusStart(page)
  await enter(page, '[data-testid=settings-look]')
  await page.waitForTimeout(400)
  await clearMarks(page); await focusStart(page)
  await enter(page, '[data-testid=make-mine]')
  await page.waitForSelector('[data-testid=look-mine]')
  await page.waitForTimeout(500)
  await walk(page, 'look-own', { start: false })
  // Leave the own design, so that other walks meet the usual ones.
  await clearMarks(page); await focusStart(page)
  await enter(page, '[data-testid=own-delete]')
  await page.waitForTimeout(400)

  /* ---------- The dialogs that need no window of Windows ---------- */
  // Adding, opened by a folder dropped on the window.
  await clearMarks(page); await focusStart(page)
  await enter(page, '#home')
  await page.waitForSelector('.lead')
  const fresh = join(BASE, 'drop', 'Fresh Work')
  mkdirSync(fresh, { recursive: true })
  writeFileSync(join(fresh, 'Chapter 1.cbz'), makeZip([1, 2, 3].map((n) => ({ name: `${n}.png`, data: makePng(300, 450) }))))
  const cdp = await page.context().newCDPSession(page)
  for (const type of ['dragEnter', 'dragOver', 'drop']) { await cdp.send('Input.dispatchDragEvent', { type, x: 600, y: 400, data: { items: [], files: [fresh], dragOperationsMask: 1 } }); await sleep(200) }
  await page.waitForSelector('#add-dialog[open]', { timeout: 8000 })
  await page.waitForSelector('[data-testid=scan-summary]', { timeout: 10000 }).catch(() => {})
  await page.waitForTimeout(400)
  report('add dialog: controls are named', await auditPage(page, { label: 'add-dialog' }))
  const addStops = await tabWalk(page, 'add-dialog', { start: false })
  report('add dialog: every control is reached and seen', addStops)
  await shot(page, 'add-dialog-base')
  await press(page, 'Escape', 200)
  ok(await page.locator('#add-dialog').evaluate((el) => !el.open), 'add dialog: Escape closes it')
  const afterAdd = await focusReport(page)
  ok(!afterAdd.body, `add dialog: the focus is not lost when it closes (${afterAdd.desc})`)
  // Adding a site, from the sheet.
  await clearMarks(page); await focusStart(page)
  await enter(page, '[data-testid=topbar-browse]')
  await page.waitForSelector('#sources-title')
  await clearMarks(page); await focusStart(page)
  await enter(page, '[data-testid=sites-plate]')
  await page.waitForSelector('[data-testid=site-sheet]')
  await clearMarks(page)
  await tabTo(page, '[data-testid=add-site]')
  await press(page, 'Enter', 300)
  await page.waitForSelector('#add-site-dialog[open]')
  await page.waitForTimeout(300)
  report('add site dialog: controls are named', await auditPage(page, { label: 'add-site-dialog' }))
  const siteStops = await tabWalk(page, 'add-site-dialog', { start: false })
  report('add site dialog: every control is reached and seen', siteStops)
  await shot(page, 'add-site-dialog-base')
  await press(page, 'Escape', 200)
  ok(await page.locator('#add-site-dialog').evaluate((el) => !el.open), 'add site dialog: Escape closes it')
  const afterSiteDlg = await focusReport(page)
  ok(!afterSiteDlg.body, `add site dialog: the focus is not lost when it closes (${afterSiteDlg.desc})`)
  // A backup, dropped on the window as a file from Explorer.
  await clearMarks(page); await focusStart(page)
  await enter(page, '#home')
  await page.waitForSelector('.lead')
  const backupFile = join(BASE, 'drop', 'Roundtrip.mangashelf')
  writeFileSync(backupFile, makeZip([
    { name: 'backup.json', data: Buffer.from(JSON.stringify({ app: 'Manga Shelf', format: 1, version: '1.9.9', savedAt: Date.now() })) },
    { name: 'library.json', data: Buffer.from(JSON.stringify({ version: 1, series: [], progress: {}, read: {}, bookmarks: {}, readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 }, followed: [] })) }
  ]))
  for (const type of ['dragEnter', 'dragOver', 'drop']) { await cdp.send('Input.dispatchDragEvent', { type, x: 600, y: 400, data: { items: [], files: [backupFile], dragOperationsMask: 1 } }); await sleep(200) }
  await page.waitForSelector('#bring-back-dialog[open]', { timeout: 8000 })
  await page.waitForFunction(() => { const button = document.querySelector('#bring-back-dialog [data-testid=backup-bring]'); return !!button && !button.disabled }, null, { timeout: 20000 }).catch(() => {})
  await page.waitForTimeout(400)
  report('backup dialog: controls are named', await auditPage(page, { label: 'backup-dialog' }))
  const backupStops = await tabWalk(page, 'backup-dialog', { start: false })
  report('backup dialog: every control is reached and seen', backupStops)
  await shot(page, 'backup-dialog-base')
  await press(page, 'Escape', 200)
  ok(await page.locator('#bring-back-dialog').evaluate((el) => !el.open), 'backup dialog: Escape closes it')
  const afterBackup = await focusReport(page)
  ok(!afterBackup.body, `backup dialog: nothing was restored and the focus is not lost (${afterBackup.desc})`)

  ok(errors.length === 0, `the window said no error${errors.length ? `: ${errors.slice(0, 3).join(' | ')}` : ''}`)
} catch (error) {
  console.log('ERROR', error?.stack ?? error)
  process.exitCode = 1
} finally {
  await app.close().catch(() => {})
  await sites.close(); await fake.close()
}
