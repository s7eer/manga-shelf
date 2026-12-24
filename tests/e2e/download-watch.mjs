// Download folders: link a HakuNeko-style output folder, drop chapter folders and
// CBZ files while the app runs, and check the chapters land in the right series with
// a notification and a "new" mark. Also: a growing file is not imported early, and a
// disconnected folder is reported without crashing. Everything is built under .tmp.
import {
  appendFileSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync
} from 'node:fs'
import { join, resolve } from 'node:path'
import { launchApp, ROOT, shot, goHome, openSettings } from './harness.mjs'
import { makePng, makeZip } from './fixtures.mjs'

const ok = (cond, label) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); if (!cond) process.exitCode = 1 }
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

const BASE = resolve(ROOT, '.tmp/download-watch')
const LIB_A = join(BASE, 'library', 'Tokyo Ghoul re')
const LIB_B = join(BASE, 'library', 'Tokyo Ghoul')
const DL = join(BASE, 'downloads')
const DL_OFF = join(BASE, 'downloads-offline')
const FLAT = join(BASE, 'flat')
const USER_DATA = join(BASE, 'userdata')
const A_TITLE = 'Tokyo Ghoul:re'
const B_TITLE = 'Tokyo Ghoul'

rmSync(BASE, { recursive: true, force: true })
mkdirSync(LIB_A, { recursive: true })
mkdirSync(LIB_B, { recursive: true })
mkdirSync(join(DL, 'Tokyo Ghoul re'), { recursive: true })
mkdirSync(FLAT, { recursive: true })

const cbz = (pages = 2, color = [200, 60, 40]) => makeZip(
  Array.from({ length: pages }, (_, i) => ({
    name: `${String(i + 1).padStart(3, '0')}.png`,
    data: makePng(600, 900, i === 0 ? color : [30, 80, 200])
  }))
)
writeFileSync(join(LIB_A, 'ch1.cbz'), cbz(2))
writeFileSync(join(LIB_A, 'ch2.cbz'), cbz(2, [50, 120, 60]))
writeFileSync(join(LIB_B, 'ch1.cbz'), cbz(2, [160, 40, 160]))

const readJson = (name) => JSON.parse(readFileSync(join(USER_DATA, name), 'utf8'))
const text = async (page, selector) => (await page.textContent(selector).catch(() => null)) ?? ''
const waitNotice = (page, pattern, timeout = 30000) => page.waitForFunction(
  ([source]) => [...document.querySelectorAll('[data-testid=notice]')].some((node) => new RegExp(source).test(node.textContent ?? '')),
  [pattern.source], { timeout }
).then(() => true).catch(() => false)
const notice = (page, contains) => page.locator('[data-testid=notice]').filter({ hasText: contains }).last()
const action = (page, noticeText, label) => notice(page, noticeText).locator('[data-testid=notice-action]', { hasText: label })

/** Poll the saved library until `check` accepts its JSON. */
async function waitLibrary(check, timeout = 25000, label = 'library condition') {
  const end = Date.now() + timeout
  let latest = null
  while (Date.now() < end) {
    try { latest = readJson('library.json') } catch { /* not saved yet */ }
    if (latest && check(latest)) return latest
    await sleep(250)
  }
  console.log(`  (timed out waiting for ${label}; series: ${latest?.series?.map((s) => `${s.title}(${s.chapters.map((c) => c.key).join(',')})`).join(' | ') ?? 'none'})`)
  return latest
}
const found = (library, title, key) => library?.series?.find((s) => s.title === title)?.chapters?.find((c) => c.key === key)

async function addLibrarySeries(app, page, folder, title) {
  await app.evaluate((_electron, value) => { process.env.MANGA_SHELF_PICK = value }, folder)
  await page.click('#add')
  await page.click('[data-testid=choose-folder]')
  await page.waitForSelector('[data-testid=scan-summary]', { timeout: 20000 })
  await page.fill('input[name=title]', title)
  await page.uncheck('[data-testid=find-online]')
  await page.click('#add-dialog button[type=submit]')
  await page.waitForFunction((wanted) => [...document.querySelectorAll('.card-name')].some((node) => node.textContent === wanted), title, { timeout: 15000 })
  await page.waitForTimeout(500)
}

async function openFolders(page) {
  await openSettings(page, 'library')
  await page.waitForSelector('[data-testid=download-folders]', { timeout: 10000 })
}

