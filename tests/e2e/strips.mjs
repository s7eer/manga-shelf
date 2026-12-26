// Leaning strips, numbers cut out of a picture, the red line and the chapter ruler (docs/design-system.md, "Strips and the ruler"), on a page
// of their own (strips-page/) in the window of the built app: its protocol, its content policy, made-up works and drawn pictures.
import react from '@vitejs/plugin-react'
import { build } from 'vite'
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { drawPng } from './fixtures.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const nap = (ms) => new Promise((done) => setTimeout(done, ms))
const ROOT = resolve(import.meta.dirname, '../..'), BUILT = resolve(ROOT, '.tmp/strips-app'), PICTURES = resolve(BUILT, 'out/renderer/pictures')

/* ---------- the page, in the place of the app's own ---------- */
rmSync(BUILT, { recursive: true, force: true })
await build({ configFile: false, root: resolve(import.meta.dirname, 'strips-page'), base: './', plugins: [react()], logLevel: 'error', build: { outDir: resolve(BUILT, 'out/renderer'), target: 'esnext' } })
for (const part of ['main', 'preload']) cpSync(resolve(ROOT, 'out', part), resolve(BUILT, 'out', part), { recursive: true })
cpSync(resolve(ROOT, 'package.json'), resolve(BUILT, 'package.json'))
mkdirSync(PICTURES, { recursive: true })
/** Somebody drawn: hair above and beside the face, two eyes. `size` = as tall as the face is. */
const figure = (x, y, size, hair) => {
  const a = x / size, b = y / size
  for (const side of [-0.2, 0.2]) if (((a - side) / 0.1) ** 2 + ((b + 0.06) / 0.11) ** 2 < 1) return [40, 30, 60]
  if ((a / 0.36) ** 2 + ((b - 0.05) / 0.45) ** 2 < 1 && b > -0.24) return [250, 222, 200]
  if ((a / 0.52) ** 2 + ((b + 0.12) / 0.62) ** 2 < 1 && b < 0.4) return Math.round(x) % 4 ? hair : hair.map((part) => part * 0.6)
  return b > 0.5 && Math.abs(a) < 0.5 + b * 0.4 ? [50 + b * 30, 60, 110] : null
}
const GROUNDS = [[40, 120, 190], [230, 180, 40], [20, 20, 26], [190, 40, 60], [240, 240, 236], [60, 150, 90], [130, 70, 170], [235, 120, 50], [30, 60, 90], [220, 200, 170], [90, 90, 96], [250, 90, 150]]
const drawn = (wide, high, at, size, ground, hair) => drawPng(wide, high, (x, y) => figure(x - wide * at, y - high * 0.42, size, hair) ?? ground.map((part) => Math.min(255, part * (0.65 + 0.5 * y / high))))
GROUNDS.forEach((ground, i) => writeFileSync(resolve(PICTURES, `cover-${i}.png`), drawn(230, 330, i % 2 ? 0.4 : 0.62, 90, ground, GROUNDS[(i + 5) % 12])))
for (const i of [0, 1]) writeFileSync(resolve(PICTURES, `wide-${i}.png`), drawn(950, 200, i ? 0.3 : 0.7, 110, GROUNDS[i * 3], GROUNDS[7]))
writeFileSync(resolve(PICTURES, 'dark.png'), drawPng(230, 330, (x, y) => [6 + (x + y) % 9, 6, 12]))

process.env.MANGA_SHELF_BUILT = BUILT
const { launchApp, SHOTS } = await import('./harness.mjs')
const { app, page } = await launchApp({ userData: resolve(ROOT, '.tmp/strips-userdata'), fresh: true })
const shot = async (name, options = {}) => { const path = resolve(SHOTS, `strips-${name}.png`); await page.screenshot({ path, ...options }); return path }
const size = async (wide, high) => { await app.evaluate(({ BrowserWindow }, [w, h]) => { const window = BrowserWindow.getAllWindows()[0]; window.unmaximize(); window.setContentSize(w, h) }, [wide, high]); await page.waitForFunction((w) => Math.abs(innerWidth - w) < 20, wide); await nap(150) }
const box = (selector) => page.locator(selector).first().boundingBox()
const said = (id) => page.locator(`#${id}`).textContent()
const pictures = () => page.evaluate(() => [...document.querySelectorAll('.lean-box')].map((row) => row.querySelectorAll('.lean-art img').length))

