// "Read here from now on": a work goes to another site with its place, read marks, bookmarks, covers, volumes, following,
// reminder, saved chapters and waiting downloads; what does not fit is said before; and all of it can be taken back.
// The sites are played by move-sites.mjs: every page is a drawing of its chapter and page, so the addresses below say
// which page really came up. Pictures: .tmp/shots/move-*.png.
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { allChapters, chooseSite, goHome, launchApp, openSeriesSettings, openSitePage, openSiteWork, ROOT, shot } from './harness.mjs'
import { HARBOUR, kept, LANTERN, MILL, onOld, onSite, QUAY, SITES, startSites } from './move-sites.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
/** The first thing in which two values differ: ".series.0.chapters.3.label". */
const unlike = (one, other, path = '') => {
  if (!one || !other || typeof one !== 'object' || typeof other !== 'object') return JSON.stringify(one) === JSON.stringify(other) ? null : `${path || 'it'} is ${JSON.stringify(one)?.slice(0, 160)} and not ${JSON.stringify(other)?.slice(0, 160)}`
  for (const key of new Set([...Object.keys(one), ...Object.keys(other)])) { const found = unlike(one[key], other[key], `${path}.${key}`); if (found) return found }
  return null
}
const same = (one, other, label) => { const found = unlike(one, other); ok(!found, found ? `${label}: ${found}` : label) }
const BASE = resolve(ROOT, '.tmp/move-work')
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => from + index)
const names = (from, to) => range(from, to).map(String)
const HOUR = 3600_000
const at = (chapterKey, page, more = {}) => ({ chapterKey: String(chapterKey), page, variant: null, updatedAt: Date.now() - HOUR, ...more })
const errors = []
rmSync(BASE, { recursive: true, force: true })
mkdirSync(BASE, { recursive: true })
const sites = await startSites()
const env = {
  MANGA_SHELF_FAKE_SITE: sites.address, MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0',
  MANGA_SHELF_FAKE_CLAUDE: resolve(ROOT, 'tests/fixtures/fake-claude.mjs'), ANTHROPIC_API_KEY: 'must-not-be-used'
}

/* ---------- a library, and the app with it ---------- */
const only = process.argv.slice(2)
async function world(name, library, steps, extra = {}) {
  if (only.length && !only.includes(name)) return
  console.log(`--- ${name}`)
  const userData = join(BASE, name)
  // One of its own: the chapters in it say which work they are of.
  const downloads = join(BASE, `${name}-downloads`)
  for (const folder of [userData, downloads]) mkdirSync(folder, { recursive: true })
  const file = join(userData, 'library.json')
  writeFileSync(file, JSON.stringify({ version: 1, series: [], progress: {}, read: {}, bookmarks: {}, followed: [], readerPrefs: { mode: 'single', fit: 'height', zoom: 1 }, ...(library.series ? {} : { intentionalEmpty: true }), ...library }))
  writeFileSync(join(userData, 'sites.json'), JSON.stringify(SITES))
  writeFileSync(join(userData, 'settings.json'), JSON.stringify({ version: 1, webDownloadFolder: downloads }))
  for (const [path, value] of Object.entries(extra)) writeFileSync(join(userData, path), JSON.stringify(value))
  const run = {
    userData, downloads,
    async open() {
      const { app, page } = await launchApp({ userData, env })
      page.on('pageerror', (error) => errors.push(error.message))
      page.setDefaultTimeout(20_000)
      return Object.assign(run, { app, page })
    },
    async again() { await run.app.close(); return run.open() },
    /** What stands in the file, once it had time to be written. */
    async library() { await run.page.waitForTimeout(900); return JSON.parse(readFileSync(file, 'utf8')) },
    async bySite(title) {
      const { page } = run
      await goHome(page)
      await page.locator(`.series-card:has-text("${title}")`).click()
      await openSitePage(page)
      await page.locator('.source-chapter-open').first().waitFor({ timeout: 30_000 })
      await allChapters(page)
    },
    /** The other sites, once every one of them has answered: on the page of the work by itself, in a reader when somebody asks. */
    async found() {
      const { page } = run
      if (await page.locator('[data-testid=other-sites]').count()) await page.click('[data-testid=other-sites]')
      await page.waitForFunction(() => /^(?:Also on|None)/.test(document.querySelector(':is([data-testid=other-sites-list], [data-testid=change-site]) [role=status]')?.textContent ?? ''), null, { timeout: 30_000 })
      return (await page.locator('[data-testid=other-site]').allTextContents()).map((text) => text.replace(/\s+/g, ' '))
    },
    /** Opens the question for a site, and waits for both pages. */
    async ask(site) {
      const { page } = run
      await run.found()
      await page.locator(`[data-testid=other-site]:has-text("${site}")`).first().click()
      await page.waitForSelector('#move-dialog[open]')
      await run.peeked()
      return run.said()
    },
    peeked: () => run.page.waitForFunction(() => [...document.querySelectorAll('.peek')].every((peek) => peek.dataset.state !== 'looking') && [...document.querySelectorAll('.peek img')].every((image) => image.naturalWidth > 0), null, { timeout: 30_000 }),
    /** The lines of the question, by what they are about. */
    said: () => run.page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.move-lines > div')].map((line) => [line.dataset.line, line.querySelector('dd').textContent]))),
    /** Which picture stands in it: "comic/silver-road/24/4". */
    peek: (side) => run.page.evaluate((id) => { const image = document.querySelector(`[data-testid=${id}] img`); return image ? decodeURIComponent(image.src).match(/scans\/([^?&]+)\.png/)?.[1] : document.querySelector(`[data-testid=${id}] .peek-page`)?.textContent }, side),
    async accept() {
      const { page } = run
      await page.click('[data-testid=move-accept]')
      await page.waitForSelector('#move-dialog[open]', { state: 'detached' }).catch(() => page.waitForFunction(() => !document.querySelector('#move-dialog')?.open))
      await page.waitForSelector('[data-testid=notice]:has-text("from now on")')
    },
    /** A menu closes when its window loses the focus, and beside the screen that happens at any time. */
    async downloadFromHere() {
      const choice = run.page.locator('[data-testid=download-here]')
      for (let tries = 0; tries < 5 && !(await choice.isVisible()); tries++) { await run.page.click('[data-testid=download-menu]'); await run.page.waitForTimeout(150) }
      await choice.click()
    },
    undo: async () => { await run.page.click('[data-testid=notice]:has-text("from now on") [data-testid=notice-action]'); await run.page.waitForTimeout(800) },
    /** Which picture is open in the reader. */
    reading: (path) => run.page.waitForFunction((wanted) => [...document.querySelectorAll('.source-reader-image')].some((image) => image.naturalWidth > 0 && decodeURIComponent(image.src).includes(`scans/${wanted}.png`)), path, { timeout: 30_000 }).then(() => true, () => false),
    async read(title) {
      const { page } = run
      await goHome(page)
      await page.locator(`.series-card:has-text("${title}")`).click()
      await page.click('#read')
    }
  }
  await run.open()
  try { await steps(run) } catch (error) {
    ok(false, `${name}: ${error.message.split('\n')[0]}`)
    await shot(run.page, `move-${name}-failed`).catch(() => {})
  } finally { await run.app.close().catch(() => {}); sites.silent.clear(); sites.slow = {} }
}

