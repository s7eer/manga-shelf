// A design of one's own: made from one of the eight, changed part by part, taken back, shared as a line of text, deleted, and there after a restart,
// also with Windows. Colours that could not be read are moved, and a page that is read has the surroundings somebody chose.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { drawPng, makeZip } from './fixtures.mjs'
import { goHome, launchApp, openSettings, ROOT, shot } from './harness.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const BASE = resolve(ROOT, '.tmp/look-own-suite'), DATA = join(BASE, 'userdata'), FRAMES = resolve(import.meta.dirname, 'first-frames.cjs')
rmSync(BASE, { recursive: true, force: true }); mkdirSync(DATA, { recursive: true })
const now = Date.now()
const make = (id, title, paint) => {
  const rootPath = join(BASE, 'books', id); mkdirSync(rootPath, { recursive: true })
  writeFileSync(join(rootPath, 'Chapter 1.cbz'), makeZip([1, 2, 3, 4].map((n) => ({ name: `${n}.png`, data: drawPng(300, 450, paint) }))))
  return { id, title, rootPath, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: now, chapters: [{ key: '1', number: 1, label: 'Chapter 1', file: 'Chapter 1.cbz', kind: 'zip', pageCount: 4, widePages: [], variants: [] }] }
}
const series = [make('green', 'Green Door', (x, y) => [30, 170 - y / 8, 60 + x / 10]), make('pale', 'Pale Road', (x, y) => [250, 246 - y / 40, 235])]
writeFileSync(join(DATA, 'library.json'), JSON.stringify({ version: 1, series, progress: { green: { chapterKey: '1', page: 2, variant: null, updatedAt: now - 60_000 }, pale: { chapterKey: '1', page: 3, variant: null, updatedAt: now - 120_000 } }, read: {}, bookmarks: {}, readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 }, followed: [], news: [], generation: 1, seriesCount: 2 }))
writeFileSync(join(DATA, 'settings.json'), JSON.stringify({ autoLookupOnline: false, autoUpdate: false }))

let app, page
const start = async () => {
  ;({ app, page } = await launchApp({ userData: DATA, preload: [FRAMES], env: { MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_CALENDAR_OFF: '1', MANGA_SHELF_ACCENT: '#0078d4' } }))
  page.setDefaultTimeout(12_000)
  await page.waitForSelector('.lead')
}
const until = async (check, ms = 6000) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise((done) => setTimeout(done, 60))) { try { if (await check()) return true } catch { /* not yet */ } } return false }
const value = (name, part = ':root') => page.evaluate(([name, part]) => getComputedStyle(document.querySelector(part)).getPropertyValue(name).trim(), [name, part])
const kept = () => JSON.parse(readFileSync(join(DATA, 'settings.json'), 'utf8')).look
const mine = (at = 0) => kept()?.mine?.[at]
const at = (id) => page.locator(`[data-testid=${id}]`)
const press = (id) => at(id).click()
const owns = () => at('design-own').count()
const copied = () => app.evaluate(() => globalThis.__clipboard.text)
const copy = (text) => app.evaluate((_electron, text) => { globalThis.__clipboard.text = text }, text)

