// ch1: time to first page, wide pages shown alone, memory while flipping all 43 pages; ch179 wide pages.
import { launchApp, shot, goHome, SLOW } from './harness.mjs'
import { BOOKS, needed } from './books.mjs'
needed(BOOKS)

const { app, page } = await launchApp({}) // reuses the library from add-series.mjs
const memory = async () => {
  const metrics = await app.evaluate(({ app }) => app.getAppMetrics())
  return Math.round(metrics.reduce((sum, m) => sum + m.memory.workingSetSize, 0) / 1024)
}
const stagePages = () => page.getAttribute('#spread', 'data-pages')
const waitRendered = () => page.waitForFunction(() => {
  const stage = document.querySelector('#spread')
  if (!stage) return false
  const boxes = [...stage.querySelectorAll('.page-button:not(.end-card)')]
  return boxes.length > 0 && boxes.every((b) => b.querySelector('.page-host canvas'))
}, null, { timeout: 20000 })

async function openChapter(volumeIndex, chapterKey) {
  await goHome(page)
  await page.waitForTimeout(300)
  await page.click('.series-card')
  await page.click(`.book:nth-child(${volumeIndex})`)
  await page.waitForSelector(`[data-chapter="${chapterKey}"]`)
  const started = Date.now()
  await page.click(`[data-chapter="${chapterKey}"]`)
  await waitRendered()
  return Date.now() - started
}

console.log('memory before:', await memory(), 'MB')
const t1 = await openChapter(1, '1')
console.log(`ch1 first spread rendered in ${t1} ms; pages ${await stagePages()}; counter "${await page.textContent('#counter')}"`)
await shot(page, 'reader-ch1-p1')
let peak = 0
const seen = []
for (let i = 0; i < 40; i++) {
  const pages = await stagePages()
  seen.push(pages)
  if ((await page.textContent('#counter')).startsWith('End')) break
  await page.keyboard.press('ArrowLeft')
  await page.waitForTimeout(420)
  await waitRendered().catch(() => {})
  if (['5', '7', '40'].includes(await stagePages())) await shot(page, `reader-ch1-p${await stagePages()}`)
  peak = Math.max(peak, await memory())
}
console.log('ch1 steps:', seen.join(' | '))
const ok = (cond, label) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); if (!cond) process.exitCode = 1 }
ok(t1 < 2000 * SLOW, `ch1 first spread in ${t1} ms`)
for (const p of ['5', '7', '40']) ok(seen.includes(p), `ch1 page ${p} shown alone`)
console.log('peak memory while flipping ch1:', peak, 'MB')
console.log('counter at end:', await page.textContent('#counter'))
await shot(page, 'reader-ch1-end')

const t179 = await openChapter(16, '179')
console.log(`ch179 first spread in ${t179} ms`)
const steps179 = []
for (let i = 0; i < 30; i++) {
  steps179.push(await stagePages())
  if ((await page.textContent('#counter')).startsWith('End')) break
  await page.keyboard.press('ArrowLeft')
  await page.waitForTimeout(400)
  await waitRendered().catch(() => {})
}
console.log('ch179 steps:', steps179.join(' | '))
for (const p of ['12', '27', '32']) ok(steps179.includes(p), `ch179 page ${p} shown alone`)
console.log('memory after:', await memory(), 'MB')
await app.close()
