import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { goHome, launchApp, openSettings as openSection, ROOT } from './harness.mjs'
import { makePng } from './fixtures.mjs'

const base = mkdtempSync(join(ROOT, '.tmp/auto-update-'))
const userData = join(base, 'user-data')
const manga = join(base, 'manga')
const chapter = join(manga, 'Chapter 1')
const installerMarker = join(userData, 'test-update-install.json')
const libraryFile = join(userData, 'library.json')
const version = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version
const nextVersion = `${Number(version.split('.')[0]) + 1}.0.0`
const manifestPath = '/latest.yml'
const installerPath = '/fake-setup.exe'
const payloadPath = '/downloads/fake-setup.exe'
const installer = Buffer.from('A fake test payload. The test never executes it.')
const sha512 = createHash('sha512').update(installer).digest('base64')
const manifest = () => `version: ${availableVersion}
files:
  - url: ${installerPath.slice(1)}
    sha512: ${sha512}
    size: ${installer.length}
releaseDate: '2026-11-23T00:00:00.000Z'
`

function sendManifest(response) {
  response.writeHead(200, { 'Content-Encoding': 'gzip', 'Content-Type': 'application/yaml' })
  response.end(gzipSync(manifest()))
}

let availableVersion = version
let disconnected = false
let manifestResponse
let deferManifest = true
let installerResponse
let manifestRequests = 0
let installerRequests = 0
const server = createServer((request, response) => {
  if (new URL(request.url, 'http://127.0.0.1').pathname === manifestPath) {
    manifestRequests++
    if (disconnected) {
      request.socket.destroy()
    } else if (deferManifest) {
      manifestResponse = response
    } else {
      sendManifest(response)
    }
  } else if (request.url === installerPath) {
    response.writeHead(302, { Location: payloadPath }).end()
  } else if (request.url === payloadPath) {
    installerRequests++
    installerResponse = response
  } else {
    response.writeHead(404).end()
  }
})

function testData() {
  mkdirSync(chapter, { recursive: true })
  mkdirSync(userData, { recursive: true })
  for (let page = 1; page <= 5; page++) {
    writeFileSync(join(chapter, `${page}.png`), makePng(300, 420, [page * 38, 60, 60]))
  }
  const library = JSON.parse(readFileSync(join(ROOT, 'tests/fixtures/library-before-updates.json'), 'utf8'))
  library.series[0].rootPath = manga
  writeFileSync(libraryFile, JSON.stringify(library))
  writeFileSync(join(userData, 'test-app-update.yml'), 'updaterCacheDirName: manga-shelf-e2e-updater\n')
}

const getStatus = (page) => page.getByTestId('update-status')
const openSettings = async (page) => {
  await openSection(page, 'updates')
  await page.getByRole('heading', { name: 'Updates', exact: true }).waitFor()
}
const checkNow = (page) => page.getByRole('button', { name: 'Check now', exact: true }).click()
const waitForStatus = (page, pattern) => getStatus(page).filter({ hasText: pattern }).waitFor()
const waitForPage = (page, number) => page.waitForSelector(`#spread[data-pages="${number}"] canvas`)