const { app, page } = await launchApp({
  fresh: true,
  userData: USER_DATA,
  pick: LIB_A,
  env: {
    MANGA_SHELF_PICK_DOWNLOAD: DL,
    MANGA_SHELF_DOWNLOAD_DEBOUNCE: '150',
    MANGA_SHELF_DOWNLOAD_POLL: '400',
    MANGA_SHELF_DOWNLOAD_STABLE_MS: '1500'
  }
})
const errors = []
page.on('pageerror', (error) => errors.push(error.message))

// ---------- 1) Two library series, so a downloader name can be ambiguous.
await page.waitForSelector('#add', { timeout: 20000 })
await addLibrarySeries(app, page, LIB_A, A_TITLE)
await addLibrarySeries(app, page, LIB_B, B_TITLE)
ok(await page.locator('.series-card').count() === 2, 'two library series are ready')

// ---------- 2) Link the download folder; the series layout is detected and shown.
await openFolders(page)
ok((await text(page, '[data-testid=download-folders]')).includes('No download folder linked yet.'), 'Settings offers download folders')
await page.click('[data-testid=choose-download-folder]')
await page.waitForFunction((path) => document.querySelector('[data-testid=download-folder-path]')?.textContent === path, DL, { timeout: 15000 }).catch(() => {})
ok(await text(page, '[data-testid=download-folder-path]') === DL, 'download folder is linked')
ok(await text(page, '[data-testid=download-layout]') === 'Series folder / chapter folders or files', `layout preset is shown: ${await text(page, '[data-testid=download-layout]')}`)
ok(await page.locator('[data-testid=download-folder-missing]').count() === 0, 'a connected folder is not marked missing')
await shot(page, 'download-watch-settings')
await page.keyboard.press('Escape')
await page.waitForTimeout(500)

// ---------- 3) A new CBZ in the downloader's series folder: notification, new mark, open.
writeFileSync(join(DL, 'Tokyo Ghoul re', 'Ch. 3.cbz'), cbz(3))
ok(await waitNotice(page, /1 new chapter in Tokyo Ghoul:re/), `notification names the series (${await page.locator('[data-testid=notice]').allTextContents()})`)
ok(await action(page, 'new chapter', 'Open').count() === 1, 'the notification offers Open')
ok((await text(page, '[data-testid=card-new]')).includes('1 new'), `the shelf card marks the new chapter (${await text(page, '[data-testid=card-new]')})`)

let library = await waitLibrary((lib) => !!found(lib, A_TITLE, '3'), 25000, 'chapter 3 in the library')
const added3 = found(library, A_TITLE, '3')
ok(!!added3, 'chapter 3 was saved to the matching series')
ok(added3?.absolutePath?.toLowerCase() === join(DL, 'Tokyo Ghoul re', 'Ch. 3.cbz').toLowerCase(), `the chapter is a read-only reference to the download (${added3?.absolutePath})`)
ok(library.series.find((s) => s.title === B_TITLE)?.chapters.length === 1, 'the other series was not touched')

await action(page, 'new chapter', 'Open').click()
await page.waitForSelector('#shelf-title', { timeout: 10000 })
ok((await text(page, '#shelf-title')).includes('Tokyo Ghoul:re'), 'Open goes to the series shelf')
ok((await text(page, '[data-testid=shelf-new-count]')).includes('1 new'), `the shelf marks the new chapter (${await text(page, '[data-testid=shelf-new-count]')})`)
ok(await page.locator('.book.has-new').count() === 1, 'the volume with the new chapter is marked')
await shot(page, 'download-watch-shelf')
await page.click('.book.has-new')
await page.waitForSelector('[data-chapter="3"]', { timeout: 10000 })
ok(await page.locator('[data-testid=chapter-new-3]').count() === 1, 'the chapter list marks chapter 3 as new')
await page.click('[data-chapter="3"]')
await page.waitForSelector('#reader-back', { timeout: 15000 })
await page.waitForTimeout(700)
await page.click('#reader-back')
await page.waitForSelector('#detail-title', { timeout: 10000 })
await goHome(page)
await page.waitForSelector('.series-card', { timeout: 10000 })
library = await waitLibrary((lib) => !(lib.series.find((s) => s.title === A_TITLE)?.newChapters ?? []).includes('3'), 10000, 'the new mark to clear')
ok(!(library.series.find((s) => s.title === A_TITLE)?.newChapters ?? []).includes('3'), 'opening the chapter clears its new mark')

