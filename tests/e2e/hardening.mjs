// Hardening checks: single-instance focus, mid-read file loss, a missing series folder,
// and recovery from library.json.bak. Only copies under .tmp are ever modified.
import { spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import electronPath from 'electron'
import { launchApp, ROOT, cleanEnv, goHome } from './harness.mjs'

const ok = (condition, label) => {
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${label}`)
  if (!condition) process.exitCode = 1
}

const SOURCE = 'D:/Manga/TokyoGhoulRe'
const TMP = resolve(ROOT, '.tmp/hardening')
const source = (name) => join(SOURCE, name)
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

if (!existsSync(source('ch42.pdf')) || !existsSync(source('ch23.pdf'))) {
  console.log('SKIP  the real manga folder is not available at', SOURCE)
  process.exit(0)
}
rmSync(TMP, { recursive: true, force: true })
mkdirSync(TMP, { recursive: true })

function prepareFolder(folder, files) {
  rmSync(folder, { recursive: true, force: true })
  mkdirSync(folder, { recursive: true })
  for (const [target, origin] of files) copyFileSync(source(origin), join(folder, target))
}

async function addSeries(page, title) {
  await page.waitForSelector('#add', { timeout: 20000 })
  await page.click('#add')
  await page.click('[data-testid=choose-folder]')
  await page.waitForSelector('[data-testid=scan-summary]', { timeout: 30000 })
  await page.fill('input[name=title]', title)
  await page.uncheck('[data-testid=find-online]') // offline add; tests/e2e/smart-add.mjs covers the online step
  await page.click('#add-dialog button[type=submit]')
  await page.waitForSelector('.series-card', { timeout: 15000 })
  await page.waitForTimeout(800) // let the debounced save reach disk
}

const waitForCanvas = (page) => page.waitForFunction(() => {
  const boxes = [...document.querySelectorAll('#spread .page-button:not(.end-card)')]
  return boxes.length > 0 && boxes.every((box) => box.querySelector('.page-host canvas'))
}, null, { timeout: 30000 })

async function moveWithRetry(from, to) {
  for (let attempt = 0; attempt < 12; attempt++) {
    try {
      renameSync(from, to)
      return true
    } catch {
      await sleep(200)
    }
  }
  return false
}

/* 1) A second launch must restore and focus the window that is already open. */
{
  const userData = resolve(TMP, 'focus-userdata')
  const { app, page } = await launchApp({ fresh: true, userData })
  await page.waitForSelector('#add', { timeout: 20000 })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].minimize())
  await page.waitForTimeout(700)
  const wasMinimized = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMinimized())
  ok(wasMinimized, 'first window is minimized before the second launch')

  const second = spawnSync(electronPath, [ROOT], {
    env: cleanEnv({ MANGA_SHELF_USER_DATA: userData, ELECTRON_RENDERER_URL: '' }),
    timeout: 20000,
    encoding: 'utf8',
    windowsHide: true
  })
  ok(second.status === 0, `second launch exits on its own (status ${second.status})`)

  let state = null
  for (let attempt = 0; attempt < 24; attempt++) {
    state = await app.evaluate(({ BrowserWindow }) => {
      const windows = BrowserWindow.getAllWindows()
      const win = windows[0]
      return {
        count: windows.length,
        minimized: win ? win.isMinimized() : true,
        visible: win ? win.isVisible() : false,
        focused: win ? win.isFocused() : false
      }
    })
    if (state.focused && !state.minimized) break
    await page.waitForTimeout(250)
  }
  ok(state?.count === 1, `only one window exists (${state?.count})`)
  ok(!!state && !state.minimized && state.visible, 'the existing window was restored')
  ok(!!state?.focused, 'the existing window was focused')
  await app.close()
}

/* 2) A corrupt library.json with a good .bak comes back intact. */
{
  const folder = resolve(TMP, 'corrupt-series')
  const userData = resolve(TMP, 'corrupt-userdata')
  prepareFolder(folder, [['ch1.pdf', 'ch42.pdf']])
  let { app, page } = await launchApp({ fresh: true, userData, pick: folder })
  await addSeries(page, 'Recovered Series')
  await app.close()

  const libraryFile = join(userData, 'library.json')
  const good = readFileSync(libraryFile, 'utf8')
  writeFileSync(join(userData, 'library.json.bak'), good)
  writeFileSync(libraryFile, '{"series": [ this is not a library')

  ;({ app, page } = await launchApp({ userData }))
  await page.waitForSelector('.series-card', { timeout: 20000 })
  ok((await page.textContent('.series-card')).includes('Recovered Series'), 'the series is recovered from .bak')
  const notice = await page.locator('.app-notice').first().textContent().catch(() => '')
  ok(/backup/i.test(notice), `the window explains the recovery: "${notice.trim()}"`)
  const restored = JSON.parse(readFileSync(libraryFile, 'utf8'))
  ok(restored.series?.[0]?.title === 'Recovered Series', 'library.json is usable again')
  ok(readdirSync(userData).some((name) => name.includes('.corrupt-')), 'the damaged file is kept aside')
  await app.close()
}

/* 2b) Main and every backup corrupt: a blocking recovery screen, never an editable empty shelf. */
{
  const folder = resolve(TMP, 'blocked-series')
  const userData = resolve(TMP, 'blocked-userdata')
  prepareFolder(folder, [['ch1.pdf', 'ch42.pdf']])
  let { app, page } = await launchApp({ fresh: true, userData, pick: folder })
  await addSeries(page, 'Blocked Series')
  await app.close()

  const libraryFile = join(userData, 'library.json')
  const damaged = '{"version":1,"series":'
  writeFileSync(libraryFile, damaged)
  for (const name of ['library.json.bak', 'library.json.bak2', 'library.json.bak3']) {
    writeFileSync(join(userData, name), damaged)
  }
  // The copies of the last days would bring it back as well (tests/library-safety.test.ts).
  for (const name of readdirSync(userData).filter((file) => /^library\.(?:day|before)-/.test(file))) writeFileSync(join(userData, name), damaged)

  ;({ app, page } = await launchApp({ userData }))
  await page.waitForSelector('#library-recovery', { timeout: 20000 })
  const screen = (await page.textContent('#library-recovery')) ?? ''
  ok(/damaged/i.test(screen), 'the blocking screen says the library is damaged')
  ok(screen.toLowerCase().includes(userData.toLowerCase()), `the screen names the folder: "${screen.slice(0, 220)}"`)
  ok(/Open folder/i.test(screen), 'the Open folder action is offered')
  ok(/Start a new empty library/i.test(screen), 'starting a new empty library is offered')
  ok(await page.locator('.series-card').count() === 0, 'no editable series cards are shown')
  ok(await page.locator('#add').count() === 0, 'the Add button is not shown')
  ok(await page.locator('#recovery-open-folder').count() === 1, 'Open folder is a real button')
  ok(await page.locator('#recovery-start-empty').count() === 1, 'Start a new empty library is a real button')
  const corruptFiles = readdirSync(userData).filter((name) => name.includes('.corrupt-'))
  ok(corruptFiles.length >= 1, 'the damaged main file was kept aside')
  for (const name of ['library.json.bak', 'library.json.bak2', 'library.json.bak3']) {
    ok(existsSync(join(userData, name)), `${name} is still on disk`)
  }

  await page.click('#recovery-start-empty')
  ok(await page.locator('#recovery-confirm-empty').count() === 1, 'starting empty needs an explicit second confirmation')
  ok(await page.locator('#add').count() === 0, 'the shelf is still not editable before confirmation')
  await page.click('#recovery-confirm-empty')
  await page.waitForSelector('#add', { timeout: 20000 })
  ok(await page.locator('.series-card').count() === 0, 'the confirmed new library is empty')
  const keptFolders = readdirSync(userData).filter((name) => name.startsWith('library-damaged-'))
  ok(keptFolders.length === 1, `the damaged files are kept in a dated folder (${keptFolders[0] ?? 'none'})`)
  ok(readdirSync(join(userData, keptFolders[0])).some((name) => name.startsWith('library.json.bak')), 'the old backups are inside the kept folder')
  const fresh = JSON.parse(readFileSync(libraryFile, 'utf8'))
  ok(fresh.series?.length === 0 && fresh.intentionalEmpty === true, 'the new library.json is an intentional empty shelf')
  await app.close()
}

/* 2c) A failed final save keeps the window open and offers Retry / Quit without saving. */
{
  const folder = resolve(TMP, 'quit-series')
  const userData = resolve(TMP, 'quit-userdata')
  prepareFolder(folder, [['ch1.pdf', 'ch42.pdf']])
  const { app, page } = await launchApp({ fresh: true, userData, pick: folder })
  let libraryFile = join(userData, 'library.json')
  try {
    await addSeries(page, 'Quit Series')
    await page.click('.series-card')
    await page.waitForSelector('.book')
    await page.click('.book')
    await page.waitForSelector('[data-chapter="1"]')
    await page.click('[data-chapter="1"]')
    await waitForCanvas(page)

    // Answer the native dialog from the test process; keep each dialog open
    // until the test has checked the window is still there.
    await app.evaluate(({ dialog }) => {
      const state = { dialogs: [], answers: [] }
      globalThis.__quitSaveTest = state
      dialog.showMessageBox = async (_window, options) => {
        state.dialogs.push(options)
        while (state.answers.length === 0) await new Promise((done) => setTimeout(done, 50))
        return { response: state.answers.shift(), checkboxChecked: false }
      }
    })

    // A library change that has not reached disk, and a main file that cannot
    // be replaced: the async save and the quit-time sync save both fail.
    const before = readFileSync(libraryFile, 'utf8')
    chmodSync(libraryFile, 0o444)
    await page.keyboard.press('b')
    await page.waitForSelector('.app-notice-error', { timeout: 10000 })
    await page.waitForTimeout(500)

    const closed = new Promise((done) => app.once('close', done))
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())

    let dialogs = []
    for (let attempt = 0; attempt < 40; attempt++) {
      dialogs = await app.evaluate(() => globalThis.__quitSaveTest.dialogs)
      if (dialogs.length) break
      await sleep(250)
    }
    ok(dialogs.length >= 1, 'the final-save failure dialog is shown')
    const first = dialogs[0] ?? {}
    ok(/could not save/i.test(`${first.message ?? ''} ${first.detail ?? ''}`), 'the dialog explains that the save failed')
    ok(
      Array.isArray(first.buttons)
        && first.buttons[0] === 'Retry'
        && first.buttons[1] === 'Keep the app open'
        && first.buttons[2] === 'Quit without saving',
      `the dialog offers Retry / Keep the app open / Quit without saving (${(first.buttons ?? []).join(' / ')})`
    )
    const openAfterFailure = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)
    ok(openAfterFailure === 1, `the window stays open after the failed final save (${openAfterFailure} window(s))`)

    // Retry still cannot write (the file is read-only), so the dialog returns
    // with all three choices instead of trapping the user in a loop.
    await app.evaluate(() => { globalThis.__quitSaveTest.answers.push(0) })
    for (let attempt = 0; attempt < 40; attempt++) {
      dialogs = await app.evaluate(() => globalThis.__quitSaveTest.dialogs)
      if (dialogs.length >= 2) break
      await sleep(250)
    }
    ok(dialogs.length >= 2, 'Retry still failing shows the choice again instead of closing')
    const second = dialogs[1] ?? {}
    ok(
      Array.isArray(second.buttons) && second.buttons.includes('Keep the app open'),
      `a failed Retry can return to the window (${(second.buttons ?? []).join(' / ')})`
    )
    ok(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length) === 1, 'the window is still open after a failed Retry')

    // "Keep the app open" cancels the quit and returns to the window with the
    // save-error notice visible.
    await app.evaluate(() => { globalThis.__quitSaveTest.answers.push(1) })
    await sleep(800)
    ok(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length) === 1, 'Keep the app open leaves the window open')
    const notice = page.locator('.app-notice-error')
    await notice.first().waitFor({ timeout: 10000 }).catch(() => {})
    ok(await notice.count() > 0, 'the save-error notice is visible after keeping the app open')
    const noticeText = (await notice.first().textContent().catch(() => '')) ?? ''
    ok(/isn.t being saved|could not|failed|not saved|denied access|in use|drive stopped|disk is full/i.test(noticeText), `the notice explains that the change was not saved: "${noticeText.trim()}"`)

    // Closing again asks once more; only the explicit discard may close.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
    for (let attempt = 0; attempt < 40; attempt++) {
      dialogs = await app.evaluate(() => globalThis.__quitSaveTest.dialogs)
      if (dialogs.length >= 3) break
      await sleep(250)
    }
    ok(dialogs.length >= 3, 'closing again after Keep the app open offers the choice again')

    // Explicit discard; only then may the window close.
    await app.evaluate(() => { globalThis.__quitSaveTest.answers.push(2) })
    await Promise.race([closed, sleep(15000).then(() => { throw new Error('the app did not close after Quit without saving') })])
    ok(readFileSync(libraryFile, 'utf8') === before, 'Quit without saving leaves the previous library.json untouched')
  } finally {
    try { chmodSync(libraryFile, 0o666) } catch { /* already writable */ }
    try { await app.close() } catch { /* already closed */ }
  }
}

/* 3) Removing a chapter file mid-read must show a friendly error, not hang. */
{
  const folder = resolve(TMP, 'read-series')
  const userData = resolve(TMP, 'read-userdata')
  const offline = resolve(TMP, 'offline-ch1.pdf')
  // ch1 is the large 233 MB scan: its last pages are not in the first range chunk,
  // so jumping there after the file disappears really issues a failing range request.
  prepareFolder(folder, [['ch1.pdf', 'ch1.pdf'], ['ch2.pdf', 'ch23.pdf']])
  rmSync(offline, { force: true })
  const { app, page } = await launchApp({ fresh: true, userData, pick: folder, env: { MANGA_SHELF_WATCH: 'off' } })
  await addSeries(page, 'Broken Chapter')
  await page.click('.series-card')
  await page.waitForSelector('.book')
  await page.click('.book')
  await page.waitForSelector('[data-chapter="1"]')
  await page.click('[data-chapter="1"]')
  await waitForCanvas(page)

  const deleted = await moveWithRetry(join(folder, 'ch1.pdf'), offline)
  ok(deleted && !existsSync(join(folder, 'ch1.pdf')), 'the scratch chapter file was removed mid-read')
  // Page 40 lives outside the bytes pdf.js already has; this issues a range request.
  await page.evaluate(() => {
    const input = document.querySelector('.page-scrubber-input')
    if (!input) return
    input.value = '40'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })

  const banner = page.locator('[data-testid=reader-error], [data-testid=reader-render-error]')
  await banner.first().waitFor({ timeout: 40000 }).catch(() => {})
  ok(await banner.count() > 0, 'the reader shows an error instead of loading forever')
  const message = (await banner.first().textContent().catch(() => '')).trim()
  ok(/can.t be found|became unavailable|could not be read|could not be rendered|stopped responding|interrupted/i.test(message), `the message is friendly: "${message}"`)
  ok(!/manga:\/\/|\bENOENT\b|\b404\b/i.test(message), 'no raw URL, ENOENT or 404 is shown')
  ok(await page.locator('#reader-retry, #reader-retry-render').count() > 0, 'a Try again button is shown')
  ok(await page.isEnabled('#next'), 'Next stays enabled after the failure')
  ok(await page.isEnabled('#previous'), 'Previous stays enabled after the failure')

  await page.click('#next')
  await page.waitForTimeout(1500)
  const counterWhileBroken = await page.textContent('#counter')
  ok(!counterWhileBroken.includes('loading'), `Next responds instead of hanging ("${counterWhileBroken}")`)

  ok(await moveWithRetry(offline, join(folder, 'ch1.pdf')), 'the scratch chapter file is restored')
  await page.locator('#reader-retry, #reader-retry-render').first().click()
  await banner.first().waitFor({ state: 'detached', timeout: 40000 }).catch(() => {})
  await waitForCanvas(page)
  ok(await banner.count() === 0, 'Try again recovers the reader after the file is back')
  await page.keyboard.press('ArrowLeft')
  await page.waitForTimeout(2000)
  ok(!(await page.textContent('#counter')).includes('loading'), 'Next keeps working after recovery')
  await app.close()
}

/* 4) A missing series folder is marked, and "Choose folder…" repoints it. */
{
  const original = resolve(TMP, 'missing-series')
  const relocated = resolve(TMP, 'missing-series-moved')
  const userData = resolve(TMP, 'missing-userdata')
  prepareFolder(original, [['ch1.pdf', 'ch42.pdf'], ['ch2.pdf', 'ch23.pdf']])
  prepareFolder(relocated, [['ch1.pdf', 'ch42.pdf'], ['ch2.pdf', 'ch23.pdf']])

  let { app, page } = await launchApp({ fresh: true, userData, pick: original })
  await addSeries(page, 'Moving Series')
  await app.close()
  rmSync(original, { recursive: true, force: true })

  ;({ app, page } = await launchApp({ userData, pick: relocated }))
  await page.waitForSelector('.series-card', { timeout: 20000 })
  ok((await page.textContent('.series-card')).includes('Folder not found'), 'the library card is marked as missing')
  await page.click('.series-card')
  const banner = page.locator('[data-testid=missing-folder]')
  await banner.waitFor({ timeout: 10000 })
  const text = (await banner.textContent()).trim()
  ok(/Folder not found/i.test(text) && /reconnect the drive/i.test(text), `the shelf explains what to do: "${text}"`)
  await page.click('[data-testid=missing-folder-choose]')
  await banner.waitFor({ state: 'detached', timeout: 30000 })
  await page.waitForTimeout(1000)
  ok(/2 chapters/.test(await page.textContent('#shelf-count')), `the relocated folder is scanned (${await page.textContent('#shelf-count')})`)
  const library = JSON.parse(readFileSync(join(userData, 'library.json'), 'utf8'))
  const savedRoot = library.series?.[0]?.rootPath ?? ''
  ok(resolve(savedRoot).toLowerCase() === resolve(relocated).toLowerCase(), `rootPath now points at the chosen folder (${savedRoot})`)
  await goHome(page)
  await page.waitForTimeout(500)
  ok(!(await page.textContent('.series-card')).includes('Folder not found'), 'the card is no longer marked as missing')
  await app.close()
}

console.log('hardening checks finished')
