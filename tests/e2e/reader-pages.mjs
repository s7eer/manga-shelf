// The pages themselves: files that end too soon or were away for a moment, and PDFs made by scanners. Everything is made
// here, most pictures in the window of the app. `node tests/e2e/reader-pages.mjs cut mend` runs only those parts; MANGA_SHELF_BUILT=<folder of an
// older build> shows which of them that one fails.
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { makePdf, SCANS } from '../fixtures/scans.mjs'
import { drawPng } from './fixtures.mjs'
import { launchApp, ROOT, shot } from './harness.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const nap = (ms) => new Promise((done) => setTimeout(done, ms))
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => from + index)
const BASE = resolve(ROOT, '.tmp/reader-pages')
const WORKS = join(BASE, 'works')
const OUT = join(BASE, 'pictures')
rmSync(BASE, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })

/* ---------- the app ---------- */
const errors = []
let running = null
/** The app with these works; `at` is where the first one was left, and it is opened there. */
async function open(works, { at, prefs = { mode: 'spread', fit: 'height', zoom: 1 }, size = [1300, 900], env = {}, settings = {} } = {}) {
  const userData = join(BASE, `userdata-${Math.random().toString(36).slice(2, 8)}`)
  mkdirSync(userData, { recursive: true })
  const progress = at ? { [works[0].id]: { page: 1, variant: null, updatedAt: Date.now(), ...at } } : {}
  writeFileSync(join(userData, 'library.json'), JSON.stringify({ version: 1, series: works, progress, read: {}, bookmarks: {}, followed: [], readerPrefs: prefs }))
  writeFileSync(join(userData, 'settings.json'), JSON.stringify({ autoLookupOnline: false, autoUpdate: false, ...settings }))
  const { app, page } = await launchApp({ userData, env: { MANGA_SHELF_PICTURES_TO: OUT, MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_CALENDAR_OFF: '1', ...env } })
  running = app
  page.on('pageerror', (error) => errors.push(error.message))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await app.evaluate(({ BrowserWindow }, box) => BrowserWindow.getAllWindows()[0].setContentSize(...box), size)
  if (at) { await page.click('#resume'); await shown(page) }
  return { app, page, userData, library: () => JSON.parse(readFileSync(join(userData, 'library.json'), 'utf8')) }
}
/** Pages are on screen, of a strip or of a spread, and nothing turns. */
const shown = (page) => page.waitForFunction(() => {
  const strip = [...document.querySelectorAll('.vpage img, .vpage canvas')], spread = [...document.querySelectorAll('#spread .page-button:not(.end-card)')]
  return (strip.length ? strip.every((picture) => picture.tagName === 'CANVAS' || (picture.complete && picture.naturalWidth)) : spread.length > 0 && spread.every((box) => box.querySelector('canvas, img'))) && !document.querySelector('.flip-leaf')
}, null, { timeout: 20000 })
/** The slider, let go of at a page. */
const goTo = async (page, number) => {
  await page.evaluate((value) => { const input = document.querySelector('.page-scrubber-input'); input.value = String(value); input.dispatchEvent(new Event('input')); input.dispatchEvent(new Event('change')) }, number)
  await nap(350)
  await shown(page)
}

/* ---------- pictures ---------- */
const TOP = [210, 40, 40], MIDDLE = [30, 150, 60], FOOT = [40, 70, 210]
/**
 * Pages with many lines, a red bar near the top, a green one in the middle and a blue one near the foot: what can be seen
 * of a picture is told by its bars. Encoded by the window, for no program here writes WebP.
 */
