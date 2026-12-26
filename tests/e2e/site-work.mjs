// The page of a work on a site (views/SourceMangaView.tsx, site-work/): its name, the ruler of its chapters, the list around the reader's
// place, where else it is, a silent site, and what comes back when somebody comes back. Sites and AniList: site-work-sites.mjs.
// Pictures: .tmp/shots/site-work-*.png.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chooseSite, goHome, launchApp, openSitePage, openSiteWork, ROOT, shot, siteWork } from './harness.mjs'
import { ARABIC, keptWork, LONG, range, SITES, startWorld, urlOf } from './site-work-sites.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const same = (one, other, label) => { const [a, b] = [one, other].map((value) => JSON.stringify(value)); ok(a === b, a === b ? label : `${label}: ${a} and not ${b}`) }
const nap = (ms) => new Promise((done) => setTimeout(done, ms))
const BASE = resolve(ROOT, '.tmp/site-work'), DAY = 86_400_000
rmSync(BASE, { recursive: true, force: true })
const world = await startWorld(), errors = [], only = process.argv.slice(2)

/** The app with a library of its own. `sites`: how the sites and AniList are from the beginning, else all but Quay answer at once. */
async function scene(name, library, steps, { settings = {}, sites = {} } = {}) {
  if (only.length && !only.includes(name)) return
  console.log(`--- ${name}`)
  Object.assign(world, { silent: new Set(['road']), slow: {}, aniListAfter: 0 }, sites)
  const userData = join(BASE, name), file = join(userData, 'library.json')
  for (const folder of [userData, join(BASE, 'downloads')]) mkdirSync(folder, { recursive: true })
  writeFileSync(file, JSON.stringify({ version: 1, series: [], progress: {}, read: {}, bookmarks: {}, followed: [], readerPrefs: { mode: 'single', fit: 'height', zoom: 1 }, ...(library.series ? {} : { intentionalEmpty: true }), ...library }))
  writeFileSync(join(userData, 'sites.json'), JSON.stringify(SITES))
  writeFileSync(join(userData, 'settings.json'), JSON.stringify({ version: 1, autoUpdate: false, webDownloadFolder: join(BASE, 'downloads'), ...settings }))
  const { app, page } = await launchApp({ userData, env: {
    MANGA_SHELF_FAKE_SITE: world.address, MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0', MANGA_SHELF_WATCH: 'off',
    MANGA_SHELF_ANILIST_OFF: '', MANGA_SHELF_ANILIST_API: `${world.address}/graphql`, MANGA_SHELF_ANILIST_MIN_INTERVAL_MS: '0'
  } })
  page.setDefaultTimeout(15_000)
  page.on('pageerror', (error) => errors.push(error.message))
  const run = {
    app, page,
    size: async (wide, high) => { await app.evaluate(({ BrowserWindow }, [w, h]) => { const window = BrowserWindow.getAllWindows()[0]; window.unmaximize(); window.setMinimumSize(300, 300); window.setContentSize(w, h) }, [wide, high]); await page.waitForFunction((w) => Math.abs(innerWidth - w) < 20, wide); await nap(250) },
    /** Opens a work from the list of its site. */
    async open(title, site = 'Paper Moon') {
      await goHome(page); await page.click('[data-testid=topbar-browse]')
      await chooseSite(page, site); await openSiteWork(page, title)
      await page.waitForSelector('#source-chapters-title')
    },
    /** Every site has answered, and what they said is shown. */
    settled: () => page.waitForFunction(() => /^(?:Also on|None)/.test(document.querySelector('.site-work-places [role=status]')?.textContent ?? ''), null, { timeout: 30_000 }),
    /** Opens a work and notes in every frame where its name stands, and how large it is: every place it was seen at. */
    async watched(title, steps, site = 'Paper Moon') {
      await goHome(page); await page.click('[data-testid=topbar-browse]')
      await chooseSite(page, site); await siteWork(page, title).waitFor(); await nap(700)
      await page.evaluate(() => {
        window.stood = []
        const look = () => {
          const name = document.querySelector('.site-work-name'), words = name?.querySelector('span:not(.bone, .sr-only)'), { top, width } = words?.getBoundingClientRect() ?? {}
          // Pages come in with a small movement of their own.
          const still = !document.querySelector('main .view')?.getAnimations().some(({ playState }) => playState === 'running')
          const now = words && still ? `${Math.round(top + scrollY)} ${Math.round(width)}` : null
          if (now && window.stood.at(-1) !== now) window.stood.push(now)
          requestAnimationFrame(look)
        }
        look()
      })
      await siteWork(page, title).locator('strong').click()
      await steps()
      return page.evaluate(() => window.stood)
    },
    text: async (selector) => (await page.locator(selector).first().textContent()).replace(/\s+/g, ' ').trim(),
    texts: async (selector) => (await page.locator(selector).allTextContents()).map((text) => text.replace(/\s+/g, ' ').trim()),
    /** The rows as somebody sees them: "287 read", "290 next", "291 covered". */
    rows: () => page.evaluate(() => [...document.querySelectorAll('.source-chapter-lists li')].map((row) => (row.matches('.red-across') ? `| ${row.textContent}` : row.matches('.source-chapter-gap') ? `(${row.querySelector('b').textContent})`
      : `${row.querySelector('b[aria-hidden]')?.textContent ?? row.textContent}${row.matches('.is-read') ? ' read' : ''}${row.matches('.is-current') ? ' next' : ''}${row.matches('.is-covered') ? ' covered' : ''}`))),
    /** Presses the ruler where a chapter stands, by its place among all of them. */
    async press(index, total) {
      // The page may still be on its way to what was pressed before.
      await nap(600)
      await page.locator('.ruler-bar').first().evaluate((bar) => bar.scrollIntoView({ block: 'center' })); await nap(100)
      const { x, y, width, height } = await page.locator('.ruler-bar').first().boundingBox()
      await page.mouse.move(x + (index + 0.5) / total * width + height * 0.0845, y + height / 2)
      const says = await run.text('.ruler-says')
      await page.mouse.down(); await page.mouse.up(); await nap(250)
      return says
    },
    library: async () => { await nap(900); return JSON.parse(readFileSync(file, 'utf8')) }
  }
  try { await run.size(1600, 1000); await steps(run) } catch (error) { ok(false, `${name}: ${error.message.split('\n')[0]}`); await shot(page, `site-work-${name}-failed`).catch(() => {}) } finally { await app.close().catch(() => {}) }
}
const at = (chapterKey, page = 6, days = 5) => ({ chapterKey: String(chapterKey), page, variant: null, updatedAt: Date.now() - days * DAY })
const names = (from, to) => range(from, to).map(String)
const silver = (more = {}) => keptWork('road', 'Silver Road', 'comic', 'silver-road', range(27, 89), more)
const READING = { series: [silver()], progress: { road: at(89) }, read: { road: names(27, 89) } }

