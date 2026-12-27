// Page turns must not flash the previous page: once the 3D leaf has landed it may not snap back to
// 0° (front = old page) before it is removed, and the new spread may not show an empty page frame.
// Runs after add-series (shares .tmp/userdata) like the other reader suites.
import { launchApp } from './harness.mjs'
import { BOOKS, needed } from './books.mjs'
needed(BOOKS)

const ok = (cond, label) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); if (!cond) process.exitCode = 1 }
const rendered = (page) => page.waitForFunction(() => {
  const boxes = [...document.querySelectorAll('#spread .page-button:not(.end-card)')]
  return boxes.length > 0 && boxes.every((b) => b.querySelector('.page-host canvas'))
}, null, { timeout: 20000 })

const { app, page } = await launchApp({})
await page.emulateMedia({ reducedMotion: 'no-preference' })
await page.click('.series-card')
await page.waitForSelector('.book:nth-child(4)', { timeout: 15000 })
await page.click('.book:nth-child(4)')
await page.waitForSelector('[data-chapter="37"]', { timeout: 10000 })
await page.click('[data-chapter="37"]')
await page.waitForSelector('#reader')
await page.click('button:has-text("Double page")')
await rendered(page)

// Watch every animation frame during several turns.
await page.evaluate(() => {
  const log = { frames: 0, leafFrames: 0, snapBack: 0, emptyPage: 0 }
  window.__flipLog = log
  const identity = (t) => t === 'none' || /^matrix\(1, 0, 0, 1, 0, 0\)$/.test(t) || /^matrix3d\(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1\)$/.test(t)
  const tick = () => {
    log.frames++
    const leaf = document.querySelector('.flip-leaf')
    if (leaf && getComputedStyle(leaf).visibility !== 'hidden') {
      log.leafFrames++
      const animations = leaf.getAnimations()
      const landed = animations.length === 0 || animations.every((a) => a.playState === 'finished')
      if (landed && identity(getComputedStyle(leaf).transform)) log.snapBack++
    }
    for (const host of document.querySelectorAll('#spread .page-button:not(.end-card) .page-host')) {
      if (!host.querySelector('canvas')) log.emptyPage++
    }
    if (!window.__flipStop) requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
})

const turns = 4
for (let i = 0; i < turns; i++) {
  const before = await page.getAttribute('#spread', 'data-pages')
  await page.keyboard.press('ArrowLeft')
  await page.waitForFunction((b) => document.querySelector('#spread')?.getAttribute('data-pages') !== b, before, { timeout: 15000 })
  await page.waitForFunction(() => !document.querySelector('.flip-leaf'), null, { timeout: 5000 })
  await page.waitForTimeout(150)
}
const log = await page.evaluate(() => { window.__flipStop = true; return window.__flipLog })
console.log('frames', JSON.stringify(log))
ok(log.leafFrames > 0, `the 3D leaf animated (${log.leafFrames} frames)`)
ok(log.snapBack === 0, `the landed leaf never snaps back to the previous page (${log.snapBack} frames)`)
ok(log.emptyPage === 0, `the new spread never shows an empty page frame (${log.emptyPage} frames)`)

await app.close()