const draw = (page, type, width = 700, height = 1000) => page.evaluate(async ([type, width, height, bars]) => {
  const canvas = new OffscreenCanvas(width, height), context = canvas.getContext('2d')
  context.fillStyle = '#f5f5f2'; context.fillRect(0, 0, width, height)
  let seed = 7
  const next = (below) => (seed = (seed * 48271) % 2147483647) % below
  for (let count = 0; count < 260; count++) { context.lineWidth = 1 + next(4); context.strokeStyle = `rgb(${next(140)} ${next(140)} ${next(140)})`; context.beginPath(); context.arc(next(width), next(height), 8 + next(90), 0, 7); context.stroke() }
  bars.forEach((colour, index) => { context.fillStyle = `rgb(${colour})`; context.fillRect(0, height * [0.04, 0.48, 0.92][index], width, height * 0.04) })
  const bytes = new Uint8Array(await (await canvas.convertToBlob({ type, quality: 0.86 })).arrayBuffer())
  let text = ''; for (const byte of bytes) text += String.fromCharCode(byte)
  return btoa(text)
}, [type, width, height, [TOP, MIDDLE, FOOT]]).then((text) => Buffer.from(text, 'base64'))

/** Which bars of page `number` are painted in the window, what paints them, and whether it is the sheet that says it could not be shown. */
const seen = async (page, number) => {
  const box = await page.evaluate((number) => {
    const box = document.querySelector(`.page-button[data-page="${number}"], .vpage[data-page="${number}"]`)
    const picture = box?.querySelector('.page-host canvas') ?? box?.querySelector('img.source-reader-image')
    if (!picture) return null
    const { left, top, width, height } = box.getBoundingClientRect()
    return { left, top, width, height, sheet: picture.dataset?.unreadable === 'true', as: picture.tagName.toLowerCase() }
  }, number)
  if (!box) return { bars: 'nothing', sheet: false, as: 'nothing' }
  // The bars of the reader would lie over the page.
  const bars = (visibility) => page.evaluate((visibility) => { for (const bar of document.querySelectorAll('.reader-chrome, .reader-bottom')) bar.style.visibility = visibility }, visibility)
  await bars('hidden')
  await nap(60)
  const colours = await running.evaluate(async ({ BrowserWindow }, points) => {
    const window = BrowserWindow.getAllWindows()[0], image = await window.webContents.capturePage(), { width, height } = image.getSize(), bytes = image.toBitmap(), scale = width / window.getContentBounds().width
    return points.map(([x, y]) => { const at = (Math.min(height - 1, Math.max(0, Math.round(y * scale))) * width + Math.min(width - 1, Math.max(0, Math.round(x * scale)))) * 4; return [bytes[at + 2], bytes[at + 1], bytes[at]] })
  }, [0.06, 0.5, 0.94].map((at) => [box.left + box.width * 0.04, box.top + box.height * at]))
  await bars('')
  const there = [TOP, MIDDLE, FOOT].map((colour, index) => colours[index].every((value, channel) => Math.abs(value - colour[channel]) < 45))
  return { bars: ['top', 'middle', 'foot'].filter((_, index) => there[index]).join('+') || 'nothing', sheet: box.sheet, as: box.as }
}
/** The same, once it is `wanted` or after a while. */
const seenAs = async (page, number, wanted, ms = 9000) => {
  const end = Date.now() + ms
  for (;;) { const now = await seen(page, number); if (now.bars === wanted || Date.now() > end) return now; await nap(150) }
}

/** What stands at the foot of two pages that lie open together, small among all pages of the chapter: once both have their blue bar, or after a while. */
async function smallFeet(page, pages, ms) {
  await page.keyboard.press('g')
  const feet = () => page.evaluate((at) => [...document.querySelectorAll(at)].filter((image) => image.naturalWidth).map((image) => {
    const canvas = new OffscreenCanvas(image.naturalWidth, image.naturalHeight), context = canvas.getContext('2d')
    context.drawImage(image, 0, 0)
    return [...context.getImageData(canvas.width >> 1, Math.round(canvas.height * 0.94), 1, 1).data].slice(0, 3)
  }), `.all-pages-cell[aria-label="Pages ${pages}"] .mini img`)
  const isBlue = (colour) => colour.every((value, channel) => Math.abs(value - FOOT[channel]) < 45)
  let now = []
  for (const end = Date.now() + ms; Date.now() < end; await nap(150)) { now = await feet(); if (now.length === 2 && now.every(isBlue)) break }
  await page.keyboard.press('g')
  return { count: now.length, blue: now.filter(isBlue).length }
}