// ---------- 4) A chapter folder (images) is picked up as well.
const chapter4 = join(DL, 'Tokyo Ghoul re', 'Chapter 4')
mkdirSync(chapter4, { recursive: true })
writeFileSync(join(chapter4, '1.png'), makePng(600, 900, [20, 20, 20]))
writeFileSync(join(chapter4, '2.png'), makePng(600, 900, [220, 160, 20]))
library = await waitLibrary((lib) => !!found(lib, A_TITLE, '4'), 25000, 'chapter 4')
const added4 = found(library, A_TITLE, '4')
ok(!!added4 && added4.kind === 'images' && added4.absolutePath?.toLowerCase() === chapter4.toLowerCase(),
  `a chapter folder is added as a read-only image folder (${added4?.kind}, ${added4?.absolutePath})`)
ok(await waitNotice(page, /1 new chapter in Tokyo Ghoul:re/), 'the chapter folder also notifies')

// ---------- 5) A file that is still growing is not imported early.
const full = cbz(4, [90, 40, 140])
const growing = join(DL, 'Tokyo Ghoul re', 'Ch. 5.cbz')
writeFileSync(growing, full.subarray(0, Math.floor(full.length * 0.55)))
for (let i = 0; i < 4; i++) {
  await sleep(400)
  appendFileSync(growing, Buffer.alloc(1024, 0))
}
// The last write was just now, well inside the 1.5 s stability window.
library = readJson('library.json')
ok(!found(library, A_TITLE, '5'), 'a still-growing file was not imported early')
await sleep(500)
library = readJson('library.json')
ok(!found(library, A_TITLE, '5'), 'the growing file stays out while it keeps changing')
writeFileSync(growing, full)
library = await waitLibrary((lib) => !!found(lib, A_TITLE, '5'), 25000, 'the finished chapter 5')
ok(!!found(library, A_TITLE, '5'), 'the completed file is imported once it is stable')

// ---------- 6) An ambiguous downloader name asks once and remembers the answer.
const v2 = join(DL, 'Tokyo Ghoul re v2')
mkdirSync(v2, { recursive: true })
writeFileSync(join(v2, 'Ch. 6.cbz'), cbz(2))
await page.waitForSelector('#download-match-dialog[open]', { timeout: 25000 }).catch(() => {})
ok(await page.locator('#download-match-dialog[open]').count() === 1, 'an ambiguous download opens the match dialog')
ok(await page.locator('[data-testid=download-match-choice]').count() >= 2, 'the dialog lists the plausible library series')
await shot(page, 'download-watch-match')
await page.locator('[data-testid=download-match-choice]', { hasText: A_TITLE }).click()
await page.click('[data-testid=download-match-confirm]')
library = await waitLibrary((lib) => !!found(lib, A_TITLE, '6'), 25000, 'chapter 6 in the chosen series')
ok(!!found(library, A_TITLE, '6'), 'the chosen series receives the downloaded chapter')
ok(!found(library, B_TITLE, '6'), 'the other candidate did not receive it')
writeFileSync(join(v2, 'Ch. 7.cbz'), cbz(2))
library = await waitLibrary((lib) => !!found(lib, A_TITLE, '7'), 25000, 'chapter 7 through the remembered mapping')
ok(!!found(library, A_TITLE, '7'), 'the next chapter goes to the same series without asking')
ok(await page.locator('#download-match-dialog[open]').count() === 0, 'no second question for the remembered mapping')
const aId = library.series.find((s) => s.title === A_TITLE)?.id
let mapping = null
for (let i = 0; i < 40 && !mapping; i++) {
  try { mapping = readJson('settings.json').downloadMappings?.['tokyoghoulrev2'] ?? null } catch { /* being written */ }
  if (!mapping) await sleep(250)
}
ok(!!mapping && mapping === aId,
  `the choice is remembered in settings (${JSON.stringify(readJson('settings.json').downloadMappings)})`)

// ---------- 7) The folder disappears and comes back: shown, no crash, chapters kept.
renameSync(DL, DL_OFF)
ok(await waitNotice(page, /Download folder not found/, 15000), 'a disconnected download folder is reported')
await openFolders(page)
await page.waitForSelector('[data-testid=download-folder-missing]', { timeout: 15000 }).catch(() => {})
ok(await page.locator('[data-testid=download-folder-missing]').count() === 1, 'Settings shows the folder as missing')
ok((await text(page, '[data-testid=download-folder-missing]')).includes('not found'), 'the missing message is friendly')
await shot(page, 'download-watch-missing')
renameSync(DL_OFF, DL)
await sleep(1800) // let the watcher's poll notice the folder is back
await page.click('[data-testid=refresh-download-folders]')
await page.waitForFunction(() => document.querySelectorAll('[data-testid=download-folder-missing]').length === 0, null, { timeout: 15000 }).catch(() => {})
ok(await page.locator('[data-testid=download-folder-missing]').count() === 0, 'the folder is healthy again after reconnecting')
ok(!(await text(page, '[data-testid=download-folder-count]')).startsWith('0 chapters'), `Settings counts the chapters again (${await text(page, '[data-testid=download-folder-count]')})`)
await page.keyboard.press('Escape')
await page.waitForTimeout(400)

