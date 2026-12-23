// Edition folders: add an externally produced colour edition in Series settings,
// switch to it in the reader, keep the remembered choice across a restart, and
// fall back to the main chapters when its folder is disconnected.
// All test folders are generated under .tmp; the real manga folder is never used.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { launchApp, ROOT, pageView } from './harness.mjs'
import { makePng } from './fixtures.mjs'

const ok = (cond, label) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); if (!cond) process.exitCode = 1 }
const BASE = resolve(ROOT, '.tmp/edition-folders')
const SERIES = join(BASE, 'library', 'Edition Test')
const EDITION = join(BASE, 'editions', 'Colour Edition')
const USER_DATA = join(BASE, 'userdata')
const MAIN_COLORS = [[210, 60, 40], [40, 130, 70]]
const EDITION_COLORS = [[20, 200, 60], [40, 80, 230]]

rmSync(BASE, { recursive: true, force: true })
mkdirSync(join(SERIES, 'Chapter 1'), { recursive: true })
mkdirSync(join(SERIES, 'Chapter 2'), { recursive: true })
mkdirSync(join(EDITION, 'ch1'), { recursive: true })
for (let i = 0; i < 2; i++) {
  writeFileSync(join(SERIES, 'Chapter 1', `${i + 1}.png`), makePng(300, 420, MAIN_COLORS[i]))
  writeFileSync(join(EDITION, 'ch1', `${i + 1}.png`), makePng(360, 500, EDITION_COLORS[i]))
}
writeFileSync(join(SERIES, 'Chapter 2', '1.png'), makePng(300, 420, [90, 90, 90]))
// Not a chapter: the edition must ignore it.
writeFileSync(join(EDITION, 'cover.jpg'), makePng(80, 120, [200, 200, 200]))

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
const seriesBefore = snapshot(SERIES)
const editionBefore = snapshot(EDITION)

const stripeColors = (page) => page.evaluate(() => [...document.querySelectorAll('#spread .page-host canvas')].map((canvas) => {
  const context = canvas.getContext('2d')
  const [r, g, b] = context.getImageData(Math.floor(canvas.width / 2), 1, 1, 1).data
  return [r, g, b]
}))
const near = (actual, expected) => actual && expected.every((value, index) => Math.abs(actual[index] - value) < 30)
/** Spreads are laid out right to left, so compare the visible pages as a set. */
const samePageColors = (actual, expected) =>
  actual.length === expected.length && actual.every((color) => expected.some((want) => near(color, want)))

const waitRendered = (page) => page.waitForFunction(() => {
  const stage = document.querySelector('#spread')
  if (!stage) return false
  const boxes = [...stage.querySelectorAll('.page-button:not(.end-card)')]
  return boxes.length > 0 && boxes.every((box) => box.querySelector('.page-host canvas'))
}, null, { timeout: 20000 })

const openChapterFromDetail = async (page) => {
  await page.click('.chapter-row [data-chapter="1"]')
  await page.waitForSelector('#reader-title')
  await waitRendered(page)
}
const backToShelf = async (page) => {
  await page.click('#reader-back')
  await page.waitForSelector('.chapter-row')
  await page.click('.back')
  await page.waitForSelector('button:has-text("Series settings")')
}
const openSettings = async (page) => {
  await page.click('button:has-text("Series settings")')
  await page.waitForSelector('#settings-dialog[open]')
}

let { app, page } = await launchApp({
  fresh: true,
  userData: USER_DATA,
  pick: SERIES,
  env: { MANGA_SHELF_PICK_EDITION: EDITION }
})
let current = app

