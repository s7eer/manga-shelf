// The next chapters of what is read on a site are here before anybody asks for them: which ones, how gently they come,
// that nobody waits because of them, and that they can be read when the connection is gone. keep-ahead-site.mjs plays the
// sites over one slow line and notes every request.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chooseSite, goHome, launchApp, openSettings, openSitePage, openSiteWork, ROOT, shot, siteWork } from './harness.mjs'
import { LOCKED, NOVEL, PAGES, startSite, WIDTH } from './keep-ahead-site.mjs'
import { LARKSPUR } from './made-up-sites.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const nap = (ms) => new Promise((done) => setTimeout(done, ms))
const until = async (check, ms = 20_000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (await check()) return true; await nap(50) } return false }

const DATA = resolve(ROOT, '.tmp/keep-ahead-userdata')
const DOWNLOADS = resolve(ROOT, '.tmp/keep-ahead-downloads')
for (const folder of [DATA, DOWNLOADS]) { rmSync(folder, { recursive: true, force: true }); mkdirSync(folder, { recursive: true }) }
const site = await startSite()
const sites = [{ id: 'custom:fake-site.com', name: 'Fake Site', baseUrl: 'https://fake-site.com', language: 'en', recipe: { render: [], works: 'comic/*', list: '/?page={n}', search: null } }, LARKSPUR]
const env = {
  MANGA_SHELF_FAKE_SITE: site.address, MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '100', MANGA_SHELF_SOURCES_BACKOFF_MS: '100', MANGA_SHELF_CALENDAR_OFF: '1',
  MANGA_SHELF_METERED: '0', MANGA_SHELF_AHEAD_QUIET_MS: '1000', MANGA_SHELF_AHEAD_FIRST_MS: '6000', MANGA_SHELF_PICK_WEB_DOWNLOAD: DOWNLOADS, MANGA_SHELF_MACHINE: '16 32 card'
}
const errors = []
let app, page
const start = async () => {
  ;({ app, page } = await launchApp({ userData: DATA, env, sites }))
  page.on('pageerror', (error) => errors.push(error.message))
  await page.waitForSelector('[data-testid=topbar-browse]')
}
const state = () => page.evaluate(() => window.mangaShelf.getKeepAhead())
/** Numbers of the chapters that are ready, of the work with this address. */
const ready = async (slug) => (await state()).ready.filter((url) => url.includes(slug)).map((url) => Number(/(\d+)\/?$/.exec(url)[1]))
const openWork = async (title, name = 'Fake Site') => {
  await goHome(page)
  await page.click('[data-testid=topbar-browse]')
  await chooseSite(page, name)
  await openSiteWork(page, title)
  await page.waitForSelector('.source-chapter-open, [data-testid=novel-work]')
}
const openChapter = (number) => page.locator('.source-chapter-open', { hasText: new RegExp(`Chapter ${number}$`) }).click()
/** Milliseconds until the pages on screen are whole; null when they do not come. */
const whole = async (pages, timeout = 15_000) => {
  const from = Date.now()
  return page.waitForFunction(([wanted, width]) => {
    const images = [...document.querySelectorAll('#spread .source-reader-image')]
    return document.querySelector('#spread')?.dataset.pages === wanted && images.length === wanted.split(',').length && images.every((image) => image.complete && image.naturalWidth === width)
  }, [pages, WIDTH], { timeout }).then(() => Date.now() - from, () => null)
}
/** One turn, once the leaf of the one before has come to rest. */
const turn = async () => { await page.waitForFunction(() => !document.querySelector('.flip-leaf')); await page.keyboard.press('ArrowLeft') }
/** Turn on until these pages are on screen; false when one of them does not come. */
const readTo = async (last, from = 4) => { for (let to = from; to <= last; to += 2) { await turn(); if (await whole(`${to - 1},${to}`, 8000) === null) return false } return true }
const words = async (selector) => (await page.locator(selector).first().textContent()).replace(/\s+/g, ' ').trim()
/** Pictures of one chapter that were asked for. */
const scans = (slug, chapter) => site.asked(`/scans/${slug}/chapter-${chapter}/`)

