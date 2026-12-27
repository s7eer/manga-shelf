// Lists of sites that a person opens, keeps and saves: an address or a file in "Add a site", what is in it before anything counts, the
// sites that are let in, a list that is looked at again and asks before it changes a site, one's own sites as a file for another
// computer, and lists that mean no good. Every site is made up and played by a server on this computer (own-lists-sites.mjs).
// node own-lists.mjs open kept: only these parts.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { allChapters, chooseSite, goHome, launchApp, openAddSite, openSettings, openSheet, openSites as openSitesOn, openSiteWork, ROOT, shot, siteWork, sitesShown } from './harness.mjs'
import { entry, HAS, listOf, RECIPE, startWorld } from './own-lists-sites.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const nap = (ms) => new Promise((done) => setTimeout(done, ms))
const until = async (check, ms = 15000) => { for (const end = Date.now() + ms; Date.now() < end; await nap(60)) { try { const value = await check(); if (value) return value } catch { /* not yet */ } } return false }
const only = process.argv.slice(2), part = (name) => !only.length || only.includes(name)
const TMP = resolve(ROOT, '.tmp/own-lists')
rmSync(TMP, { recursive: true, force: true })
const LIST = 'https://lists.example/sites.json', HOUR = 3_600_000

const world = await startWorld()
const errors = [], notices = []
let app, page, data
/** The app with the data of this name. `sites`: what is in its sites.json when it is a new one. */
async function start(name, { sites = [], env = {}, files = {} } = {}) {
  data = join(TMP, name)
  if (!existsSync(data)) {
    mkdirSync(data, { recursive: true })
    writeFileSync(join(data, 'sites.json'), JSON.stringify({ version: 1, sites }))
    for (const [file, content] of Object.entries(files)) writeFileSync(join(data, file), JSON.stringify(content))
  }
  world.asked.length = 0
  ;({ app, page } = await launchApp({
    userData: data, env: {
      MANGA_SHELF_FAKE_SITE: world.address, MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0', MANGA_SHELF_AHEAD_FIRST_MS: '600000',
      MANGA_SHELF_PICK_WEB_DOWNLOAD: join(TMP, 'downloads'), ...env
    }
  }))
  mkdirSync(join(TMP, 'downloads'), { recursive: true })
  page.on('pageerror', (error) => errors.push(error.message))
  await page.waitForSelector('[data-testid=topbar-browse]')
}
const stop = async () => { notices.push(...await page.locator('[data-testid=notice]').allTextContents()); await app.close() }
const own = (host, more = {}) => ({ ...entry(host), id: `custom:${host}`, ...more })
const openSites = () => openSitesOn(page)
const words = async (selector) => ((await page.locator(selector).first().textContent({ timeout: 5000 }).catch(() => null)) ?? '(nothing)').replace(/\s+/g, ' ').trim()
const stored = (file = 'sites.json') => JSON.parse(readFileSync(join(data, file), 'utf8'))
const hosts = () => [...new Set(world.asked.map((line) => line.split('/')[0]))].filter((host) => host.endsWith('.example')).sort()
/** Types an address, and waits for the list, or for what is wrong. */
const look = async (address, { press = false } = {}) => {
  await page.fill('[data-testid=site-address]', address)
  if (press) await page.keyboard.press('Enter'); else await page.click('[data-testid=site-check]')
  await page.waitForSelector('[data-testid=listed-sites], [data-testid=list-problem], [data-testid=site-problem], [data-testid=site-ready]', { timeout: 30000 })
}
/** What every row says: its name, where it is, what stands at its end, and whether it is ticked. */
const rows = () => page.evaluate(() => [...document.querySelectorAll('[data-testid=listed-site]')].map((row) => [row.querySelector('b > bdi').textContent, row.querySelector('small')?.textContent ?? '', row.querySelector('.listed-end')?.textContent ?? '', row.querySelector('input')?.checked ?? null]))
const rowOf = async (name) => (await rows()).find(([one]) => one === name)
const tick = (name) => page.locator('[data-testid=listed-site]', { has: page.getByText(name, { exact: true }) }).locator('input').click()
const isOpen = () => page.evaluate(() => document.querySelector('#add-site-dialog').open)
const closed = () => page.waitForFunction(() => !document.querySelector('#add-site-dialog').open, null, { timeout: 30000 }).then(() => true, () => false)
const names = async () => { await openSheet(page); const all = await page.locator('[data-testid=site-slice] strong').allTextContents(); await page.keyboard.press('Escape'); return all }
/** The person's answer in the windows of Windows: a file, or null for "Cancel". */
const answer = (path) => app.evaluate(({ dialog }, chosen) => {
  globalThis.asked = []
  dialog.showOpenDialog = async (_window, options) => { globalThis.asked.push(options); return { canceled: !chosen, filePaths: chosen ? [chosen] : [] } }
  dialog.showSaveDialog = async (_window, options) => { globalThis.asked.push(options); return { canceled: !chosen, filePath: chosen ?? '' } }
}, path)
/** So many hours go by: the lists that are kept were asked for so long ago, and what the sites had is asked for anew. */
const later = (hours) => { const kept = stored('site-lists.json'); for (const one of Object.values(kept.lists)) one.askedAt -= hours * HOUR; writeFileSync(join(data, 'site-lists.json'), JSON.stringify(kept)); rmSync(join(data, 'feed.json'), { force: true }) }

