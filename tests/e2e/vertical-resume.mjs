// Vertical mode must resume on the saved page and not overwrite progress while page sizes settle.
// Runs on a copy of the profile that add-series.mjs creates.
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { launchApp, ROOT } from './harness.mjs'
import { BOOKS, needed } from './books.mjs'
needed(BOOKS)

const userData = resolve(ROOT, '.tmp/vertical-resume')
rmSync(userData, { recursive: true, force: true })
cpSync(resolve(ROOT, '.tmp/userdata'), userData, { recursive: true })
const path = resolve(userData, 'library.json')

const setState = (page, mode) => {
  const l = JSON.parse(readFileSync(path, 'utf8'))
  l.readerPrefs = { mode, fit: 'height', zoom: 1 }
  delete l.series[0].view // the suites before this one chose a view for it
  l.progress[l.series[0].id] = { chapterKey: '37', page, variant: null, updatedAt: Date.now() }
  writeFileSync(path, JSON.stringify(l, null, 1))
}
const ok = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}`); if (!c) process.exitCode = 1 }
const progress = () => { const l = JSON.parse(readFileSync(path, 'utf8')); return l.progress[l.series[0].id] }

async function openChapter37(app, page) {
  await page.waitForSelector('.series-card')
  await page.click('.series-card')
  await page.waitForSelector('.book')
  await page.click('.book:nth-child(4)')
  await page.waitForSelector('[data-chapter="37"]')
  await page.click('#read')
}

setState(17, 'vertical')
let { app, page } = await launchApp({ userData })
await openChapter37(app, page)
await page.waitForSelector('.vpage .page-host canvas', { timeout: 20000 })
await page.waitForTimeout(2500)
const c = await page.textContent('#counter')
ok(c === 'Page 17 of 19', `vertical resume lands on page 17 (${c})`)
ok(progress().page === 17, `progress is not moved by the initial positioning (${progress().page})`)
await page.evaluate(() => {
  const input = document.querySelector('.page-scrubber-input')
  input.value = '5'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
})
await page.waitForFunction(() => document.querySelector('#counter')?.textContent === 'Page 5 of 19', null, { timeout: 10000 }).catch(() => {})
const c5 = await page.textContent('#counter')
ok(c5 === 'Page 5 of 19', `vertical scrub lands on page 5 (${c5})`)
const saved = new Date(Date.now() + 10_000)
while (progress().page !== 5 && Date.now() < saved) await new Promise((done) => setTimeout(done, 100))
ok(progress().page === 5, `scrub to 5 saved page 5 (${progress().page})`)
await app.close()

setState(17, 'spread')
;({ app, page } = await launchApp({ userData }))
await openChapter37(app, page)
await page.waitForSelector('#spread .page-host canvas', { timeout: 20000 })
await page.waitForTimeout(600)
ok((await page.getAttribute('#spread', 'data-pages')) === '17,18', 'spread resume shows 17,18')
await app.close()
rmSync(userData, { recursive: true, force: true })