/* ---------- somebody who only looks, and somebody who reads ---------- */
await start()
await openWork('Silver Alpha')
await openChapter(1)
await whole('1,2')
await until(() => scans('silver-alpha', 1).length >= 10)
await nap(4000)
ok(!site.asked('silver-alpha/chapter-2').length && !(await state()).ready.length, 'whoever opens a chapter and looks at its first pages gets nothing ahead')
ok(await readTo(6) && await until(async () => (await ready('silver-alpha')).includes(2)), 'once half of it was read, the next chapter is fetched')
await nap(2500)
ok((await ready('silver-alpha')).join() === '1,2' && !site.asked('silver-alpha/chapter-3').length, 'one chapter, for somebody who has not finished one yet')
const alone = scans('silver-alpha', 2)
ok(alone.length === PAGES && alone.every((one, index) => !index || one.at >= alone[index - 1].end), `its pictures come one after the other, each asked for once (${alone.length} requests)`)
await readTo(PAGES, 8)
await turn()
await nap(300)
await turn()
const quick = await whole('1,2', 5000)
ok(quick !== null && await words('#source-reader-title') === 'Chapter 2' && scans('silver-alpha', 2).length === PAGES, `it opens from the disk (${quick} ms), and nothing of it is asked for again`)
await readTo(PAGES)
ok(await until(async () => (await ready('silver-alpha')).join() === `3,5,6`), `with two chapters read there are three ahead of the next one, past the locked one: ${await ready('silver-alpha')}`)
ok(!site.asked(`chapter-${LOCKED}`).length, `the locked chapter is never asked for (${site.asked(`chapter-${LOCKED}`).length} requests)`)
ok(site.seen.filter(({ path }) => /chapter-3\/$/.test(path)).length === 1, 'its site was asked once for the page of the next chapter')

/* ---------- what there is to see ---------- */
await page.keyboard.press('Escape')
await page.waitForSelector('.source-chapter-dl.is-ready')
ok(await page.locator('.source-chapter-dl.is-ready').count() === 3 && await page.locator('[data-testid=chapter-locked]').count() === 1, 'the page of the work says which are ready')
await page.mouse.move(700, 300)
await nap(700)
await shot(page, 'keep-ahead-work')
const before = scans('silver-alpha', 5).length
await page.locator('.source-chapter', { hasText: /Chapter 5/ }).locator('[data-testid=source-download]').click()
await page.waitForFunction(() => [...document.querySelectorAll('.source-chapter')].some((row) => /Chapter 5/.test(row.textContent) && /Saved/.test(row.textContent)), null, { timeout: 15000 })
ok(scans('silver-alpha', 5).length === before, 'saving one of them on purpose takes it from the disk')
ok(await page.locator('.source-chapter-dl.is-ready').count() === 2, 'and then it is saved, not ready')

/* ---------- nobody waits because of them ---------- */
// 400 KB a second: a page takes half a second, a spread one.
site.line = 400_000
const timeOf = async (title) => {
  await openSiteWork(page, title)
  await page.waitForSelector('.source-chapter-open')
  const from = Date.now()
  await openChapter(1)
  await whole('1,2')
  return Date.now() - from
}
await goHome(page)
await page.click('[data-testid=topbar-browse]')
await siteWork(page, 'Silver Echo').waitFor()
await until(() => site.seen.every(({ end }) => end !== null))
await nap(1500)
const undisturbed = await timeOf('Silver Echo')
await openWork('Silver Alpha')
// On from where reading stopped. Whoever opens one far ahead may only look, and gets nothing after it at first.
await openChapter(3)
await whole('1,2')
await readTo(PAGES)
await turn()
await nap(300)
await turn()
await whole('1,2')
await readTo(6)
ok(await until(() => scans('silver-alpha', 7).length > 1, 40_000), 'on a slow line the next chapters come when the open one is here')
await page.keyboard.press('Escape')
await page.waitForSelector('.source-chapter-open')
await page.keyboard.press('Escape')
await siteWork(page, 'Silver Foxtrot').waitFor()
await until(() => site.seen.some(({ path, end }) => /alpha\/chapter-(7|8)\/\d+\.png/.test(path) && end === null))
const from = Date.now()
const disturbed = await timeOf('Silver Foxtrot')
const own = site.seen.filter(({ path, at }) => /silver-foxtrot\/chapter-1\/[12]\.png/.test(path) && at >= from)
const ahead = site.seen.filter(({ path }) => /alpha\/chapter-(7|8)\/\d+\.png/.test(path))
const [first, last] = [Math.min(...own.map(({ at }) => at)), Math.max(...own.map(({ end }) => end ?? Infinity))]
ok(own.length >= 2 && ahead.every(({ at, end }) => at > last || (end ?? Infinity) <= first + 60), 'while the pages of another chapter come on screen, nothing that was fetched ahead uses the line')
ok(ahead.some(({ dropped }) => dropped), 'what was on its way stepped back')
ok(disturbed < undisturbed * 1.4 + 500, `they are there as soon as without it (${disturbed} ms, and ${undisturbed} ms when nothing else went on)`)
site.line = 0
ok(await until(async () => [7, 8].every((number) => site.whole('silver-alpha').filter((name) => name.startsWith(`${number} `)).length === PAGES)), 'and it goes on afterwards')

