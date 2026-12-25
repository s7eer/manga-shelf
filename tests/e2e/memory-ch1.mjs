// Memory while flipping through all 43 pages of ch1 (sum over all Electron processes).
import { launchApp } from './harness.mjs'
import { BOOKS, needed } from './books.mjs'
needed(BOOKS)

const { app, page } = await launchApp({})
const sample = async () => {
  const metrics = await app.evaluate(({ app }) => app.getAppMetrics())
  const ws = metrics.reduce((s, m) => s + m.memory.workingSetSize, 0) / 1024
  const priv = metrics.reduce((s, m) => s + (m.memory.privateBytes ?? 0), 0) / 1024
  return { ws: Math.round(ws), priv: Math.round(priv) }
}
await page.click('.series-card'); await page.click('.book:nth-child(1)')
await page.click('[data-chapter="1"]')
await page.waitForSelector('#spread .page-host canvas')
let peakWs = 0, peakPriv = 0
for (let i = 0; i < 30; i++) {
  const pages = await page.getAttribute('#spread', 'data-pages')
  const m = await sample()
  peakWs = Math.max(peakWs, m.ws); peakPriv = Math.max(peakPriv, m.priv)
  if (pages === '43') break
  await page.keyboard.press('ArrowLeft')
  await page.waitForTimeout(450)
}
await page.waitForTimeout(1500)
const end = await sample()
const metrics = await app.evaluate(({ app }) => app.getAppMetrics())
console.log(metrics.map((m) => `${m.type}=${Math.round(m.memory.workingSetSize / 1024)}/${Math.round((m.memory.privateBytes ?? 0) / 1024)}`).join(" "))
console.log(`ch1 all 43 pages: peak working set ${peakWs} MB, peak private ${peakPriv} MB; at end ${end.ws} / ${end.priv} MB`)
await app.close()