/** A series of chapters that are folders: `chapters` holds the files of each, [name, bytes] or just the bytes. */
function work(id, title, chapters, more = {}) {
  const rootPath = join(WORKS, id)
  chapters.forEach((files, index) => {
    const folder = join(rootPath, `Chapter ${index + 1}`)
    mkdirSync(folder, { recursive: true })
    files.forEach(([name, bytes]) => writeFileSync(join(folder, name), bytes))
  })
  return { id, title, rootPath, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: Date.now(), chapters: chapters.map((_, index) => ({ key: String(index + 1), number: index + 1, label: `Chapter ${index + 1}`, file: `Chapter ${index + 1}`, kind: 'images', variants: [] })), ...more }
}
const named = (number, ending) => `${String(number).padStart(3, '0')}.${ending}`
const without = (bytes, count) => bytes.subarray(0, bytes.length - count)

const parts = []
const part = (name, run) => parts.push([name, run])

let pictures = null
/** One picture of each kind, made in the window of the app. */
async function make() {
  if (pictures) return pictures
  const { app, page } = await open([work('blank', 'Blank', [[]])])
  const [jpeg, png, webp] = await Promise.all(['image/jpeg', 'image/png', 'image/webp'].map((type) => draw(page, type)))
  await app.close()
  return (pictures = { jpeg, png, webp })
}

/* ---------- a file that lacks its end ---------- */
part('cut', async () => {
  const { jpeg, png, webp } = await make()
  const files = [
    ['a JPEG without its last 2 bytes', named(1, 'jpg'), without(jpeg, 2), 'top+middle+foot'], ['one without 300', named(2, 'jpg'), without(jpeg, 300), 'top+middle+foot'],
    ['a PNG without 300', named(3, 'png'), without(png, 300), 'top+middle+foot'], ['a WebP without 300', named(4, 'webp'), without(webp, 300), 'top+middle+foot'],
    ['half a JPEG', named(5, 'jpg'), without(jpeg, jpeg.length * 0.45 | 0), 'top+middle'], ['half a WebP', named(6, 'webp'), without(webp, webp.length * 0.45 | 0), 'top+middle'],
    ['a WebP called .jpg', named(7, 'jpg'), without(webp, 300), 'top+middle+foot'], ['a whole JPEG', named(8, 'jpg'), jpeg, 'top+middle+foot']
  ]
  const { app, page } = await open([work('cut', 'Cut Short', [files.map(([, name, bytes]) => [name, bytes])])], { at: { chapterKey: '1' }, prefs: { mode: 'single', fit: 'height', zoom: 1 } })
  for (const [index, [words, , , bars]] of files.entries()) {
    await goTo(page, index + 1)
    const now = await seenAs(page, index + 1, bars, 3000)
    ok(now.bars === bars && !now.sheet, `${words} is shown as far as it goes where pages are turned (${now.bars}${now.sheet ? ', the sheet' : ''})`)
    if (index === 4) await shot(page, 'reader-pages-cut')
  }
  await page.click('.reader-bottom [title="Vertical scroll"]')
  await page.waitForSelector('.vpage')
  for (const [index, [words, , , bars]] of files.entries()) {
    await goTo(page, index + 1)
    const now = await seenAs(page, index + 1, bars, 3000)
    ok(now.bars === bars && !now.sheet, `${words} too where it is scrolled (${now.bars}, ${now.as})`)
  }
  await page.click('.reader-bottom [title="Single page"]')
  await goTo(page, 1)
  await page.click('.page-button[data-page="1"]', { button: 'right' })
  await page.click('[data-testid=page-copy]')
  await page.waitForFunction(() => /Copied/.test(document.querySelector('[data-testid=notice]')?.textContent ?? ''), null, { timeout: 5000 }).catch(() => {})
  ok(/Copied/.test(await page.textContent('[data-testid=notice]').catch(() => '')), 'and it can be copied')
  await page.keyboard.press('Escape')
  await page.click('#home').catch(() => {})
  const pictured = await page.waitForFunction(() => [...document.querySelectorAll('.series-card-wrap .cover-art, .series-card-wrap img')].some((image) => image.naturalWidth > 0), null, { timeout: 12000 }).then(() => true, () => false)
  ok(pictured, 'a work whose first page is one of them has its cover')
  await app.close()
})

