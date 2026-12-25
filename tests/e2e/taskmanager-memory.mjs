// Reads Windows' "Working Set - Private" counter (what Task Manager's Memory column shows)
// for all Electron processes at the worst point: fullscreen 133%, end of ch1 with ch2 preloaded.
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { launchApp, ROOT } from './harness.mjs'
import { BOOKS, needed } from './books.mjs'
needed(BOOKS)

const { app, page } = await launchApp({})
const pids = async () => (await app.evaluate(({ app }) => app.getAppMetrics())).map((m) => m.pid)
function privateWorkingSet(ids) {
  const script = `$ids=@(${ids.join(',')}); $t=0; Get-CimInstance Win32_PerfRawData_PerfProc_Process | Where-Object { $ids -contains $_.IDProcess } | ForEach-Object { $t += $_.WorkingSetPrivate }; [math]::Round($t/1MB)`
  return Number(execFileSync('powershell.exe', ['-NoProfile', '-Command', script]).toString().trim())
}
const rendered = () => page.waitForFunction(() => {
  const boxes = [...document.querySelectorAll('#spread .page-button:not(.end-card)')]
  return boxes.length > 0 && boxes.every((b) => b.querySelector('.page-host canvas'))
}, null, { timeout: 20000 }).catch(() => {})

await page.click('.series-card'); await page.click('.book:nth-child(1)'); await page.click('[data-chapter="1"]')
await rendered(); await page.keyboard.press('Home'); await page.keyboard.press('0')
await page.keyboard.press('f'); await page.waitForTimeout(1000)
for (let i = 0; i < 3; i++) { await page.keyboard.press('+'); await page.waitForTimeout(250) }
let peak = 0
for (let i = 0; i < 30; i++) {
  await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(450); await rendered()
  if (i % 3 === 0) peak = Math.max(peak, privateWorkingSet(await pids()))
  if ((await page.getAttribute('#spread', 'data-pages')) === '43') break
}
await page.waitForTimeout(1000)
peak = Math.max(peak, privateWorkingSet(await pids()))
console.log(`Task Manager "Memory" (private working set), all processes: peak ${peak} MB`)
console.log(`${peak < 1500 ? 'PASS' : 'FAIL'}  worst-case memory under 1.5 GB`)
if (peak >= 1500) process.exitCode = 1
await app.close()