/* ---------- a work nobody opened ---------- */
await scene('found', {}, async ({ page, open, settled, text, texts, rows, press }) => {
  await open('Silver Road')
  // The page has come to rest.
  await nap(500)
  const early = await page.evaluate(() => ['.site-work-name', '.site-work-does', '.site-work-ruler', '#source-chapters-title', '.source-chapter'].map((one) => Math.round(document.querySelector(one).getBoundingClientRect().top)))
  same([await text('#source-manga-title'), await text('.site-work-does .button')], ['Silver Road', 'Read chapter 27 →'], 'its name, and the first chapter this site has')
  ok(/^A lamplighter walks/.test(await text('.site-work-story p')) && /^Mara Lind and Ivo Sand, since 2020\. On Paper Moon in Arabic$/.test(await text('.site-work-facts')), `what it is about, and who made it: ${await text('.site-work-facts')}`)
  await settled()
  same(await page.evaluate(() => ['.site-work-name', '.site-work-does', '.site-work-ruler', '#source-chapters-title', '.source-chapter'].map((one) => Math.round(document.querySelector(one).getBoundingClientRect().top))), early, 'nothing moved when the other sites answered')
  same(await texts('.site-line b'), ['Paper MoonArabic', 'LanternEnglish', 'HarbourEnglish'], 'where it is, the page itself first')
  same(await texts('.site-line em'), ['27 to 91', 'All 91', '1 to 80'], 'and which chapters each of them has')
  ok(/^No answer from Quay ?Ask again$/.test(await text('[data-testid=silent-sites]')), `who did not answer is named: ${await text('[data-testid=silent-sites]')}`)
  ok(/^Chapters 1 to 26 are not on Paper Moon ?In English they are on Lantern and Harbour$/.test(await text('.ruler-note')), `what is missing here, and who has it: ${await text('.ruler-note')}`)
  same((await rows()).slice(0, 4), ['(1 to 26)', '27', '28', '29'], 'the list begins with what is missing, in one row')
  ok(await page.locator('.red-across, .ruler-place').count() === 0, 'nobody is anywhere yet')
  await page.waitForFunction(() => document.querySelector('.ruler-in img')?.naturalWidth === 1900); await nap(500)
  await shot(page, 'site-work-found')

  const before = world.asked.length
  await page.locator('[data-testid=all-chapters]').click()
  same([(await rows()).length, await page.locator('[data-testid=chapter-counts]').count()], [66, 0], 'all chapters are one press away, and how many they are is said once')
  await page.fill('[data-testid=chapter-search]', '31')
  same(await rows(), ['31'], 'a number finds its chapter')
  await page.fill('[data-testid=chapter-search]', 'صوت النهر')
  ok((await rows()).length === 13, `so does a part of a name (${(await rows()).length})`)
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown')
  ok(await page.evaluate(() => document.activeElement.matches('.source-chapter-open')), 'the arrow keys go on into the list')
  await page.focus('[data-testid=chapter-search]'); await page.keyboard.press('Escape')
  same([await page.inputValue('[data-testid=chapter-search]'), (await rows()).length], ['', 66], 'Escape takes back what was typed')
  await page.focus('[data-testid=chapter-search]'); await page.keyboard.press('Escape'); await nap(150)
  same([await page.locator('[data-testid=chapter-search]').count(), await page.evaluate(() => document.activeElement.dataset.testid), await page.locator('.site-work').count()], [0, 'find-chapter', 1], 'then it closes the list, and does not leave the page')
  await page.click('[data-testid=all-chapters]'); await page.click('.switcher button:has-text("Newest")')
  same((await rows()).slice(0, 2), ['91 covered', '90 covered'], 'the newest first')
  await page.click('.switcher button:has-text("Oldest")'); await page.click('.site-work-tools button:has-text("Less")')
  ok((await press(12, 91)).startsWith('Chapter 13 is not here'), 'the ruler names a chapter that is missing')
  same(await texts('.source-chapter-gap.is-asked button'), ['Lantern', 'Harbour'], 'and a press says who has it')
  same(await press(59, 91), 'Chapter 60', 'and one that is here')
  ok(await page.evaluate(() => document.activeElement.textContent.includes('Chapter 60')) && (await rows()).includes('60 covered'), 'a press brings it into the list')
  same(world.asked.slice(before).filter((one) => one !== 'names'), [], 'nobody was asked for any of that')
  await page.locator('.site-line:has-text("Lantern")').click()
  await page.waitForFunction(() => /On Lantern in English/.test(document.querySelector('.site-work-facts')?.textContent ?? ''))
  ok(world.asked.filter((path) => path === '/tale/silver-road/').length === 1, 'a press on a site opens its page there, which is here already')
  await page.click('[data-back]')
  await page.waitForFunction(() => /On Paper Moon/.test(document.querySelector('.site-work-facts')?.textContent ?? '')); await nap(300)
  ok((await rows()).includes('60 covered') && await page.evaluate(() => document.activeElement.dataset.focusKey?.startsWith('site ')), 'and coming back finds the page as it was')

  // More like this.
  same(await texts('[data-testid=more-like-this] .lean strong'), ['Amber Lamp', 'Blue Meridian', 'Quiet Engine', 'Salt Garden'], 'of the similar works only the good ones that many know')
  await page.locator('[data-testid=more-like-this] .lean:has-text("Amber Lamp")').click()
  await page.waitForSelector('.found-name[aria-label="Amber Lamp"]')
  ok(true, 'and a press looks for one on every site')
})