/* ---------- a file that is on its way, or was away ---------- */
part('mend', async () => {
  const { jpeg, png, webp } = await make()
  const half = (bytes) => without(bytes, bytes.length * 0.6 | 0)
  // Explorer gives a copy its whole length first, and fills it then.
  const filling = (bytes) => Buffer.concat([half(bytes), Buffer.alloc(bytes.length - half(bytes).length)])
  const files = [[named(1, 'jpg'), jpeg], [named(2, 'png'), png], [named(3, 'jpg'), half(jpeg)], [named(4, 'png'), filling(png)], [named(5, 'webp'), filling(webp)], [named(6, 'jpg'), Buffer.alloc(0)], ...range(7, 12).map((number) => [named(number, 'jpg'), jpeg])]
  const book = work('mend', 'On Its Way', [files, range(1, 12).map((number) => [named(number, 'jpg'), jpeg])])
  const folder = join(WORKS, 'mend', 'Chapter 1')
  const { app, page } = await open([book], { at: { chapterKey: '1', page: 3 }, env: { MANGA_SHELF_WATCH: 'off' } })
  await goTo(page, 3)
  ok((await seenAs(page, 3, 'top', 2000)).bars === 'top' && (await seen(page, 4)).bars === 'top', `of two pages that are still being copied the upper part is shown (${(await seen(page, 3)).bars}, ${(await seen(page, 4)).bars})`)
  const cut = await smallFeet(page, '3–4', 1500)
  writeFileSync(join(folder, named(3, 'jpg')), jpeg)
  writeFileSync(join(folder, named(4, 'png')), png)
  const [three, four] = [await seenAs(page, 3, 'top+middle+foot'), await seenAs(page, 4, 'top+middle+foot')]
  ok(three.bars === 'top+middle+foot' && four.bars === 'top+middle+foot', `once they are there they are shown whole, by themselves (${three.bars}, ${four.bars})`)
  const mended = await smallFeet(page, '3–4', 6000)
  ok(cut.count === 2 && cut.blue === 0 && mended.blue === 2, `and so they are among all pages of the chapter (${JSON.stringify(cut)}, then ${JSON.stringify(mended)})`)
  await goTo(page, 5)
  ok((await seen(page, 6)).sheet, 'a file without a single byte is a sheet that says so')
  await shot(page, 'reader-pages-sheet')
  await goTo(page, 1)
  writeFileSync(join(folder, named(5, 'webp')), webp)
  writeFileSync(join(folder, named(6, 'jpg')), jpeg)
  await goTo(page, 5)
  const [five, six] = [await seenAs(page, 5, 'top+middle+foot', 2500), await seenAs(page, 6, 'top+middle+foot', 2500)]
  ok(five.bars === 'top+middle+foot' && six.bars === 'top+middle+foot', `turned away from and back, both are whole (${five.bars}, ${six.bars})`)
  const shape = await page.evaluate(() => { const { width, height } = document.querySelector('.page-button[data-page="6"]').getBoundingClientRect(); return height / width })
  ok(Math.abs(shape - 1000 / 700) < 0.02, `and the one nobody knew the size of has its own shape (${shape.toFixed(2)})`)

  // A drive that sleeps: the whole folder is away while pages are turned.
  renameSync(folder, `${folder} away`)
  await goTo(page, 11)
  const away = await seen(page, 11)
  renameSync(`${folder} away`, folder)
  const back = await seenAs(page, 11, 'top+middle+foot')
  ok(away.sheet && back.bars === 'top+middle+foot', `a page whose drive was away comes by itself when it is back (${away.sheet ? 'the sheet' : away.bars}, then ${back.bars})`)

  // The same read downwards.
  await page.keyboard.press('n')
  await page.waitForFunction(() => document.querySelector('#reader-title')?.textContent === 'Chapter 2')
  const second = join(WORKS, 'mend', 'Chapter 2')
  writeFileSync(join(second, named(7, 'jpg')), half(jpeg))
  await page.click('.reader-bottom [title="Vertical scroll"]')
  await page.waitForSelector('.vpage')
  await goTo(page, 7)
  const part = await seenAs(page, 7, 'top', 2500)
  writeFileSync(join(second, named(7, 'jpg')), jpeg)
  const whole = await seenAs(page, 7, 'top+middle+foot')
  ok(part.bars === 'top' && whole.bars === 'top+middle+foot', `read downwards a page that is being copied fills up too (${part.bars}, then ${whole.bars})`)
  renameSync(second, `${second} away`)
  await goTo(page, 11)
  const gone = await seenAs(page, 11, 'nothing', 2500)
  renameSync(`${second} away`, second)
  await seenAs(page, 11, 'top+middle+foot')
  await nap(700)
  const again = await seen(page, 11)
  ok(gone.sheet && again.bars === 'top+middle+foot' && again.as === 'img', `and one whose drive was away comes back as the picture itself (${gone.sheet ? 'the sheet' : gone.bars}, then ${again.bars}, ${again.as})`)
  await app.close()
})