library = readJson('library.json')
ok(!!found(library, A_TITLE, '3') && !!found(library, A_TITLE, '4') && !!found(library, A_TITLE, '5'),
  'downloaded chapters stay in the library while the drive is away')
ok(await page.locator('[data-testid=error-fallback]').count() === 0, 'no error screen during the whole run')

// ---------- 8) A flat download folder: "<Series> - Ch 12.cbz" files.
writeFileSync(join(FLAT, 'Tokyo Ghoul re - Ch. 8.cbz'), cbz(2))
await openFolders(page)
await page.uncheck('[data-testid=auto-lookup-online]').catch(() => {})
await app.evaluate((_electron, value) => { process.env.MANGA_SHELF_PICK_DOWNLOAD = value }, FLAT)
await page.click('[data-testid=choose-download-folder]')
const flatRow = page.locator('[data-testid=download-folder-row]').filter({ hasText: FLAT })
await flatRow.waitFor({ timeout: 15000 }).catch(() => {})
ok(await flatRow.count() === 1, 'a second download folder can be linked')
ok((await flatRow.locator('[data-testid=download-layout]').textContent().catch(() => '')) === 'Flat files',
  `the flat layout is detected and shown (${await flatRow.count() ? await flatRow.locator('[data-testid=download-layout]').textContent() : ''})`)
await shot(page, 'download-watch-flat-settings')
await page.keyboard.press('Escape')
await page.waitForTimeout(400)

library = await waitLibrary((lib) => !!found(lib, A_TITLE, '8'), 25000, 'flat chapter 8')
const flat8 = found(library, A_TITLE, '8')
ok(!!flat8 && flat8.absolutePath?.toLowerCase() === join(FLAT, 'Tokyo Ghoul re - Ch. 8.cbz').toLowerCase(),
  `a flat file reaches its series (${flat8?.absolutePath})`)

writeFileSync(join(FLAT, 'Tokyo Ghoul re - Ch. 9.cbz'), cbz(2))
library = await waitLibrary((lib) => !!found(lib, A_TITLE, '9'), 25000, 'flat chapter 9')
ok(!!found(library, A_TITLE, '9'), 'a new flat file is added while the app runs')

writeFileSync(join(FLAT, 'Berserk - Ch. 1.cbz'), cbz(2))
library = await waitLibrary((lib) => !!lib.series.find((s) => s.title === 'Berserk'), 25000, 'the new Berserk series')
const berserk = library.series.find((s) => s.title === 'Berserk')
ok(!!berserk && berserk.downloadSource?.layout === 'flat' && berserk.downloadSource.folder.toLowerCase() === FLAT.toLowerCase(),
  `an unknown flat series is created through the auto-import path (${JSON.stringify(berserk?.downloadSource)})`)
ok(!!found(library, 'Berserk', '1') && found(library, 'Berserk', '1').absolutePath?.toLowerCase().startsWith(FLAT.toLowerCase()),
  'its chapter points at the flat download file')
writeFileSync(join(FLAT, 'Berserk - Ch. 2.cbz'), cbz(2))
library = await waitLibrary((lib) => !!found(lib, 'Berserk', '2'), 25000, 'flat chapter 2 for the new series')
ok(!!found(library, 'Berserk', '2'), 'the next flat chapter joins the same new series')
ok(await waitNotice(page, /1 new chapter in Berserk/), 'a flat download notifies too')
ok(!!found(library, A_TITLE, '8') && !found(library, B_TITLE, '2'), 'flat files are routed by the series name')
await shot(page, 'download-watch-flat')

// Two chapters at once: one notification for the pair.
const pair = [cbz(2), cbz(2)]
pair.forEach((file, index) => writeFileSync(join(FLAT, `Berserk - Ch. ${3 + index}.cbz`), file))
library = await waitLibrary((lib) => !!found(lib, 'Berserk', '3') && !!found(lib, 'Berserk', '4'), 25000, 'two chapters at once')
ok(!!found(library, 'Berserk', '3') && !!found(library, 'Berserk', '4'), 'two chapters dropped together are both added')
ok(await waitNotice(page, /2 new chapters in Berserk/, 15000), 'one notification covers both new chapters')
// The other series got many chapters in a short time: they are told together, not one by one.
writeFileSync(join(DL, 'Tokyo Ghoul re', 'Ch. 10.cbz'), cbz(2))
library = await waitLibrary((lib) => !!found(lib, A_TITLE, '10'), 25000, 'chapter 10')
ok(await page.locator('[data-testid=notice]').filter({ hasText: 'new chapter in Tokyo Ghoul:re' }).count() <= 3, 'a downloader that writes one chapter after the other does not bring a message for each')