/* ---------- while it is on its way ---------- */
for (const [name, title, isWide] of [['opening', 'Silver Road', true], ['opening-cover', 'Amber Lamp', false]]) {
  await scene(name, {}, async ({ page, watched, settled, text }) => {
    const stood = await watched(title, async () => {
      await page.waitForFunction((words) => document.querySelector('.site-work-name span:not(.bone, .sr-only)')?.textContent === words, title)
      ok(await page.locator('.source-chapter-open').count() === 0 && await page.locator('.site-work-head.is-cover').count() === Number(!isWide), 'its name stands there before its site has answered, in the shape the page will have')
      ok(await page.locator('.ruler-bar').count() === 0 && await page.locator('.site-work-ruler .bone').evaluate((bone) => Math.abs(bone.offsetHeight - (document.querySelector('.is-wide') ? innerHeight * 0.23 : 40))) < 2, 'with a place for its ruler')
      await page.waitForSelector('.source-chapter-open'); await settled(); await nap(300)
    })
    same(stood.length, 1, `${title} never moved from there: ${stood.join(', ')}`)
    ok(/^Read chapter/.test(await text('.site-work-does .button')), 'and its chapters came')
  }, { sites: { slow: { comic: 1500, tale: 600 }, aniListAfter: 300 } })
}
await scene('opening-silent', {}, async ({ page, watched, settled, text, texts }) => {
  const stood = await watched('Silver Road', async () => {
    await page.waitForSelector('[data-testid=site-silent]', { timeout: 9000 }); await settled()
    same([await text('[data-testid=site-silent]'), await text('[data-testid=go-on-elsewhere]')], ['Paper Moon has not answered yet.', 'Go on in English →Lantern, from the beginning'], 'a slow site does not keep a work nobody opened from being read elsewhere')
    const lines = () => page.evaluate(() => [...document.querySelectorAll('.site-work-does .button, [data-testid=other-site]')].map((one) => { const { left, top } = one.getBoundingClientRect(); return [left, top] })), before = await lines()
    await page.waitForSelector('.source-chapter-open', { timeout: 20_000 }); await nap(400)
    const after = await lines()
    ok(before.slice(1).length === 2 && before.slice(1).every(([left, top], i) => Math.abs(after[i + 1][0] - left) < 2 && Math.abs(after[i + 1][1] - top) < 2), `and what can be pressed stays when it answers: ${JSON.stringify([before, after])}`)
  })
  same(stood.length, 1, `the name too: ${stood.join(', ')}`)
  same((await texts('.site-line b'))[0], 'Paper MoonArabic', 'with all the chapters')
}, { sites: { slow: { comic: 9000 } } })

