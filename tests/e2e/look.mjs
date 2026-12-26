// The look of the app: a design is put on at once and is there after a restart, the app goes with Windows, any colour can be chosen, what went
// wrong stays red, a page that is read stays on black, and no picture of the window is ever drawn in another design.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { drawPng, makeZip } from './fixtures.mjs'
import { goHome, launchApp, openSettings, ROOT, shot } from './harness.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const BASE = resolve(ROOT, '.tmp/look-suite'), DATA = join(BASE, 'userdata'), FRAMES = resolve(import.meta.dirname, 'first-frames.cjs')
rmSync(BASE, { recursive: true, force: true }); mkdirSync(DATA, { recursive: true })
const now = Date.now()
/** A work with a green cover, one with a blue one whose folder is gone, and one that is nearly white. */
const make = (id, title, paint) => {
  const rootPath = join(BASE, 'books', id); mkdirSync(rootPath, { recursive: true })
  writeFileSync(join(rootPath, 'Chapter 1.cbz'), makeZip([1, 2, 3, 4].map((n) => ({ name: `${n}.png`, data: drawPng(300, 450, paint) }))))
  return { id, title, rootPath, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: now, chapters: [{ key: '1', number: 1, label: 'Chapter 1', file: 'Chapter 1.cbz', kind: 'zip', pageCount: 4, widePages: [], variants: [] }] }
}
const series = [make('green', 'Green Door', (x, y) => [30, 170 - y / 8, 60 + x / 10]), make('gone', 'Lost Boat', (x) => [40, 60, 150 + x / 6]), make('pale', 'Pale Road', (x, y) => [250, 246 - y / 40, 235])]
rmSync(series[1].rootPath, { recursive: true, force: true })
writeFileSync(join(DATA, 'library.json'), JSON.stringify({ version: 1, series, progress: { green: { chapterKey: '1', page: 2, variant: null, updatedAt: now - 60_000 }, pale: { chapterKey: '1', page: 3, variant: null, updatedAt: now - 120_000 } }, read: {}, bookmarks: {}, readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 }, followed: [], news: [], generation: 1, seriesCount: 3 }))
writeFileSync(join(DATA, 'settings.json'), JSON.stringify({ autoLookupOnline: false, autoUpdate: false }))

let app, page
const start = async (env = {}) => {
  ;({ app, page } = await launchApp({ userData: DATA, preload: [FRAMES], env: { MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_CALENDAR_OFF: '1', MANGA_SHELF_ACCENT: '#0078d4', ...env } }))
  page.setDefaultTimeout(12_000)
  await page.waitForSelector('.lead')
}
const value = (name) => page.evaluate((name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim(), name)
const ground = () => page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)
const kept = () => JSON.parse(readFileSync(join(DATA, 'settings.json'), 'utf8')).look
const until = async (check, ms = 6000) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise((done) => setTimeout(done, 60))) { try { if (await check()) return true } catch { /* not yet */ } } return false }
const windowSays = () => app.evaluate(({ BrowserWindow, nativeTheme }) => ({ ground: BrowserWindow.getAllWindows()[0].getBackgroundColor().toLowerCase(), frame: nativeTheme.themeSource }))
const corners = () => app.evaluate(() => [...globalThis.corners])
const pressed = (part) => page.locator(`[data-testid=${part}]`).getAttribute('aria-pressed').then((said) => said === 'true')
const INK = 'rgb(8, 9, 11)', WHITE = 'rgb(245, 246, 248)', PAPER = 'rgb(244, 238, 226)', NIGHT = 'rgb(8, 13, 26)'