async function waitFor(condition, message) {
  const deadline = Date.now() + 5000
  while (Date.now() < deadline) {
    const value = await condition()
    if (value) return value
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  throw new Error(message)
}

let app
try {
  testData()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const feedUrl = `http://127.0.0.1:${server.address().port}/`
  const launch = (extraEnv = {}) => launchApp({
    userData,
    env: {
      LOCALAPPDATA: join(base, 'local'),
      MANGA_SHELF_TEST_UPDATE_FEED: feedUrl,
      MANGA_SHELF_TEST_UPDATE_STARTUP_MS: '60000',
      ...extraEnv
    }
  })
  let page
  ;({ app, page } = await launch())
  const banner = () => page.getByTestId('update-banner')

  await openSettings(page)
  assert.equal(await page.getByText(`Current version ${version}`, { exact: true }).count(), 1)
  const automatic = page.getByRole('switch', { name: /^Check for updates automatically/ })
  assert.equal(await automatic.isChecked(), true)
  // The switch moves when the choice is saved, a moment after the press.
  await automatic.click()
  await page.waitForFunction(() => window.mangaShelf.getSettings().then((settings) => !settings.autoUpdate))
  console.log('PASS  Settings shows the installed version and the default-on preference, and saves an opt-out')

  const currentRequest = once(server, 'request')
  await checkNow(page)
  await waitForStatus(page, /^Checking for updates/)
  await currentRequest
  assert.ok(manifestResponse, 'the updater requested latest.yml')
  sendManifest(manifestResponse)
  deferManifest = false
  await waitForStatus(page, /up to date/)
  console.log('PASS  Check now moves from checking to up to date')

  await page.keyboard.press('Escape')
  await page.locator('#resume').click()
  await waitForPage(page, 2)
  console.log('PASS  The library from before updates still resumes at its saved page')

  availableVersion = nextVersion
  // The reader lies over the rail: whoever wants the settings leaves it first, and reads on while the update comes.
  await goHome(page)
  await openSettings(page)
  await checkNow(page)
  await waitForStatus(page, 'Downloading 0%')
  await page.keyboard.press('Escape')
  await page.locator('#resume').click()
  await waitForPage(page, 2)
  await waitFor(() => installerResponse, 'The updater never requested the installer')
  installerResponse.writeHead(200, { 'Content-Length': installer.length })
  installerResponse.end(installer)

  await banner().getByText('Update ready', { exact: true }).waitFor()
  assert.equal(await banner().getByRole('button', { name: 'Restart now' }).count(), 1)
  assert.equal(await page.locator('#spread').getAttribute('data-pages'), '2')
  await banner().getByRole('button', { name: 'Later' }).click()
  await banner().waitFor({ state: 'hidden' })
  assert.equal(await page.locator('#spread').getAttribute('data-pages'), '2')
  assert.equal(existsSync(installerMarker), false)
  await page.keyboard.press('ArrowLeft')
  await waitForPage(page, 3)
  console.log('PASS  Update ready offers Restart now and Later without interrupting the open chapter')

  await app.close()
  app = undefined
  assert.deepEqual(JSON.parse(readFileSync(installerMarker, 'utf8')), { restart: false })
  assert.equal(JSON.parse(readFileSync(libraryFile, 'utf8')).progress['update-test-series'].page, 3)
  console.log('PASS  Later installs on normal quit without a restart and keeps the latest reading progress')
  rmSync(installerMarker)

  ;({ app, page } = await launch())
  await openSettings(page)
  assert.equal(await page.getByRole('switch', { name: /^Check for updates automatically/ }).isChecked(), false)
  await checkNow(page)
  await waitForStatus(page, /Update ready/)
  await page.keyboard.press('Escape')
  await page.locator('#resume').click()
  await waitForPage(page, 3)
  await banner().waitFor()
  const apart = await page.evaluate(() => document.querySelector('.reader-bottom').getBoundingClientRect().top - document.querySelector('.app-notices').getBoundingClientRect().bottom)
  assert.ok(apart >= 0, `the banner lies ${Math.round(-apart)} px over the bar of the reader`)
  console.log('PASS  over a page that is read the banner leaves the reader its bar')
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = async (_window, options) => {
      globalThis.updateSaveButtons = options.buttons
      return new Promise((resolve) => {
        globalThis.retryUpdateSave = () => resolve({ response: 0, checkboxChecked: false })
      })
    }
  })
  chmodSync(libraryFile, 0o444)
  await page.keyboard.press('ArrowLeft')
  await waitForPage(page, 4)
  await page.locator('.app-notice-error').waitFor()
  const exited = once(app.process(), 'exit')
  await banner().getByRole('button', { name: 'Restart now' }).click()
  const saveButtons = await waitFor(
    () => app.evaluate(() => globalThis.updateSaveButtons),
    'Restart now did not show the quit-time save dialog'
  )
  assert.deepEqual(saveButtons, ['Try again', 'Keep the app open', 'Quit without saving'])
  assert.equal(existsSync(installerMarker), false)
  console.log('PASS  Restart now waits for a failed final save to be resolved')

  chmodSync(libraryFile, 0o666)
  await app.evaluate(() => { globalThis.retryUpdateSave() })
  assert.deepEqual(await exited, [0, null])
  app = undefined
  assert.deepEqual(JSON.parse(readFileSync(installerMarker, 'utf8')), { restart: true })
  assert.equal(JSON.parse(readFileSync(libraryFile, 'utf8')).progress['update-test-series'].page, 4)
  console.log('PASS  Try again saves reading progress before the updater installs and relaunches')
  rmSync(installerMarker)

  const previousDownloads = installerRequests
  ;({ app, page } = await launch({ PORTABLE_EXECUTABLE_DIR: base }))
  await app.evaluate(({ shell }) => {
    shell.openExternal = async (url) => { globalThis.openedUpdatePage = url }
  })
  await openSettings(page)
  await checkNow(page)
  await waitForStatus(page, /A new version is available/)
  await page.keyboard.press('Escape')
  await banner().getByRole('button', { name: 'Open release page' }).click()
  assert.equal(await app.evaluate(() => globalThis.openedUpdatePage), feedUrl)
  assert.equal(installerRequests, previousDownloads)
  await app.close()
  app = undefined
  assert.equal(existsSync(installerMarker), false)
  console.log('PASS  Portable offers the release page and skips downloading and installing')

  disconnected = true
  writeFileSync(join(userData, 'settings.json'), JSON.stringify({ autoUpdate: true }))
  const beforeBackgroundCheck = manifestRequests
  ;({ app, page } = await launch({ MANGA_SHELF_TEST_UPDATE_STARTUP_MS: '0' }))
  await openSettings(page)
  await waitFor(() => manifestRequests > beforeBackgroundCheck, 'The startup check did not request the feed')
  await waitForStatus(page, 'Ready to check for updates.')
  assert.equal(await banner().count(), 0)
  assert.equal(await page.locator('#settings [role=alert]').count(), 0)
  await checkNow(page)
  await waitForStatus(page, /Could not (?:check for updates|connect to the update server).*connection/)
  console.log('PASS  An offline background check is quiet and Check now shows a friendly reason')
} finally {
  if (app) {
    if (existsSync(libraryFile)) chmodSync(libraryFile, 0o666)
    await app.evaluate(() => { globalThis.retryUpdateSave?.() }).catch(() => {})
    await app.close().catch(() => {})
  }
  server.closeAllConnections()
  if (server.listening) await new Promise((resolve) => server.close(resolve))
  rmSync(base, { recursive: true, force: true })
}
