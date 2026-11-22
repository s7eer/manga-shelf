// Smoke test of the packaged build: library loads and a page renders under the production CSP.
import { _electron as electron } from 'playwright'
import { resolve } from 'node:path'
import { ROOT, cleanEnv } from './harness.mjs'

const app = await electron.launch({
  executablePath: resolve(ROOT, 'release/win-unpacked/Manga Shelf.exe'),
  env: cleanEnv({ MANGA_SHELF_USER_DATA: resolve(ROOT, '.tmp/userdata') })
})
const page = await app.firstWindow()
const errors = []
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
await page.waitForSelector('#hero-details')
console.log('url:', page.url(), '| hero:', await page.textContent('#hero-details'))
await page.click('#resume')
await page.waitForSelector('#spread .page-host canvas', { timeout: 20000 })
console.log('rendered:', await page.textContent('#counter'), '| console errors:', errors.length ? errors : 'none')
await app.close()