part('cover', async () => {
  const { jpeg } = await make()
  const half = without(jpeg, jpeg.length * 0.6 | 0)
  const book = work('cover', 'New Work', [[[named(1, 'jpg'), half], [named(2, 'jpg'), jpeg]]])
  const { app, page } = await open([book], { env: { MANGA_SHELF_WATCH: 'off' } })
  await nap(1500)
  writeFileSync(join(WORKS, 'cover', 'Chapter 1', named(1, 'jpg')), jpeg)
  await page.waitForFunction(() => [...document.querySelectorAll('.series-card-wrap img')].some((image) => image.naturalWidth > 0), null, { timeout: 20000 }).catch(() => {})
  const foot = await page.evaluate(async () => {
    const image = [...document.querySelectorAll('.series-card-wrap img')].find((entry) => entry.naturalWidth > 0)
    if (!image) return null
    const canvas = new OffscreenCanvas(image.naturalWidth, image.naturalHeight), context = canvas.getContext('2d')
    const bitmap = await createImageBitmap(await (await fetch(image.src)).blob())
    context.drawImage(bitmap, 0, 0)
    return [...context.getImageData(canvas.width >> 1, Math.round(canvas.height * 0.94), 1, 1).data].slice(0, 3)
  })
  ok(foot && foot.every((value, index) => Math.abs(value - FOOT[index]) < 45), `a first page that is still being copied does not become the cover before it is whole (its foot is ${foot})`)
  await app.close()
})