await scene('opening-bare', {}, async ({ page, watched, settled }) => {
  const stood = await watched('Copper Gate', async () => { await page.waitForSelector('.source-chapter-open'); await settled(); await nap(500) })
  same([stood.length, await page.locator('.site-work-cover').count()], [1, 0], `nor does the name of a work whose cover did not come in the list: ${stood.join(', ')}`)
}, { sites: { slow: { comic: 700 } } })

/* ---------- read somewhere else before ---------- */
await scene('marks', {}, async ({ page, open, settled, text, rows, library }) => {
  await open('Silver Road'); await settled()
  await page.locator('.source-chapter:has-text("Chapter 30")').click({ button: 'right' })
  same(await page.locator('[data-testid=pop-menu] button').allTextContents(), ['Mark as read up to here'], 'somebody who has read it elsewhere can say how far')
  await page.click('[data-testid=pop-menu] button'); await page.waitForSelector('#source-resume')
  same([await text('.site-work-does .button'), (await rows()).slice(0, 5)], ['Read chapter 31 →', ['28 read', '29 read', '30 read', '| You are at 30', '31 next']], 'and goes on from there')
  const { series, read } = await library()
  same([series.map(({ web }) => web.shelved ?? false), Object.values(read).map((keys) => keys.length)], [[false], [4]], 'the library notes it, and does not put the work on the shelf')
  await page.click('[data-testid=notice-action]:has-text("Undo")'); await page.waitForSelector('#source-resume', { state: 'detached' })
  same([await text('.site-work-does .button'), await page.locator('.red-across, .source-chapter.is-read').count(), Object.values((await library()).read).flat()], ['Read chapter 27 →', 0, []], 'Undo takes it back')
})