/* ---------- a design ---------- */
await start()
ok(await ground() === INK && kept() === undefined, 'whoever chose nothing has Ink')
await openSettings(page, 'look')
ok(await page.locator('.look-design').count() === 8 && await pressed('design-ink'), 'the settings show eight designs, and Ink is on')
const shown = await page.locator('.look-shot').evaluateAll((all) => all.map((one) => getComputedStyle(one.querySelector('svg')).backgroundColor))
ok(shown[0] === INK && shown[1] === WHITE && shown[2] === PAPER && shown[4] === NIGHT, 'each picture has the colours of its own design')
await page.click('[data-testid=design-white]')
ok(await ground() === WHITE && await pressed('design-white') && !(await pressed('design-ink')), 'one press puts another one on, at once')
ok(await until(() => kept()?.design === 'white'), 'and it is kept')
ok(await until(async () => { const { ground, frame } = await windowSays(); return ground === '#f5f6f8' && frame === 'light' }), 'the window behind the page and its frame go with it')
ok(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme) === 'light', 'what Windows draws in the page is light as well')
await shot(page, 'look-settings')
await app.close()

/* ---------- a new start ---------- */
await start()
await page.waitForTimeout(800)
const first = await corners()
ok(first[0] === 'window #f5f6f8' && !first.includes('#08090b') && !first.includes('#ffffff') && !first.includes('#000000'), `after a restart White is there from the first picture on (${first.join(', ')})`)
ok(await ground() === WHITE, 'and stays')
ok(await page.locator('.card-missing').first().evaluate((one) => getComputedStyle(one).color).then((colour) => { const [r, g, b] = colour.match(/\d+/g).map(Number); return r > 170 && g < 60 && b < 70 }), 'a work whose folder is gone says so in red')
await page.waitForSelector('.is-there .pic-no')
const number = await page.evaluate(() => getComputedStyle(document.querySelector('.is-there .pic-no')).backgroundBlendMode)
ok(number.includes('color-burn'), `numbers in pictures get shade on white (${number})`)
await shot(page, 'look-home')

/* ---------- while reading ---------- */
await page.click('#resume'); await page.waitForSelector('#reader .reader-viewport')
const reading = await page.evaluate(() => {
  const of = (part, name) => getComputedStyle(document.querySelector(part))[name]
  return { around: of('.reader', 'backgroundColor'), words: of('.reader-viewport', 'color'), bar: of('.reader-bottom', 'backgroundColor'), dim: getComputedStyle(document.querySelector('.reader-viewport')).getPropertyValue('--surface').trim() }
})
ok(reading.around === 'rgb(0, 0, 0)' && reading.words === 'rgb(244, 245, 247)' && reading.dim === '#14161b', 'around a page that is read it stays black, with light words')
ok(reading.bar === 'rgb(255, 255, 255)', 'the bars of the reader are white like the design')
await shot(page, 'look-reader')
await goHome(page)

