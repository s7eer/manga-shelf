// Manual, online check of smart add against the real ComicVine and Wikipedia.
// Needs MANGA_SHELF_CV_KEY_FILE pointing at a file with a ComicVine API key. Not part of run-all.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { launchApp, shot, ROOT, openSettings } from './harness.mjs'
import { BOOKS, needed } from './books.mjs'

const ok = (cond, label) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); if (!cond) process.exitCode = 1 }
const keyFile = process.env.MANGA_SHELF_CV_KEY_FILE
if (!keyFile) { console.log('SKIP  set MANGA_SHELF_CV_KEY_FILE'); process.exit(0) }
const key = readFileSync(keyFile, 'utf8').trim()
const { app, page } = await launchApp({ fresh: true, userData: resolve(ROOT, '.tmp/live-userdata'), pick: needed(BOOKS), env: { MANGA_SHELF_FLAGS: '' } })
await openSettings(page, 'accounts')
const input = page.locator('dialog[open] input[type=password], dialog[open] input[name*=key i]').first()
await input.fill(key)
await page.click('dialog[open] button:has-text("Save key")')
await page.waitForTimeout(4000)
ok(/saved|works/i.test(await page.textContent('dialog[open]')), 'key accepted by ComicVine')
await page.keyboard.press('Escape')
await page.click('#add'); await page.click('[data-testid=choose-folder]'); await page.waitForSelector('[data-testid=scan-summary]')
await page.fill('input[name=title]', 'Tokyo Ghoul:re')
await page.click('#add-dialog button[type=submit]')
await page.waitForFunction(() => /volume covers found|No match|did not find/i.test(document.querySelector('dialog[open]')?.textContent ?? ''), null, { timeout: 60000 }).catch(() => {})
const text = await page.textContent('dialog[open]')
console.log('panel:', text.replace(/\s+/g, ' ').slice(0, 400))
await shot(page, 'live-review')
ok(/\d+ volume covers found/.test(text), 'ComicVine candidates and covers found')
await app.close()