/* ---------- with a place in it ---------- */
await scene('reading', { ...READING, followed: [{ sourceId: 'custom:fake-site.com', url: urlOf('comic', 'silver-road'), title: 'Silver Road', thumbnail: null, followedAt: 5, checkedAt: Date.now() }] }, async ({ page, open, settled, text, texts, rows, press, size }) => {
  await open('Silver Road'); await settled()
  same([await text('.site-work-does .button'), await text('#source-chapters-title')], ['Read chapter 90 →', '2 new for you91 came 2 days ago'], 'the next chapter, and how many came')
  same(await rows(), ['87 read', '88 read', '89 read', '| You are at 89', '90 next', '91 covered'], 'the list stands at the place')
  ok(/You are at 89 of 91/.test(await text('.ruler-marks')), 'and so does the red line of the ruler')
  const inRows = () => page.evaluate(() => new Set([...document.querySelectorAll('.site-work-does > *')].map((one) => { const { top, height } = one.getBoundingClientRect(); return Math.round((top + height / 2) / 10) })).size)
  ok(await inRows() === 1 && (await texts('.site-work-does > *')).slice(0, 3).join() === 'Read chapter 90 →,✓ Following,✓ Library', 'what can be done stands in one row, with all its ticks')
  await page.hover('.source-follow'); await nap(300)
  const [words, plate] = await page.evaluate(() => { const button = document.querySelector('.source-follow'); return [getComputedStyle(button).color, getComputedStyle(button, '::before').backgroundColor] })
  ok(words !== plate, `"Following" can be read while the mouse is on it, as it is right after the press (${words} on ${plate})`)
  const name = page.locator('.source-chapter.is-covered .source-chapter-name'), colour = () => name.evaluate((one) => getComputedStyle(one).color)
  const covered = await colour(); await page.locator('.source-chapter.is-covered').hover(); await nap(300); const shown = await colour()
  ok(covered === 'rgba(0, 0, 0, 0)' && shown === 'rgb(244, 245, 247)', `the name of a later chapter is covered until somebody points at it (${covered}, ${shown})`)
  await page.mouse.move(5, 5); await page.locator('.source-chapter.is-covered .source-chapter-open').focus(); await nap(300)
  ok(await colour() === 'rgb(244, 245, 247)', 'or goes there with the keyboard')
  ok(await page.locator('.source-chapter.is-covered [title]:not([data-testid=source-download])').count() === 0, 'and no hint of the window tells it')
  await page.keyboard.press('ArrowUp')
  ok(await page.evaluate(() => document.activeElement.textContent.includes('Chapter 90')), 'the arrow keys go from row to row')
  await page.locator('.source-chapter:has-text("Chapter 88")').click({ button: 'right' })
  same(await page.locator('[data-testid=pop-menu] button').allTextContents(), ['Mark as unread', 'Mark as unread from here on'], 'a right click says what can be done with a chapter')
  await page.click('[data-testid=pop-menu] button:text-is("Mark as unread")'); await nap(200)
  ok((await rows()).includes('88') && await text('.site-work-does .button') === 'Read chapter 90 →', 'and its tick goes, while the place stays')
  await page.locator('.source-chapter:has-text("Chapter 88")').click({ button: 'right' })
  await page.click('[data-testid=pop-menu] button:text-is("Mark as read")'); await nap(200)
  ok((await rows()).includes('88 read'), 'or comes back')
  await page.mouse.move(5, 5)
  await shot(page, 'site-work-reading')

  // Into the reader and back.
  await press(29, 91); await nap(200)
  await page.evaluate(() => scrollTo(0, 260)); const before = await page.evaluate(() => Math.round(scrollY))
  await page.locator('.source-chapter-open:has-text("Chapter 30")').click()
  await page.waitForSelector('#source-reader'); await page.keyboard.press('Escape'); await page.waitForSelector('.site-work-ruler')
  same([await page.evaluate(() => Math.round(scrollY)), await page.evaluate(() => document.activeElement.textContent.includes('Chapter 30'))], [before, true], 'whoever comes back from the reader is where they were')
  ok((await rows()).some((row) => row.startsWith('30')), 'with the list as they left it')
  await page.click('[data-testid=to-place]')
  ok((await rows()).includes('| You are at 89'), 'and one press leads to their own place')
  await page.click('[data-testid=find-chapter]'); await page.fill('[data-testid=chapter-search]', '31'); await nap(150)
  await open('Silver Road')
  same(await rows(), ['87 read', '88 read', '89 read', '| You are at 89', '90 next', '91 covered'], 'another day it opens at their place again, and not at what was looked for')
  await page.locator('.site-work-ruler [role=slider]').focus()
  for (const key of ['Home', 'PageUp', 'ArrowRight']) await page.keyboard.press(key)
  const pointed = await text('.ruler-says'); await page.keyboard.press('Enter'); await nap(250)
  same([pointed, await rows()], ['Chapter 11 is not here', ['(1 to 26)', '27 read', '28 read', '29 read', '30 read', '31 read', '32 read']], 'the ruler can be gone along with the keys, and Enter leads into the list')
  await page.click('[data-testid=to-place]')

  await size(1366, 768); await page.evaluate(() => scrollTo(0, 0)); await nap(500)
  ok(await inRows() === 1, 'also on a laptop')
  await size(1100, 700); await nap(300)
  same(new Set(await page.evaluate(() => [...document.querySelectorAll('.site-line')].map((line) => line.offsetHeight))).size, 1, 'the sites stand in lines of one height, also the one it is read on')
  await shot(page, 'site-work-1366x768')
  for (const [wide, high] of [[720, 560], [1100, 700], [2560, 1400]]) {
    await size(wide, high); await page.evaluate(() => scrollTo(0, 0)); await nap(500)
    const { over, cut } = await page.evaluate(() => ({ over: document.documentElement.scrollWidth - document.documentElement.clientWidth, cut: [...document.querySelectorAll('.site-work-name span, .site-line em, .site-work-does > *')].filter((one) => { const { right } = one.getBoundingClientRect(); return right > document.documentElement.clientWidth + 1 }).length }))
    ok(over <= 0 && cut === 0 && await inRows() === 1, `${wide}x${high}: nothing is cut off or scrolls sideways, and what can be done stands in one row`)
    await shot(page, `site-work-${wide}x${high}`)
  }
})

