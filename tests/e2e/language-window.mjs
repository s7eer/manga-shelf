// Choosing another language while the window is open: the settings show the styles and fonts of that language.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { drawPng, makeZip } from './fixtures.mjs'
import { goHome, launchApp, openSettings, ROOT } from './harness.mjs'
import { novelSeries, storyChapter, writeChapters } from './novel-fixtures.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const BASE = resolve(ROOT, '.tmp/language-window'), DATA = join(BASE, 'userdata'), WORK = join(BASE, 'works', 'Road')
rmSync(BASE, { recursive: true, force: true })
mkdirSync(WORK, { recursive: true })
writeFileSync(join(WORK, 'Chapter 1.cbz'), makeZip([1, 2].map((n) => ({ name: `${n}.png`, data: drawPng(300, 450, (x, y) => [230, 230 - y / 20, 210 + x / 30]) }))))
const NOVELS = join(BASE, 'novels')
writeChapters(NOVELS, { ar1: storyChapter({ number: 1, count: 12, arabic: true }) })
const OPEN_BOOK = join(BASE, 'works', 'Open Book')
mkdirSync(OPEN_BOOK, { recursive: true })
writeFileSync(join(OPEN_BOOK, 'Chapter 1.cbz'), makeZip([1, 2].map((n) => ({ name: `${n}.png`, data: drawPng(300, 450, (x, y) => [230, 230 - y / 20, 210 + x / 30]) }))))
const OTHER_BOOK = join(BASE, 'works', 'Other Book')
mkdirSync(OTHER_BOOK, { recursive: true })
writeFileSync(join(OTHER_BOOK, 'Chapter 1.cbz'), makeZip([1, 2].map((n) => ({ name: `${n}.png`, data: drawPng(300, 450, (x, y) => [230, 230 - y / 20, 210 + x / 30]) }))))
mkdirSync(DATA, { recursive: true })
const now = Date.now()
writeFileSync(join(DATA, 'library.json'), JSON.stringify({
  version: 1, progress: { book: { chapterKey: '1', page: 1, variant: null, updatedAt: now }, other: { chapterKey: '1', page: 1, variant: null, updatedAt: now - 60_000 } }, read: {}, bookmarks: {}, followed: [], readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 }, generation: 1, seriesCount: 4,
  series: [{
    id: 'road', title: 'Road', rootPath: WORK, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: now,
    chapters: [{ key: '1', number: 1, label: 'Chapter 1', file: 'Chapter 1.cbz', kind: 'zip', pageCount: 2, variants: [] }]
  }, novelSeries({ id: 'gulf', title: 'منارة الخليج', folder: NOVELS, chapters: [{ id: 'ar1', label: 'الفصل 1' }] }), {
    id: 'book', title: 'Open Book', rootPath: OPEN_BOOK, volumeMap: null, spreadOffset: false, readingDirection: 'ltr', addedAt: now,
    chapters: [{ key: '1', number: 1, label: 'Chapter 1', file: 'Chapter 1.cbz', kind: 'zip', pageCount: 2, variants: [] }]
  }, {
    id: 'other', title: 'Other Book', rootPath: OTHER_BOOK, volumeMap: null, spreadOffset: false, readingDirection: 'ltr', addedAt: now,
    chapters: [{ key: '1', number: 1, label: 'Chapter 1', file: 'Chapter 1.cbz', kind: 'zip', pageCount: 2, variants: [] }]
  }]
}))
writeFileSync(join(DATA, 'settings.json'), JSON.stringify({ autoLookupOnline: false, autoUpdate: false }))
const env = {
  MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_CALENDAR_OFF: '1',
  MANGA_SHELF_FAKE_CLAUDE: resolve(ROOT, 'tests/fixtures/fake-claude.mjs'), FAKE_NOVEL_DELAY: '100'
}
const errors = []
let app, page
try {
  ;({ app, page } = await launchApp({ userData: DATA, env }))
  page.on('pageerror', (error) => errors.push(error.message))
  await page.waitForSelector('.series-card')
  await openSettings(page, 'translation')
  await page.waitForSelector('[data-testid=translate-settings]')
  await page.waitForSelector('[data-testid=style-saudi]')
  ok(await page.locator('[data-testid=font-readex]').count() === 1, 'in Arabic the settings show the Saudi style and Readex')
  await page.evaluate(() => window.mangaShelf.setTranslatePrefs({ language: 'en' }))
  const moved = await page.waitForSelector('[data-testid=style-saudi]', { state: 'detached', timeout: 4000 }).then(() => true, () => false)
  ok(moved && await page.locator('[data-testid=style-balanced]').count() === 1 && await page.locator('[data-testid=style-drama]').count() === 1,
    'after choosing English the panel shows its four styles')
  ok(await page.locator('[data-testid=font-readex]').count() === 0 && await page.locator('[data-testid=font-playpen]').count() === 1,
    'and its four fonts, without Readex')

  // The book lying open on Home: the picture of the other language is not shown after the language changes.
  await app.evaluate(({ ipcMain }) => {
    const asked = []
    globalThis.__askedLanguages = asked
    ipcMain.removeHandler('translate:load-mended')
    ipcMain.handle('translate:load-mended', async (_event, key) => {
      asked.push(key.language)
      if (key.language === 'en') await new Promise((done) => setTimeout(done, 900))
      const text = key.language === 'en' ? 'ENGLISH' : 'عربي'
      return {
        version: 1, pageCount: key.pageCount,
        pages: Object.fromEntries(Array.from({ length: key.pageCount }, (_, at) => [at + 1, [{ box: [0.25, 0.2, 0.75, 0.35], text }]]))
      }
    })
  })
  await page.evaluate(() => window.mangaShelf.setTranslatePrefs({ language: 'ar' }))
  await goHome(page)
  const srcsSettled = async () => {
    let before = ''
    for (let i = 0; i < 80; i++) {
      const now = await page.evaluate(() => [...document.querySelectorAll('#hero-book .hero-leaf img')].map((img) => img.src).join('|'))
      if (now && now === before && await page.evaluate(() => document.querySelector('#hero-book .is-turning img')?.naturalWidth > 0)) return now.split('|')
      before = now
      await page.waitForTimeout(60)
    }
    return before ? before.split('|') : []
  }
  const arabic = await srcsSettled()
  ok(arabic.length > 0 && (await app.evaluate(() => globalThis.__askedLanguages.includes('ar'))), 'the open book on Home is made in Arabic')
  const otherCard = page.locator('.series-card-wrap', { hasText: 'Other Book' }).first()
  await otherCard.locator('.tome-book').hover()
  const otherShown = await page.waitForFunction(() => {
    const wrap = [...document.querySelectorAll('.series-card-wrap')].find((one) => one.textContent.includes('Other Book'))
    return !!wrap?.querySelector('.tome-page img')?.src
  }, null, { timeout: 6000 }).then(() => true, () => false)
  const otherArabic = otherShown ? await otherCard.locator('.tome-page img').first().getAttribute('src') : null
  ok(otherShown, 'a cover on Home shows its page inside in Arabic')
  await openSettings(page, 'translation')
  await page.waitForSelector('[data-testid=translate-settings]')
  await page.evaluate(() => window.mangaShelf.setTranslatePrefs({ language: 'en' }))
  await page.waitForTimeout(100)
  await goHome(page)
  const seenOld = await page.evaluate(async ({ old, otherOld }) => {
    const oldSet = new Set(old), seen = []
    const until = performance.now() + 700
    while (performance.now() < until) {
      for (const img of document.querySelectorAll('#hero-book .hero-leaf img')) if (oldSet.has(img.src)) seen.push(img.src)
      if (otherOld) {
        const wrap = [...document.querySelectorAll('.series-card-wrap')].find((one) => one.textContent.includes('Other Book'))
        for (const img of wrap?.querySelectorAll('.tome-page img') ?? []) if (img.src === otherOld) seen.push(img.src)
      }
      await new Promise((done) => setTimeout(done, 25))
    }
    return [...new Set(seen)]
  }, { old: arabic, otherOld: otherArabic })
  ok(seenOld.length === 0, `after English is chosen the kept Arabic picture of Home is not shown while the new one is made (${seenOld.length})`)
  const fresh = await page.waitForFunction((old) => {
    const img = document.querySelector('#hero-book .is-turning img')
    return img && img.src && !old.includes(img.src) && img.naturalWidth > 0
  }, arabic, { timeout: 6000 }).then(() => true, () => false)
  ok(fresh && await app.evaluate(() => globalThis.__askedLanguages.includes('en')), 'and then the open book shows its English picture')
  await otherCard.locator('.tome-book').hover()
  const otherFresh = await page.waitForFunction((otherOld) => {
    const wrap = [...document.querySelectorAll('.series-card-wrap')].find((one) => one.textContent.includes('Other Book'))
    const img = wrap?.querySelector('.tome-page img')
    return !!img && !!img.src && img.src !== otherOld && img.naturalWidth > 0
  }, otherArabic, { timeout: 6000 }).then(() => true, () => false)
  ok(otherFresh, 'and the page under the other cover is made in English too')

  // An Arabic novel opened while English is chosen: its Translate button works.
  await goHome(page)
  await page.locator('.series-card:has-text("منارة الخليج")').first().click()
  await page.waitForSelector('[data-testid=novel-work]')
  await page.click('[data-testid=novel-work] [data-chapter="1"]')
  await page.waitForSelector('.novel-chunk [data-n]')
  const ready = await page.waitForFunction(() => !document.querySelector('#translate')?.disabled, null, { timeout: 4000 }).then(() => true, () => false)
  ok(ready, 'with English chosen an Arabic novel can be translated')
  if (ready) await page.keyboard.press('t')
  const told = await page.waitForFunction(() => document.querySelector('.novel-chunk [data-n]')?.lang === 'en', null, { timeout: 15_000 }).then(() => true, () => false)
  ok(told && /Chapter 1/.test(await page.textContent('.novel-chapter .novel-title').catch(() => '')), 'and pressing T brings the chapter in English')

  // The book of names while the language changes: no name of the old language under the new heading.
  await page.evaluate(async () => {
    await window.mangaShelf.setTranslatePrefs({ language: 'ar' })
    await window.mangaShelf.setWorkName('Road', 'Tokio', 'توكيو', 'ar')
    await window.mangaShelf.setWorkName('Road', 'Tokio', 'Tokio', 'en')
  })
  await goHome(page)
  await page.locator('.series-card:has-text("Road")').first().click()
  await page.waitForSelector('[data-testid=names-book] .novel-name')
  ok((await page.locator('#names-title').textContent()) === 'Names in Arabic', 'the names book shows the names of the language chosen')
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('novel:names')
    ipcMain.handle('novel:names', async (_event, work, language) => {
      await new Promise((done) => setTimeout(done, 600))
      return language === 'en' ? [{ name: 'Tokio', written: 'Tokio' }] : [{ name: 'Tokio', written: 'توكيو' }]
    })
  })
  await page.evaluate(() => window.mangaShelf.setTranslatePrefs({ language: 'en' }))
  await page.waitForTimeout(120)
  const during = await page.evaluate(() => ({
    title: document.querySelector('#names-title')?.textContent ?? null,
    rows: [...document.querySelectorAll('[data-testid=names-book] .novel-name:not(.is-new)')].map((row) => `${row.querySelector('bdi').textContent} ${row.querySelector('input').value}`)
  }))
  ok(during.rows.length === 0, `while the English book is on its way no Arabic name stands under its heading (${JSON.stringify(during)})`)
  await page.waitForFunction(() => document.querySelector('#names-title')?.textContent === 'Names in English' && document.querySelector('[data-testid=names-book] .novel-name:not(.is-new) input')?.value === 'Tokio', null, { timeout: 5000 })
  ok((await page.locator('[data-testid=names-book] .novel-name:not(.is-new) input').inputValue()) === 'Tokio', 'and then the English book stands there')
} catch (error) {
  ok(false, error.message.split('\n')[0])
} finally {
  await app?.close().catch(() => {})
}
ok(errors.length === 0, `no page errors (${errors.join('; ')})`)
