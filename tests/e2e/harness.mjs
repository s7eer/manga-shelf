import { _electron as electron } from 'playwright'
import electronPath from 'electron'
import { mkdirSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { haveSites } from './made-up-sites.mjs'

export const ROOT = resolve(import.meta.dirname, '../..')
/** The built app. Another folder with an older build in it (out/ and package.json) shows whether a new check fails there. */
const APP = process.env.MANGA_SHELF_BUILT ? resolve(process.env.MANGA_SHELF_BUILT) : ROOT
export const SHOTS = resolve(ROOT, '.tmp/shots')
mkdirSync(SHOTS, { recursive: true })
/** Every limit of speed is multiplied by this. A computer that is slow by nature, like those of GitHub, sets MANGA_SHELF_TEST_SLOW. */
export const SLOW = (Number(process.env.MANGA_SHELF_TEST_SLOW) || 1) * (Number(process.env.MANGA_SHELF_TEST_THROTTLE) || 1)

/** Electron must not inherit ELECTRON_RUN_AS_NODE from an editor/remote shell. */
export function cleanEnv(extra = {}) {
  const env = { ...process.env, ...extra }
  delete env.ELECTRON_RUN_AS_NODE
  return env
}

/** Goes before the app: its windows then open beside the screen and take no focus (quiet.cjs). MANGA_SHELF_TEST_VISIBLE=1 shows them. */
export const QUIET = process.env.MANGA_SHELF_TEST_VISIBLE ? [] : ['-r', resolve(import.meta.dirname, 'quiet.cjs')]
/** Slows the page of the app down by this much, like a slow PC. */
const THROTTLE = Number(process.env.MANGA_SHELF_TEST_THROTTLE) || 0
const slowed = new WeakSet()
/** A page that is reloaded or opened in a new window gets the same slow CPU again. */
function slowPage(page) {
  if (!THROTTLE || slowed.has(page)) return Promise.resolve()
  slowed.add(page)
  let cdp = null
  const apply = async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        if (!cdp) cdp = await page.context().newCDPSession(page)
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE })
        return
      } catch {
        cdp = null
      }
    }
  }
  page.on('load', () => { void apply() })
  return apply()
}

/**
 * What a suite asks of the main process waits until that has finished what it is doing. It comes through Node's inspector, which
 * would put it in between: a timer that is set while Node puts another one in line damages the line, and the app hangs for good.
 */
function onceItIsFree(app) {
  const evaluate = app.evaluate.bind(app)
  app.evaluate = (task, given) => evaluate(async (electron, [source, value]) => {
    await new Promise((done) => setImmediate(done))
    return (0, eval)(`(${source})`)(electron, value)
  }, [String(task), given])
  return app
}

/** Launch the built app (out/) with an isolated userData folder. `preload`: more scripts that go before it. `files`: what the Explorer would give to the program. `sites`: what somebody has added (made-up-sites.mjs). */
export async function launchApp({ userData = resolve(ROOT, '.tmp/userdata'), fresh = false, pick, env = {}, preload = [], files = [], sites = [] } = {}) {
  if (fresh) rmSync(userData, { recursive: true, force: true })
  mkdirSync(userData, { recursive: true })
  if (sites.length) haveSites(userData, sites)
  const app = onceItIsFree(await electron.launch({
    executablePath: electronPath,
    args: [...QUIET, ...preload.flatMap((path) => ['-r', path]), APP, ...files],
    env: cleanEnv({
      MANGA_SHELF_USER_DATA: userData,
      // No way out of this computer: a request to a real server ends at a port where nobody listens. The servers of the tests are on this
      // computer and still answer. A script that means to ask a real site sets this to ''.
      MANGA_SHELF_FLAGS: '--proxy-server=127.0.0.1:9',
      // Every suite stays off the real AniList API unless it points at a fake server.
      MANGA_SHELF_ANILIST_OFF: '1',
      // Windows is not asked whether the connection of this PC is a metered one.
      MANGA_SHELF_METERED: '0',
      ...(pick ? { MANGA_SHELF_PICK: pick } : {}),
      ...env,
      ELECTRON_RENDERER_URL: ''
    })
  }))
  app.on('window', (page) => { void slowPage(page) })
  const page = await app.firstWindow()
  void slowPage(page)
  page.on('console', (msg) => { if (msg.type() === 'error' || msg.type() === 'warning') console.log(`[renderer ${msg.type()}]`, msg.text()) })
  page.on('pageerror', (error) => console.log('[pageerror]', error.message))
  await page.waitForLoadState('domcontentloaded')
  return { app, page }
}

export const shot = (page, name) => page.screenshot({ path: resolve(SHOTS, `${name}.png`) })

