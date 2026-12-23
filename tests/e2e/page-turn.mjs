// A page turn shows the real pages all the way: the old page on the other side stays until the leaf lands on
// it, the back of the leaf is the next page (not the old one seen from behind), and white paper stays white.
// The leaf is stopped on its way and the colours on screen are read. The test library lives in .tmp.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { launchApp, ROOT, shot } from './harness.mjs'
import { drawPng } from './fixtures.mjs'

const ok = (cond, label) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); if (!cond) process.exitCode = 1 }
const BASE = resolve(ROOT, '.tmp/page-turn')
const SERIES = join(BASE, 'library', 'Turn Test')
rmSync(BASE, { recursive: true, force: true })

/** Page n: white, with a red block on its left and a blue one on its right. Their green tells which page it is.
    No two pages are exactly the same size, as with real scans. */
const PAGES = 8
const green = (page) => page * 24
const drawn = (page) => drawPng(600 + (page * 5) % 13, 860, (x, y) => (y < 120 || y > 430 ? [255, 255, 255] : x >= 60 && x < 260 ? [200, green(page), 0] : x >= 340 && x < 540 ? [0, green(page), 200] : [255, 255, 255]))
for (const chapter of ['Chapter 1', 'Chapter 2']) {
  mkdirSync(join(SERIES, chapter), { recursive: true })
  for (let page = 1; page <= PAGES; page++) writeFileSync(join(SERIES, chapter, `${String(page).padStart(2, '0')}.png`), drawn(page))
}

const { app, page } = await launchApp({ fresh: true, userData: join(BASE, 'userdata'), pick: SERIES })
const errors = []
page.on('pageerror', (error) => errors.push(error.message))
await page.emulateMedia({ reducedMotion: 'no-preference' })
await page.click('#add')
await page.click('[data-testid=choose-folder]')
await page.waitForSelector('[data-testid=scan-summary]')
await page.uncheck('[data-testid=find-online]')
await page.click('#add-dialog button[type=submit]')
await page.click('.series-card')
await page.click('[data-chapter="1"]')
const shown = (pages) => page.waitForFunction((wanted) => document.querySelector('#spread')?.dataset.pages === wanted && !document.querySelector('.flip-leaf') &&
  document.querySelectorAll('#spread .page-host canvas').length === wanted.split(',').length, pages, { timeout: 15000 })
await shown('1,2')
await page.waitForTimeout(700) // the next spread is drawn ahead

/** Hold the leaf at `part` of its way (0 to 1) as soon as it is made. */
await page.evaluate(() => {
  const animate = Element.prototype.animate
  window.__held = []
  Element.prototype.animate = function (frames, options) {
    const animation = animate.call(this, frames, options)
    if (window.__hold != null && this.closest('.reader-stage')) { animation.pause(); animation.currentTime = options.duration * window.__hold; window.__held.push(animation) }
    return animation
  }
})
const hold = async (key, part) => {
  await page.evaluate((value) => { window.__hold = value }, part)
  await page.keyboard.press(key)
  await page.waitForSelector('.flip-leaf')
  await page.evaluate((value) => { for (const animation of document.getAnimations()) if (animation.effect.target.closest('.reader-stage') && !window.__held.includes(animation)) { animation.pause(); animation.currentTime = animation.effect.getComputedTiming().duration * value; window.__held.push(animation) } }, part)
  await page.waitForTimeout(150)
}
const release = async () => {
  await page.evaluate(() => { window.__hold = null; for (const animation of window.__held.splice(0)) animation.finish() })
  await page.waitForFunction(() => !document.querySelector('.flip-leaf'))
}

/**
 * What one half of the spread shows, read from the screen along a line through the blocks: the blocks from
 * left to right ("L3 R3" is page 3 the right way round, "R2 L2" is page 2 seen from behind), and the
 * brightness of the paper under them.
 */