/* ---------- a chapter with pages that cannot be read ---------- */
part('lettered', async () => {
  const { jpeg } = await make()
  const words = Buffer.from('<!doctype html><title>Too many requests</title>'.repeat(20))
  const book = work('lettered', 'In Arabic', [range(1, 6).map((number) => [named(number, 'jpg'), number === 3 ? words : jpeg]), range(1, 10).map((number) => [named(number, 'jpg'), number > 1 ? words : jpeg])])
  const log = join(BASE, 'asked.jsonl')
  const { app, page } = await open([book], { at: { chapterKey: '1' }, env: { MANGA_SHELF_WATCH: 'off', MANGA_SHELF_FAKE_CLAUDE: resolve(ROOT, 'tests/fixtures/fake-claude.mjs'), MANGA_SHELF_FAKE_CODEX: resolve(ROOT, 'tests/fixtures/fake-codex.mjs'), FAKE_CLAUDE_LOG: log, ANTHROPIC_API_KEY: 'must-not-be-used' } })
  const asked = () => { try { return readFileSync(log, 'utf8').trim().split('\n').map((line) => JSON.parse(line).images) } catch { return [] } }
  const note = async () => { await page.waitForFunction(() => !document.querySelector('.translate-button.is-working') && !['working'].includes(document.querySelector('#translate-note')?.dataset.note), null, { timeout: 30000 }); await nap(300); return page.evaluate(() => document.querySelector('#translate-note')?.innerText.replace(/\s+/g, ' ').trim() ?? '') }
  const layers = () => page.evaluate(() => [...document.querySelectorAll('.page-translate canvas')].length)
  await page.keyboard.press('t')
  await nap(500)
  let said = await note()
  ok(asked().join() === '5' && /^Page 3 could not be read, so it has no translation\./.test(said), `one page that cannot be read leaves the others their translation, and is named (${asked().join()} sent; "${said}")`)
  await shot(page, 'reader-pages-lettered')
  await page.waitForFunction(() => document.querySelectorAll('.page-translate canvas').length > 0, null, { timeout: 8000 }).catch(() => {})
  const there = await layers()
  await page.click('#translate-note button:has-text("Close")')
  await page.keyboard.press('t')
  await nap(500)
  ok(there > 0 && await layers() === 0 && asked().length === 1, `T shows the original again and asks for nothing (${there} pictures over the pages, then ${await layers()})`)
  await page.keyboard.press('t')
  // The page arrives after all, and the reader is opened anew.
  writeFileSync(join(WORKS, 'lettered', 'Chapter 1', named(3, 'jpg')), jpeg)
  await page.keyboard.press('Escape')
  await page.click('#resume')
  await shown(page)
  await pressAgain(page)
  said = await note()
  ok(asked().join() === '5,1' && said === '', `once it can be read, only that page is asked for (${asked().join()} sent${said ? `; "${said}"` : ''})`)
  // A drive that was taken out: not every page is waited for.
  await page.keyboard.press('n')
  await page.waitForFunction(() => document.querySelector('#reader-title')?.textContent === 'Chapter 2')
  await nap(600)
  await page.keyboard.press('t')
  await nap(500)
  said = await note()
  ok(asked().join() === '5,1,1' && /^Several pages in a row/.test(said), `with many of them in a row it stops, and keeps what was there (${asked().join()} sent; "${said}")`)
  await app.close()
})
/** Translate the rest: in the reader that was just opened nobody knows yet that a page is missing. */
const pressAgain = async (page) => { await nap(600); await page.keyboard.press('t'); await nap(500) }

part('enlarged', async () => {
  const { jpeg } = await make()
  const words = Buffer.from('no picture, only what a site said')
  const book = work('enlarged', 'Made Larger', [range(1, 5).map((number) => [named(number, 'jpg'), number === 3 ? words : jpeg])])
  const models = join(BASE, 'models')
  mkdirSync(models, { recursive: true })
  for (const factor of [2, 3, 4]) for (const ending of ['param', 'bin']) writeFileSync(join(models, `realesr-animevideov3-x${factor}.${ending}`), '')
  const { app, page, library } = await open([book], {
    at: { chapterKey: '1' }, settings: { upscaleOutputFolder: join(BASE, 'enlarged') },
    env: { MANGA_SHELF_WATCH: 'off', MANGA_SHELF_FAKE_UPSCALER: resolve(ROOT, 'tests/fixtures/fake-upscaler.mjs'), MANGA_SHELF_FAKE_UPSCALER_MODELS: models }
  })
  await page.click('#reader-view')
  await page.click('#upscale-chapter')
  const edition = () => library().series[0].chapters[0].variants.find((entry) => entry.name === 'upscaled')
  const end = Date.now() + 30000
  while (!edition() && Date.now() < end) await nap(300)
  const files = edition() ? readdirSync(edition().absolutePath).sort() : []
  const said = await page.evaluate(() => [...document.querySelectorAll('[data-testid=notice]')].map((entry) => entry.textContent).join(' | '))
  ok(files.length === 5 && edition().pageCount === 5, `an enlarged copy has all its pages, also the one that cannot be opened (${files.join()})`)
  ok(/Page 3 could not be opened and was left as it is/.test(said), `and that one is named ("${said}")`)
  await app.close()
})