const old = onOld('silver-road')
const harbour = onSite(HARBOUR, 'comic', 'silver-road')
const lantern = onSite(LANTERN, 'series', 'gin-no-michi')
const silverRoad = (more = {}) => kept('road', 'Silver Road', 'hazelwood', old.page, [...range(1, 10), 10.5, ...range(11, 30)], old.urlOf, more)
/** The parts of a library that must be the same again after Undo. */
const core = ({ series, progress, read, bookmarks, followed }) => ({
  series: series.map(({ web: { checkedAt: _checked, thumbnail: _cover, ...web }, chapters, ...rest }) => ({ ...rest, web, chapters: chapters.map(({ pageCount: _count, ...chapter }) => chapter) })), progress, read, bookmarks,
  followed: followed.map(({ checkedAt: _checked, ...entry }) => entry)
})

/* ---------- 1) from the page of the work, with everything that can belong to it ---------- */
const FOLLOWED = { sourceId: 'hazelwood', url: old.page, title: 'Silver Road', thumbnail: null, followedAt: 5, checkedAt: Date.now() }
await world('everything', {
  series: [silverRoad({ customCovers: { 1: 'own.webp' }, volumeMap: [12, 18] })],
  progress: { road: at(24, 4) }, read: { road: names(1, 23) }, followed: [FOLLOWED],
  bookmarks: { road: [{ id: 'one', chapterKey: '12', page: 3, variant: null, createdAt: 1, note: 'here it begins' }, { id: 'two', chapterKey: '10.5', page: 2, variant: null, createdAt: 2 }] }
}, async (run) => {
  const { page } = run
  // Two chapters are saved from the old site first.
  await run.bySite('Silver Road')
  const save = async (name) => {
    const row = page.locator('.source-chapter', { hasText: name }).first()
    await row.locator('[data-testid=source-download]').click()
    await row.locator('.is-done').waitFor({ timeout: 40_000 })
  }
  await save('Chapter 24')
  await save('10.5')
  const files = () => readdirSync(run.downloads, { recursive: true }).map(String).sort().map((name) => { const stat = statSync(join(run.downloads, name)); return `${name} ${stat.isFile() ? `${stat.size} ${stat.mtimeMs}` : ''}` })
  const folders = files()
  ok(folders.some((name) => /Chapter 24.*001\.png/.test(name)), 'chapter 24 of the old site is saved in the download folder')

  const rows = await run.found()
  ok(rows.length === 1 && /Harbour.*All 45/.test(rows[0]), `the other site is found with its chapters: ${rows.join(' | ')}`)
  const before = await run.library()
  const said = await run.ask('Harbour')
  same([await run.peek('peek-here'), await run.peek('peek-there')], ['manga/silver-road/24/4', 'comic/silver-road/24/4'], 'the page where reading stopped stands beside the same page over there')
  ok(said.along === 'Your reading progress, 23 read chapters, 2 bookmarks, 2 saved chapters, covers and volumes', `what goes along is said: ${said.along}`)
  ok(said.more === '15 chapters: 31–45', `and what is more there: ${said.more}`)
  ok(said.gone === undefined, 'chapter 10.5 is not there, but it is saved here and stays in the list')
  await shot(page, 'move-question')
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.querySelector('#move-dialog')?.open)
  same(core(await run.library()), core(before), 'looking at the question changes nothing')

  await run.ask('Harbour')
  await run.accept()
  await shot(page, 'move-done')
  const told = await page.textContent('[data-testid=notice]:has-text("from now on")')
  ok(/Silver Road.*is read on .*Harbour.* from now on/.test(told), `it is said that it was done: ${told}`)
  await page.waitForFunction(() => /On Harbour in/.test(document.querySelector('.site-work-facts')?.textContent ?? ''))
  ok(/On Harbour in/.test(await page.textContent('main')), 'the page of the work is the one of the other site now')
  const after = await run.library()
  const road = after.series[0]
  same([after.series.length, road.id, road.title, road.addedAt === before.series[0].addedAt, road.web.sourceId, road.web.url], [1, 'road', 'Silver Road', true, 'custom:fake-site.com', harbour.page], 'it is still the same work of the library, on another site')
  same([after.progress.road.chapterKey, after.progress.road.page], ['24', 4], 'its place is kept')
  same(after.read.road.slice().sort(), names(1, 23).sort(), 'its read marks are kept')
  same(after.bookmarks.road.map(({ id, chapterKey, page: number, note }) => [id, chapterKey, number, note]), [['one', '12', 3, 'here it begins'], ['two', '10.5', 2, undefined]], 'its bookmarks are kept, with their notes')
  same([road.customCovers, road.volumeMap], [{ 1: 'own.webp' }, [12, 18]], 'its covers and volumes are kept')
  same(after.followed.map(({ url, followedAt, sourceId }) => [url, followedAt, sourceId]), [[harbour.page, 5, 'custom:fake-site.com']], 'it is followed there, since the day it was followed first')
  ok(road.chapters.length === 46 && road.chapters.find((chapter) => chapter.key === '45')?.file === harbour.urlOf(45), 'its chapters are those of the other site, and the saved one that is only here')
  same(files(), folders, 'no file in the download folder was touched')

  await run.read('Silver Road')
  ok(await run.reading('manga/silver-road/24/4'), 'Resume opens the same page, from the saved chapter')
  // The old site is gone, and the other one does not answer either: what is saved can be read all the same.
  sites.silent.add('all')
  await run.again()
  await run.read('Silver Road')
  ok(await run.reading('manga/silver-road/24/4'), 'the saved chapter opens from this computer, without any site')
  sites.silent.clear()
  await run.again()

  // A later change of mind goes the same way.
  await run.bySite('Silver Road')
  const back = await run.found()
  ok(back.some((row) => /Hazelwood.*Read before/.test(row)), `the site it came from is named as such: ${back.join(' | ')}`)
  await run.ask('Hazelwood')
  same([await run.peek('peek-here'), await run.peek('peek-there')], [await run.peek('peek-here'), 'manga/silver-road/24/4'], 'and leads to the page it was on')
  await run.accept()
  const returned = await run.library()
  same(core(returned).series.map(({ web, aliases: _names, ...rest }) => ({ ...rest, web: { ...web, before: undefined } })), core(before).series.map(({ aliases: _names, ...rest }) => rest), 'moving back gives every chapter its old key and address')
  same([returned.progress.road.chapterKey, returned.progress.road.page, returned.read.road.slice().sort(), returned.bookmarks.road.map((mark) => mark.chapterKey)], ['24', 4, names(1, 23).sort(), ['12', '10.5']], 'with the place, the read marks and the bookmarks')
  same(files(), folders, 'and still no file was touched')
}, { 'reminders.json': { version: 1, works: [{ id: 77, title: 'Silver Road', cover: null, site: old.page, since: 1, told: [] }] } })