try {
  // 1) Add the series and its colour edition through the UI.
  await page.click('#add')
  await page.click('[data-testid=choose-folder]')
  await page.waitForSelector('[data-testid=scan-summary]')
  ok((await page.textContent('[data-testid=scan-summary]')).includes('2 chapters'), 'scan finds the two image chapters')
  await page.fill('input[name=title]', 'Edition Test')
  await page.uncheck('[data-testid=find-online]')
  await page.click('#add-dialog button[type=submit]')
  await page.waitForSelector('.card-meta')

  await page.click('.series-card')
  await openSettings(page)
  await page.click('[data-testid=add-edition]')
  await page.waitForFunction(() => document.querySelector('[data-testid=edition-name]')?.value === 'Color', null, { timeout: 10000 })
  ok((await page.inputValue('[data-testid=edition-name]')) === 'Color', 'a new edition folder is named "Color"')
  ok((await page.textContent('[data-testid=edition-row]')).includes(EDITION), 'the chosen edition folder path is shown')
  await page.waitForSelector('[data-testid=edition-count]')
  ok((await page.textContent('[data-testid=edition-count]')).includes('1 chapter'), 'the edition folder reports its matching chapter')
  await page.click('#settings-dialog button[type=submit]')
  await page.waitForFunction(() => !document.querySelector('#settings-dialog')?.hasAttribute('open'), null, { timeout: 20000 })
  await page.waitForTimeout(400)
  const saved = JSON.parse(readFileSync(join(USER_DATA, 'library.json'), 'utf8'))
  ok(JSON.stringify(saved.series[0].editions) === JSON.stringify([{ name: 'Color', path: EDITION }]), 'library.json stores the edition folder with the series')

  // 2) The edition shows as a variant; opening it serves the colour pages.
  await page.click('.spine:nth-child(1)')
  await page.waitForSelector('[data-chapter="1"]')
  const row1 = page.locator('.chapter-row').filter({ has: page.locator('[data-chapter="1"]') })
  const row2 = page.locator('.chapter-row').filter({ has: page.locator('[data-chapter="2"]') })
  await row1.locator('.chapter-variant', { hasText: 'Color' }).waitFor({ timeout: 15000 })
  ok(await row1.locator('.chapter-variant', { hasText: 'Color' }).count() === 1, 'chapter 1 has a Color edition')
  ok(await row2.locator('.chapter-variant').count() === 0, 'chapter 2 (not produced yet) has no Color edition')

  await row1.locator('.chapter-variant', { hasText: 'Color' }).click()
  await page.waitForSelector('#spread canvas', { timeout: 20000 })
  await waitRendered(page)
  const title = await page.textContent('#reader-title')
  ok(title.includes('Chapter 1') && title.includes('Color'), `reader opens the colour edition: "${title}"`)
  const editionPages = await stripeColors(page)
  ok(editionPages.length === 2 && samePageColors(editionPages, EDITION_COLORS), `colour pages are drawn: ${JSON.stringify(editionPages)}`)
  await page.screenshot({ path: resolve(ROOT, '.tmp/shots/edition-colour-reader.png') })

  // The choice is remembered by the chapter button and the reader toolbar.
  await backToShelf(page)
  await page.click('.spine:nth-child(1)')
  await page.waitForSelector('[data-chapter="1"]')
  await openChapterFromDetail(page)
  ok((await page.textContent('#reader-title')).includes('Color'), 'reopening the chapter keeps the remembered Color edition')
  ok(await page.locator('.reader-tools [aria-label=Edition] button[aria-pressed=true]', { hasText: 'Color' }).count() === 1, 'the reader toolbar shows Color selected')

  // 3) Restart: the edition and the remembered choice survive.
  await current.close()
  const again = await launchApp({ userData: USER_DATA })
  current = again.app
  page = again.page
  await page.waitForSelector('.series-card')
  await page.click('.series-card')
  await page.waitForSelector('button:has-text("Series settings")')
  await page.click('.spine:nth-child(1)')
  await page.waitForSelector('[data-chapter="1"]')
  await openChapterFromDetail(page)
  ok((await page.textContent('#reader-title')).includes('Color'), 'after a restart the remembered Color edition reopens')

  // Switching back to B&W reads the main chapter again.
  await pageView(page, '.reader-tools [aria-label=Edition] button:has-text("B&W")')
  await page.waitForTimeout(600)
  await waitRendered(page)
  ok(!(await page.textContent('#reader-title')).includes('Color'), 'switching to B&W clears the edition from the title')
  const mainPages = await stripeColors(page)
  ok(samePageColors(mainPages, MAIN_COLORS), `B&W pages are the main chapter: ${JSON.stringify(mainPages)}`)

  // 4) Disconnect the edition folder: Settings says so, rescan drops the edition,
  //    and the chapters fall back to the main files.
  ok(editionBefore === snapshot(EDITION), 'nothing inside the edition folder was written, renamed or moved')
  await backToShelf(page)
  rmSync(EDITION, { recursive: true, force: true })
  await openSettings(page)
  await page.waitForSelector('[data-testid=edition-missing]', { timeout: 15000 })
  ok((await page.textContent('[data-testid=edition-missing]')).includes('Folder not found'), 'Series settings marks the disconnected edition as missing')
  await page.click('[data-testid=rescan-series]')
  await page.waitForFunction(() => /No changes found/.test(document.querySelector('#settings-dialog')?.textContent ?? ''), null, { timeout: 20000 })
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.querySelector('#settings-dialog')?.hasAttribute('open'), null, { timeout: 10000 })

  await page.click('.spine:nth-child(1)')
  await page.waitForSelector('[data-chapter="1"]')
  ok(await page.locator('.chapter-row').filter({ has: page.locator('[data-chapter="1"]') }).locator('.chapter-variant').count() === 0,
    'rescan removes the missing Color edition from chapter 1')
  await openChapterFromDetail(page)
  await page.waitForFunction(() => !(document.querySelector('#reader-title')?.textContent ?? '').includes('Color'), null, { timeout: 5000 })
  ok(!(await page.textContent('#reader-title')).includes('Color'), 'the chapter falls back to the main file after the edition disappears')
  const fallbackPages = await stripeColors(page)
  ok(fallbackPages.length === 2 && samePageColors(fallbackPages, MAIN_COLORS), `fallback pages are the main chapter: ${JSON.stringify(fallbackPages)}`)
  ok(await page.locator('[data-testid=reader-error]').count() === 0, 'the missing edition does not crash the reader')

  ok(seriesBefore === snapshot(SERIES), 'nothing inside the manga folder was written, renamed or moved')
  ok(!existsSync(EDITION), 'the test removed its own temporary edition folder')
  console.log('series library:', join(USER_DATA, 'library.json'))
} catch (error) {
  console.error(`FAIL  ${error instanceof Error ? error.message : error}`)
  process.exitCode = 1
} finally {
  await current.close().catch(() => {})
}
