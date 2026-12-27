/**
 * Has a few bad bubbles mended by the real translator, to see how good "Fix this bubble" is. It asks one small question for each bubble and uses the plan
 * of whoever runs it, so without --go it only says what it would do. The app has to be built (npm run build:app); its window stays out of sight.
 *
 *   node scripts/try-bubbles.mjs --go             three bubbles of made-up pages: a wrong meaning, two bubbles read as one, letters that were left
 *   node scripts/try-bubbles.mjs --go --chatgpt   the same with ChatGPT
 *   node scripts/try-bubbles.mjs --go --language=en  the same with the made-up pages' English lines and left-to-right English lettering
 *   node scripts/try-bubbles.mjs --go --pages=D:/Data/example/Chapter-1 --lines=D:/Data/example/lines.json --bubbles=4:0,7:2
 *       bubbles of your own pages, as page and line. The folder holds the pages and is only read. The lines are a translation as the app keeps it in
 *       userData/translations. A page starts at 1, a line at 0.
 *
 * Before and after stand side by side in .tmp/try-bubbles/sheet.png.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { chromium } from 'playwright'
import { drawPages } from '../tests/e2e/bubble-pages.mjs'
import { launchApp, ROOT } from '../tests/e2e/harness.mjs'

const words = process.argv.slice(2), given = (name) => words.find((word) => word.startsWith(`--${name}=`))?.slice(name.length + 3)
const wanted = (given('bubbles') ?? '2:2,3:0,3:1').split(',').map((one) => one.split(':').map(Number)), translator = words.includes('--chatgpt') ? 'chatgpt' : 'claude'
const language = given('language') === 'en' ? 'en' : 'ar', direction = language === 'ar' ? 'rtl' : 'ltr'
if (!words.includes('--go')) {
  console.log(`This asks ${translator === 'claude' ? 'Claude' : 'ChatGPT'} ${wanted.length} small questions, each with one small picture, and uses your plan. Say --go to do it.`)
  process.exit(0)
}
if (!!given('pages') !== !!given('lines')) { console.log('Pages of your own need both --pages and --lines.'); process.exit(1) }

const BASE = resolve(ROOT, '.tmp/try-bubbles'), DATA = join(BASE, 'data')
rmSync(BASE, { recursive: true, force: true })
mkdirSync(DATA, { recursive: true })
const folder = resolve(given('pages') ?? join(BASE, 'works/Paper Moon/Chapter 1'))
const doc = given('lines') ? JSON.parse(readFileSync(given('lines'), 'utf8'))
  : await drawPages(folder).then(({ items }) => ({ version: 1, pageCount: items.length, pages: Object.fromEntries(items.map((lines, at) => [at + 1, lines.map(({ box, arabic, english }) => ({ box, text: language === 'en' ? english : arabic }))])) }))
const title = basename(dirname(folder))
writeFileSync(join(DATA, 'library.json'), JSON.stringify({
  version: 1, read: {}, bookmarks: {}, followed: [], readerPrefs: { mode: 'single', fit: 'height', zoom: 1 }, progress: { try: { chapterKey: '1', page: 1, variant: null, updatedAt: Date.now() } },
  series: [{ id: 'try', title, rootPath: dirname(folder), volumeMap: null, spreadOffset: false, readingDirection: direction, addedAt: Date.now(), chapters: [{ key: '1', number: 1, label: 'Chapter 1', file: basename(folder), kind: 'images', variants: [] }] }]
}))
writeFileSync(join(DATA, 'settings.json'), JSON.stringify({ autoLookupOnline: false, autoUpdate: false, ...(language === 'ar' ? {} : { translate: { language } }) }))

const { app, page } = await launchApp({ userData: DATA, env: { MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_CALENDAR_OFF: '1' } })
const rows = []
try {
  await page.waitForSelector('#resume')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1300, 1400))
  await page.evaluate(([key, doc, id, language]) => Promise.all([window.mangaShelf.saveTranslation(key, doc), window.mangaShelf.chooseTranslator(id), window.mangaShelf.setTranslatePrefs({ language })]), [{ language, sourceUrl: `manga://img/${encodeURIComponent(folder)}`, pageCount: doc.pageCount }, doc, translator, language])
  await page.click('#resume')
  await page.waitForSelector('#spread .page-button')
  for (const [number, at] of wanted) {
    const line = doc.pages[number]?.[at]
    if (!line) { console.log(`There is no line ${at} on page ${number}.`); continue }
    await page.evaluate((value) => { const input = document.querySelector('.page-scrubber-input'); input.value = String(value); input.dispatchEvent(new Event('input')); input.dispatchEvent(new Event('change')) }, number)
    await page.waitForFunction((number) => document.querySelector(`.page-translate[data-page="${number}"][data-state=ready] canvas`), number, { timeout: 30_000 })
    await page.waitForTimeout(800)
    const sheet = await page.locator(`.page-button[data-page="${number}"]`).boundingBox(), [l, t, r, b] = line.box
    const place = { x: sheet.x + l * sheet.width, y: sheet.y + t * sheet.height, width: (r - l) * sheet.width, height: (b - t) * sheet.height }
    const aside = sheet.width * 0.2, over = sheet.width * 0.12, x = Math.max(0, place.x - aside), y = Math.max(0, place.y - over)
    const clip = { x, y, width: Math.min(1300, place.x + place.width + aside) - x, height: Math.min(1390, place.y + place.height + over) - y }
    const look = async () => { await page.mouse.move(4, 300); await page.waitForTimeout(500); return (await page.screenshot({ clip })).toString('base64') }
    const before = await look()
    await page.mouse.click(place.x + place.width / 2, place.y + place.height / 2, { button: 'right' })
    const began = Date.now(), notices = await page.locator('[data-testid=notice]').count()
    await page.click('[data-testid=bubble-fix]')
    await page.waitForFunction((count) => document.querySelectorAll('[data-testid=notice]').length > count, notices, { timeout: 180_000 })
    await page.waitForFunction(() => !document.querySelector('.mend-mark'), null, { timeout: 30_000 })
    const said = await page.locator('[data-testid=notice] .notice-text').last().textContent(), seconds = ((Date.now() - began) / 1000).toFixed(1)
    const { kept } = await page.evaluate((key) => window.mangaShelf.loadMends(key), { language, sourceUrl: `manga://img/${encodeURIComponent(folder)}`, pageCount: doc.pageCount })
    const now = said === 'Fixed.' ? kept.at(-1).lines.map(({ text }) => text) : []
    console.log(`page ${number}, line ${at}: ${said} ${seconds} s\n  ${line.text}\n  ${now.join('\n  ')}`)
    rows.push({ before, after: await look(), was: line.text, now, said: `${said} ${seconds} s` })
    await page.waitForFunction(() => !document.querySelector('[data-testid=notice]'), null, { timeout: 30_000 })
  }
} finally {
  await app.close()
}
const browser = await chromium.launch({ channel: 'msedge' })
const sheet = await browser.newPage({ viewport: { width: 1500, height: 900 } })
const cell = (picture, text) => `<td><img src="data:image/png;base64,${picture}"><p dir="${direction}">${text}</p></td>`
await sheet.setContent(`<style>body{margin:24px;background:#fff;font:20px Segoe UI}td{padding:12px;vertical-align:top;width:50%}img{max-width:100%;border:1px solid #ccc}</style><table>${rows.map((row) => `<tr>${cell(row.before, row.was)}${cell(row.after, `${row.now.join('<br>')}<br><small dir="ltr">${row.said}</small>`)}</tr>`).join('')}</table>`)
await sheet.screenshot({ path: join(BASE, 'sheet.png'), fullPage: true })
await browser.close()
console.log(`Before and after: ${join(BASE, 'sheet.png')}`)