/* ---------- 2) Undo ---------- */
await world('undo', { series: [silverRoad()], progress: { road: at('10.5', 2) }, read: { road: names(1, 10) }, followed: [FOLLOWED], bookmarks: { road: [{ id: 'two', chapterKey: '10.5', page: 2, variant: null, createdAt: 2 }] } }, async (run) => {
  const { page } = run
  await run.bySite('Silver Road')
  const before = await run.library()
  const said = await run.ask('Harbour')
  ok(said.gone === '10.5. 1 bookmark is kept.', `a chapter that is not there is named, with what hangs on it: ${said.gone}`)
  ok(/Chapter 10\.5 is not there: reading goes on with the one after it/.test(await page.textContent('[data-testid=move-waits]')), 'a place in a chapter that is not there: it is said where reading goes on')
  same(await run.peek('peek-there'), 'comic/silver-road/11/1', 'and that page is shown')
  await shot(page, 'move-waits')
  await run.accept()
  const between = await run.library()
  same([between.progress.road.chapterKey, between.series[0].away?.map((chapter) => chapter.key)], ['10.5', ['10.5']], 'the place waits with its chapter')
  same(JSON.parse(readFileSync(join(run.userData, 'reminders.json'), 'utf8')).works.map((work) => work.site), [harbour.page], 'the reminder looks at the other site')
  await run.undo()
  same(core(await run.library()), core(before), 'Undo: the library is what it was')
  same(JSON.parse(readFileSync(join(run.userData, 'reminders.json'), 'utf8')).works.map((work) => work.site), [old.page], 'the reminder as well')
  ok(await page.waitForFunction(() => /On Hazelwood in/.test(document.querySelector('main')?.textContent ?? ''), null, { timeout: 10000 }).then(() => true, () => false), 'and its page is the old one again')
}, { 'reminders.json': { version: 1, works: [{ id: 77, title: 'Silver Road', cover: null, site: old.page, since: 1, told: [] }] } })