/* ---------- the app is closed in the middle ---------- */
site.line = 700_000
await openWork('Silver Charlie')
await page.click('#source-to-library')
await openWork('Silver Charlie')
await openChapter(1)
await whole('1,2')
ok(await until(() => site.whole('silver-charlie').filter((name) => name.startsWith('1 ')).length === PAGES, 40_000), 'of a work on the shelf the rest of the open chapter comes at once, also the pages the reader had not asked for yet')
await nap(2000)
ok(!site.asked('silver-charlie/chapter-2').length, 'and the next ones when half of it was read')
await readTo(6)
ok(await until(() => scans('silver-charlie', 2).length > 3, 40_000), 'then they come')
await nap(600)
await app.close()
const cut = site.seen.length
await nap(1500)
ok(site.seen.length === cut, 'closed, the app asks for nothing any more')
site.line = 0
await start()
ok(!site.seen.slice(cut).some(({ path }) => /chapter-/.test(path)), 'after a start the window comes first')
ok(await until(async () => (await ready('silver-charlie')).join() === '1,2,3,5'), `then it goes on by itself, also when nobody opens the reader: ${await ready('silver-charlie')}`)
const twice = scans('silver-charlie', 2).length + scans('silver-charlie', 3).length + scans('silver-charlie', 5).length
ok(twice <= 3 * PAGES + 1, `only the picture that was on its way is asked for twice (${twice} requests for ${3 * PAGES} pages)`)

/* ---------- a novel ---------- */
await goHome(page)
await page.click('[data-testid=topbar-browse]')
await chooseSite(page, 'Larkspur')
await openSiteWork(page, NOVEL)
await page.locator('.source-chapter-open').first().waitFor()
await page.click('#source-to-library')
await page.locator('.source-chapter-open').first().waitFor()
await page.locator('.source-chapter-open').first().click()
await page.waitForSelector('#novel .novel-chunk [data-n]')
const texts = () => site.seen.filter(({ path }) => /larkspur\.example\/\?p=/.test(path)).map(({ path }) => Number(path.split('=')[1]) - 5000)
await nap(2500)
ok(texts().join() === '1', `of a novel only the open chapter is asked for at first (${texts()})`)
await page.keyboard.press('End')
ok(await until(() => texts().length >= 4), 'and the next texts when it was read')
await nap(1500)
ok([...new Set(texts())].sort((a, b) => a - b).join() === '1,2,3,4' && texts().length === 4, `three after the open one, each once (${texts()})`)
await page.keyboard.press('Escape')
await page.waitForSelector('.source-chapter-dl.is-ready')
await nap(800)
ok([3, 4].includes(await page.locator('.source-chapter-dl.is-ready').count()), `its page says so too (${await page.locator('.source-chapter-dl.is-ready').count()})`)