/* ---------- to another site ---------- */
await scene('elsewhere', READING, async ({ page, open, settled, text, rows, library }) => {
  await open('Silver Road'); await settled()
  await page.locator('.site-line:has-text("Lantern")').click()
  await page.waitForSelector('#move-dialog[open]')
  await page.click('[data-testid=move-look]')
  await page.waitForFunction(() => /On Lantern in English/.test(document.querySelector('.site-work-facts')?.textContent ?? ''))
  same([await text('.red-across'), await text('[data-testid=read-here]')], ['You read it on Paper Moon, up to chapter 89', 'Read on here →from chapter 90'], 'only looked at, the page there knows where it is read')
  ok((await rows()).slice(0, 5).join() === '87 read,88 read,89 read,| You read it on Paper Moon, up to chapter 89,90 next', 'and shows the place in its own chapters')
  await page.mouse.move(5, 5); await nap(700)
  await shot(page, 'site-work-elsewhere')
  await page.click('[data-testid=read-here]')
  await page.waitForSelector('#move-dialog[open]'); await page.click('[data-testid=move-accept]')
  await page.waitForSelector('#source-reader')
  ok(/Chapter 90/.test(await text('#source-reader-title')), 'read on there, the reader opens at the next chapter')
  await page.keyboard.press('Escape'); await page.waitForSelector('.site-work-ruler')
  const { series } = await library()
  same(series.map(({ web }) => web.url), [urlOf('tale', 'silver-road')], 'and it is the same work of the library')
  ok(/^You are at/.test(await text('.red-across')), `whose page this is now: ${await text('.red-across')}`)
})
await scene('behind', { series: [keptWork('road', 'Silver Road', 'tale', 'silver-road', range(1, 91))], progress: { road: at(88) }, read: { road: names(1, 88) } }, async ({ page, open, text, rows }) => {
  await open('Silver Road', 'Harbour')
  same([await text('#source-chapters-title'), await text('.site-work-does .button')], ['Nothing after 88 here', 'Read on Lantern →from Chapter 89'.replace('Chapter', 'chapter')], 'a site that ends before the place says so, and leads to the one it is read on')
  ok((await rows()).join().includes('80 read,(81 to 88),| You read it on Lantern, up to chapter 88,(89 to 91)'), `the place stands among what is missing: ${(await rows()).join()}`)
})

/* ---------- a site that is silent ---------- */
await scene('silent', READING, async ({ page, settled, text, texts, rows }) => {
  await page.click('.series-card'); await openSitePage(page)
  await page.waitForSelector('[data-testid=site-silent]'); await settled()
  same([await text('[data-testid=site-silent]'), await text('[data-testid=go-on-elsewhere]')], ['Paper Moon does not answer right now.', 'Go on in English →Lantern, from chapter 90'], 'it says so, and where reading can go on')
  ok(await page.locator('.source-chapter.is-waiting').count() === (await rows()).filter((row) => /^\d/.test(row)).length, 'the chapters wait')
  ok((await texts('.site-work-does > *')).includes('Try Paper Moon again'), 'it can be asked again')
  await shot(page, 'site-work-silent')
  await page.click('[data-testid=go-on-elsewhere]'); await page.waitForSelector('#move-dialog[open]')
  await page.keyboard.press('Escape')
  world.slow.comic = 700
  const places = () => page.evaluate(() => ['.site-work-name', '.site-work-does', '.site-work-ruler', '#source-chapters-title', '.source-chapter'].map((one) => Math.round(document.querySelector(one).getBoundingClientRect().top))), before = await places()
  await page.click('#source-again'); await nap(200)
  same([await text('#source-again'), await page.locator('[data-testid=site-silent]').count(), await places()], ['Asking Paper Moon…', 1, before], 'while it is asked again the page stays as it is')
  await page.waitForSelector('#source-again:has-text("Try Paper Moon again")')
  world.silent.delete('comic'); world.slow = {}
  await page.click('#source-again'); await page.waitForSelector('#source-resume')
  ok(await page.locator('.source-chapter.is-waiting, [data-testid=site-silent]').count() === 0, 'and once it answers all is as before')
}, { sites: { silent: new Set(['road', 'comic']) } })
// Only followed, so the library knows no chapter of it.
await scene('slow', { followed: [{ sourceId: 'custom:fake-site.com', url: urlOf('comic', 'silver-road'), title: 'Silver Road', thumbnail: null, followedAt: 5, checkedAt: Date.now() }] }, async ({ page, settled, text, texts, rows }) => {
  await page.click('.following-card'); await page.waitForSelector('[data-testid=site-silent]')
  ok(/^Paper Moon has not answered yet/.test(await text('[data-testid=site-silent]')) && await text('#source-manga-title') === 'Silver Road', 'a slow site does not keep the page empty')
  await settled()
  same(await texts('[data-testid=other-site] b'), ['LanternEnglish', 'HarbourEnglish'], 'and the other sites are looked for meanwhile')
  await shot(page, 'site-work-slow')
  await page.waitForSelector('[data-testid=site-silent]', { state: 'detached', timeout: 20_000 })
  same((await rows()).slice(0, 2), ['(1 to 26)', '27'], 'when it answers its chapters come')
}, { sites: { slow: { comic: 9000 } } })