/* ---------- 2b) a change of mind: closed while the pages are counted, and Undo of a move that another one followed ---------- */
await world('mind', { series: [silverRoad({ aliases: ['Gin no Michi'] })], progress: { road: at(24, 4) }, read: { road: names(1, 23) }, followed: [FOLLOWED], bookmarks: { road: [{ id: 'one', chapterKey: '12', page: 3, variant: null, createdAt: 1 }] } }, async (run) => {
  const { page } = run
  await run.bySite('Silver Road')
  const before = await run.library()
  await run.ask('Harbour')
  sites.slow.comic = 2500
  await page.click('[data-testid=move-accept]')
  await page.waitForTimeout(300)
  const busy = await page.textContent('[data-testid=move-accept]')
  await page.keyboard.press('Escape')
  sites.slow = {}
  await page.waitForTimeout(3500)
  same([busy, await page.locator('[data-testid=notice]').count()], ['One moment…', 0], 'whoever closes the question while the pages are counted has moved nothing')
  same(core(await run.library()), core(before), 'and the library is what it was')

  await run.ask('Harbour')
  await run.accept()
  await run.ask('Lantern')
  await page.click('[data-testid=move-accept]')
  await page.waitForSelector('[data-testid=notice]:has-text("is read on Lantern")')
  const twice = await run.library()
  await page.locator('[data-testid=notice]:has-text("is read on Harbour") [data-testid=notice-action]').click()
  await page.waitForSelector('[data-testid=notice]:has-text("is not read on Harbour any more")')
  same(core(await run.library()), core(twice), 'Undo of a move that another one followed mixes nothing up')
  await page.locator('[data-testid=notice]:has-text("is read on Lantern") [data-testid=notice-action]').click()
  await page.waitForTimeout(800)
  const { series: [road], followed } = await run.library()
  same([road.web.url, followed.map((entry) => entry.url)], [harbour.page, [harbour.page]], 'the last one can be taken back')
})

/* ---------- 3) the site dies while somebody reads ---------- */
await world('dead', { series: [silverRoad()], progress: { road: at(24, 4) }, read: { road: names(1, 23) } }, async (run) => {
  const { page } = run
  await run.read('Silver Road')
  ok(await run.reading('manga/silver-road/24/4'), 'reading on the first site')
  await page.keyboard.press('ArrowLeft')
  ok(await run.reading('manga/silver-road/24/5'), 'one page on')
  sites.silent.add('manga')
  // Two chapters on: the next one was fetched ahead.
  await page.keyboard.press('n')
  await page.waitForTimeout(1200)
  if (!(await page.locator('[data-testid=reader-error]').count())) await page.keyboard.press('n')
  await page.waitForSelector('[data-testid=reader-error]', { timeout: 60_000 })
  const chapter = Number((await page.textContent('#reader-title, .reader-title, [data-testid=reader-title]').catch(() => page.textContent('body'))).match(/Chapter (\d+)/)[1])
  await run.ask('Harbour')
  await shot(page, 'move-reader')
  await run.accept()
  ok(await run.reading(`comic/silver-road/${chapter}/1`), `chapter ${chapter} opens on the other site, in the reader`)
  const after = await run.library()
  same([after.series.length, after.series[0].id, after.series[0].web.url], [1, 'road', harbour.page], 'it is the same work of the library: no second one came')
  // Chapter 24 was left in the middle: a look into another one is no place yet, on either site.
  same([after.progress.road.chapterKey, after.progress.road.page], ['24', 5], 'the place stays where reading stopped')
  await page.keyboard.press('Backspace')
  ok(await run.reading('comic/silver-road/24/5'), 'and the way back leads there, on the other site')
  await page.click('[data-back]')
  await page.waitForTimeout(500)
  ok(await page.locator('#shelf-title').count() === 1 || /On Harbour in/.test(await page.textContent('main')), 'Back leads to the work')
})

/* ---------- 3b) the same, and the other site lacks the chapter that was wanted ---------- */
await world('dead-hole', { series: [silverRoad()], progress: { road: at(24, 4) }, read: { road: names(1, 23) } }, async (run) => {
  const { page } = run
  const [work] = sites.paths.comic.works
  const all = work.chapters
  work.chapters = all.filter((number) => number < 25 || number > 29)
  try {
    await run.read('Silver Road')
    await run.reading('manga/silver-road/24/4')
    sites.silent.add('manga')
    await page.keyboard.press('n')
    await page.waitForSelector('[data-testid=reader-error]', { timeout: 60_000 })
    await run.ask('Harbour')
    const said = await page.textContent('[data-testid=move-hole]')
    ok(said === 'Chapter 25 is not there: chapter 30 opens.', `what opens in place of the chapter that is not there is said: ${said}`)
    await shot(page, 'move-reader-hole')
    await run.accept()
    ok(await run.reading('comic/silver-road/30/1'), 'and that is what opens')
  } finally { work.chapters = all }
})

/* ---------- 4) its page is gone, and only there "Change site…" helps ---------- */
await world('gone', { series: [silverRoad()], progress: { road: at(24, 4) }, read: { road: names(1, 23) } }, async (run) => {
  const { page } = run
  const work = sites.paths.manga.works[0]
  work.gone = true
  try {
    await goHome(page)
    await page.click('.series-card')
    await openSeriesSettings(page)
    await page.click('[data-testid=change-site]')
    await page.waitForSelector('[data-testid=change-site]')
    const rows = await run.found()
    ok(rows.some((row) => /Harbour/.test(row)) && !rows.some((row) => /Hazelwood/.test(row)), `"Change site…" looks at once, although its page is gone: ${rows.join(' | ')}`)
    await shot(page, 'move-gone')
    await run.ask('Harbour')
    await run.accept()
    ok((await run.library()).series[0].web.url === harbour.page, 'and the work goes on elsewhere')
  } finally { delete work.gone }
})

