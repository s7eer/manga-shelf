// Custom covers: import a folder of official covers (vol01.jpg ...), a shelf of covers,
// "Use page 1" reset, and choosing a single image. Uses the library from add-series.mjs.
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { launchApp, shot, goHome } from './harness.mjs'

const ok = (cond, label) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); if (!cond) process.exitCode = 1 }
const COVERS = join(homedir(), 'Pictures/Manga Shelf covers')
if (!existsSync(COVERS)) { console.log('SKIP  no cover folder at', COVERS); process.exit(0) }

const { app, page } = await launchApp({ env: { MANGA_SHELF_PICK_COVERS: COVERS, MANGA_SHELF_PICK_IMAGE: `${COVERS}/vol01.jpg` } })
await page.click('.series-card')
await page.click('button:has-text("Series settings")')
await page.click('[data-testid=covers-from-folder]')
await page.waitForFunction(() => /covers? set/.test(document.querySelector('dialog[open]')?.textContent ?? ''), null, { timeout: 20000 }).catch(() => {})
const message = await page.textContent('dialog[open]')
ok(message.includes('16 covers set'), `Covers from folder: ${message.match(/(\d+ covers? set|No images[^.]*|Importing[^.]*)/)?.[0] ?? message.slice(-120)}`)
await page.keyboard.press('Escape')
await page.waitForTimeout(800)
const artBooks = await page.locator('.book.has-art').count()
ok(artBooks === 16, `all 16 volumes show their cover (${artBooks})`)
await page.waitForTimeout(600)
await shot(page, 'covers-shelf')

await page.click('.book:nth-child(1)')
await page.waitForTimeout(900)
const src = await page.getAttribute('.book.is-chosen .cover-art', 'src')
ok(src?.startsWith('manga://cover/'), `volume 1 detail cover is the custom image (${src?.slice(0, 40)})`)
await shot(page, 'covers-detail')
await page.click('#detail-more > summary')
await page.click('button:has-text("Use page 1")')
await page.waitForTimeout(800)
ok(!(await page.getAttribute('.book.is-chosen .cover-art', 'src') ?? '').startsWith('manga://cover/'), '"Use page 1" goes back to the first page')
await page.click('#detail-more > summary')
await page.click('button:has-text("Choose cover image")')
await page.waitForFunction(() => document.querySelector('.book.is-chosen .cover-art')?.getAttribute('src')?.startsWith('manga://cover/'), null, { timeout: 10000 }).catch(() => {})
ok((await page.getAttribute('.book.is-chosen .cover-art', 'src') ?? '').startsWith('manga://cover/'), '"Choose cover image…" sets a custom cover again')
await goHome(page)
await page.waitForTimeout(900)
await shot(page, 'covers-library')
await app.close()