/* ---------- PDFs ---------- */
part('scans', async () => {
  const kinds = Object.keys(SCANS), named = ['Helvetica', 'Times-Roman', 'Symbol', 'ZapfDingbats']
  mkdirSync(join(WORKS, 'scans'), { recursive: true })
  writeFileSync(join(WORKS, 'scans', 'Chapter 1.pdf'), makePdf([...Object.values(SCANS), { text: '雨は止まなかった' }, ...named.map((font) => ({ text: 'abcdef', font }))]))
  const book = { ...work('scans', 'Scanned', []), chapters: [{ key: '1', number: 1, label: 'Chapter 1', file: 'Chapter 1.pdf', kind: 'pdf', variants: [] }] }
  const { app, page } = await open([book], { at: { chapterKey: '1' }, prefs: { mode: 'single', fit: 'height', zoom: 1 } })
  /** How dark a page is along a line down its side, and the share of it that is ink. */
  const ink = () => page.evaluate(() => {
    const canvas = document.querySelector('.page-button[data-page] canvas'), { width, height } = canvas, data = canvas.getContext('2d').getImageData(0, 0, width, height).data
    const dark = (at) => data[(Math.round(height * at) * width + Math.round(width * 0.1)) * 4] < 128
    let count = 0
    for (let at = 0; at < data.length; at += 4) if (data[at] < 128) count++
    return { bars: [dark(0.06), dark(0.5), dark(0.94)].map(Number).join(''), share: count / (data.length / 4) }
  })
  for (const [index, kind] of kinds.entries()) {
    await goTo(page, index + 1)
    const now = await ink()
    ok(now.bars === '101' && now.share > 0.08 && now.share < 0.16, `a scanned page packed as ${kind} is shown (${now.bars}, ${(now.share * 100).toFixed(1)} % ink)`)
    if (!index) await shot(page, 'reader-pages-scan')
  }
  await goTo(page, kinds.length + 1)
  const text = await ink()
  ok(text.share > 0.003, `Japanese text without a font of its own is there (${(text.share * 100).toFixed(2)} % ink)`)
  const shares = []
  for (const index of named.keys()) { await goTo(page, kinds.length + 2 + index); shares.push((await ink()).share) }
  ok(shares.every((share) => share > 0.002), `and so is text in a font that every PC should have (${named.map((font, index) => `${font} ${(shares[index] * 100).toFixed(2)} %`).join(', ')})`)
  await shot(page, 'reader-pages-dingbats')
  const allowed = (where) => where.evaluate(() => WebAssembly.instantiate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])).then(() => true, () => false))
  ok(!(await allowed(page)), 'the window itself may still run no WebAssembly')
  await app.close()
})

