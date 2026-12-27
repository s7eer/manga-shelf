// Writing a bubble while the language changes: the menu was opened in Arabic, English is chosen before the bubble is
// written, and the words are still written in the language of the bubble, with its own letters.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { drawPages } from './bubble-pages.mjs'
import { launchApp, ROOT } from './harness.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const nap = (ms) => new Promise((done) => setTimeout(done, ms))
const BASE = resolve(ROOT, '.tmp/language-bubble'), DATA = join(BASE, 'userdata'), WORK = join(BASE, 'works', 'Bubble Book')
rmSync(BASE, { recursive: true, force: true })
const { places, items } = await drawPages(join(WORK, 'Chapter 1'))
mkdirSync(DATA, { recursive: true })
const now = Date.now()
writeFileSync(join(DATA, 'library.json'), JSON.stringify({
  version: 1, progress: { bubble: { chapterKey: '1', page: 2, variant: null, updatedAt: now } }, read: {}, bookmarks: {}, followed: [], readerPrefs: { mode: 'single', fit: 'height', zoom: 1 },
  series: [{
    id: 'bubble', title: 'Bubble Book', rootPath: WORK, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: now,
    chapters: [{ key: '1', number: 1, label: 'Chapter 1', file: 'Chapter 1', kind: 'images', pageCount: items.length, variants: [] }]
  }]
}))
writeFileSync(join(DATA, 'settings.json'), JSON.stringify({ autoLookupOnline: false, autoUpdate: false }))
const env = { MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_CALENDAR_OFF: '1', MANGA_SHELF_WATCH: 'off' }
const errors = []
let app, page

try {
  ;({ app, page } = await launchApp({ userData: DATA, env }))
  page.on('pageerror', (error) => errors.push(error.message))
  await page.waitForSelector('.series-card')
  const sourceUrl = `manga://img/${encodeURIComponent(`${WORK}\\Chapter 1`)}`
  await page.evaluate(async ({ sourceUrl, pages }) => {
    for (const language of ['ar', 'en']) {
      const doc = {
        version: 1, pageCount: pages.length,
        pages: Object.fromEntries(pages.map((list, at) => [at + 1, list.map(({ box, arabic, english }) => ({ box, text: language === 'ar' ? arabic : english }))]))
      }
      await window.mangaShelf.saveTranslation({ language, sourceUrl, pageCount: pages.length }, doc)
    }
  }, { sourceUrl, pages: items })

  await page.locator('.series-card:has-text("Bubble Book")').first().click()
  await page.waitForSelector('#shelf-title')
  await page.click('[data-chapter="1"]')
  await page.waitForSelector('#spread .page-button[data-page="2"]')
  const lettered = () => page.waitForFunction(() => {
    const layers = [...document.querySelectorAll('.page-translate')].filter((layer) => layer.dataset.state !== 'none')
    return layers.length > 0 && layers.every((layer) => layer.dataset.state === 'ready' && layer.querySelector('canvas'))
  }, null, { timeout: 20_000 })
  await lettered()
  await nap(300)

  const box = await page.locator('.page-button[data-page="2"]').first().boundingBox()
  const [left, top, right, bottom] = places.main.box
  await page.mouse.click(box.x + ((left + right) / 2) * box.width, box.y + ((top + bottom) / 2) * box.height, { button: 'right' })
  await page.waitForSelector('[data-testid=pop-menu]')
  ok((await page.locator('[data-testid=pop-menu] button').allTextContents()).includes('Write it myself'), 'the menu of the Arabic bubble offers to write it')

  // Another language while the menu stands open.
  await page.evaluate(() => window.mangaShelf.setTranslatePrefs({ language: 'en' }))
  await page.waitForFunction(() => {
    const layers = [...document.querySelectorAll('.page-translate')].filter((layer) => layer.dataset.state !== 'none')
    return layers.length > 0 && layers.every((layer) => layer.dataset.state === 'ready' && layer.querySelector('canvas'))
  }, null, { timeout: 20_000 })
  ok(await page.locator('[data-testid=pop-menu]').count() === 1, 'and the menu is still open after English is chosen')
  await page.click('[data-testid=bubble-write]')
  await page.waitForSelector('[data-testid=write-field]')
  await nap(200)
  const field = await page.evaluate(() => {
    const one = document.querySelector('[data-testid=write-field]')
    return { lang: one.lang, dir: one.dir, text: one.value, font: one.style.fontFamily }
  })
  ok(field.lang === 'ar' && field.dir === 'rtl', `the bubble is still written in Arabic, right to left (${JSON.stringify(field)})`)
  ok(/[\u0600-\u06FF]/.test(field.text), 'with its own Arabic words')
} catch (error) {
  ok(false, error.message.split('\n')[0])
} finally {
  await app?.close().catch(() => {})
}
ok(errors.length === 0, `no page errors (${errors.join('; ')})`)