/* ---------- making one ---------- */
await start()
await openSettings(page, 'look')
ok(await at('make-mine').count() === 1 && await at('look-mine').count() === 0 && await page.locator('.look-part').count() === 0, 'whoever takes one of the eight sees no fields')
await press('design-night')
const before = await page.evaluate(() => ['--bg', '--surface', '--raised', '--text', '--muted', '--accent', '--leaf'].map((name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim()).join())
await press('make-mine')
ok(await until(() => mine()?.from === 'night' && kept().design === mine().id) && await owns() === 1 && await at('own-name').inputValue() === 'My Night', '"Make it mine" puts a copy behind the eight, and it is on')
ok(await page.evaluate(() => ['--bg', '--surface', '--raised', '--text', '--muted', '--accent', '--leaf'].map((name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim()).join()) === before, 'which looks like the one it is made from')
ok(await at('own-undo').isDisabled() && await at('own-reset').isDisabled() && await at('own-cards-auto').getAttribute('aria-pressed') === 'true', 'nothing is changed in it, and what can be worked out is "Auto"')
await at('own-name').fill('ليل البحر'); await at('own-name').press('Enter')
ok(await until(() => mine()?.name === 'ليل البحر'), 'its name can be changed')

/* ---------- changing it ---------- */
await at('own-ground').fill('#2a1048')
ok(await value('--bg') === '#2a1048' && await value('--surface') !== '#111a2e', 'another ground is seen at once, and the cards go with it')
ok(await until(() => mine()?.ground === '#2a1048'), 'and it is kept')
await press('own-second-on'); await at('own-second').fill('#06324d')
ok(await until(() => mine()?.second === '#06324d') && (await value('--flow')).startsWith('linear-gradient') && await page.evaluate(() => document.documentElement.hasAttribute('data-flow')), 'two colours flow into each other')
await at('own-cards').fill('#30205a')
ok(await until(() => mine()?.cards === '#30205a') && await value('--surface') === '#30205a' && await at('own-cards-auto').getAttribute('aria-pressed') === 'false', 'cards of their own colour')
await press('own-cards-auto')
ok(await until(() => mine()?.cards === undefined) && await value('--surface') !== '#30205a', '"Auto" takes them back')
await at('own-words').fill('#2b1149')
ok(await until(() => mine()?.words === '#2b1149') && await value('--text') !== '#2b1149' && await page.locator('.look-part', { hasText: 'Words' }).locator('.look-moved').count() === 1, `words nobody could read are moved, and it says so (${await value('--text')})`)
await at('own-words').blur()
ok(await at('own-words').inputValue() === await value('--text'), 'the field shows the colour that came out of it')
await press('own-words-auto'); await page.waitForTimeout(600)
ok(mine().words === undefined, 'and "Auto" stays')
await at('own-words').fill('#ffeecc'); await press('own-words-auto'); await page.waitForTimeout(600)
ok(mine().words === undefined && await value('--text') !== '#ffeecc', 'also when it is pressed at once')
await at('own-fresh').fill('#00e5ff')
ok(await until(() => mine()?.fresh === '#00e5ff') && await value('--leaf') === '#00e5ff', 'the mark of new chapters')
await press('colour-pink')
ok(await until(() => mine()?.place === '#f268ab') && kept().colour === 'design' && await value('--accent') === '#f268ab', 'the colour of the place belongs to the design')
await press('own-corners-round'); await press('own-numbers-place')
ok(await until(() => mine()?.corners === 'round' && mine().numbers === 'place') && await value('--r-press') === '12px', 'corners and large numbers')
await shot(page, 'look-own-settings')
await goHome(page)
await page.waitForSelector('.is-there .pic-no')
ok(await page.locator('.is-there .pic-no').first().evaluate((one) => [getComputedStyle(one).backgroundImage, getComputedStyle(one).color].join()) === 'none,rgb(242, 104, 171)', 'the numbers on Home have the colour of the place')
await shot(page, 'look-own-home')

/* ---------- round a page ---------- */
const reader = async () => {
  await page.click('#resume'); await page.waitForSelector('#reader .reader-viewport')
  const found = await page.evaluate(() => { const of = (part) => getComputedStyle(document.querySelector(part)); return { ground: of('.reader').backgroundColor, flow: of('.reader').backgroundImage, words: of('.reader-viewport').color, accent: of('.reader-viewport').getPropertyValue('--accent').trim() } })
  await goHome(page)
  return found
}
const black = await reader()
ok(black.ground === 'rgb(0, 0, 0)' && black.flow === 'none' && black.words === 'rgb(244, 245, 247)' && black.accent === '#f268ab', 'round a page it is black until somebody changes it')
await openSettings(page, 'look'); await press('own-around-ground'); await until(() => mine()?.around === 'ground'); await goHome(page)
ok((await reader()).flow.startsWith('linear-gradient'), 'or the ground of the design')
await openSettings(page, 'look'); await page.locator('[aria-label="Round a page"] button').nth(2).click(); await at('own-around').fill('#ffe0cc'); await until(() => mine()?.around === '#ffe0cc'); await goHome(page)
const light = await reader()
ok(light.ground === 'rgb(255, 224, 204)' && Number(light.words.match(/\d+/)[0]) < 90, `or a colour of its own, with words that can be read on it (${light.words})`)

/* ---------- back ---------- */
await openSettings(page, 'look')
const steps = async () => { const was = JSON.stringify(mine()); await press('own-undo'); await until(() => JSON.stringify(mine()) !== was) }
await steps()
ok(mine().around !== '#ffe0cc', `"Undo" takes the last step back (${mine().around})`)
const all = JSON.stringify(mine())
await press('own-reset')
ok(await until(() => mine()?.ground === '#080d1a' && mine().second === undefined && mine().corners === undefined && mine().name === 'ليل البحر') && await value('--bg') === '#080d1a', '"Back to Night" takes all of them back, and leaves its name')
await press('own-undo')
ok(await until(() => JSON.stringify(Object.entries(mine()).sort()) === JSON.stringify(Object.entries(JSON.parse(all)).sort())), 'which can be undone as well')

/* ---------- sharing ---------- */
await press('own-copy')
ok(await until(async () => /^manga-shelf-design name=\S+ from=night ground=2a1048 /.test(await copied())) && !(await copied()).includes('\n'), `"Copy" makes one line of text (${await copied()})`)
await press('paste-design')
ok(await until(() => kept()?.mine?.length === 2) && mine(1).ground === '#2a1048' && mine(1).name === 'ليل البحر 2' && kept().design === mine(1).id, '"Paste a design" adds it, under a free name, and puts it on')
for (const text of ['Have you seen this?', 'manga-shelf-design name=A from=ink ground=000000 words=url(http://127.0.0.1/x)', 'manga-shelf-design name=A from=ink ground=000000 __proto__=111111']) {
  await copy(text); await press('paste-design')
  ok(await until(async () => await at('look-said').textContent() === 'What you copied is not a design.') && kept().mine.length === 2, `no design: ${text.slice(0, 70)}`)
}
for (let count = 2; count < 12; count++) { await copy(`manga-shelf-design name=Copy from=paper ground=ffe6d9 place=d6336c`); await press('paste-design'); await until(() => kept().mine.length === count + 1) }
ok(kept().mine.length === 12 && await owns() === 12, 'up to twelve')
await press('paste-design')
ok(await until(async () => await at('look-said').textContent() === 'You can have up to 12 designs.') && kept().mine.length === 12, 'and no more')
await press('design-ink')
ok(await at('make-mine').isDisabled(), 'also not by a copy')

/* ---------- deleting ---------- */
await at('design-own').nth(1).click(); await until(() => kept().design === mine(1).id)
const gone = mine(1).id
await press('own-delete')
ok(await until(() => kept().mine.length === 11 && kept().design === 'night') && await value('--bg') === '#080d1a', 'the one that is on is deleted, and the one it came from is on')
await page.locator('[data-testid=notice-action]', { hasText: 'Undo' }).last().click()
ok(await until(() => mine(1)?.id === gone && kept().design === gone && kept().mine.length === 12) && await value('--bg') !== '#080d1a', '"Undo" brings it back to its place')

/* ---------- with Windows, and after a restart ---------- */
await press('look-follow')
await page.locator('[data-testid=look-light] [data-testid=design-own]').first().click()
ok(await until(() => kept().follow && mine(2).id === kept().light), 'one of them for the time Windows is light')
await page.locator('[data-testid=look-dark] [data-testid=design-own]').first().click()
await until(() => kept().dark === mine(0).id)
await app.evaluate(({ nativeTheme }) => { nativeTheme.themeSource = 'light' })
ok(await until(async () => await value('--bg') === '#ffe6d9') && await at('own-name').inputValue() === 'Copy', 'Windows turns light: the light one is on, and open to be changed')
await app.evaluate(({ nativeTheme }) => { nativeTheme.themeSource = 'dark' })
ok(await until(async () => (await value('--flow')).startsWith('linear-gradient')), 'Windows turns dark: the dark one')
await press('look-follow'); await at('design-own').first().click()
await until(() => !kept().follow && kept().design === mine(0).id)
await app.close()
await start()
await page.waitForTimeout(800)
const frames = await app.evaluate(() => globalThis.corners.slice(1))
/** The two colours meet in the corner; without a graphics card it is drawn one step beside it for a moment. */
const isMine = (frame) => [0x07, 0x31, 0x4d].every((wanted, at) => Math.abs(parseInt(frame.slice(1 + at * 2, 3 + at * 2), 16) - wanted) < 6)
ok((await value('--flow')).startsWith('linear-gradient') && await value('--r-press') === '12px', 'after a restart it is on again')
ok(frames.length > 0 && frames.every(isMine), `with both of its colours from the first picture on (${frames.join(', ')})`)
await app.close()
