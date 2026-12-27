// Back from a work, one comes to where one was: at the same place in a long library, with the work on the screen.
// Works are made here, under .tmp/ways-back.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { launchApp, ROOT, shot, SLOW } from './harness.mjs'
import { drawPng, makeZip } from './fixtures.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const nap = (ms) => new Promise((done) => setTimeout(done, ms))
const BASE = resolve(ROOT, '.tmp/ways-back')
rmSync(BASE, { recursive: true, force: true })
const picture = drawPng(200, 300, (x, y) => ((x >> 5) + (y >> 5)) % 2 ? [40, 90, 160] : [240, 240, 240])
const cbz = makeZip([{ name: '001.png', data: picture }, { name: '002.png', data: picture }])
const day = 86_400_000

async function open(count) {
  const userData = join(BASE, `userdata-${count}`)
  mkdirSync(userData, { recursive: true })
  const series = Array.from({ length: count }, (_, index) => {
    const rootPath = join(BASE, 'works', `Work ${String(index + 1).padStart(3, '0')}`)
    mkdirSync(rootPath, { recursive: true })
    for (const n of [1, 2]) writeFileSync(join(rootPath, `Chapter ${n}.cbz`), cbz)
    return { id: `w${index}`, title: `Work ${String(index + 1).padStart(3, '0')}`, rootPath, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: Date.now() - (index + 1) * day, chapters: [1, 2].map((n) => ({ key: String(n), number: n, label: `Chapter ${n}`, file: `Chapter ${n}.cbz`, kind: 'zip', pageCount: 2, widePages: [], variants: [] })) }
  })
  const progress = Object.fromEntries(series.map(({ id }, index) => [id, { chapterKey: '1', page: 1, variant: null, updatedAt: Date.now() - (index + 1) * day }]))
  writeFileSync(join(userData, 'library.json'), JSON.stringify({ version: 1, series, progress, read: {}, bookmarks: {}, followed: [], news: [], readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 }, generation: 1, seriesCount: count }))
  writeFileSync(join(userData, 'settings.json'), JSON.stringify({ autoLookupOnline: false, autoUpdate: false, enhanceWhileReading: false }))
  const { app, page } = await launchApp({ userData, env: { MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_CALENDAR_OFF: '1', MANGA_SHELF_FIRST_ROUND_MS: '60000' } })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1366, 728))
  await page.waitForSelector('.tome')
  return { app, page }
}

for (const count of [20, 60, 200]) {
  const { app, page } = await open(count)
  await nap(1200)
  const card = (n) => page.locator('#collection .tome:not(.is-add)').nth(n)
  const WAYS = {
    'the button “Library”': async (n) => { await card(n).locator('.series-card').click(); await page.waitForSelector('#shelf-title'); await nap(400); await page.locator('button').filter({ hasText: 'Library' }).first().click() },
    Escape: async (n) => { await card(n).locator('.series-card').click(); await page.waitForSelector('#shelf-title'); await nap(400); await page.keyboard.press('Escape') },
    'the back button of the mouse': async (n) => { await card(n).locator('.series-card').click(); await page.waitForSelector('#shelf-title'); await nap(400); await page.evaluate(() => window.dispatchEvent(new MouseEvent('mouseup', { button: 3, bubbles: true, cancelable: true }))) }
  }
  for (const [name, go] of Object.entries(WAYS)) for (const n of [count - 1, Math.floor(count * 0.6)]) {
    await page.evaluate(() => scrollTo(0, 0))
    await nap(150)
    await card(n).scrollIntoViewIfNeeded()
    await nap(300)
    const key = await card(n).locator('.series-card').getAttribute('data-focus-key')
    const was = await page.evaluate(() => Math.round(scrollY))
    await go(n)
    await page.waitForSelector('#library-title')
    await nap(700)
    const now = await page.evaluate((focus) => { const box = document.querySelector(`[data-focus-key="${focus}"]`).getBoundingClientRect(); return { at: Math.round(scrollY), seen: box.bottom > 0 && box.top < innerHeight, whole: document.documentElement.dataset.whole !== undefined, tall: document.documentElement.scrollHeight } }, key)
    // On a slow machine covers still come in, and the rows above find their height only then.
    ok(Math.abs(now.at - was) <= (SLOW > 1 ? 300 : 2) && now.seen && !now.whole, `${count} works, ${name}, work ${n + 1}: back at ${now.at}, left at ${was}`)
  }
  // Near the top, where pictures find their size only after the page was drawn.
  await page.evaluate(() => scrollTo(0, 180))
  await nap(400)
  const left = await page.evaluate(() => ({ at: Math.round(scrollY), title: Math.round(document.querySelector('#library-title').getBoundingClientRect().top) }))
  await page.click('[data-testid=topbar-settings]')
  await page.waitForSelector('[data-testid=settings-library]')
  await nap(400)
  await page.keyboard.press('Escape')
  await page.waitForSelector('#library-title')
  await nap(1300)
  const again = await page.evaluate(() => ({ at: Math.round(scrollY), title: Math.round(document.querySelector('#library-title').getBoundingClientRect().top) }))
  ok(Math.abs(again.at - left.at) <= 2 && Math.abs(again.title - left.title) <= 2, `${count} works, out of the settings: back at ${again.at}, left at ${left.at}`)
  if (count === 60) {
    // Out of the reader the work stands in front of all others: that is where one looks for it.
    await card(count - 1).scrollIntoViewIfNeeded()
    await nap(300)
    const title = (await card(count - 1).innerText()).match(/Work \d+/)[0]
    await card(count - 1).locator('.tome-book').click()
    await page.waitForSelector('#reader')
    await nap(900)
    await page.keyboard.press('Escape')
    await page.waitForSelector('#library-title')
    await nap(700)
    ok(await page.evaluate((name) => { const card = [...document.querySelectorAll('#collection .tome')].find((entry) => entry.innerText.includes(name)); const box = card.getBoundingClientRect(); return box.bottom > 0 && box.top < innerHeight }, title), 'out of the reader the work is on the screen, wherever it stands now')
    await shot(page, 'ways-back-60')
    // What is far away is left out again, and the page stays as long as it was.
    const tall = await page.evaluate(() => { scrollTo(0, 0); return document.documentElement.scrollHeight })
    await nap(500)
    ok(await page.evaluate(() => document.documentElement.scrollHeight) === tall, 'the page keeps its length while the library is out of sight')
  }
  await app.close()
}