/* ---------- the connection is gone ---------- */
await app.close()
site.gone = true
await start()
await page.click('.series-card:has-text("Silver Charlie")')
await openSitePage(page)
await page.waitForSelector('[data-testid=site-silent]')
await page.waitForSelector('.source-chapter-dl.is-ready')
ok(/^4 can be read now/.test(await words('#source-chapters-title')) && await page.locator('.source-chapter-dl.is-ready').count() === 4, `the page of the work says what can be read: ${await words('#source-chapters-title')}`)
await nap(700)
await shot(page, 'keep-ahead-offline')
await page.click('[data-back]')
await page.click('#read')
await page.waitForSelector('#spread')
await page.keyboard.press('Home')
const opened = []
for (const title of ['Chapter 1', 'Chapter 2', 'Chapter 3', 'Chapter 5']) {
  await page.waitForFunction((name) => document.querySelector('#source-reader-title')?.textContent === name, title, { timeout: 8000 }).catch(() => {})
  opened.push(await whole('1,2', 8000) !== null && await readTo(PAGES) && await words('#source-reader-title') === title)
  await page.keyboard.press('n')
}
ok(opened.every(Boolean), `without a connection it is read on, through four chapters and all their pages (${opened.filter(Boolean).length} of 4)`)
await page.waitForSelector('[data-testid=reader-error]')
ok(/Without a connection, what you have read or saved before still opens/.test(await words('[data-testid=reader-error]')), 'the one after them says why it does not open')
await goHome(page)
await page.click(`.series-card:has-text("${NOVEL}")`)
await page.waitForSelector('[data-testid=novel-work]')
const readable = await page.evaluate(() => Promise.all([5001, 5002, 5003, 5004, 5005].map(async (id) => (await window.mangaShelf.readNovelChapter({ from: 'site', sourceId: 'larkspur', url: `https://larkspur.example/?p=${id}` })).ok)))
ok(readable.join() === 'true,true,true,true,false', `the chapters of the novel too (${readable.filter(Boolean).length} of 5)`)
await app.close()
site.gone = false

/* ---------- a metered connection, and the switch ---------- */
env.MANGA_SHELF_METERED = '1'
await start()
await openWork('Silver Delta')
await page.click('#source-to-library')
await openWork('Silver Delta')
site.seen.length = 0
await openChapter(6)
await whole('1,2')
await readTo(6)
await until(async () => (await state()).waits === 'metered')
await nap(2000)
ok(!site.asked('silver-delta/chapter-7').length && (await state()).waits === 'metered', 'on a metered connection nothing is fetched ahead')
await page.keyboard.press('Escape')
await openSettings(page, 'reading')
await page.waitForSelector('[data-testid=keep-ahead-state]')
ok(/paused on a metered connection/.test(await words('[data-testid=keep-ahead-state]')), `Settings says why: ${await words('[data-testid=keep-ahead-state]')}`)
await nap(700)
await shot(page, 'keep-ahead-metered')
const toggle = page.getByRole('switch', { name: /Next chapters from sites/ })
await toggle.click()
await page.waitForSelector('[data-testid=keep-ahead-state]', { state: 'detached' })
ok(JSON.parse(readFileSync(resolve(DATA, 'settings.json'), 'utf8')).keepAhead === 0 && !(await state()).ready.length, 'the switch turns it off, and that is kept')
await app.evaluate(() => { process.env.MANGA_SHELF_METERED = '0' })
await nap(2500)
ok(!site.asked('silver-delta/chapter-7').length, 'then nothing is fetched on any connection')
await toggle.click()
ok(await until(async () => (await ready('silver-delta')).join() === '7,8,9' || (await ready('silver-delta')).join() === '6,7,8,9'), `turned on again the chapters come: ${await ready('silver-delta')}`)
await page.waitForFunction(() => /chapters ready · /.test(document.querySelector('[data-testid=keep-ahead-state]')?.textContent ?? ''))
ok(!/waiting|paused/.test(await words('[data-testid=keep-ahead-state]')), `and Settings says how many there are: ${await words('[data-testid=keep-ahead-state]')}`)
await page.mouse.move(700, 120)
await nap(700)
await shot(page, 'keep-ahead-settings')
await page.click('[data-testid=clear-site-pictures]')
await page.waitForFunction(() => /^None yet/.test(document.querySelector('[data-testid=keep-ahead-state]')?.textContent ?? ''))
site.seen.length = 0
await nap(3000)
ok(!site.asked('/scans/').length, '"Clear" takes them away too, and they do not come back at once')
await app.close()
site.close()
ok(errors.length === 0, `no errors on the page${errors.length ? `: ${errors.join(' | ')}` : ''}`)