/* ---------- 5) a site that counts another way, and one work that was read on both ---------- */
await world('counts', {
  series: [silverRoad({ aliases: ['Gin no Michi'] }), kept('twin', 'Gin no Michi', 'custom:second-fake-site.com', lantern.page, range(1, 41), lantern.urlOf)],
  progress: { road: at(24, 4), twin: at(29, 2, { updatedAt: Date.now() }) }, read: { road: names(1, 23), twin: names(20, 28) }, bookmarks: { twin: [{ id: 'theirs', chapterKey: '27', page: 5, variant: null, createdAt: 3 }] }
}, async (run) => {
  const { page } = run
  const before = await run.library()
  await run.bySite('Silver Road')
  const rows = await run.found()
  ok(rows.some((row) => /Lantern.*1 to 41/.test(row)), `it is found by its other name: ${rows.join(' | ')}`)
  await run.ask('Lantern')
  same(await run.peek('peek-there'), 'series/gin-no-michi/24/4', 'the page there is another one')
  await page.click('[data-testid=move-other]')
  await page.fill('[data-testid=move-chapter]', '25')
  await page.waitForFunction(() => decodeURIComponent(document.querySelector('[data-testid=peek-there] img')?.src ?? '').includes('gin-no-michi/25/4'))
  await run.peeked()
  const said = await run.said()
  ok(said.more === '11 chapters: 1 and 32–41', `somebody says it is their chapter 25, and everything else follows: ${said.more}`)
  ok(said.twin === 'You read it there up to chapter 29. The two series become one, starting at chapter 29.', `that both become one is said: ${said.twin}`)
  await shot(page, 'move-counts')
  await run.accept()
  const after = await run.library()
  same([after.series.length, after.series[0].id, after.progress.road.page], [1, 'road', 2], 'two works became one, at the later place')
  const urlOf = (key) => after.series[0].chapters.find((chapter) => chapter.key === key)?.file
  same([urlOf(after.progress.road.chapterKey), urlOf('24')], [lantern.urlOf(29), lantern.urlOf(25)], 'which is their chapter 29; our 24 is their 25')
  ok(after.read.road.length === 27 && after.bookmarks.road.length === 1 && urlOf(after.bookmarks.road[0].chapterKey) === lantern.urlOf(27), 'with the read marks of both, and the bookmark of the other one')
  await run.undo()
  same(core(await run.library()), core(before), 'Undo: two works again, as they were')
})

/* ---------- 6) a site that has the season as a work of its own ---------- */
const salt = onOld('tower-of-salt-s2')
await world('unsure', { series: [kept('salt', 'Tower of Salt S2', 'hazelwood', salt.page, range(1, 30), salt.urlOf, { aliases: ['Tower of Salt'] })], progress: { salt: at(12, 3) }, read: { salt: names(1, 11) } }, async (run) => {
  const { page } = run
  await run.bySite('Tower of Salt S2')
  await run.ask('Harbour')
  ok(/Which chapter is this on Harbour\? It has 1–110\./.test(await page.textContent('.move-shown')) && await page.isDisabled('[data-testid=move-accept]'), 'where no number can say which chapter is which, somebody is asked, and nothing is guessed')
  await shot(page, 'move-unsure')
  await page.fill('[data-testid=move-chapter]', '900')
  await page.waitForTimeout(700)
  ok(/has no chapter 900/.test(await page.textContent('.move-shown')) && await page.isDisabled('[data-testid=move-accept]'), 'a chapter that is not there is said to be none')
  await page.fill('[data-testid=move-chapter]', '90')
  await page.waitForSelector('[data-testid=peek-there]')
  await run.peeked()
  same(await run.peek('peek-there'), 'comic/tower-of-salt/90/3', 'the chapter that was named comes up at the same page')
  const said = await run.said()
  ok(said.along === 'Your reading progress, 11 read chapters' && said.more === '80 chapters: 1–78, 109 and 110', `and all the others follow from it: ${said.more}`)
  await run.accept()
  const { series: [work], progress, read } = await run.library()
  const urlOf = (key) => work.chapters.find((chapter) => chapter.key === key)?.file
  same([urlOf(progress.salt.chapterKey), urlOf('11'), urlOf('30')], [90, 89, 108].map(onSite(HARBOUR, 'comic', 'tower-of-salt').urlOf), 'our 12 is their 90, our 30 their 108')
  same(work.chapters.filter((chapter) => read.salt.includes(chapter.key)).map((chapter) => chapter.number), range(79, 89), 'and what was read is read there')
  // Equal numbers are other chapters now: the way back knows which one was shown.
  await run.ask('Hazelwood')
  same(await run.peek('peek-there'), 'manga/tower-of-salt-s2/12/3', 'on the way back nobody is asked again')
  await run.accept()
  const home = await run.library()
  same([home.series[0].chapters.map((chapter) => [chapter.key, chapter.file]), home.progress.salt.chapterKey, home.read.salt.length], [range(1, 30).map((number) => [String(number), salt.urlOf(number)]), '12', 11], 'and every chapter is what it was')
})