/* ---------- strips ---------- */
await size(1600, 1000)
await page.waitForSelector('.lean')
const heights = () => page.evaluate(() => [...document.querySelectorAll('.lean-box, .ruler')].map((one) => { const { top, height } = one.getBoundingClientRect(); return `${Math.round(top + scrollY)} ${Math.round(height)}` }).join())
const before = await heights()
await page.waitForFunction(() => document.querySelectorAll('.lean-box')[1].querySelectorAll('.is-there').length > 8)
await nap(400)
ok(await heights() === before, 'nothing moves when pictures come')
const early = await pictures()
ok(early[0] === 6 && early.at(-2) === 0, `only pictures near the screen are asked for (${early.filter(Boolean).length} of ${early.length} rows)`)
await shot('first')
const ends = await page.evaluate(() => [...document.querySelectorAll('.lean-box:not(:has(.is-bone))')].slice(0, 6).map((row) => Math.round(row.querySelector('.lean-row').lastElementChild.querySelector('.lean-art').getBoundingClientRect().right)))
ok(ends.every((right) => Math.abs(right - ends[0]) < 3) && await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `rows end at the edge of the window (${[...new Set(ends)]})`)
ok(await page.locator('.lean-over').first().textContent() === 'Today' && await page.locator('#wall .lean.is-wide').count() >= 1, 'a day has its name and its leader')
ok(await page.locator('[data-focus-key=no-cover] .lean-blank, [data-focus-key=lost-cover] .lean-blank').count() === 2, 'a work without a cover, or with one that is lost, shows its letter')

const strip = await box('[data-focus-key=today-3] .lean-art')
await page.mouse.click(strip.x + 6, strip.y + 6)
ok(await said('pressed') === 'today-2', 'what is pressed leans with the picture: the corner belongs to the neighbour')
await page.mouse.click(strip.x + strip.width / 2, strip.y + strip.height / 2)
ok(await said('pressed') === 'today-3', 'a press opens the work')
await page.mouse.click(strip.x + strip.width / 2, strip.y + strip.height / 2, { button: 'right' })
ok(await said('pressed') === 'menu today-3', 'the right mouse button asks for its menu')
const beside = await box('.red-line i')
await page.locator('[data-focus-key=first-1] .lean-words').hover(); await nap(600)
const opened = await box('[data-focus-key=first-1] .lean-art')
ok(opened.x + opened.width <= beside.x + beside.width, 'a strip opens over its neighbours, never over the red line')
await page.locator('[data-focus-key=today-1] .lean-words').hover(); await nap(600)
await shot('pointed')
ok(await heights() === before, 'nothing moves when a strip is pointed at')

await page.focus('[data-focus-key=first-0]')
for (const key of ['ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowDown', 'ArrowUp', 'ArrowLeft']) await page.keyboard.press(key)
const focused = await page.evaluate(() => document.activeElement.dataset.focusKey)
await page.keyboard.press('Enter')
ok(focused.startsWith('today-') && await said('pressed') === focused, `the arrow keys go from strip to strip and row to row (${focused})`)
await nap(500)
ok(await page.evaluate(() => getComputedStyle(document.activeElement.querySelector('.lean-art')).outlineWidth) === '3px', 'the focus can be seen')
await page.locator('[data-testid=lean-rest]').first().click(); await nap(800)
ok(await page.locator('.is-few .lean').count() === 20, 'what few know is opened under its row')
await shot('few')

