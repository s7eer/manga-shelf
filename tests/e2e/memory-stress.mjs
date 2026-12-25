// Worst-case memory: fullscreen + 133% zoom, flip through all of ch1, then into ch2.
// Prints per-process private memory and the app's own counters.
import { resolve } from 'node:path'
import { launchApp, ROOT } from './harness.mjs'
import { BOOKS, needed } from './books.mjs'
needed(BOOKS)

const { app, page } = await launchApp({})
if (process.env.REDUCED) await page.emulateMedia({ reducedMotion: 'reduce' })
const mb = (bytes) => Math.round(bytes / 1048576)
let peak = 0
let peakLabel = ''

async function sample(label, print = true) {
  const metrics = await app.evaluate(({ app }) => app.getAppMetrics())
  const per = {}
  let total = 0
  for (const m of metrics) {
    const value = Math.round((m.memory.privateBytes ?? m.memory.workingSetSize) / 1024)
    per[m.type] = (per[m.type] ?? 0) + value
    total += value
  }
  if (total > peak) { peak = total; peakLabel = label }
  if (!print) return total
  const debug = await page.evaluate(() => window.__mangaShelfDebug())
  const docs = debug.documents.map((d) => `${d.file} ${mb(d.loaded)}/${mb(d.size)}MB`).join(', ')
  console.log(`${label.padEnd(16)} total ${String(total).padStart(5)} MB | ${Object.entries(per).map(([k, v]) => `${k} ${v}`).join(' ')} | canvases ${debug.renderer.cached} = ${mb(debug.renderer.canvasBytes)}MB | docs: ${docs}`)
  return total
}

const rendered = () => page.waitForFunction(() => {
  const boxes = [...document.querySelectorAll('#spread .page-button:not(.end-card)')]
  return boxes.length > 0 && boxes.every((b) => b.querySelector('.page-host canvas'))
}, null, { timeout: 20000 }).catch(() => {})

await page.waitForSelector('.series-card')
await sample('library')
await page.click('.series-card')
await page.click('.book:nth-child(1)')
await page.click('[data-chapter="1"]')
await rendered()
await page.keyboard.press('Home')
await page.waitForTimeout(500)
await sample('ch1 opened')
await page.keyboard.press('f')
await page.waitForTimeout(1200)
await page.keyboard.press('0')
await page.waitForTimeout(300)
for (let i = 0; i < 3; i++) { await page.keyboard.press('+'); await page.waitForTimeout(300) }
await rendered()
await page.waitForTimeout(800)
await sample(`fullscreen ${await page.textContent('.zoom-value').catch(() => '')}`)

for (let i = 1; i <= 40; i++) {
  await page.keyboard.press('ArrowLeft')
  await page.waitForTimeout(450)
  await rendered()
  const pages = await page.getAttribute('#spread', 'data-pages')
  await sample(`step ${i} [${pages}]`, i % 5 === 0)
  if (pages === '43') { await sample(`ch1 end [${pages}]`); break }
}
for (let i = 0; i < 6; i++) { await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(450); await rendered(); await sample('ch2', false) }
await sample('into ch2')
await page.keyboard.press('Escape') // exit fullscreen
await page.waitForTimeout(500)
await page.keyboard.press('Escape') // back to the volume
await page.waitForTimeout(2500)
await sample('left reader')
console.log(`\nPEAK ${peak} MB at "${peakLabel}"`)
console.log(`${peak < 1500 ? 'PASS' : 'FAIL'}  committed memory under 1.5 GB (fullscreen, 133% zoom)`)
if (peak >= 1500) process.exitCode = 1
await app.close()