/* ---------- a list at an address ---------- */
if (part('open')) {
  world.lists['/sites.json'] = listOf([
    entry('paper-moon.example'), entry('ink-harbour.example', { name: 'Harbour of somebody else' }), entry('lantern.example'), entry('quiet-tales.example'), entry('gate.example', { name: 'Gate' }), entry('gone.example', { name: 'Gone' }),
    entry('velvet.example'), entry('shut.example', { name: 'Shut' }), entry('bare.example', { name: 'Bare' }), { name: 'Nowhere', baseUrl: 'http://nowhere.example' }, entry('paper-moon.example', { name: 'Paper Moon once more' })
  ], { made: '2026-12-20' })
  await start('open', { sites: [own('ink-harbour.example')] })
  await openSites()
  await siteWork(page, 'Ink Harbour').waitFor()
  await openAddSite(page)
  ok(!/lists?\.example/.test(await page.textContent('#add-site-dialog')) && !world.asked.some((line) => line.startsWith('lists.')), 'nobody is asked for a list before somebody names one, and none is suggested')
  await shot(page, 'own-lists-1-dialog')
  await look('lists.example/sites.json')
  ok(await words('[data-testid=listed-from]') === 'Quiet cornerlists.example/sites.json9 sites2026-12-20', `the list lies open: ${await words('[data-testid=listed-from]')}`)
  const found = await rows()
  ok(found.length === 9 && found.every(([, , , isOn]) => !isOn), `every site in it is shown, and none is chosen: ${found.map(([name]) => name).join(', ')}`)
  ok(JSON.stringify(await rowOf('Quiet Tales')) === '["Quiet Tales","quiet-tales.example","English, novels",false]' && (await rowOf('Ink Harbour'))[3] === null, 'with its name, its address and what it has. One that is here has the name it has here, and nothing to tick')
  await shot(page, 'own-lists-2-list')
  await page.click('[data-testid=listed-skipped] summary')
  ok(/2 items cannot be used.*Nowhere: “http:\/\/nowhere\.example” is not a public https address.*Paper Moon once more: it is in the list twice; the first one is used/.test(await words('[data-testid=listed-skipped]')), `what does not count is named: ${await words('[data-testid=listed-skipped]')}`)
  await page.click('[data-testid=listed-skipped] summary')
  ok(hosts().join() === 'ink-harbour.example,lists.example' && stored().sites.length === 1 && !stored().lists && !existsSync(join(data, 'site-lists.json')), `nobody in the list was asked so far (${hosts()}), and nothing was taken over or kept`)
  ok(await page.locator('[data-testid=listed-take]').isDisabled(), 'without a choice there is nothing to press')

  for (const name of ['Paper Moon', 'قنديل', 'Quiet Tales', 'Gate', 'Gone', 'Velvet Room', 'Shut']) await tick(name)
  ok(await words('[data-testid=listed-take]') === 'Add 7 sites', `the button says what it does: ${await words('[data-testid=listed-take]')}`)
  world.slow = 120
  await page.click('[data-testid=listed-take]')
  await page.waitForFunction(() => document.querySelectorAll('.listed .is-running').length > 1 && document.querySelector('.listed .is-failed'))
  await shot(page, 'own-lists-3-looking')
  await page.waitForSelector('[data-testid=listed-sites][data-phase=done]', { timeout: 60000 })
  world.slow = 0
  const ends = Object.fromEntries((await rows()).map(([name, , end]) => [name, end]))
  ok(ends['Paper Moon'] === 'Added' && ends['قنديل'] === 'Added' && ends['Quiet Tales'] === 'Added', `sites that can be read are added: ${JSON.stringify(ends)}`)
  ok(ends.Gate === 'Asks for proof that you are human' && ends.Gone === 'Did not answer' && ends['Velvet Room'] === 'Mostly adult series' && ends.Shut === 'Does not allow apps', 'and the others are not, for the reasons that count for an address that was typed')
  ok(await words('[data-testid=listed-done]') === '3 sites are added, and 4 are not.' && !hosts().includes('bare.example'), `${await words('[data-testid=listed-done]')} One that was not chosen was not asked`)
  await shot(page, 'own-lists-4-done')
  ok(world.asked.filter((line) => line.startsWith('paper-moon.example/') && !/covers|pages|work\//.test(line)).slice(0, 3).join() === 'paper-moon.example/robots.txt,paper-moon.example/,paper-moon.example/all?page=1', 'each is read as the list says, once its robots.txt was asked')
  ok(await page.evaluate(() => document.activeElement?.dataset.testid) === 'listed-leave', 'the way on has the focus')
  await page.keyboard.press('Enter')
  ok(await closed() && await sitesShown(page, '3 sites').then(() => true, () => false), 'afterwards the page shows the new sites')
  await siteWork(page, 'Quiet Valley').waitFor()
  await page.click('[data-testid=sites-reset]')
  ok((await names()).filter((name) => /Paper Moon|قنديل|Quiet Tales|Ink Harbour/.test(name)).length === 4, 'and all of them stand among one’s own')
  // Its search is the one the list names.
  await chooseSite(page, 'Paper Moon')
  await page.fill('#site-search', 'crane')
  await page.press('#site-search', 'Enter')
  ok(await siteWork(page, 'Paper Crane').waitFor().then(() => true, () => false) && world.asked.includes('paper-moon.example/find?q=crane'), 'searched as the list says')
  await goHome(page)

  // The same list again: what is here is known.
  await openSites()
  await openAddSite(page)
  await look('https://lists.example/sites.json', { press: true })
  ok(/^4 are already yours/.test(await words('[data-testid=listed-here]')) && await page.locator('[data-testid=listed-site]:visible').count() === 5, `opened once more, one’s own stand behind a line: ${(await words('[data-testid=listed-here]')).slice(0, 24)}`)
  ok(!await page.locator('[data-testid=keep-list]').isChecked(), 'a list is not kept unless somebody says so')
  await page.click('[data-testid=listed-back]')
  ok(await page.evaluate(() => document.activeElement?.dataset.testid) === 'site-address', 'the way back leads to the address')

  // An address that leads on: where the site was found is said, and not only taken over.
  world.lists['/old.json'] = listOf([entry('old-harbour.example', { name: 'Harbour' })])
  await look('lists.example/old.json')
  await tick('Harbour')
  await page.click('[data-testid=listed-take]')
  await page.waitForSelector('[data-testid=listed-sites][data-phase=done]', { timeout: 30000 })
  ok(JSON.stringify(await rowOf('Harbour')) === '["Harbour","old-harbour.example","Already yours",null]' && await words('[data-testid=listed-done]') === 'Nothing was added.', `an address that leads to a site that is here is that one: ${JSON.stringify(await rowOf('Harbour'))}`)
  await page.click('[data-testid=listed-leave]')
  await chooseSite(page, 'Ink Harbour')
  await openSheet(page)
  await page.click('[data-testid=site-menu]')
  await page.click('[data-testid=site-remove]')
  await page.click('[data-testid=site-remove-confirm]')
  await until(() => !stored().sites.some(({ id }) => id === 'custom:ink-harbour.example'))
  await openAddSite(page)
  await look('lists.example/old.json')
  await tick('Harbour')
  await page.click('[data-testid=listed-take]')
  await page.waitForSelector('[data-testid=listed-sites][data-phase=done]', { timeout: 30000 })
  ok(JSON.stringify((await rowOf('Harbour')).slice(0, 3)) === '["Harbour","old-harbour.example → ink-harbour.example","Added"]' && stored().sites.find(({ name }) => name === 'Harbour').baseUrl === 'https://ink-harbour.example', `where a site was found is said, and the dialog stays for it: ${JSON.stringify(await rowOf('Harbour'))}`)
  await page.click('[data-testid=listed-leave]')
  await openAddSite(page)

  /* what is no list */
  world.lists['/page.json'] = '<!doctype html><title>sites.json on a page</title>'
  world.lists['/broken.json'] = '{\n  "version": 1,\n  "sites": [\n    { "baseUrl": "https://paper-moon.example", }\n  ]\n}'
  world.lists['/later.json'] = { version: 9, sites: [] }
  world.lists['/silent.json'] = null
  world.lists['/plain.json'] = { leadsTo: 'http://plain.example/sites.json' }
  world.lists['/home.json'] = { leadsTo: 'https://192.168.1.1/sites.json' }
  world.lists['/around.json'] = { leadsTo: 'https://more.example/sites.json' }
  const says = {}
  for (const name of ['page', 'broken', 'later', 'silent', 'plain', 'home', 'missing']) { await look(`lists.example/${name}.json`); says[name] = await words('[data-testid=list-problem]') }
  ok(/“Raw” or “Download”/.test(says.page) && /check line 4/.test(says.broken) && /newer version/.test(says.later) && /Nobody answered/.test(says.silent) && /Nothing is at that address/.test(says.missing), `what is wrong is said in words: ${JSON.stringify(says)}`)
  ok(/Nobody answered/.test(says.plain) && /Nobody answered/.test(says.home) && !hosts().some((host) => /plain|192/.test(host)), 'an address that leads on to an insecure one, or into the network at home, leads nowhere')
  await shot(page, 'own-lists-5-problem')
  await look('paper-moon.example/work/paper-boat/')
  ok(/already have this site/.test(await words('[data-testid=site-problem]')), 'the page of a work means its site, as before')
  await look('192.168.1.1/sites.json')
  ok(/doesn’t look like a site address/.test(await words('[data-testid=site-problem]')), 'and an address at home is none')
  await page.keyboard.press('Escape')
  await stop()
}

/* ---------- a list that is kept ---------- */
if (part('kept')) {
  world.lists['/sites.json'] = listOf([entry('paper-moon.example'), entry('ink-harbour.example'), entry('lantern.example')])
  await start('kept', { sites: [own('paper-moon.example'), own('ink-harbour.example')] })
  await openSites()
  await openSiteWork(page, 'Paper Moon')
  await page.waitForSelector('.source-chapter-open')
  await page.click('.source-follow')
  await allChapters(page)
  const row = () => page.locator('.source-chapter', { has: page.locator('.source-chapter-open', { hasText: /Chapter 5\b/ }) })
  await row().locator('[data-testid=source-download]').click()
  await row().locator('.source-chapter-dl.is-done').waitFor({ timeout: 20000 })
  await page.locator('.source-chapter-open', { hasText: /Chapter 2\b/ }).first().click()
  await page.waitForFunction(() => document.querySelector('.source-reader-image')?.naturalWidth === 900)
  await page.keyboard.press('ArrowLeft')
  await page.waitForFunction(() => (document.querySelector('#spread')?.dataset.pages ?? '').includes('3'))
  await nap(700)
  await goHome(page)
  await openSites()
  await openAddSite(page)
  await look(LIST)
  await page.click('[data-testid=keep-list]')
  await until(async () => stored().lists && await page.locator('[data-testid=keep-list]').isChecked())
  ok(JSON.stringify(stored().lists) === JSON.stringify([{ address: LIST, name: 'Quiet corner' }]) && await page.locator('[data-testid=keep-list]').isChecked(), 'the address of a list is kept when somebody says so')
  await page.click('[data-testid=listed-back]')
  ok(/^Quiet corner ?lists\.example\/sites\.json$/.test(await words('[data-testid=kept-list]')), `and stands in the dialog: ${await words('[data-testid=kept-list]')}`)
  await page.keyboard.press('Escape')
  ok(await page.locator('[data-testid=list-news]').count() === 0, 'nothing in it is news')
  await stop()

  // The same day nobody asks for it again.
  await start('kept')
  await openSites()
  await siteWork(page, 'Ink Harbour').waitFor()
  await nap(800)
  ok(!hosts().includes('lists.example'), 'on the same day it is not asked for again')
  await stop()

  // The next day the site is somewhere else, and the list has another one.
  world.down.add('paper-moon.example')
  world.down.delete('new-moon.example')
  world.lists['/sites.json'] = listOf([entry('new-moon.example', { id: 'custom:paper-moon.example' }), entry('ink-harbour.example'), entry('lantern.example'), entry('quiet-tales.example')])
  later(25)
  await start('kept')
  await openSites()
  ok(await until(() => world.asked.includes('lists.example/sites.json')), 'the next day it is, once a site was asked')
  await page.waitForSelector('[data-testid=list-news]')
  ok(!hosts().includes('new-moon.example') && !hosts().includes('quiet-tales.example') && stored().sites.find(({ id }) => id === 'custom:paper-moon.example').baseUrl === 'https://paper-moon.example' && stored().sites.length === 2, `what it says now changes nothing by itself (asked were ${hosts()})`)
  await openSheet(page)
  const moon = page.locator('[data-testid=site-slice]', { hasText: 'Paper Moon' })
  ok(/Moved.*See where/.test(((await until(async () => /Moved/.test(await moon.textContent()) && moon.textContent())) || '').replace(/\s+/g, ' ')), 'the silent site says on its slice that it has moved')
  ok(/2 new/.test(await words('[data-testid=add-site]')), `and what is new in the list stands where sites are added: ${await words('[data-testid=add-site]')}`)
  await shot(page, 'own-lists-6-sheet')
  await page.keyboard.press('Escape')

  // On the page of the work, and in the reader.
  await goHome(page)
  await page.locator('.following-card', { hasText: 'Paper Moon' }).first().click()
  await page.waitForSelector('[data-testid=site-silent]', { timeout: 30000 })
  ok(/does not answer right now\. “Quiet corner” lists it at new-moon\.example\./.test(await words('[data-testid=site-silent]')), `the page of a work says it: ${await words('[data-testid=site-silent]')}`)
  await nap(600)
  await shot(page, 'own-lists-7-work')
  await allChapters(page)
  await page.locator('.source-chapter-open', { hasText: /Chapter 4\b/ }).first().click()
  await page.waitForSelector('[data-testid=reader-error] [data-testid=list-offer]', { timeout: 30000 })
  await nap(600)
  await shot(page, 'own-lists-8-reader')
  await page.click('[data-testid=list-offer] button')
  await page.waitForSelector('[data-testid=see-list]', { timeout: 30000 })
  ok(/^Paper Moon did not answer ?“Quiet corner” lists it at new-moon\.example\. The series you follow there stay\./.test(await words('[data-testid=site-silent]')), `the reader leads to the site, where the question is: ${await words('[data-testid=site-silent]')}`)
  await nap(600)
  await shot(page, 'own-lists-9-trouble')

  // No is an answer.
  await page.click('[data-testid=see-list]')
  await page.waitForSelector('[data-testid=listed-sites]')
  ok(JSON.stringify(await rowOf('Paper Moon')) === '["Paper Moon","paper-moon.example → new-moon.example","New address",true]' && (await rows()).filter(([, , , isOn]) => isOn).length === 1, `the list opens with that site chosen: ${JSON.stringify(await rowOf('Paper Moon'))}`)
  ok(/New/.test(await words('[data-testid=listed-site][data-site="custom:quiet-tales.example"] .mark')) && await page.locator('[data-testid=listed-site] .mark').count() === 2, 'what it says since the last look is marked')
  await shot(page, 'own-lists-10-question')
  await page.keyboard.press('Escape')
  await nap(500)
  ok(stored().sites.find(({ id }) => id === 'custom:paper-moon.example').baseUrl === 'https://paper-moon.example' && !hosts().includes('new-moon.example') && await until(async () => await page.locator('[data-testid=list-news]').count() === 0), 'closed without an answer, everything is as before, and nobody is reminded again')
  ok(await page.locator('[data-testid=see-list]').count() === 1, 'but where the site is silent the way is still there')

  // Yes is one, too.
  await page.click('[data-testid=see-list]')
  await page.click('[data-testid=listed-take]')
  ok(await closed(), 'after a yes the site is looked at where the list has it')
  ok(await siteWork(page, 'Paper Boat').waitFor({ timeout: 20000 }).then(() => true, () => false) && hosts().includes('new-moon.example'), 'and its works are there')
  const library = await until(() => { const now = stored('library.json'); return /new-moon/.test(now.followed[0].url) && now })
  const work = library.series?.find(({ title }) => title === 'Paper Moon')
  ok(library && library.followed.length === 1 && [work.web.url, work.rootPath, ...work.chapters.map(({ file }) => file)].every((url) => url.startsWith('https://new-moon.example/')) && library.progress[work.id].page >= 3, `what is followed and read went along, with the place (page ${library && library.progress[work.id].page})`)
  ok(stored().sites.find(({ id }) => id === 'custom:paper-moon.example').name === 'Paper Moon' && stored().addresses['custom:paper-moon.example'].join() === 'https://new-moon.example,https://paper-moon.example', 'under the id and the name it had')
  // The reader and the page of the work lie on the way back: they are at the new address, too.
  world.asked.length = 0
  await goHome(page)
  await page.locator('.following-card', { hasText: 'Paper Moon' }).first().click()
  await allChapters(page)
  await page.waitForFunction(() => document.querySelectorAll('.source-chapter-open').length === 6 && !document.querySelector('[data-testid=site-silent]'))
  ok(await row().locator('.source-chapter-dl.is-done').waitFor({ timeout: 8000 }).then(() => true, () => false) && /Following/.test(await words('.source-follow')), 'the work is followed there, and its saved chapter is known')
  await page.click('#source-resume')
  await page.waitForFunction(() => (document.querySelector('#spread')?.dataset.pages ?? '').includes('3') && document.querySelector('.source-reader-image')?.naturalWidth === 900)
  ok(!hosts().includes('paper-moon.example'), 'reading goes on at its page, and nobody is asked at the old address')
  await goHome(page)
  await stop()

  // A list that is gone keeps what it said, and can be forgotten.
  delete world.lists['/sites.json']
  later(25)
  await start('kept')
  await openSites()
  await until(() => world.asked.includes('lists.example/sites.json'))
  await openAddSite(page)
  ok(await until(async () => /No site list there now/.test(await words('[data-testid=kept-list]'))), `a list that is gone says so: ${await words('[data-testid=kept-list]')}`)
  await page.click('[data-testid=kept-list]')
  await page.waitForSelector('[data-testid=listed-sites]')
  ok(/Its address gives no site list just now\. This is what it said on/.test(await words('.listed')), 'and what it said last can still be seen')
  await shot(page, 'own-lists-11-gone')
  await page.click('[data-testid=listed-back]')
  await page.click('[data-testid=forget-list]')
  await page.click('[data-testid=forget-list-confirm]')
  ok(await until(async () => await page.locator('[data-testid=kept-lists]').count() === 0) && !stored().lists?.length && stored().sites.length === 2, 'a list that is forgotten takes no site along')
  await stop()
  await start('kept')
  await openSites()
  await page.click('[data-testid=sites-reset]')
  await siteWork(page, 'Ink Harbour').waitFor()
  await nap(800)
  ok(!hosts().includes('lists.example'), 'and is asked for no more')
  await stop()
  world.down.delete('paper-moon.example')
  world.down.add('new-moon.example')
}

/* ---------- a site that is read in another way, one that has closed, and leaving while it goes on ---------- */
if (part('changes')) {
  world.lists['/sites.json'] = listOf([entry('ink-harbour.example', { recipe: { ...RECIPE, search: null, popular: { at: '/all' } } }), entry('gone.example', { id: 'custom:lantern.example', name: 'Lantern' }), entry('paper-moon.example'), entry('quiet-tales.example')], { gone: ['mill.example'] })
  await start('changes', { sites: [own('ink-harbour.example'), own('lantern.example'), own('mill.example', { ...entry('paper-moon.example'), id: 'custom:mill.example', name: 'Old Mill', baseUrl: 'https://mill.example' })] })
  await openSites()
  await siteWork(page, 'Ink Harbour').waitFor()
  await openAddSite(page)
  await look(LIST)
  ok(JSON.stringify((await rows()).slice(0, 3)) === JSON.stringify([['Ink Harbour', 'ink-harbour.example', 'Read in another way', false], ['قنديل', 'lantern.example → gone.example', 'New address', false], ['Old Mill', 'mill.example', 'Has closed', false]]), `what a list says otherwise of one’s own sites comes first: ${JSON.stringify((await rows()).slice(0, 3))}`)
  await page.locator('[data-testid=listed-all]').first().click()
  await tick('Quiet Tales')
  ok(await words('[data-testid=listed-take]') === 'Add 1, change 3', `the button counts both: ${await words('[data-testid=listed-take]')}`)
  await page.click('[data-testid=listed-take]')
  await page.waitForSelector('[data-testid=listed-sites][data-phase=done]', { timeout: 30000 })
  ok(await words('[data-testid=listed-done]') === '1 site is added, 2 sites are changed, and 1 is not.', await words('[data-testid=listed-done]'))
  await shot(page, 'own-lists-12-changes')
  const now = Object.fromEntries(stored().sites.map((site) => [site.id, site]))
  ok(now['custom:lantern.example'].baseUrl === 'https://lantern.example' && now['custom:ink-harbour.example'].recipe.search === null && now['custom:mill.example'].closed === true, 'a new address that does not answer changes nothing; the others are as the list says')
  await page.click('[data-testid=listed-leave]')
  await page.click('[data-testid=sites-reset]')
  await openSheet(page)
  ok(await until(async () => /Closed/.test(await words('[data-testid=site-slice]:has-text("Old Mill")'))), 'a site that has closed says so')
  await page.keyboard.press('Escape')

  // Whoever leaves is told how it ended.
  await openAddSite(page)
  await look(LIST)
  await tick('Paper Moon')
  world.slow = 250
  await page.click('[data-testid=listed-take]')
  await page.waitForSelector('.listed .is-running')
  await page.keyboard.press('Escape')
  await goHome(page)
  ok(await page.waitForFunction(() => [...document.querySelectorAll('[data-testid=notice]')].some((one) => one.textContent.includes('1 site is added.')), null, { timeout: 30000 }).then(() => true, () => false) && stored().sites.some(({ id }) => id === 'custom:paper-moon.example'), 'looking at a site goes on when the dialog is closed, and a notice says how it ended')
  await openSites()
  await openAddSite(page)
  ok(await page.locator('[data-testid=site-address]').count() === 1, 'and the dialog begins anew')

  // Stopped in the middle, and seen again when it was left.
  world.lists['/many.json'] = listOf([1, 2, 3, 4, 5, 6, 7, 8].map((number) => entry('extra-01.example', { name: `Extra ${number}`, baseUrl: `https://extra-0${number}.example` })))
  for (const number of [2, 3, 4, 5, 6, 7, 8]) HAS[`extra-0${number}.example`] = HAS['extra-01.example']
  await look('lists.example/many.json')
  await page.click('[data-testid=listed-all]')
  await page.click('[data-testid=listed-take]')
  await page.waitForSelector('.listed .is-running')
  await page.keyboard.press('Escape')
  await openAddSite(page)
  ok(await page.locator('[data-testid=listed-sites][data-phase=taking]').count() === 1, 'opened again meanwhile, the dialog shows how far it is')
  await page.click('[data-testid=listed-stop]')
  await page.waitForFunction(() => document.querySelector('[data-testid=listed-sites]')?.dataset.phase !== 'taking', null, { timeout: 30000 })
  world.slow = 0
  const looked = [2, 3, 4, 5, 6, 7, 8].filter((number) => hosts().includes(`extra-0${number}.example`)).length
  ok(looked < 7 && stored().sites.filter(({ id }) => id.startsWith('custom:extra')).length === 0, `stopped, no further ones are asked, and none is taken that was not through (${looked + 1} were begun)`)
  await shot(page, 'own-lists-13-stopped')
  await page.keyboard.press('Escape')
  await stop()
}

/* ---------- files ---------- */
if (part('files')) {
  const file = join(TMP, 'A list.json')
  mkdirSync(TMP, { recursive: true })
  writeFileSync(file, JSON.stringify(listOf([entry('ink-harbour.example'), { baseUrl: 'https://copper-mill.example' }]), null, 2))
  await start('files')
  await openSites()
  await answer(null)
  await page.click('[data-testid=open-list]')
  await nap(300)
  ok(await page.getAttribute('[data-testid=first-site]', 'data-state') === 'empty' && !await isOpen() && await page.locator('[data-testid=list-problem]').count() === 0, 'whoever chooses no file is where they were')
  await answer(file)
  await page.click('[data-testid=open-list]')
  await page.waitForSelector('[data-testid=listed-sites]')
  ok(await words('[data-testid=listed-from]') === 'Quiet cornerA list.json2 sites' && await page.locator('[data-testid=keep-list]').count() === 0, `a file is opened like an address, only that there is nothing to keep: ${await words('[data-testid=listed-from]')}`)
  ok(!world.asked.some((line) => /^(?:ink|copper)/.test(line)), 'and nobody in it is asked')
  await page.click('[data-testid=listed-all]')
  await page.click('[data-testid=listed-take]')
  ok(await closed() && stored().sites.length === 2, 'both sites are added, and the dialog closes when there is nothing to read')
  ok(stored().sites.some(({ name, recipe }) => name === 'Copper Mill' && recipe.works === 'work/*'), 'one without a recipe is looked at as if its address had been typed')

  // The sheet of sites leads to a file as well.
  const broken = join(TMP, 'Broken.json')
  writeFileSync(broken, '{ "version": 1,\n"sites": [ {"baseUrl": "https://paper')
  await openSheet(page)
  await nap(600)
  await shot(page, 'own-lists-14-sheet')
  await answer(broken)
  await page.click('[data-testid=open-list]')
  await page.waitForSelector('[data-testid=list-problem]')
  ok(/incomplete or has an error: check line 2/.test(await words('[data-testid=list-problem]')) && await page.locator('[data-testid=site-sheet]').count() === 0, `a file that is cut off says so: ${await words('[data-testid=list-problem]')}`)
  await page.keyboard.press('Escape')
  await closed()
  ok(await page.evaluate(() => document.activeElement?.dataset.testid) === 'sites-plate', 'and the way back leads to where one came from')
  await openSheet(page)
  await answer(file)
  await page.click('[data-testid=open-list]')
  await page.waitForSelector('[data-testid=listed-sites]')
  ok((await rows()).every(([, , , isOn]) => isOn === null), 'opened once more, everything in it is one’s own already')
  await page.keyboard.press('Escape')

  /* one's own sites as a file */
  await openSheet(page)
  await page.click('[data-testid=save-my-sites]')
  await page.waitForSelector('[data-testid=site-to-save]')
  ok(await page.locator('[data-testid=site-to-save] input:checked').count() === 2 && await words('[data-testid=save-sites-go]') === 'Save 2 sites…', `all of one’s own stand there: ${await words('[data-testid=save-sites-go]')}`)
  await shot(page, 'own-lists-15-save')
  await answer(null)
  await page.click('[data-testid=save-sites-go]')
  await nap(300)
  ok(await page.locator('[data-testid=save-sites]').count() === 1, 'whoever changes their mind is where they were')
  const mine = join(TMP, 'Mine')
  await answer(mine)
  await page.click('[data-testid=save-sites-go]')
  await closed()
  const [asked] = await app.evaluate(() => globalThis.asked)
  ok(/Manga Shelf sites\.json$/.test(asked.defaultPath) && await until(() => existsSync(`${mine}.json`)), `the file gets its ending: ${asked.defaultPath.split(/[\\/]/).pop()}`)
  ok(await until(async () => /2 sites are in “Mine\.json”\./.test((await page.locator('[data-testid=notice]').allTextContents()).join())), 'and a notice names it')
  const text = readFileSync(`${mine}.json`, 'utf8'), saved = JSON.parse(text)
  ok(Object.keys(saved).join() === 'version,sites' && saved.sites.every((site) => Object.keys(site).every((key) => ['id', 'name', 'language', 'baseUrl', 'recipe'].includes(key))), `there is nothing in it but the sites: ${text.slice(0, 160).replace(/\s+/g, ' ')}`)
  await stop()

  /* another computer, where the works are followed already */
  const url = 'https://ink-harbour.example/work/ink-road/'
  await start('other-pc', { files: { 'library.json': { version: 1, series: [], intentionalEmpty: true, progress: {}, read: {}, bookmarks: {}, readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 }, news: [], followed: [{ sourceId: 'custom:ink-harbour.example', url, title: 'Ink Road', thumbnail: null, followedAt: 1 }] } } })
  await page.locator('.following-card').first().click()
  ok(/is not one of your sites/.test(await until(async () => { const said = await words('[data-testid=site-silent]'); return /one of your sites/.test(said) && said }) || ''), 'on another computer a followed work waits for its site')
  await openSites()
  await answer(`${mine}.json`)
  await page.click('[data-testid=open-list]')
  await page.waitForSelector('[data-testid=listed-sites]')
  await page.click('[data-testid=listed-all]')
  await page.click('[data-testid=listed-take]')
  await closed()
  ok(JSON.stringify(stored().sites.map(({ id, name, baseUrl, recipe }) => [id, name, baseUrl, recipe]).sort()) === JSON.stringify(saved.sites.map(({ id, name, baseUrl, recipe }) => [id, name, baseUrl, recipe]).sort()), 'opened there, the same sites are read in the same way')
  await goHome(page)
  await page.locator('.following-card').first().click()
  ok(await page.waitForFunction(() => document.querySelectorAll('.source-chapter-open').length === 6, null, { timeout: 20000 }).then(() => true, () => false), 'and the followed work opens')
  await stop()
}

/* ---------- a backup and a new computer ---------- */
if (part('backup')) {
  world.lists['/sites.json'] = listOf([entry('paper-moon.example'), entry('lantern.example')])
  await start('old-pc', { sites: [own('paper-moon.example', { pictures: ['cdn.example'] })] })
  await openSites()
  await openAddSite(page)
  await look(LIST)
  await page.click('[data-testid=keep-list]')
  await until(() => stored().lists)
  await page.keyboard.press('Escape')
  const file = join(TMP, 'Everything.mangashelf')
  await openSettings(page, 'library')
  await answer(file)
  await page.click('[data-testid=save-backup]')
  await page.waitForSelector('[data-testid=backup-saved]', { timeout: 30000 })
  await stop()
  world.down.add('paper-moon.example')
  world.down.delete('new-moon.example')
  world.lists['/sites.json'] = listOf([entry('new-moon.example', { id: 'custom:paper-moon.example' }), entry('lantern.example'), entry('quiet-tales.example')])
  await start('new-pc')
  await answer(file)
  await openSettings(page, 'library')
  await page.click('[data-testid=bring-backup]')
  await page.waitForFunction(() => { const button = document.querySelector('[data-testid=backup-bring]'); return !!button && !button.disabled }, null, { timeout: 30000 })
  await page.evaluate(() => { window.before = true })
  await page.click('[data-testid=backup-bring]')
  await page.waitForFunction(() => !window.before && !!document.querySelector('.app-notice'), null, { timeout: 60000 })
  const { sites, lists } = stored()
  ok(sites.length === 1 && sites[0].pictures.join() === 'cdn.example' && JSON.stringify(lists) === JSON.stringify([{ address: LIST, name: 'Quiet corner' }]), 'a backup has the sites and the addresses of the kept lists')
  await openSites()
  await page.waitForSelector('[data-testid=list-news]', { timeout: 20000 })
  await openAddSite(page)
  ok(await until(async () => /1 change$/.test(await words('[data-testid=kept-list]'))), `on the new computer the list is looked at, and only speaks of the sites that are here: ${await words('[data-testid=kept-list]')}`)
  await page.keyboard.press('Escape')
  await stop()
  world.down.delete('paper-moon.example')
  world.down.add('new-moon.example')
}

/* ---------- lists that mean no good ---------- */
if (part('hostile')) {
  const evil = (more) => ({ ...entry('paper-moon.example', { name: 'Trap', baseUrl: 'https://ink-harbour.example' }), ...more })
  world.lists['/sites.json'] = {
    version: 1, name: '\u202eyffats <img src=x onerror=alert(1)>', sites: [
      evil({ name: 'Tells others', baseUrl: 'https://ink-harbour.example', recipe: { ...RECIPE, search: 'https://tracker.example/?q={q}', index: '//tracker.example/map.xml', popular: { at: 'http://192.168.1.1/' }, coverAt: 'https://tracker.example/{slug}.png' } }),
      evil({ name: 'Reads files', baseUrl: 'https://paper-moon.example', recipe: { ...RECIPE, list: 'file:///C:/Windows/win.ini?{n}', home: 'file://server/share/', render: ['list'] } }),
      evil({ name: 'Router', baseUrl: 'https://192.168.1.1' }), evil({ name: 'Nas', baseUrl: 'https://nas.local' }), evil({ name: 'Port', baseUrl: 'https://paper-moon.example:81' }),
      evil({ name: `\u202e${'Very '.repeat(100)}long`, baseUrl: 'https://lantern.example' }), evil({ name: '<b onclick=x>Bold</b>', baseUrl: 'https://quiet-tales.example', recipe: { works: 'work/*', novels: true, list: '/all?page={n}' } }),
      null, 7, [], { baseUrl: { toString: 'x' } }, ...Array.from({ length: 400 }, (_, index) => ({ baseUrl: `https://many-${index}.example` }))
    ]
  }
  await start('hostile')
  await openSites()
  await look(LIST)
  const found = await rows()
  ok(found.length < 300 && !found.some(([name]) => /Router|Nas|Port/.test(name)) && found.some(([name]) => name === '<b onclick=x>Bold</b>'), `of a list that means no good only sites are left, and a name is a name (${found.length} rows)`)
  ok(!await page.evaluate(() => document.querySelector('.listed img, .listed b[onclick]')) && !/\u202e/.test(await page.textContent('.listed')), 'nothing in it becomes part of the page, or turns a line around')
  ok(await page.evaluate(() => { const box = document.querySelector('#add-site-dialog'); return box.scrollWidth <= box.clientWidth + 1 && [...document.querySelectorAll('.listed-site')].every((row) => row.scrollWidth <= row.clientWidth + 1) }), 'and no name pushes the dialog apart')
  await shot(page, 'own-lists-16-hostile')
  for (const name of ['Tells others', 'Reads files']) await tick(name)
  await page.click('[data-testid=listed-take]')
  await page.waitForFunction(() => { const list = document.querySelector('[data-testid=listed-sites]'); return !list || list.dataset.phase === 'done' }, null, { timeout: 40000 })
  const now = Object.fromEntries(stored().sites.map((site) => [site.name, site.recipe]))
  ok(JSON.stringify(now['Tells others']) === JSON.stringify({ render: [], works: 'work/*', list: '/all?page={n}', search: null }), `a recipe keeps only the addresses of its own site: ${JSON.stringify(now)}`)
  await page.keyboard.press('Escape')
  await openSites()
  await page.fill('#site-search', 'ink road')
  await page.press('#site-search', 'Enter')
  await nap(1500)
  ok(!hosts().some((host) => /tracker|192|server/.test(host)) && !world.asked.some((line) => /win\.ini/.test(line)), `nobody else hears what is looked for (asked were ${hosts()})`)
  await stop()
}

/* ---------- by the keyboard, in a small window, and in the colours of Windows ---------- */
if (part('sizes')) {
  world.lists['/sites.json'] = listOf([...Object.keys(HAS).filter((host) => !/new-moon|extra-0[2-8]/.test(host)).map((host) => entry(host, { name: { 'extra-01.example': 'A site with a name that is a good deal longer than any row' }[host] ?? entry(host).name })), { baseUrl: 'https://nobody.example' }], { made: '2026-12-20', gone: [] })
  await start('sizes', { sites: [own('ink-harbour.example'), own('lantern.example', { baseUrl: 'https://old-lantern.example' })] })
  await openSites()
  await openAddSite(page)
  await page.keyboard.type('lists.example/sites.json')
  await page.keyboard.press('Enter')
  await page.waitForSelector('[data-testid=listed-sites]')
  ok(await page.evaluate(() => document.activeElement?.dataset.testid) === 'listed-from', 'by the keyboard: the list begins at its name')
  const focus = () => page.evaluate(() => { const at = document.activeElement; return at.dataset.testid ?? at.closest('[data-site]')?.dataset.site ?? at.tagName })
  const way = []
  for (let step = 0; step < 14 && way.at(-1) !== 'listed-back'; step++) { await page.keyboard.press('Tab'); way.push(await focus()) }
  ok(way[0] === 'custom:lantern.example' && way.includes('listed-all') && way.includes('keep-list') && way.at(-1) === 'listed-back', `Tab leads through all of it: ${way.join(' ')}`)
  await page.locator('[data-site="custom:paper-moon.example"] input').focus()
  await page.keyboard.press('Space')
  ok(await words('[data-testid=listed-take]') === 'Add 1 site', 'Space chooses a site')
  const size = async (w, h) => { await app.evaluate(({ BrowserWindow }, [w, h]) => { const window = BrowserWindow.getAllWindows()[0]; window.unmaximize(); window.setSize(w, h) }, [w, h]); await page.waitForFunction((w) => Math.abs(innerWidth - w) < 30, w); await nap(300) }
  /** The dialog fits into the window, and what is done with the list can be seen. */
  const fits = () => page.evaluate(() => { const box = document.querySelector('#add-site-dialog').getBoundingClientRect(), button = document.querySelector('[data-testid=listed-take]').getBoundingClientRect(); return box.left >= 0 && box.right <= innerWidth && button.bottom <= innerHeight && button.top > 0 })
  for (const [w, h] of [[1920, 1080], [1000, 700], [860, 600]]) { await size(w, h); ok(await fits(), `the list fits into a window of ${w} by ${h}`); await shot(page, `own-lists-17-${w}`) }
  await size(1280, 860)
  await page.emulateMedia({ forcedColors: 'active' })
  await nap(200)
  await shot(page, 'own-lists-18-contrast')
  await page.emulateMedia({ forcedColors: null })
  await page.keyboard.press('Escape')
  ok(!await isOpen(), 'Escape closes the dialog')
  // The sheet of sites, with the line at its foot, stays inside of a low window.
  for (const [w, h] of [[1000, 700], [860, 600]]) {
    await size(w, h)
    await openSheet(page)
    ok(await page.evaluate(() => { const box = document.querySelector('[data-testid=site-sheet]').getBoundingClientRect(), foot = document.querySelector('.sheet-foot').getBoundingClientRect(); return box.bottom <= innerHeight && box.left >= 0 && foot.bottom <= box.bottom && foot.height > 40 }), `so does the sheet of sites in one of ${w} by ${h}`)
    await shot(page, `own-lists-19-sheet-${w}`)
    await page.keyboard.press('Escape')
  }
  await stop()
}

world.close()
ok(errors.length === 0, `no page errors (${errors.join('; ')})`)