// One the library knows stands there at once, and stays as it stands while its site takes its time, or fails in the end.
for (const [name, answers] of [['slow-own', true], ['fails-late', false]]) {
  await scene(name, READING, async ({ page, text }) => {
    await page.click('.series-card'); await openSitePage(page)
    await page.waitForSelector('.source-chapter-open', { timeout: 3000 }); await nap(1500)
    const places = () => page.evaluate(() => ['.site-work-name', '.site-work-does', '.site-work-ruler', '#source-chapters-title', '#site-work-places-title'].map((one) => { const { top, height } = document.querySelector(one).getBoundingClientRect(); return Math.round(one === '.site-work-does' ? top + height / 2 : top) }))
    const first = await places()
    await page.waitForSelector('[data-testid=site-silent]'); await nap(300)
    same(await places(), first, 'nothing moves when its site has not answered for a while')
    if (answers) await page.waitForSelector('[data-testid=site-silent]', { state: 'detached', timeout: 20_000 }); else await page.waitForFunction(() => /does not answer/.test(document.querySelector('[data-testid=site-silent]')?.textContent ?? ''), null, { timeout: 20_000 })
    await nap(400)
    same(await places(), first, answers ? 'nor when it answers' : `nor when it fails: ${await text('[data-testid=site-silent]')}`)
  }, { sites: { slow: { comic: answers ? 6000 : 4600 }, silent: new Set(answers ? ['road'] : ['road', 'comic']) } })
}

/* ---------- names, pictures, novels, thousands ---------- */
await scene('shapes', {}, async ({ page, open, settled, text, texts, rows, press, size }) => {
  await open(LONG); await settled()
  const lines = await texts('.site-work-name span')
  ok(lines.length > 1 && lines.join(' ') === LONG && await page.evaluate(() => [...document.querySelectorAll('.site-work-name span')].every((line) => line.getBoundingClientRect().right <= innerWidth)), `a very long name stands in ${lines.length} lines: ${lines.join(' / ')}`)
  ok(await page.locator('.site-work-cover img').count() === 1 && await page.locator('.ruler.is-plain').count() === 1, 'without a wide picture its cover stands at the end, and the ruler is plain')
  ok(await text('#site-work-places-title') === 'Where else it is' && /^No answer from/.test(await text('[data-testid=silent-sites]')) && await page.locator('[data-testid=other-site]').count() === 0, 'no other site has it, and who did not answer is not counted among them')
  await shot(page, 'site-work-long-name')
  await page.click('[data-testid=other-name]'); await page.keyboard.type('Birch Walk'); await page.keyboard.press('Enter')
  await page.waitForSelector('.site-line:has-text("Lantern")')
  ok(true, 'it can be looked for under another name')
  await open(ARABIC)
  ok(await page.evaluate(() => { const name = document.querySelector('.site-work-name'); return getComputedStyle(name).direction === 'rtl' && name.matches('.is-rtl') }), 'an Arabic name runs from right to left')
  const clear = await page.evaluate(() => {
    const line = document.querySelector('.site-work-name span:last-child'), style = getComputedStyle(line), pen = document.createElement('canvas').getContext('2d')
    pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
    const ink = pen.measureText(line.textContent), baseline = line.getBoundingClientRect().bottom - ink.fontBoundingBoxDescent
    return Math.round(document.querySelector('.site-work-side').getBoundingClientRect().top - baseline - ink.actualBoundingBoxDescent)
  })
  ok(clear >= 0, `the tails of its last line keep clear of the story under it (${clear} px)`)
  await shot(page, 'site-work-arabic')
  await open('灯台守の長い夜')
  ok(await page.evaluate(() => { const [line] = document.querySelectorAll('.site-work-name span'), { width, right } = line.getBoundingClientRect(), style = getComputedStyle(line); return style.fontWeight === '700' && right <= innerWidth && width > parseFloat(style.fontSize) * 5 }), 'a Japanese name stands in heavy letters, in its room')
  await shot(page, 'site-work-japanese')
  await open('Copper Gate')
  ok(await page.locator('.site-work-cover').count() === 0 && (await rows()).length === 5, 'a work without a cover, and a short list is shown whole')

  await open('Long River'); await settled()
  same((await rows()).length, 8, 'of thousands of chapters the first few')
  same(await texts('[data-testid=other-alike]'), ['LanternLong River Tales'], 'what is only called alike is offered with its name')
  const asked = world.asked.length
  await page.click('[data-back]'); await openSiteWork(page, 'Long River'); await page.waitForSelector('#source-chapters-title'); await settled()
  same([await texts('[data-testid=other-alike]'), world.asked.slice(asked).filter((path) => /[?]s=/.test(path) && !path.startsWith('/road'))], [['LanternLong River Tales'], []], 'also the next time, and nobody who answered is asked again for it')
  const start = Date.now(); await page.click('[data-testid=all-chapters]'); await page.waitForFunction(() => document.querySelectorAll('.source-chapter-list').length > 40)
  const drawn = await page.locator('.source-chapter').count()
  ok(drawn < 400, `all 2600 of them take ${Date.now() - start} ms, and only ${drawn} are drawn`)
  await page.evaluate(() => scrollTo(0, 60_000)); await nap(500)
  ok(await page.evaluate(() => { const row = document.elementFromPoint(400, 600)?.closest('.source-chapter'); return !!row }), 'the others come when they are near')
  await page.evaluate(() => scrollTo(0, 0)); await nap(200)
  const says = await press(1999, 2600), number = Number(/\d+/.exec(says)[0])
  ok(await page.evaluate((n) => { const row = document.activeElement; const { top } = row.getBoundingClientRect(); return row.textContent.includes(`Chapter ${n}`) && top > 0 && top < innerHeight }, number), `the ruler leads right to chapter ${number}`)
  await size(720, 560); await shot(page, 'site-work-thousands')
})
await scene('left', {}, async ({ page, open, settled }) => {
  await open('Long River'); await settled()
  world.slow.tale = 2500
  await page.click('[data-testid=other-alike]'); await page.click('#home'); await page.waitForSelector('#source-manga-title', { state: 'detached' }); await nap(3500)
  ok(await page.locator('#source-manga-title').count() === 0, 'a site that answers once its page was left opens nothing any more')
})
await scene('novel', {}, async ({ page, open, text, rows }) => {
  await open('الرسالة الأخيرة', 'Mill'); await nap(900)
  ok(await page.locator('.site-work-places').count() === 0, 'no other site has novels, so the page does not ask where else it is')
  ok(/A novel\. On Mill in Arabic/.test(await text('.site-work-facts')) && await page.locator('.ruler.is-plain').count() === 1, `a novel says so: ${await text('.site-work-facts')}`)
  await page.click('.site-work-does .button'); await page.waitForSelector('.novel-chapter')
  // A place is noted once the text is laid out.
  await page.waitForFunction(() => document.querySelector('[data-testid=novel-left]')?.textContent.trim(), null, { timeout: 20_000 })
  await page.click('#reader-back'); await page.waitForSelector('.site-work-ruler')
  ok((await rows())[0] === '1 next' && /^You are at the beginning ?Chapter 1, \d+% read$/.test(await text('#source-chapters-title')), `and has its place from then on: ${await text('#source-chapters-title')}`)
})

