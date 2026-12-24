// CBZ archives, folders of images, a corrupt archive, an Arabic series name and the
// auto-import folder. All fixtures are generated under .tmp/sources and only read by the app.
import { mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { launchApp, ROOT, shot, goHome, openSettings } from './harness.mjs'
import { makePng, makeZip } from './fixtures.mjs'

const ok = (cond, label) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); if (!cond) process.exitCode = 1 }

const BASE = resolve(ROOT, '.tmp/sources')
const SERIES_NAME = 'مانغا تجريبية'
const SERIES = join(BASE, 'library', SERIES_NAME)
const INBOX = join(BASE, 'inbox')
const STAGING = join(BASE, 'staging')
rmSync(BASE, { recursive: true, force: true })
mkdirSync(SERIES, { recursive: true })
mkdirSync(INBOX, { recursive: true })
mkdirSync(STAGING, { recursive: true })

// ch1.cbz: five pages, page 3 is a joined (wide) spread. Stored and deflated entries, plus junk.
const colors = [[200, 60, 40], [40, 140, 70], [30, 80, 200], [160, 40, 160], [220, 160, 20]]
writeFileSync(join(SERIES, 'ch1.cbz'), makeZip([
  ...colors.map((color, i) => ({
    name: `pages/p${String(i + 1).padStart(2, '0')}.png`,
    data: i === 2 ? makePng(1500, 900, color) : makePng(600, 900, color),
    deflate: i % 2 === 1
  })),
  { name: '__MACOSX/pages/._p01.png', data: Buffer.from('resource fork') },
  { name: 'Thumbs.db', data: Buffer.from('junk') },
  { name: 'ComicInfo.xml', data: Buffer.from('<ComicInfo/>') }
]))
// "Chapter 2": a folder of images (natural order: 2.png before 10.png).
mkdirSync(join(SERIES, 'Chapter 2'))
writeFileSync(join(SERIES, 'Chapter 2', '1.png'), makePng(600, 900, [20, 20, 20]))
writeFileSync(join(SERIES, 'Chapter 2', '2.png'), makePng(600, 900, [90, 90, 200]))
writeFileSync(join(SERIES, 'Chapter 2', '10.png'), makePng(600, 900, [200, 90, 90]))
writeFileSync(join(SERIES, 'Chapter 2', 'notes.txt'), 'not a page')
// ch3.cbz: corrupt.
writeFileSync(join(SERIES, 'ch3.cbz'), Buffer.from('this is not a zip file '.repeat(500)))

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
const before = snapshot(SERIES)

const { app, page } = await launchApp({
  fresh: true,
  userData: resolve(ROOT, '.tmp/sources-userdata'),
  pick: SERIES,
  env: { MANGA_SHELF_PICK_AUTO_IMPORT: INBOX, MANGA_SHELF_AUTO_IMPORT_DEBOUNCE: '400' }
})
const errors = []
page.on('pageerror', (error) => errors.push(error.message))

// 1) Add the series through the dialog.
await page.click('#add')
await page.click('[data-testid=choose-folder]')
await page.waitForSelector('[data-testid=scan-summary]')
const summary = await page.textContent('[data-testid=scan-summary]')
ok(summary === '3 chapters found', `scan finds the CBZ, the image folder and the corrupt CBZ: "${summary}"`)
ok(await page.inputValue('input[name=title]') === SERIES_NAME, 'title defaults to the Arabic folder name')
await page.uncheck('[data-testid=find-online]') // offline add; smart-add.mjs covers the online step
await page.click('#add-dialog button[type=submit]')
await page.waitForSelector('.card-meta')
ok((await page.textContent('.card-meta')).includes('3 chapters'), `card: ${await page.textContent('.card-meta')}`)
await page.waitForSelector('.series-card-wrap .cover-art', { timeout: 15000 }).catch(() => {})
ok(await page.locator('.series-card-wrap .cover-art').count() > 0, 'cover generated from page 1 of the CBZ')

const waitRendered = () => page.waitForFunction(() => {
  const stage = document.querySelector('#spread')
  if (!stage) return false
  const boxes = [...stage.querySelectorAll('.page-button:not(.end-card)')]
  return boxes.length > 0 && boxes.every((b) => b.querySelector('.page-host canvas'))
}, null, { timeout: 20000 })

/** Colour of the first stripe of each page on screen ([r,g,b] near the top centre). */
const stripeColors = () => page.evaluate(() => [...document.querySelectorAll('#spread .page-host canvas')].map((canvas) => {
  const context = canvas.getContext('2d')
  const [r, g, b] = context.getImageData(Math.floor(canvas.width / 2), 1, 1, 1).data
  return [r, g, b, canvas.dataset.unreadable === 'true']
}))
const near = (actual, expected) => actual && expected.every((v, i) => Math.abs(actual[i] - v) < 24)

async function openChapter(key) {
  await goHome(page)
  await page.waitForTimeout(300)
  await page.click('.series-card')
  await page.click('.book:nth-child(1)')
  await page.waitForSelector(`[data-chapter="${key}"]`)
  await page.click(`[data-chapter="${key}"]`)
}