/* ---------- 7) an Arabic title, and a page of the translators in front of every chapter ---------- */
const gate = onOld('copper-gate')
await world('front', { series: [kept('gate', 'البوابة النحاسية', 'hazelwood', gate.page, range(1, 20), gate.urlOf)], progress: { gate: at(5, 6) }, read: { gate: names(1, 4) } }, async (run) => {
  await run.bySite('البوابة النحاسية')
  const rows = await run.found()
  ok(rows.length === 1 && /Lantern.*All 26/.test(rows[0]), `an Arabic title is found by the Latin name in its address: ${rows.join(' | ')}`)
  await run.ask('Lantern')
  // Nobody had counted the pages of chapter 5: the question does it itself.
  await run.page.waitForFunction(() => decodeURIComponent(document.querySelector('[data-testid=peek-there] img')?.src ?? '').includes('copper-gate/5/5')).catch(() => {})
  await run.peeked()
  same([await run.peek('peek-here'), await run.peek('peek-there')], ['manga/copper-gate/5/6', 'series/copper-gate/5/5'], 'one page more in front: 6 of 9 here is 5 of 8 there')
  await shot(run.page, 'move-front')
  await run.accept()
  const { progress, series } = await run.library()
  same([progress.gate.page, series[0].title, series[0].web.title], [5, 'البوابة النحاسية', 'Copper Gate'], 'and reading goes on at that page, under the title it has here')
})

/* ---------- 8) a strip that is cut into other pieces ---------- */
const moon = onOld('paper-moon')
await world('strip', {
  series: [((series) => ({ ...series, chapters: series.chapters.map((chapter) => ({ ...chapter, pageCount: 4 })) }))(kept('moon', 'Paper Moon', 'hazelwood', moon.page, range(1, 12), moon.urlOf, { view: { strip: true }, workKind: { kind: 'manhwa', from: 'you' } }))],
  progress: { moon: at(7, 2, { share: 0.5 }) }, read: { moon: names(1, 6) }
}, async (run) => {
  const { page } = run
  await run.bySite('Paper Moon')
  await run.ask('Harbour')
  same(await run.peek('peek-there'), 'comic/paper-moon/7/10', 'the middle of piece 2 of 4 is piece 10 of 24')
  await shot(page, 'move-strip')
  await run.accept()
  const { progress: { moon: place } } = await run.library()
  ok(place.chapterKey === '7' && place.page >= 9 && place.page <= 10, `the place is kept by its share of the chapter: page ${place.page}, ${place.share}`)
})

/* ---------- 8b) a strip whose site dies: the chapter below does not open ---------- */
await world('strip-dead', { series: [kept('moon', 'Paper Moon', 'hazelwood', moon.page, range(1, 12), moon.urlOf, { view: { strip: true }, workKind: { kind: 'manhwa', from: 'you' }, aliases: ['Silver Road: Dawn'] })], progress: { moon: at(7, 3, { share: 0.9 }) }, read: { moon: names(1, 6) } }, async (run) => {
  const { page } = run
  await run.read('Paper Moon')
  ok(await run.reading('manga/paper-moon/7/3'), 'a strip is open')
  sites.silent.add('manga')
  const button = page.locator('.strip-waiting [data-testid=other-sites]')
  await page.mouse.move(600, 400)
  for (let turns = 0; turns < 60 && !(await button.count()); turns++) { await page.mouse.wheel(0, 900); await page.waitForTimeout(60) }
  const chapter = Number((await button.first().textContent()).match(/\d+/)[0])
  await button.first().click()
  await page.waitForFunction(() => /^Also on/.test(document.querySelector('.strip-waiting [data-testid=other-sites-list] [role=status]')?.textContent ?? ''), null, { timeout: 30_000 })
  const rows = (await page.locator('[data-testid=other-site]').allTextContents()).map((text) => text.replace(/\s+/g, ' '))
  ok(/^Harbour/.test(rows[0]) && /^Lantern.*without chapter/.test(rows[1]), `the chapter that does not open is looked for elsewhere, and who has it comes first: ${rows.join(' | ')}`)
  await page.locator('[data-testid=other-site]:has-text("Harbour")').click()
  await page.waitForSelector('#move-dialog[open]')
  await run.peeked()
  await shot(page, 'move-strip-reader')
  await run.accept()
  ok(await run.reading(`comic/paper-moon/${chapter}/1`), `chapter ${chapter} goes on as a strip from the other site`)
  same((await run.library()).series.map((series) => [series.id, series.web.sourceId]), [['moon', 'custom:fake-site.com']], 'and it is the same work of the library')
})

/* ---------- 9) a novel ---------- */
const quay = onSite(QUAY, 'novel', 'the-long-way')
await world('novel', { series: [kept('way', 'The Long Way', 'custom:third-fake-site.com', quay.page, range(1, 20), quay.urlOf, { workKind: { kind: 'novel', from: 'site' } })], progress: { way: at(12, 15) }, read: { way: names(1, 11) } }, async (run) => {
  const { page } = run
  await run.bySite('The Long Way')
  const rows = await run.found()
  ok(rows.length === 1 && /Mill.*All 25/.test(rows[0]), `a novel is only looked for among novels: ${rows.join(' | ')}`)
  await run.ask('Mill')
  ok(/^Line 15 of chapter 12: .*harbour/.test(await run.peek('peek-here')) && /^Line 15 of chapter 12: .*water/.test(await run.peek('peek-there')), 'the paragraph where reading stopped stands beside the same one there')
  await shot(page, 'move-novel')
  await run.accept()
  const after = await run.library()
  same([after.series[0].web.url, after.progress.way.chapterKey, after.progress.way.page], [onSite(MILL, 'tale', 'long-way').page, '12', 15], 'a novel keeps its place, by the paragraph')
})

