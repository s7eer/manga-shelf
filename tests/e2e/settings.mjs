// Settings dialog (smooth animations), window bounds restore, and auto-rescan when a
// chapter file appears. The rescan check uses a scratch folder with copies of two
// small chapters; the real manga folder is only read.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { launchApp, ROOT, openSettings } from './harness.mjs'
import { BOOKS, needed } from './books.mjs'

const ok = (cond, label) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); if (!cond) process.exitCode = 1 }
const SOURCE = needed(BOOKS)
const USER_DATA = resolve(ROOT, '.tmp/settings-userdata')
const WATCH = resolve(ROOT, '.tmp/watch-series')

// Two smallest chapter files from the real folder (copied, never modified).
const smallest = readdirSync(SOURCE).filter((f) => /^ch\d+\.pdf$/.test(f))
  .map((f) => ({ f, size: statSync(join(SOURCE, f)).size })).sort((a, b) => a.size - b.size).slice(0, 2).map((x) => x.f)
rmSync(WATCH, { recursive: true, force: true })
mkdirSync(WATCH, { recursive: true })
copyFileSync(join(SOURCE, smallest[0]), join(WATCH, smallest[0]))

// 1) Settings dialog + window size.
let { app, page } = await launchApp({ fresh: true, userData: USER_DATA, pick: WATCH })
await openSettings(page, 'reading')
const box = page.locator('label:has-text("Smooth animations") input[type=checkbox]')
ok(await box.count() === 1 && !(await box.isChecked()), 'Settings shows "Smooth animations" off by default')
await box.check()
await page.waitForTimeout(400)
const saved = JSON.parse(readFileSync(join(USER_DATA, 'settings.json'), 'utf8'))
ok(saved.gpuAcceleration === true, 'turning it on saves gpuAcceleration: true')
ok(await page.locator('#settings button:has-text("Restart")').count() === 1, '"Restart now" appears')
await box.uncheck()
await page.waitForTimeout(400)
ok(JSON.parse(readFileSync(join(USER_DATA, 'settings.json'), 'utf8')).gpuAcceleration === false, 'turning it off saves false')
const kept = () => JSON.parse(readFileSync(join(USER_DATA, 'settings.json'), 'utf8')).animeStops
const anime = page.locator('[data-testid=anime-stops]')
ok(await anime.isChecked() && kept() === undefined, '"Where the anime stopped" is on from the start')
await anime.uncheck()
await page.waitForTimeout(400)
ok(kept() === false && !(await anime.isChecked()), 'and can be switched off')
await anime.check()
await page.waitForTimeout(400)
ok(kept() === undefined, 'and on again')
await page.click('[data-testid=settings-about]')
const about = await page.textContent('[data-testid=about-calendar]')
ok(about.includes('AniList') && about.includes('MangaUpdates'), 'About says where the calendar has its days from: MangaUpdates asks to be named')
const works = await page.textContent('[data-testid=about-sites]')
ok(works.includes('AniList') && works.includes('MangaUpdates'), 'and who says of the works on one\'s own sites what kind they are')
ok((await page.textContent('[data-testid=about-anime]')).includes('MangaUpdates'), 'and who has written down where an anime stopped')
await page.keyboard.press('Escape')
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ x: 140, y: 90, width: 1010, height: 730 }))
await page.waitForTimeout(900)
await app.close()

;({ app, page } = await launchApp({ userData: USER_DATA, pick: WATCH }))
const bounds = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds())
ok(Math.abs(bounds.x - 140) <= 2 && Math.abs(bounds.y - 90) <= 2 && bounds.width === 1010 && bounds.height === 730, `window bounds restored: ${JSON.stringify(bounds)}`)

// 2) Auto-rescan: add the scratch series, then drop a new chapter file into it.
await page.click('#add')
await page.click('[data-testid=choose-folder]')
await page.waitForSelector('[data-testid=scan-summary]')
await page.fill('input[name=title]', 'Watch Test')
await page.uncheck('[data-testid=find-online]') // offline add; tests/e2e/smart-add.mjs covers the online step
await page.click('#add-dialog button[type=submit]')
await page.waitForSelector('.card-meta')
ok((await page.textContent('.card-meta')).includes('1 chapter'), `before: ${await page.textContent('.card-meta')}`)
await page.waitForTimeout(1200) // the library save (debounced) starts the folder watcher
copyFileSync(join(SOURCE, smallest[1]), join(WATCH, smallest[1]))
await page.waitForFunction(() => document.querySelector('.card-meta')?.textContent?.includes('2 chapters'), null, { timeout: 15000 }).catch(() => {})
ok((await page.textContent('.card-meta')).includes('2 chapters'), `after copying a new file: ${await page.textContent('.card-meta')}`)
await app.close()

// 3) An answer that comes late does not take away what somebody typed meanwhile.
const LATE = resolve(ROOT, '.tmp/settings-late')
;({ app, page } = await launchApp({
  fresh: true, userData: LATE,
  preload: [resolve(import.meta.dirname, 'hold-answer.cjs')],
  env: { MANGA_SHELF_HOLD_HANDLE: 'anilist:status', MANGA_SHELF_HOLD_MS: '1500' }
}))
await openSettings(page, 'accounts')
await page.fill('[data-testid=anilist-client-id]', '12345')
await page.waitForFunction(() => /Not signed in/.test(document.querySelector('[data-testid=anilist-status]')?.textContent ?? ''), null, { timeout: 10000 })
ok(await page.inputValue('[data-testid=anilist-client-id]') === '12345' && await page.isEnabled('[data-testid=anilist-save-client]'), 'a late answer does not take away the client ID somebody typed')
await app.close()
rmSync(LATE, { recursive: true, force: true })
if (existsSync(WATCH)) rmSync(WATCH, { recursive: true, force: true })