/** Home from anywhere: the reader covers the rail, so leave it first the way a person would. */
export async function goHome(page) {
  for (let step = 0; step < 4 && await page.locator('#reader, #source-reader, #novel').count(); step++) {
    await page.click('[data-back]')
    await page.waitForTimeout(250)
  }
  await page.click('#home')
}

/** On the page of a work on a site: every chapter in the list, and not only the ones around the reader's place. */
export async function allChapters(page) {
  if (await page.locator('[data-testid=all-chapters]').count()) await page.click('[data-testid=all-chapters]')
}

/** Click a choice in the reader's "Page view" options, opening them when needed. */
export async function pageView(page, selector) {
  if (!(await page.isVisible('.reader-tools'))) await page.click('#reader-view')
  await page.click(selector)
  // Some of them close the options themselves.
  if (await page.isVisible('.reader-tools')) await page.click('#reader-view')
}

/** Open the settings page at one of its sections. */
export async function openSettings(page, section) {
  await page.click('[data-testid=topbar-settings]')
  await page.click(`[data-testid=settings-${section}]`)
}

/** The sheet of sites, open. */
export async function openSheet(page) {
  if (!(await page.locator('[data-testid=site-sheet]').count())) await page.click('[data-testid=sites-plate]')
}
/** The dialog that adds a site beside others. */
export async function openAddSite(page) {
  await openSheet(page)
  await page.click('[data-testid=add-site]')
}
/** The page of sites, whether one has any or not. */
export async function openSites(page) {
  await page.click('[data-testid=topbar-browse]')
  await page.waitForSelector('[data-testid=sites-plate], [data-testid=first-site]')
}
/** Adds a site by its address, as the first one or beside others. `name`: what somebody calls it. */
export async function addSite(page, address, name) {
  const isFirst = await page.locator('[data-testid=first-site]').count() > 0
  if (!isFirst) await openAddSite(page)
  await page.fill('[data-testid=site-address]', address)
  await page.click('[data-testid=site-check]')
  await page.waitForSelector('[data-testid=site-accept]', { timeout: 60_000 })
  if (name && !isFirst) await page.fill('[data-testid=site-name]', name)
  await page.click('[data-testid=site-accept]')
  await page.waitForSelector('[data-testid=sites-plate]')
  if (name && isFirst) await renameSite(page, name)
  if (name) await sitesShown(page, name)
}
/** Another name for the only site there is. */
export async function renameSite(page, name) {
  await openSheet(page)
  await page.click('[data-testid=site-menu]')
  await page.click('[role=menuitem]:has-text("Rename")')
  await page.fill('#site-edit-dialog input', name)
  await page.click('#site-edit-dialog button[type=submit]')
  await page.waitForFunction(() => !document.querySelector('#site-edit-dialog')?.open)
  if (await page.locator('[data-testid=site-sheet]').count()) await page.keyboard.press('Escape')
}
/** The page of sites shows this one alone, or so many: the plate says so. */
export const sitesShown = (page, words) => page.waitForFunction((words) => document.querySelector('[data-testid=sites-plate] b')?.textContent.includes(words), words)
/** The kind or the language Sites shows, by its word. In a narrow window the words stand in two menus. */
export async function chooseWord(page, word) {
  const button = page.locator(`.pick button:text-is("${word}")`).first()
  await button.waitFor({ state: 'attached' })
  if (await button.isVisible()) return button.click()
  for (const menu of ['pick-kind', 'pick-language']) {
    await page.click(`[data-testid=${menu}]`)
    const item = page.locator('[data-testid=pop-menu] button').filter({ hasText: new RegExp(`^${word}$`) })
    if (await item.count()) return item.click()
    await page.keyboard.press('Escape')
  }
  throw new Error(`Sites has no "${word}" to choose`)
}
/** One site alone, chosen in the sheet. */
export async function chooseSite(page, name) {
  await openSheet(page)
  // With one site there is nothing to choose.
  if (await page.locator('[data-testid=sites-all]').count()) {
    await page.click('[data-testid=sites-all]')
    await page.locator('[data-testid=site-slice]').filter({ hasText: name }).first().click()
  }
  await page.keyboard.press('Escape')
  await sitesShown(page, name)
}
/** A work on the page of sites, by its whole name or a part of it. */
export const siteWork = (page, title) => page.locator('[data-testid=lean-work]').filter({ hasText: title }).first()
/** Its page. */
export async function openSiteWork(page, title) {
  await siteWork(page, title).locator('strong').click()
  await page.waitForSelector('#source-manga')
}

/** What stands behind the "···" on the page of a work in the library: its settings, and its page on the site it is read on. */
export async function openSeriesSettings(page) {
  await page.click('#work-more')
  await page.click('[data-testid=series-settings]')
}
export async function openSitePage(page) {
  await page.click('#work-more')
  await page.click('[data-testid=site-page]')
}