/* ---------- 10) a novel whose site dies while somebody reads ---------- */
await world('novel-dead', { series: [kept('way', 'The Long Way', 'custom:third-fake-site.com', quay.page, range(1, 20), quay.urlOf, { workKind: { kind: 'novel', from: 'site' } })], progress: { way: at(12, 15) }, read: { way: names(1, 11) } }, async (run) => {
  const { page } = run
  await run.read('The Long Way')
  await page.waitForSelector('.novel-chapter[data-chapter="12"] [data-n="15"]')
  sites.silent.add('novel')
  await page.keyboard.press('n')
  await page.waitForTimeout(600)
  if (!(await page.locator('.novel-trouble').count())) await page.keyboard.press('n')
  await page.waitForSelector('.novel-trouble', { timeout: 60_000 })
  const key = await page.locator('.novel-chapter:has(.novel-trouble)').getAttribute('data-chapter')
  await run.ask('Mill')
  await shot(page, 'move-novel-reader')
  await run.accept()
  await page.waitForSelector(`.novel-chapter[data-chapter="${key}"] [data-n="1"]`, { timeout: 30_000 })
  ok(/at the water once/.test(await page.textContent(`.novel-chapter[data-chapter="${key}"]`)), `chapter ${key} opens from the other site, in the reader`)
  await page.click('#reader-back')
  const after = await run.library()
  same([after.series.length, after.series[0].web.url, after.progress.way.chapterKey, after.progress.way.page], [1, onSite(MILL, 'tale', 'long-way').page, '12', 15], 'and it is the same novel of the library, with the place where reading stopped')
})

/* ---------- 11) from the page of the other site ---------- */
await world('page', { series: [silverRoad()], progress: { road: at(24, 4) }, read: { road: names(1, 23) } }, async (run) => {
  const { page } = run
  const there = async (title) => {
    await goHome(page)
    await page.click('[data-testid=topbar-browse]')
    await chooseSite(page, 'Harbour')
    await openSiteWork(page, title)
    await page.locator('.source-chapter-open').first().waitFor()
  }
  await there('Paper Moon')
  ok(await page.locator('.red-across, [data-testid=read-here]').count() === 0, 'nothing is said on the page of a work that nobody reads')
  await there('Silver Road')
  const line = await page.textContent('.red-across')
  ok(line === 'You read it on Hazelwood, up to chapter 24', `on its page there it is said where it is read: ${line}`)
  await shot(page, 'move-page')
  await page.click('[data-testid=read-here]')
  await page.waitForSelector('#move-dialog[open]')
  await run.peeked()
  await run.accept()
  ok(await run.reading('comic/silver-road/24/4'), 'and the reader opens there at the same page')
  await page.click('[data-back]')
  await page.waitForFunction(() => /Resume chapter 24/.test(document.querySelector('#source-resume')?.textContent ?? ''))
  ok(/^You are at 24, page 4/.test(await page.textContent('.red-across')), 'from then on it is read here')
})

/* ---------- 12) the same site, but its page has another address now ---------- */
await world('address', { series: [silverRoad()], progress: { road: at(24, 4) }, read: { road: names(1, 23) } }, async (run) => {
  const [work] = sites.paths.manga.works
  work.gone = true
  sites.paths.manga.works.push({ ...work, gone: false, slug: 'silver-road-new' })
  try {
    const { page } = run
    await goHome(page)
    await page.click('.series-card')
    await openSitePage(page)
    await page.waitForSelector('[data-testid=site-silent]', { timeout: 60_000 })
    const rows = await run.found()
    ok(rows.some((row) => /Hazelwood.*1 to 30/.test(row)), `a page that is gone is looked for on its own site as well: ${rows.join(' | ')}`)
    await run.ask('Hazelwood')
    same(await run.peek('peek-there'), 'manga/silver-road-new/24/4', 'and found under its new address')
    await run.accept()
    ok((await run.library()).series[0].web.url === onOld('silver-road-new').page, 'where it is read from now on')
  } finally { sites.paths.manga.works.pop(); delete work.gone }
})

/* ---------- 13) a slow site answers while somebody looks at the question ---------- */
await world('late', { series: [silverRoad()], progress: { road: at(24, 4) }, read: { road: names(1, 23) } }, async (run) => {
  const { page } = run
  sites.slow.manga = 9000
  await goHome(page)
  await page.click('.series-card')
  await openSitePage(page)
  await page.waitForSelector('[data-testid=site-silent]', { timeout: 15_000 })
  await allChapters(page)
  ok(/has not answered yet/.test(await page.textContent('[data-testid=site-silent]')) && await page.locator('.source-chapter-open').count() === 31, 'a slow site: the chapters the library knows are there after a moment')
  await run.found()
  await page.locator('[data-testid=other-site]:has-text("Harbour")').click()
  await page.waitForSelector('#move-dialog[open]')
  await page.waitForSelector('[data-testid=site-silent]', { state: 'detached', timeout: 40_000 })
  ok(await page.locator('#move-dialog[open]').count() === 1, 'it answers at last, and the question stays open')
  await run.accept()
  await page.waitForTimeout(1500)
  same((await run.library()).series.map((series) => series.web.url), [harbour.page], 'nothing of the old site comes back as a second work')
})