const half = async (side, name) => {
  const box = await page.locator('#spread').boundingBox()
  const png = await page.screenshot(name ? { path: join(ROOT, '.tmp/shots', `${name}.png`) } : {})
  const read = await app.evaluate(({ nativeImage }, { data, box, side }) => {
    const image = nativeImage.createFromBuffer(Buffer.from(data, 'base64'))
    const { width } = image.getSize()
    const pixels = image.toBitmap()
    const at = (x, y) => { const i = (Math.round(y) * width + Math.round(x)) * 4; return [pixels[i + 2], pixels[i + 1], pixels[i]] }
    const from = side === 'left' ? box.x : box.x + box.width / 2
    const line = (part) => Array.from({ length: 120 }, (_, i) => at(from + (box.width / 2) * ((i + 0.5) / 120), box.y + box.height * part))
    return { blocks: line(0.32), paper: line(0.7) }
  }, { data: png.toString('base64'), box, side })
  const seen = []
  for (const [r, g, b] of read.blocks) {
    const strong = Math.max(r, b)
    if (strong < 90 || Math.min(r, b) > strong * 0.3) continue
    const block = `${r > b ? 'L' : 'R'}${Math.round(g / strong * 200 / 24)}`
    if (seen[seen.length - 1]?.name === block) seen[seen.length - 1].count++
    else seen.push({ name: block, count: 1 })
  }
  // Away from the fold, where a page may sink into shadow.
  const outer = (side === 'left' ? read.paper.slice(6, 70) : read.paper.slice(50, 114)).map(([r, g, b]) => (r + g + b) / 3)
  return { blocks: seen.filter((block) => block.count > 4).map((block) => block.name).join(' '), paper: Math.round(outer.reduce((sum, value) => sum + value, 0) / outer.length) }
}

// Forward: the left page (2) lifts. On its back is page 3, under it is page 4.
let was = await half('right')
ok(was.blocks === 'L1 R1' && was.paper > 250, `before the turn page 1 is on the right: ${JSON.stringify(was)}`)
await hold('ArrowLeft', 0.02)
let now = await half('right', 'page-turn-start')
ok(now.blocks === 'L1 R1', `as the page lifts, page 1 is still on the other side: ${now.blocks}`)
await release()
await shown('3,4')
await page.keyboard.press('ArrowRight')
await shown('1,2')
await page.waitForTimeout(300)
await hold('ArrowLeft', 0.37)
now = await half('right')
ok(/ R1$/.test(now.blocks), `the old page stays solid beside the leaf that comes down: ${now.blocks}`)
await release()
await shown('3,4')
await page.keyboard.press('ArrowRight')
await shown('1,2')
await page.waitForTimeout(300)
await hold('ArrowLeft', 0.45)
now = await half('right', 'page-turn-half')
ok(now.blocks === 'L3 R3', `coming down, the leaf shows the next page the right way round: ${now.blocks}`)
ok(now.paper > 248, `and its paper is white, not grey: ${now.paper}`)
const under = await half('left')
ok(under.blocks === 'L4 R4' && under.paper > 248, `the page after it is already in place on the left: ${JSON.stringify(under)}`)
await release()
await shown('3,4')
now = await half('right')
ok(now.blocks === 'L3 R3', `and that is the page that stays: ${now.blocks}`)

// Back again: the right page (3) lifts. On its back is page 2, under it is page 1.
await page.waitForTimeout(300)
await hold('ArrowRight', 0.02)
now = await half('left')
ok(now.blocks === 'L4 R4', `turning back, page 4 stays until the leaf lands: ${now.blocks}`)
await release()
await shown('1,2')
await page.keyboard.press('ArrowLeft')
await shown('3,4')
await page.waitForTimeout(300)
await hold('ArrowRight', 0.45)
now = await half('left', 'page-turn-back')
ok(now.blocks === 'L2 R2' && now.paper > 248, `turning back, the leaf brings page 2: ${JSON.stringify(now)}`)
await release()
await shown('1,2')

ok(await page.locator('.flip-still, .flip-leaf').count() === 0, 'nothing of the turn is left behind')
ok(errors.length === 0, `no errors: ${errors.join(' | ')}`)
await app.close()