/* ---------- a colour ---------- */
await openSettings(page, 'look')
const red = await value('--red'), own = await value('--accent')
await page.click('[data-testid=colour-yellow]')
ok(await until(() => kept()?.colour === '#f2c230') && await value('--accent') !== own, 'one of eight colours')
const typed = page.locator('[data-testid=colour-own]')
await typed.fill('#12ab')
ok(await value('--accent') !== '#12ab', 'half a colour is none')
await typed.fill('#ffff00')
ok(await until(() => kept()?.colour === '#ffff00' && kept()?.own === '#ffff00'), 'one of the person’s own, typed')
const mark = await value('--accent'), contrast = await page.evaluate(([a, b]) => {
  const light = (hex) => { const [r, g, b] = [1, 3, 5].map((at) => { const part = parseInt(hex.slice(at, at + 2), 16) / 255; return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
  const [dark, bright] = [light(a), light(b)].sort((x, y) => x - y); return (bright + 0.05) / (dark + 0.05)
}, [mark, '#f5f6f8'])
ok(contrast >= 3, `yellow on white is made dark enough to be seen (${mark}, ${contrast.toFixed(1)} : 1)`)
ok(await value('--red') === red, 'what went wrong keeps its red')
await page.click('[data-testid=colour-windows]')
ok(await until(() => kept()?.colour === 'windows') && await value('--accent') === '#0078d4', 'the colour of Windows')
await page.click('[data-testid=colour-work]')
const work = await value('--accent'), [r, g, b] = [1, 3, 5].map((at) => parseInt(work.slice(at, at + 2), 16))
ok(await until(() => kept()?.colour === 'work') && g > r && g > b, `the colour of the picture on Home, which is green (${work})`)
ok(kept().own === '#ffff00' && await typed.inputValue() === '#ffff00', 'the own colour is still in its field')
await page.click('[data-testid=design-night]')
ok(await until(() => kept()?.design === 'night' && kept().colour === 'design') && await value('--accent') === '#4da3ff', 'a design comes with its own colour, as its picture shows')

/* ---------- with Windows ---------- */
const windowsIs = (mode) => app.evaluate(({ nativeTheme }, mode) => { nativeTheme.themeSource = mode }, mode)
await page.click('[data-testid=look-follow]')
ok(await until(() => kept()?.follow === true) && await until(async () => (await windowSays()).frame === 'system'), 'the same as Windows')
ok(await page.locator('[data-testid=look-light] .look-design').count() === 2 && await page.locator('[data-testid=look-dark] .look-design').count() === 6, 'a design for light and one for dark can be chosen')
await page.click('[data-testid=design-paper]')
await page.click('[data-testid=design-night]')
ok(await until(() => kept()?.light === 'paper' && kept().dark === 'night'), 'both are kept')
await windowsIs('light')
ok(await until(async () => await ground() === PAPER && (await windowSays()).ground === '#f4eee2'), 'Windows turns light, and the app is Paper')
await windowsIs('dark')
ok(await until(async () => await ground() === NIGHT && (await windowSays()).ground === '#080d1a'), 'Windows turns dark, and the app is Night')
await goHome(page)
await app.close()
await start()
await page.waitForTimeout(500)
const second = await corners(), dark = await app.evaluate(({ nativeTheme }) => nativeTheme.shouldUseDarkColors)
ok(second[0] === (dark ? 'window #080d1a' : 'window #f4eee2') && await ground() === (dark ? NIGHT : PAPER) && !second.includes('#08090b') && !second.includes('#ffffff'), `after a restart it is what Windows is, from the first picture on (${second.join(', ')})`)

/* ---------- a contrast theme ---------- */
await page.emulateMedia({ forcedColors: 'active' })
ok(await until(async () => await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()) === '#08090b' && !await page.evaluate(() => document.documentElement.hasAttribute('data-flow'))), 'a contrast theme of Windows comes before every design')
await page.emulateMedia({ forcedColors: 'none' })
ok(await until(async () => await ground() === (dark ? NIGHT : PAPER)), 'and the design comes back after it')
await app.close()

/* ---------- the pages of the first day ---------- */
/** How far two colours stand apart, as WCAG counts it. */
const bright = (colour) => { const [r, g, b] = colour.match(/[\d.]+/g).map((part) => (part / 255 <= 0.03928 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
const apart = (one, other) => { const [dark, light] = [bright(one), bright(other)].sort((a, b) => a - b); return (light + 0.05) / (dark + 0.05) }
const NEW = join(BASE, 'new')
mkdirSync(NEW, { recursive: true })
for (const design of ['ink', 'white', 'paper', 'sakura']) {
  writeFileSync(join(NEW, 'settings.json'), JSON.stringify({ autoLookupOnline: false, autoUpdate: false, look: { design } }))
  ;({ app, page } = await launchApp({ userData: NEW, env: { MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_CALENDAR_OFF: '1' } }))
  await page.waitForSelector('[data-testid=first-day]')
  const [words, balloon, title, under] = await page.evaluate(() => { const of = (selector) => getComputedStyle(document.querySelector(selector)); return [of('.first-day-book text').fill, of('.first-day-book .balloon').fill, of('#hero-title').color, of('html').backgroundColor] })
  ok(apart(words, balloon) > 7 && apart(title, under) > 7, `${design}: the words of the first page can be read, those in its book too (${apart(words, balloon).toFixed(1)} and ${apart(title, under).toFixed(1)} to 1)`)
  await app.close()
}