// ---------- 9) An unknown series-folder download is created by auto-import, then grows.
const CLAYMORE = join(DL, 'Claymore')
mkdirSync(CLAYMORE, { recursive: true })
writeFileSync(join(CLAYMORE, 'Ch. 1.cbz'), cbz(2))
library = await waitLibrary((lib) => !!lib.series.find((s) => s.title === 'Claymore'), 25000, 'the new Claymore series')
const claymore = library.series.find((s) => s.title === 'Claymore')
ok(!!claymore && claymore.rootPath.toLowerCase() === CLAYMORE.toLowerCase() && claymore.downloadSource?.layout === 'series',
  `an unknown series folder is added as its own series (${claymore?.rootPath})`)
ok(!!found(library, 'Claymore', '1'), 'its first chapter is in the library')
ok(await waitNotice(page, /Added:? Claymore/, 8000), 'the auto-import notice names the new series')
writeFileSync(join(CLAYMORE, 'Ch. 2.cbz'), cbz(2))
library = await waitLibrary((lib) => !!found(lib, 'Claymore', '2'), 25000, 'Claymore chapter 2')
ok(!!found(library, 'Claymore', '2'), 'a later chapter joins the same new series')
ok(await waitNotice(page, /new chapter in Claymore/), 'the later chapter notifies once')

// The card of a series that came from the disconnected folder is marked too.
await goHome(page)
renameSync(DL, DL_OFF)
ok(await waitNotice(page, /Download folder not found/, 15000), 'the disconnect is reported again')
await page.waitForFunction(() => [...document.querySelectorAll('.series-card-wrap.is-missing .card-name')].some((node) => node.textContent === 'Claymore'),
  null, { timeout: 15000 }).catch(() => {})
ok(await page.locator('.series-card-wrap.is-missing', { hasText: 'Claymore' }).count() === 1, 'the downloaded series is marked as missing on the shelf')
await shot(page, 'download-watch-missing-card')
renameSync(DL_OFF, DL)
await page.waitForFunction(() => ![...document.querySelectorAll('.series-card-wrap.is-missing .card-name')].some((node) => node.textContent === 'Claymore'),
  null, { timeout: 15000 }).catch(() => {})
ok(await page.locator('.series-card-wrap.is-missing', { hasText: 'Claymore' }).count() === 0, 'reconnecting clears the missing mark')

// ---------- 10) The app never writes inside the download folder.
const snapshot = (dir) => {
  const out = []
  const walk = (folder) => {
    for (const name of readdirSync(folder).sort()) {
      const full = join(folder, name)
      const stat = statSync(full)
      out.push(`${full}|${stat.size}|${stat.mtimeMs}`)
      if (stat.isDirectory()) walk(full)
    }
  }
  walk(dir)
  return out.join('\n')
}
const before = snapshot(DL)
await sleep(1500)
const after = snapshot(DL)
ok(before === after, 'nothing in the download folder was written, renamed or moved')
ok(errors.length === 0, `no page errors (${errors.join('; ')})`)

// ---------- 11) Restart: links, mappings and downloaded chapters come back once.
const finalLibrary = readJson('library.json')
const keysOf = (library, title) => (library.series.find((s) => s.title === title)?.chapters ?? []).map((chapter) => chapter.key).join(',')
const finalKeys = ['Tokyo Ghoul:re', 'Tokyo Ghoul', 'Berserk', 'Claymore'].map((title) => keysOf(finalLibrary, title))
await app.close()

const again = await launchApp({ userData: USER_DATA })
await again.page.waitForSelector('.series-card', { timeout: 20000 })
await again.page.waitForTimeout(3000)
const restartedLibrary = readJson('library.json')
ok(['Tokyo Ghoul:re', 'Tokyo Ghoul', 'Berserk', 'Claymore'].every((title, index) => keysOf(restartedLibrary, title) === finalKeys[index]),
  'a restart keeps every downloaded chapter exactly once')
ok(await again.page.locator('#download-match-dialog[open]').count() === 0, 'the remembered mapping is used after a restart')
const restartedSettings = readJson('settings.json')
ok(restartedSettings.downloadFolders?.length === 2, 'both download folders are remembered after a restart')
await again.app.close()