/* ---------- numbers ---------- */
/** The contrast of a number with the black page: its darkest tenth, block by block. White letters on a second picture say which dots are its own. */
await page.evaluate(() => { document.activeElement.blur(); scrollTo(0, document.querySelector('#alone').offsetTop - 300) }); await page.mouse.move(2, 2); await nap(900)
const contrast = async (selector) => {
  const boxes = await page.evaluate((selector) => [...document.querySelectorAll(selector)].map((one) => { const { left, top, width, height } = one.getBoundingClientRect(); return [left, top, width, height].map(Math.floor) }).filter(([, top, , height]) => top > 0 && top + height < innerHeight), selector)
  const real = await page.screenshot(), sheet = await page.addStyleTag({ content: '' }).catch(() => null)
  await page.evaluate(() => { for (const one of document.querySelectorAll('.cut-number.is-open')) { one.style.background = 'none'; one.style.color = 'white' } })
  const white = await page.screenshot()
  await sheet?.evaluate((node) => node.remove())
  await page.evaluate(() => { for (const one of document.querySelectorAll('.cut-number.is-open')) { one.style.background = ''; one.style.color = '' } })
  return app.evaluate(({ nativeImage }, [real, white, boxes]) => {
    const [a, b] = [real, white].map((data) => nativeImage.createFromBuffer(Buffer.from(data, 'base64'))), wide = a.getSize().width, [one, two] = [a.toBitmap(), b.toBitmap()]
    const line = (value) => (value /= 255) <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
    const light = (data, p) => 0.0722 * line(data[p]) + 0.7152 * line(data[p + 1]) + 0.2126 * line(data[p + 2]), black = 0.2126 * line(8) + 0.7152 * line(9) + 0.0722 * line(11)
    return boxes.map(([left, top, width, height]) => {
      const step = Math.max(4, Math.floor(height / 6)), blocks = []
      for (let y = top; y < top + height; y += step) for (let x = left; x < left + width; x += step) {
        let sum = 0, count = 0
        for (let j = y; j < y + step; j++) for (let i = x; i < x + step; i++) { const p = (j * wide + i) * 4; if (Math.min(two[p], two[p + 1], two[p + 2]) > 250) { sum += light(one, p); count++ } }
        if (count > step * step * 0.3) blocks.push((sum / count + 0.05) / (black + 0.05))
      }
      blocks.sort((p, q) => p - q)
      const low = blocks.slice(0, Math.max(1, Math.floor(blocks.length / 10)))
      return low.reduce((p, q) => p + q, 0) / low.length
    })
  }, [real.toString('base64'), white.toString('base64'), boxes])
}
const alone = await contrast('#alone .cut-number.is-open')
ok(alone.length === 2 && alone.every((one) => one >= 3), `a number can be read over a bright and over a black picture (${alone.map((one) => one.toFixed(1)).join(', ')} : 1)`)
await page.evaluate(() => scrollTo(0, 0)); await nap(500)
const row = await contrast('.cut-number.is-open')
ok(row.length > 12 && Math.min(...row) >= 2.7, `so can all of the first screen (${row.length}, the darkest corner ${Math.min(...row).toFixed(1)} : 1)`)

