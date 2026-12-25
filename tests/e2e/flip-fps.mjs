// Frame rate during page flips (fullscreen) plus peak memory, to compare compositing modes.
import { resolve } from 'node:path'
import { launchApp, ROOT } from './harness.mjs'
import { BOOKS, needed } from './books.mjs'
needed(BOOKS)

const { app, page } = await launchApp({})
const rendered = () => page.waitForFunction(() => {
  const boxes = [...document.querySelectorAll('#spread .page-button:not(.end-card)')]
  return boxes.length > 0 && boxes.every((b) => b.querySelector('.page-host canvas'))
}, null, { timeout: 20000 }).catch(() => {})
const total = async () => {
  const m = await app.evaluate(({ app }) => app.getAppMetrics())
  return Math.round(m.reduce((s, x) => s + (x.memory.privateBytes ?? x.memory.workingSetSize), 0) / 1024)
}
await page.click('.series-card'); await page.click('.book:nth-child(1)'); await page.click('[data-chapter="1"]')
await rendered(); await page.keyboard.press('Home'); await page.keyboard.press('0')
await page.keyboard.press('f'); await page.waitForTimeout(1200); await rendered()
const gpu = await app.evaluate(({ app }) => app.getGPUFeatureStatus().gpu_compositing)
const fps = []
let peak = 0
for (let i = 0; i < 40; i++) {
  await page.waitForTimeout(500)
  await rendered()
  const pages = await page.getAttribute('#spread', 'data-pages')
  const frames = await page.evaluate(() => new Promise((done) => {
    let count = 0, start = 0
    const tick = (t) => { if (!start) start = t; count++; if (t - start < 360) requestAnimationFrame(tick); else done(count / ((t - start) / 1000)) }
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
    requestAnimationFrame(tick)
  }))
  if (i % 4 === 0 || pages === '43') peak = Math.max(peak, await total())
  fps.push(frames)
  if (pages === '43') break
}
await page.waitForTimeout(800); peak = Math.max(peak, await total())
fps.sort((a, b) => a - b)
console.log(`compositing=${gpu} | flips ${fps.length} | fps median ${fps[fps.length >> 1].toFixed(0)}, worst ${fps[0].toFixed(0)} | peak memory ${peak} MB`)
await app.close()