// 2) The CBZ: pages render, the wide page is shown alone.
await openChapter('1')
await waitRendered()
const first = await stripeColors()
ok(await page.getAttribute('#spread', 'data-pages') === '1,2', `ch1 opens on pages 1–2 (${await page.getAttribute('#spread', 'data-pages')})`)
ok(first.length === 2 && first.some((c) => near(c, colors[0])) && first.some((c) => near(c, colors[1])), `ch1 page images drawn: ${JSON.stringify(first)}`)
await shot(page, 'sources-cbz-p1')
const seen = []
for (let i = 0; i < 8; i++) {
  seen.push(await page.getAttribute('#spread', 'data-pages'))
  if ((await page.textContent('#counter')).startsWith('End')) break
  await page.keyboard.press('ArrowLeft')
  await page.waitForTimeout(450)
  await waitRendered().catch(() => {})
  if (await page.getAttribute('#spread', 'data-pages') === '3') {
    const wide = await stripeColors()
    ok(wide.length === 1 && near(wide[0], colors[2]), `wide page 3 drawn alone: ${JSON.stringify(wide)}`)
    const ratio = await page.evaluate(() => { const s = document.querySelector('#spread'); return s.clientWidth / s.clientHeight })
    ok(ratio > 1.4, `wide page keeps its shape (stage ratio ${ratio.toFixed(2)})`)
    await shot(page, 'sources-cbz-wide')
  }
}
console.log('ch1 steps:', seen.join(' | '))
ok(seen.includes('3') && seen.includes('4,5'), 'ch1 steps pair 1–2, show wide page 3 alone, then 4–5')

// 3) The folder of images.
await openChapter('2')
await waitRendered()
ok(await page.getAttribute('#spread', 'data-pages') === '1,2', 'image folder chapter opens on pages 1–2')
const folderColors = await stripeColors()
ok(folderColors.some((c) => near(c, [20, 20, 20])) && folderColors.some((c) => near(c, [90, 90, 200])), `folder pages drawn in natural order: ${JSON.stringify(folderColors)}`)
ok((await page.textContent('#counter')).includes('of 3'), `counter: ${await page.textContent('#counter')}`)
await shot(page, 'sources-folder')

// 4) The corrupt archive shows a friendly message and the app keeps working.
await openChapter('3')
// Hardening replaced the old reader-message paragraph with a friendly error panel
// (Try again / Back), so the test follows that intended UI.
await page.waitForSelector('[data-testid=reader-error]', { timeout: 15000 }).catch(() => {})
const message = (await page.locator('[data-testid=reader-error]').textContent().catch(() => '')) ?? ''
console.log('corrupt message:', message)
ok(/damaged or is not a ZIP\/CBZ file/.test(message) && !/invoking remote method/i.test(message), 'corrupt CBZ shows a friendly message')
await shot(page, 'sources-corrupt')
await page.click('#reader-back')
await page.waitForTimeout(500)
ok(await page.locator('[data-chapter="1"]').count() === 1, 'back to the volume after the error')

// 5) Auto-import folder.
await goHome(page)
await openSettings(page, 'library')
await page.click('[data-testid=choose-auto-import]')
await page.waitForFunction((inbox) => document.querySelector('[data-testid=auto-import-path]')?.textContent === inbox, INBOX, { timeout: 5000 }).catch(() => {})
ok(await page.textContent('[data-testid=auto-import-path]') === INBOX, 'auto-import folder saved')
// Auto-import is what this check is about; leave the online lookup to tests/e2e/automation.mjs.
await page.waitForSelector('[data-testid=auto-lookup-online]:not([disabled])', { timeout: 5000 }).catch(() => {})
await page.uncheck('[data-testid=auto-lookup-online]').catch(() => {})
await page.keyboard.press('Escape')
await page.waitForTimeout(800)
// A folder without chapters is ignored; a complete series folder is moved in at once.
mkdirSync(join(INBOX, 'Empty Drop'))
const drop = join(STAGING, 'Drop Series')
mkdirSync(drop)
writeFileSync(join(drop, 'ch1.cbz'), makeZip([{ name: '1.png', data: makePng(600, 900) }, { name: '2.png', data: makePng(600, 900) }]))
renameSync(drop, join(INBOX, 'Drop Series'))
await page.waitForSelector('[data-testid=notice]', { timeout: 15000 }).catch(() => {})
const notice = await page.locator('[data-testid=notice]').allTextContents()
ok(notice.some((text) => text.startsWith('Added: Drop Series')), `notice: ${JSON.stringify(notice)}`)
await page.waitForTimeout(600)
const cards = await page.locator('.series-card').count()
ok(cards === 2, `library has the dropped series (${cards} cards)`)
await shot(page, 'sources-auto-import')

ok(errors.length === 0, `no page errors (${errors.join('; ')})`)
await app.close()

// Restart: the imported series is remembered and not added twice.
const again = await launchApp({ userData: resolve(ROOT, '.tmp/sources-userdata'), env: { MANGA_SHELF_AUTO_IMPORT_DEBOUNCE: '400' } })
await again.page.waitForSelector('.series-card')
await again.page.waitForTimeout(2500)
ok(await again.page.locator('.series-card').count() === 2, 'after a restart the dropped series is not imported twice')
await again.app.close()

ok(snapshot(SERIES) === before, 'nothing inside the manga folder was written, renamed or moved')