/* ---------- AniList is late, off, or a slow PC ---------- */
await scene('late', {}, async ({ page, open, settled }) => {
  await open('Silver Road')
  await nap(500)
  const shape = () => page.evaluate(() => [document.querySelector('.site-work-head').className, ...['.site-work-name', '.site-work-story', '.site-work-facts', '.site-work-does', '.site-work-ruler', '#source-chapters-title'].map((one) => Math.round(document.querySelector(one).getBoundingClientRect().top))])
  const first = await shape(); await settled(); await nap(4200)
  same(await shape(), first, 'a picture that comes late changes nothing any more')
  await page.click('[data-back]'); await openSiteWork(page, 'Silver Road'); await page.waitForSelector('.ruler-in img')
  ok(await page.locator('.site-work-cover').count() === 0, 'the next time it is there from the first moment')
}, { sites: { aniListAfter: 4000 } })
await scene('light', READING, async ({ page, open, settled }) => {
  await open('Silver Road'); await settled()
  await page.evaluate(() => document.documentElement.toggleAttribute('data-light', true)); await nap(200)
  await page.locator('.source-chapter.is-covered').hover(); await nap(100)
  ok(await page.locator('.source-chapter.is-covered .source-chapter-name').evaluate((one) => getComputedStyle(one).color) === 'rgb(244, 245, 247)', 'on a slow PC a name is uncovered at once')
  ok(await page.evaluate(() => { const marks = [...document.querySelectorAll('.asked, .bone')]; return marks.every((one) => getComputedStyle(one).animationName === 'none') }), 'and nothing goes on moving')
  await page.locator('.source-chapter-open').first().focus(); await page.keyboard.press('ArrowDown')
  ok(await page.evaluate(() => getComputedStyle(document.activeElement).outlineWidth === '2px'), 'the focus can be seen')
  await shot(page, 'site-work-light')
})

ok(errors.length === 0, `no error in the window${errors.length ? `: ${[...new Set(errors)].join(' | ')}` : ''}`)
world.close()
if (!process.exitCode && !only.length) rmSync(BASE, { recursive: true, force: true })