/* ---------- the ruler ---------- */
const bring = (id) => page.evaluate((id) => document.getElementById(id).scrollIntoView({ block: 'center' }), id)
/** Press a ruler at a share of its width, in the middle of its height. */
const press = async (id, share) => { await bring(id); const { x, y, width, height } = await box(`#${id} .ruler-bar`); await page.mouse.move(x + share * width + height * 0.0845, y + height / 2); const says = await page.locator(`#${id} .ruler-says`).textContent(); await page.mouse.down(); await page.mouse.up(); return says }
ok(await press('late', 0.202) === 'Chapters 59 and 60 are not here' && await said('picked') === '59', `a stroke of two says both, also missing ones, and a press gives the first (${await said('picked')})`)
await nap(500); await shot('ruler')
ok((await press('halves', 0.4)).startsWith('Chapter ') && await page.locator('#halves .ruler-gone').count() === 1, 'chapter 10 is missing beside 10.5')
await press('five', 0.5)
ok(await said('picked') === '3' && await page.locator('#five .ruler-gone').count() === 1, 'five chapters: the third is missing and can be pressed')
ok(await press('many', 0.525) === 'Chapters 2601 to 2650, 2601 is not here' && await page.locator('#many .is-half').count() >= 1 && await said('picked') === '2602', `one missing among five thousand can be seen, and a press gives the first one that is here (${await said('picked')})`)
await page.focus('#many [role=slider]')
for (const key of ['Home', 'ArrowRight', 'ArrowRight', 'PageUp', 'Enter']) await page.keyboard.press(key)
ok(await said('picked') === '503' && await page.getAttribute('#many [role=slider]', 'aria-valuetext') === 'Chapter 503', 'the arrow keys go from chapter to chapter, and Enter presses')
await press('shelf', 0.51)
ok(await said('volume') === '7', 'over volumes a place gives the volume')
ok((await page.locator('#late .ruler-marks span').allTextContents()).join() === '1,127,You are at 240,291', 'its numbers say where the site begins and where the reader is')
/** The strokes of a ruler: how many, how wide with their gap, and whether they end where the ruler ends. */
const ruled = (selector) => page.locator(`${selector} .ruler-art`).evaluateAll((all) => all.map((art) => { const { step, gap } = Object.fromEntries(['step', 'gap'].map((name) => [name, parseFloat(getComputedStyle(art).getPropertyValue(`--ruler-${name}`))])); return { count: Math.round((art.offsetWidth + gap) / step), rest: Math.abs((art.offsetWidth + gap) / step % 1 - 0.5) } }))
const counts = [...await ruled('#five'), ...await ruled('#halves'), ...await ruled('#shelf'), ...await ruled('#late'), ...await ruled('#many')]
ok(counts.map(({ count }) => count).join() === '5,25,60,146,100' && counts.every(({ rest }) => rest > 0.48), `a stroke is always as many whole chapters, and they fill the ruler (${counts.map(({ count }) => count)})`)
const lines = await ruled('#lines')
ok(lines.slice(0, 4).every(({ count }) => count === lines[0].count) && lines.slice(4).every(({ count }) => count === 5), `the lines of all sites have the same strokes, and five chapters are five pieces (${lines.map(({ count }) => count)})`)
const shades = () => page.locator('#begun .ruler-ahead').evaluateAll((all) => all.map((one) => getComputedStyle(one).opacity).join())
await bring('begun'); await page.mouse.move(2, 2); await nap(400)
const dark = await shades(), stands = await page.evaluate(() => { const line = document.querySelector('#begun .ruler-place'), art = document.querySelector('#begun .ruler-art'); return (line.offsetLeft + line.offsetWidth / 2) / art.offsetWidth * 5 })
const seen = await press('begun', 0.7); await nap(400)
ok(dark === '1,1,1' && await shades() === '1,1,0' && seen === 'Chapter 4' && await page.locator('#begun .ruler-pointed').evaluate((one) => getComputedStyle(one).backgroundColor) === 'rgba(0, 0, 0, 0)', `a broad slice one points at shows its picture, and nothing lies over it (${dark} and ${await shades()})`)
ok(Math.abs(stands - 1.4) < 0.02, `the red line stands inside its slice, where the reader is (${stands.toFixed(2)})`)
await shot('slices'); await press('five', 0.5); await nap(300); await shot('slice-missing')
await press('few', 0.7); await nap(300); await shot('few-in-a-bar')
/** What a ruler looks like in every frame while another site turns out to have three chapters more. */
await page.mouse.move(2, 2); await bring('begun'); await nap(300)
const glide = await page.evaluate(async () => {
  const look = () => { const art = document.querySelector('#begun .ruler-art'), line = document.querySelector('#begun .ruler-place'); return [parseFloat(getComputedStyle(art).getPropertyValue('--ruler-step')), parseFloat(getComputedStyle(line).left)] }
  const seen = [look()]
  document.getElementById('more').click()
  for (const from = performance.now(); performance.now() - from < 900;) { await new Promise(requestAnimationFrame); seen.push(look()) }
  return seen
})
const isEven = (at) => { const all = glide.map((one) => one[at]), whole = all[0] - all.at(-1); return whole > 20 && all.every((one, i) => !i || one <= all[i - 1] + 0.1) && all.filter((one) => one < all[0] - whole * 0.1 && one > all.at(-1) + whole * 0.1).length > 3 }
ok([0, 1].every(isEven), `strokes and red line glide together when there are more chapters (${glide[0].map(Math.round)} to ${glide.at(-1).map(Math.round)})`)
await bring('silent'); await page.mouse.move(2, 2); await nap(400); await shot('rulers')

/* ---------- windows, light mode ---------- */
for (const [wide, high] of [[720, 560], [1100, 700], [2560, 1400]]) {
  await size(wide, high); await page.evaluate(() => scrollTo(0, 0)); await nap(900)
  const { slim, over } = await page.evaluate(() => ({ slim: Math.min(...[...document.querySelector('.lean-box').querySelectorAll('.lean-cell')].map((one) => one.offsetWidth)), over: document.documentElement.scrollWidth - document.documentElement.clientWidth }))
  ok(slim >= 130 && over <= 0, `${wide}x${high}: no strip of the first row is thinner than ${slim}, and nothing scrolls sideways`)
  await shot(`${wide}x${high}`)
}
await size(1100, 700); await page.evaluate(() => scrollTo(0, 0)); await page.mouse.move(2, 2)
await page.locator('.lean-go:not(.is-back)').click(); await nap(900)
ok(await page.locator('.lean-row').first().evaluate((one) => one.scrollLeft) > 300 && await page.locator('.lean-go.is-back').count() === 1, 'a first row that is too long goes on past the edge, and back')
await size(1600, 1000); await page.evaluate(() => { document.documentElement.toggleAttribute('data-light', true); scrollTo(0, 0) })
await page.locator('[data-focus-key=today-3] .lean-words').hover(); await nap(200)
const flat = await page.locator('[data-focus-key=today-3] .lean-art').evaluate((one) => { const { marginLeft, translate, outlineWidth } = getComputedStyle(one); return `${marginLeft} ${translate} ${outlineWidth}` })
ok(flat === '0px none 2px', `on a slow PC a strip gets a line and does not move (${flat})`)
await shot('light')
await app.close()