/* ---------- sharp ---------- */
/** Lines and dots as fine as in print: whatever is scaled once more loses them. */
const fine = (width, height) => drawPng(width, height, (x, y) => {
  const ink = y % 400 < 200 ? ((x + y) % 5 < 2) !== ((x - y + 5000) % 5 < 2) : x % 4 < 1 || y % 7 < 1
  return ink ? [20, 20, 24] : [250, 250, 248]
})
/** How far the screen is from the canvas of each page, dot by dot: 0 when the canvas is shown as it is. */
const apart = async (page) => {
  await page.evaluate(() => { for (const bar of document.querySelectorAll('.reader-chrome, .reader-bottom')) bar.style.visibility = 'hidden' })
  await nap(80)
  const boxes = await page.evaluate(() => [...document.querySelectorAll('.page-button[data-page]')].map((box) => {
    const { left, top, width, height } = box.getBoundingClientRect(), canvas = box.querySelector('canvas'), dots = devicePixelRatio
    // A piece from the middle of the page, as the canvas has it.
    const x = Math.round(canvas.width * 0.3), y = Math.round(canvas.height * 0.4), data = canvas.getContext('2d').getImageData(x, y, 120, 120).data
    return { at: [Math.round(left * dots) + x, Math.round(top * dots) + y], dots: [Math.round(width * dots * 100) / 100, Math.round(height * dots * 100) / 100], canvas: [canvas.width, canvas.height], grey: [...data].filter((_, index) => index % 4 === 0) }
  }))
  // Electron's own picture of a window is stretched by a dot at times; this one is what stands on the screen.
  const picture = (await page.screenshot({ scale: 'device' })).toString('base64')
  // Half a dot can be rounded to either side: the page may lie one dot further than it is worked out here.
  const shown = await running.evaluate(({ nativeImage }, [picture, places]) => {
    const image = nativeImage.createFromBuffer(Buffer.from(picture, 'base64')), { width } = image.getSize(), bytes = image.toBitmap()
    return places.map(([x, y]) => [-1, 0, 1].map((aside) => Array.from({ length: 120 * 120 }, (_, index) => bytes[((y + Math.floor(index / 120)) * width + x + aside + index % 120) * 4 + 2])))
  }, [picture, boxes.map(({ at }) => at)])
  return boxes.map(({ grey, dots, canvas }, index) => ({ dots, canvas, most: Math.min(...shown[index].map((there) => Math.max(...grey.map((value, at) => Math.abs(value - there[at]))))) }))
}
part('sharp', async () => {
  const picture = fine(1115, 1600), wider = fine(1200, 1722)
  const book = work('sharp', 'Fine Lines', [[[named(1, 'png'), picture], [named(2, 'png'), wider], [named(3, 'png'), picture], [named(4, 'png'), wider]]])
  for (const scale of ['1', '1.25', '1.5', '1.75']) {
    const { app, page } = await open([book], { at: { chapterKey: '1' }, env: { MANGA_SHELF_FLAGS: `force-device-scale-factor=${scale}` } })
    const found = []
    for (const height of [820, 811, 797, 786]) {
      await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(...size), [Math.round(1500 / scale), Math.round(height / scale)])
      await nap(700)
      found.push(...await apart(page))
    }
    ok(found.length === 8 && found.every(({ most }) => most <= 2), `at ${scale * 100} % pages are shown dot for dot in windows of any height (${found.map(({ canvas, most }) => `${canvas.join('x')}: ${most}`).join(', ')})`)
    if (scale === '1') {
      // The window goes to a screen with another scale: Chromium's own tool says so.
      const before = await apart(page)
      const cdp = await page.context().newCDPSession(page)
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 0, height: 0, deviceScaleFactor: 1.5, mobile: false })
      await nap(900)
      const now = await page.evaluate(() => [...document.querySelectorAll('.page-button[data-page]')].map((box) => ({ needs: Math.round(box.getBoundingClientRect().width * devicePixelRatio), has: box.querySelector('canvas').width })))
      ok(now.length === 2 && now.every(({ needs, has }) => needs === has && has > before[0].canvas[0]), `on a screen with another scale they are drawn anew (${now.map(({ needs, has }) => `${has} dots for ${needs}`).join(', ')})`)
    }
    await app.close()
  }
})

const wanted = process.argv.slice(2)
for (const [name, run] of parts) {
  if (wanted.length && !wanted.includes(name)) continue
  try { await run() } catch (error) { ok(false, `${name} stopped: ${String(error.message).split('\n').slice(0, 3).join(' ')}`) }
  await running?.close().catch(() => {})
  running = null
}
ok(errors.length === 0, `no page errors (${errors.join('; ')})`)