/* ---------- 14) only followed ---------- */
await world('followed', { followed: [FOLLOWED] }, async (run) => {
  const { page } = run
  sites.silent.add('manga')
  await page.click('.following-card')
  await page.waitForSelector('[data-testid=site-silent]', { timeout: 60_000 })
  ok((await page.textContent('#source-manga-title')).trim() === 'Silver Road' && /^Hazelwood does not answer right now/.test(await page.textContent('[data-testid=site-silent]')), 'a followed work whose site is silent is called by its name')
  await run.ask('Harbour')
  await run.accept()
  const { followed, series, news = [] } = await run.library()
  same([followed.length, followed[0].url, followed[0].followedAt, series.length, news.length], [1, harbour.page, 5, 0, 0], 'it is followed on the other site from now on, and nothing there is called new')
})

/* ---------- 14b) downloads that still wait, and Undo ---------- */
await world('waiting-undo', { series: [silverRoad()], progress: { road: at(24, 4) }, read: { road: names(1, 23) } }, async (run) => {
  const { page } = run
  await run.bySite('Silver Road')
  await run.found()
  sites.slow.manga = sites.slow.comic = 1500
  await run.downloadFromHere()
  await page.waitForTimeout(500)
  const waits = () => page.evaluate(() => window.mangaShelf.listSourceDownloads().then((jobs) => jobs.filter((job) => job.status !== 'done').map((job) => [job.chapterUrl, job.chapterTitle])))
  const before = await waits()
  await run.ask('Harbour')
  await run.accept()
  await page.waitForTimeout(300)
  await run.undo()
  let after = []
  // The one that was on its way lets go a moment later.
  for (const end = Date.now() + 10_000; Date.now() < end; await page.waitForTimeout(100)) {
    after = await waits()
    if (after.length && after.every(([url]) => url.startsWith(old.page))) break
  }
  // One of them may have been finished on the old site meanwhile.
  ok(after.length >= before.length - 1 && after.length >= 5, `${after.length} of ${before.length} chapters wait for the old site again`)
  same(after, before.slice(-after.length), 'in the same order, and under the names they had')
})

/* ---------- 15) downloads that still wait ---------- */
await world('waiting', { series: [silverRoad()], progress: { road: at(24, 4) }, read: { road: names(1, 23) } }, async (run) => {
  const { page } = run
  await run.bySite('Silver Road')
  await run.found()
  sites.slow.manga = 1500
  await run.downloadFromHere()
  await page.waitForTimeout(900)
  const jobs = () => page.evaluate(() => window.mangaShelf.listSourceDownloads())
  const waiting = (await jobs()).filter((job) => job.status !== 'done').length
  ok(waiting >= 5, `${waiting} chapters wait for the old site`)
  const said = await run.ask('Harbour')
  ok(/^\d+ waiting chapters come from there$/.test(said.waiting ?? ''), `that they come from the other one is said: ${said.waiting}`)
  await run.accept()
  sites.slow = {}
  let done = []
  for (const end = Date.now() + 60_000; Date.now() < end; await page.waitForTimeout(300)) {
    done = await jobs()
    if (done.length && done.every((job) => job.status === 'done')) break
  }
  // One of them may have been finished on the old site at that very moment.
  ok(done.filter((job) => job.workUrl === harbour.page).length >= waiting - 1 && done.every((job) => job.status === 'done'), `they came from there: ${done.map((job) => `${job.chapterTitle} ${job.workUrl === harbour.page ? 'new' : 'old'} ${job.status}`).join(', ')}`)
  const saved = await page.evaluate((url) => window.mangaShelf.savedChapters(url), harbour.page)
  same([new Set(saved.map((entry) => entry.folder)).size, saved.length], [waiting, waiting], 'every saved chapter has a folder of its own')
  ok((await run.library()).series.length === 1, 'and the library still has one work of this name')
})

/* ---------- 16) from the page of the work in the library ---------- */
await world('library-page', { series: [silverRoad()], progress: { road: at(24, 4) }, read: { road: names(1, 23) } }, async (run) => {
  const { page } = run
  const work = async () => { await goHome(page); await page.click('.series-card'); await page.waitForSelector('#shelf-title') }
  const lines = async () => (await page.locator('.work-places .site-line').allTextContents()).map((text) => text.replace(/\s+/g, ' '))
  const readOn = () => page.locator('.work-places .site-line:has(b i)').textContent()
  await work()
  await run.found()
  ok(/^Hazelwood.*1 to 30/.test((await lines())[0]) && (await lines()).some((line) => /^Harbour.*All 45/.test(line)) && /^Hazelwood/.test(await readOn()), `it says where else the work is: ${(await lines()).join(' | ')}`)
  await run.ask('Harbour')
  same(await run.peek('peek-there'), 'comic/silver-road/24/4', 'the question shows the same page there')
  await run.accept()
  await run.found()
  ok(await page.locator('#shelf-title').count() === 1 && /Harbour/.test(await page.textContent('.work-facts')) && /^Harbour/.test(await readOn()) && await page.textContent('#read').then((words) => /Resume chapter 24/.test(words)), `the page stays open, and reading goes on there: ${await page.textContent('.work-facts')}`)
  await run.undo()
  ok(/^Hazelwood/.test(await readOn()), 'and it can be taken back')
  await run.found()
  const asked = sites.seen.length
  await work(); await page.waitForTimeout(2500)
  ok((await lines()).some((line) => /^Harbour/.test(line)) && sites.seen.length === asked, `the next time nobody is asked (${sites.seen.slice(asked).join(', ')})`)
})

ok(errors.length === 0, `no error in the window${errors.length ? `: ${[...new Set(errors)].join(' | ')}` : ''}`)
sites.close()
if (!process.exitCode && !only.length) rmSync(BASE, { recursive: true, force: true })
