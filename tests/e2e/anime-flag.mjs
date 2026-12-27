// The flag where the anime of a work stops (anime/, styles/flag.css): on the ruler, behind a chapter of a list, over the page of a reader, on
// the leaf that turns, in a strip, and "After the anime". Where it stops is made up here: what MangaUpdates says of it is for another suite.
// `node tests/e2e/anime-flag.mjs shelf reader` runs only these parts. Pictures: .tmp/shots/anime-flag-*.png.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { drawPng, makeZip } from './fixtures.mjs'
import { goHome, launchApp, ROOT, shot, SLOW } from './harness.mjs'
import { keptWork, range, SITES, startWorld, urlOf, WORKS } from './site-work-sites.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const same = (one, other, label) => { const [a, b] = [one, other].map((value) => JSON.stringify(value)); ok(a === b, a === b ? label : `${label}: ${a} and not ${b}`) }
const nap = (ms) => new Promise((done) => setTimeout(done, ms))
const only = process.argv.slice(2), BASE = resolve(ROOT, '.tmp/anime-flag'), BOOKS = join(BASE, 'books'), now = Date.now(), HOUR = 3_600_000
rmSync(BASE, { recursive: true, force: true })

/* ---------- the works ---------- */
/** A page: white, with a grey block that tells its number, and paper around it. */
const PAGES = 17
const drawn = range(1, PAGES).map((number) => drawPng(500, 720, (x, y) => (x > 40 && x < 460 && y > 60 && y < 60 + number * 34 ? [90, 96, 110] : [250, 250, 248])))
const book = makeZip(drawn.map((data, index) => ({ name: `${String(index + 1).padStart(2, '0')}.png`, data })))
mkdirSync(BOOKS, { recursive: true })
writeFileSync(join(BOOKS, 'Chapter 1.cbz'), book)
const chapter = (number, more = {}) => ({ key: String(number), number, label: `Chapter ${number}`, file: 'Chapter 1.cbz', kind: 'zip', variants: [], pageCount: PAGES, ...more })
const work = (id, title, last, more = {}) => ({ id, title, rootPath: BOOKS, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: now - 9000 * HOUR, chapters: range(1, last).map((number) => chapter(number)), workKind: { kind: 'manga', from: 'you' }, ...more })
const strip = join(BASE, 'strip')
for (const number of [1, 2, 3]) { mkdirSync(join(strip, `Chapter ${number}`), { recursive: true }); for (const page of [1, 2, 3]) writeFileSync(join(strip, `Chapter ${number}`, `${page}.png`), drawPng(400, 900, (x, y) => [200 - number * 20, 180, 150 + (y >> 5) % 2 * 40])) }
const ARABIC = 'رسالة إلى الميناء'
const series = [
  work('engine', 'Quiet Engine', 271), work('same', 'Blue Meridian', 205), work('last', 'Salt Garden', 23), work('five', 'Amber Lamp', 5), work('ltr', 'Copper Gate', 24, { readingDirection: 'ltr' }),
  work('arabic', ARABIC, 30), work('none', 'Paper Boats', 40), work('later', 'Night Harbour', 60), work('next', 'Winter Court', 40),
  work('linked', 'Glass Orchard', 90, { anilist: { id: 77, title: 'Glass Orchard', romaji: 'Glass Orchard', english: 'Glass Orchard', native: null, synonyms: [], description: null, genres: [], tags: [], staff: [], startYear: 2018, status: 'FINISHED', chapters: null, volumes: null, averageScore: null, siteUrl: 'https://anilist.co/manga/77', coverUrl: null, updatedAt: now, confidence: 100 } }),
  { ...work('strip', 'Copper Tower', 3, { rootPath: strip, workKind: { kind: 'manhwa', from: 'you' } }), chapters: [1, 2, 3].map((number) => chapter(number, { file: `Chapter ${number}`, kind: 'images', pageCount: 3 })) },
  keptWork('site', 'Silver Road', 'comic', 'silver-road', range(27, 91)), keptWork('river', 'Long River', 'comic', 'long-river', range(1, 2600)),
  keptWork('named', 'The Road of Silver', 'tale', 'silver-road', range(1, 91))
]
// A short name: everything else stands beside it.
WORKS.comic.push({ slug: 'low-tide', title: 'Low Tide', numbers: range(1, 40), story: 'Twice a day the sea gives the village back. Somebody has begun to count its houses, and every time there is one more.' })
series.push(keptWork('tide', 'Low Tide', 'comic', 'low-tide', range(1, 40), { anilist: { ...series.find(({ id }) => id === 'linked').anilist, id: 78, title: 'Low Tide', romaji: 'Low Tide', english: 'Low Tide', status: 'RELEASING' } }))
/** Where the anime of each stops. */
const STOPS = {
  'Quiet Engine': { ends: [{ chapter: 63, name: 'Season 1' }, { chapter: 137, name: 'Season 2' }, { chapter: 181, page: 14, name: 'Season 3' }] },
  'Blue Meridian': { ends: [{ chapter: 30, name: 'Season 1' }, { chapter: 95, name: 'Season 2' }] },
  'Salt Garden': { ends: [{ chapter: 23, name: 'Season 1' }] },
  'Amber Lamp': { ends: [{ chapter: 3 }] }, 'Winter Court': { ends: [{ chapter: 13, name: 'Season 1' }] },
  'Copper Gate': { ends: [{ chapter: 4, name: '2011' }, { chapter: 9, name: 'Reze Movie' }] },
  [ARABIC]: { ends: [{ chapter: 12, until: 'episode 1180' }] },
  // Its third season is shown, and nobody has written down how far it goes.
  'Night Harbour': { ends: [{ chapter: 24, name: 'Season 1' }, { chapter: 47, name: 'Season 2' }, { chapter: Infinity }] },
  'Copper Tower': { ends: [{ chapter: 1, name: 'Season 1' }, { chapter: 2, page: 2, name: 'Season 2' }] },
  'Silver Road': { ends: [{ chapter: 40, name: 'Season 1' }, { chapter: 80, name: 'Season 2' }] },
  'The Road of Silver': { ends: [{ chapter: 5, name: 'Season 1' }] }, 'Low Tide': { ends: [{ chapter: 22, name: 'Season 1' }] },
  'Long River': { ends: [{ chapter: 300, name: 'Season 1' }, { chapter: 1150, until: 'episode 1180' }] }
}
const place = (chapterKey, page, hours) => ({ chapterKey: String(chapterKey), page, variant: null, updatedAt: now - hours * HOUR })
const LIBRARY = {
  version: 1, series, bookmarks: {}, news: [], followed: [{ sourceId: 'custom:second-fake-site.com', url: urlOf('tale', 'silver-road'), title: 'The Road of Silver', thumbnail: null, followedAt: 5, checkedAt: now }], readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 },
  progress: { engine: place(170, PAGES, 1), same: place(95, PAGES, 2), last: place(23, PAGES, 3), next: place(12, PAGES, 5), site: place(76, 6, 4), tide: { ...place(9, 3, 6), other: { chapterKey: '14', page: 2, variant: null } } },
  read: { engine: range(1, 170).map(String), same: range(1, 95).map(String), last: range(1, 23).map(String), next: range(1, 12).map(String), site: range(27, 76).map(String) }
}

/* ---------- the app ---------- */
const world = await startWorld(), errors = []
/** The app with that library. `prefs`: how its reader shows a page. `kept`: what the app knows itself of where an anime stopped; else that is made up. */
async function part(name, steps, prefs = {}, kept = null) {
  if (only.length && !only.includes(name)) return
  console.log(`--- ${name}`)
  const userData = join(BASE, `userdata-${name}`)
  mkdirSync(userData, { recursive: true })
  writeFileSync(join(userData, 'library.json'), JSON.stringify({ ...LIBRARY, readerPrefs: { ...LIBRARY.readerPrefs, ...prefs } }))
  writeFileSync(join(userData, 'sites.json'), JSON.stringify(SITES))
  if (kept) writeFileSync(join(userData, 'anime.json'), JSON.stringify(kept))
  writeFileSync(join(userData, 'settings.json'), JSON.stringify({ version: 1, autoLookupOnline: false, autoUpdate: false }))
  const { app, page } = await launchApp({ userData, env: { MANGA_SHELF_FAKE_SITE: world.address, MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_CALENDAR_OFF: '1', MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0', MANGA_SHELF_WATCH: 'off' } })
  page.setDefaultTimeout(15_000)
  page.on('pageerror', (error) => errors.push(error.message))
  /** Who answers the window where an anime stopped, and after how long; null: not before `now()`. `second`: only the question that follows once a site has answered takes so long. */
  const tell = (after = 0, second = false) => app.evaluate(({ ipcMain }, [stops, wait, second]) => {
    ipcMain.removeHandler('anime:stop')
    const said = new Promise((done) => { globalThis.sayNow = done })
    ipcMain.handle('anime:stop', async (_event, { title, names, kind }) => { if (wait === null) await said; else if (wait && (!second || kind === null)) await new Promise((done) => setTimeout(done, wait)); return [title, ...names].map((one) => stops[one]).find(Boolean) ?? null })
  }, [STOPS, after, second])
  const run = {
    app, page, tell,
    now: () => app.evaluate(() => globalThis.sayNow()),
    size: async (wide, high) => { await app.evaluate(({ BrowserWindow }, [w, h]) => { const window = BrowserWindow.getAllWindows()[0]; window.unmaximize(); window.setMinimumSize(300, 300); window.setContentSize(w, h) }, [wide, high]); await page.waitForFunction((w) => Math.abs(innerWidth - w) < 20, wide); await nap(300) },
    /** The page of a work in the library, at one of its volumes. */
    open: async (id, volume) => {
      await goHome(page)
      await page.locator(`#collection [data-focus-key="series-${id}"]`).click()
      await page.waitForSelector('#shelf-title'); await nap(500 * Math.min(SLOW, 4))
      if (volume) { await page.locator(`[data-focus-key="volume-${volume}"]`).click(); await nap(450) }
    },
    /** Its page on the site. */
    openOnSite: async (id) => { await run.open(id); await page.click('#work-more'); await page.click('[data-testid=site-page]'); await page.waitForSelector('.source-chapter-open'); await nap(700) },
    text: async (selector) => ((await page.locator(selector).first().textContent()) ?? '').replace(/\s+/g, ' ').trim(),
    texts: async (selector) => (await page.locator(selector).allTextContents()).map((text) => text.replace(/\s+/g, ' ').trim()),
    /** Only the words that are shown. */
    shown: async (selector) => (await page.locator(selector).allInnerTexts()).map((text) => text.replace(/\s+/g, ' ').trim()),
    /** The boxes of whatever is called so and can be seen. */
    boxes: (selector) => page.evaluate((wanted) => [...document.querySelectorAll(wanted)].map((one) => { const { left, top, right, bottom, width, height } = one.getBoundingClientRect(); return { left, top, right, bottom, width, height, says: one.textContent } }).filter(({ width, height }) => width && height), selector),
    /** Reads on until something is there. */
    until: async (selector, key = 'ArrowLeft') => { for (let turn = 0; turn < 24; turn++) { await run.still(); if (await page.locator(selector).count()) return; await page.keyboard.press(key); await nap(120) } },
    /** The pages are there, and none turns. */
    still: async () => { await page.waitForFunction(() => { const pages = [...document.querySelectorAll('#spread .page-button:not(.end-card)')]; return document.querySelector('#spread') && pages.every((one) => one.querySelector('canvas') || one.querySelector('img')?.naturalWidth) && !document.querySelector('.flip-leaf') }); await nap(80) },
    /** The mouse rests where nothing listens to it. */
    away: async () => { const [w, h] = await page.evaluate(() => [innerWidth, innerHeight]); await page.mouse.move(w / 2, h / 2); await nap(250) }
  }
  try { await page.waitForSelector('#collection .series-card'); if (!kept) await tell(); await run.size(1600, 1000); await steps(run) } catch (error) { ok(false, `${name}: ${error.message.split('\n')[0]}`); await shot(page, `anime-flag-${name}-failed`).catch(() => {}) } finally { await app.close().catch(() => {}) }
}
const meets = (a, b, room = 0) => a.left < b.right + room && a.right > b.left - room && a.top < b.bottom + room && a.bottom > b.top - room
/** All that a flag must not lie on. */
const covered = async ({ boxes }, flags, others) => { const all = await boxes(others); return (await boxes(flags)).flatMap((flag) => all.filter((one) => meets(flag, one, -1)).map((one) => `${flag.says} on ${one.says || others}`)) }
const middle = ({ left, right }) => (left + right) / 2

/* ---------- a work of the library ---------- */
await part('shelf', async (run) => {
  const { page, size, open, text, texts, shown, boxes } = run
  await open('engine')
  same([await texts('.ruler-flag:not(.is-small)'), await page.locator('.ruler-flag.is-small').count()], [['Anime'], 2], 'one flag on the ruler, and a small stroke for each season before it')
  const [bar] = await boxes('.ruler-bar'), [pole] = await boxes('.ruler-flag:not(.is-small)'), [red] = await boxes('.ruler-place')
  ok(Math.abs((pole.left - bar.left) / bar.width - 181 / 271) < 0.008, `it stands behind chapter 181 (${((pole.left - bar.left) / bar.width * 271).toFixed(1)})`)
  ok(middle(red) < pole.left && /You are at 170.*After 63: Anime, end of season 1.*After 181: The anime stops here, season 3/.test(await text('.ruler .sr-only')), 'behind the red line of its reader, and said to whoever cannot see it')
  for (const id of ['engine', 'same', 'last', 'five', 'arabic']) for (const [wide, high] of [[1600, 1000], [1100, 700], [720, 560]]) {
    await size(wide, high); await open(id)
    const lies = [...await covered(run, '.ruler-flag > b', '.ruler-marks span, .volume-cover, .work-does button, .volume-head > *'), ...await covered(run, '.plate-flag > b', '.chapter-no, .chapter-name, .chapter-pages, .volume-head > *, .ruler-marks span')]
    const { over, cut } = await page.evaluate(() => ({ over: document.documentElement.scrollWidth - document.documentElement.clientWidth, cut: [...document.querySelectorAll('.flag > b')].filter((one) => { const { left, right } = one.getBoundingClientRect(); return right > document.documentElement.clientWidth || left < 76 }).length }))
    if (lies.length || over > 0 || cut) ok(false, `${id} at ${wide}x${high}: ${[...lies, over > 0 && 'it scrolls sideways', cut && 'a cloth is cut off'].filter(Boolean).join(', ')}`)
  }
  ok(true, 'from 720 to 1600 no cloth lies on a number, a cover or a button, and none leaves the page')

  // Pointed at and pressed.
  await size(1600, 1000); await open('engine')
  const [cloth] = await boxes('.ruler-flag > b'), [stroke] = await boxes('.ruler-flag.is-small')
  await page.mouse.move(middle(cloth), cloth.top + 8)
  same(await text('.ruler-says'), 'Volume 19, chapter 181The anime stops here, season 3', 'pointed at, it says its chapter and its season')
  await page.mouse.move(stroke.left + 2, stroke.top + 4)
  same(await text('.ruler-says'), 'Volume 7, chapter 63Anime, end of season 1', 'and so does a small stroke')
  await page.mouse.move(middle(cloth), cloth.top + 8); await page.mouse.down(); await page.mouse.up(); await nap(500)
  same([await text('#detail-title'), await shown('.plate-flag')], ['Volume 19', ['The anime stops here']], 'a press leads to its volume, where it stands behind the chapter')
  const plates = await page.evaluate(() => [...document.querySelectorAll('.is-plates .chapter-row')].map((row) => [row.querySelector('.chapter-no').textContent, row.querySelector('.plate-flag') !== null]))
  same(plates.filter(([, flag]) => flag).map(([number]) => number), ['181'], 'that is 181, and no other')
  await page.focus('.ruler-bar'); await page.keyboard.press('Home'); for (let step = 0; step < 62; step++) await page.keyboard.press('ArrowRight')
  same(await page.getAttribute('.ruler-bar', 'aria-valuetext'), 'Volume 7, chapter 63. Anime, end of season 1', 'the arrow keys hear it as well')
  // A stroke stands for several chapters here: whatever one points at, the words belong to the chapter that is named.
  const told = new Set(), { left: from, right: to, top } = (await boxes('.ruler-bar'))[0]
  for (let x = from + 2; x < to - 6; x += 3) { await page.mouse.move(x, top + 16); told.add(await text('.ruler-says')) }
  same([...told].filter((words) => /anime/i.test(words)).map((words) => /chapter (\d+)/.exec(words)[1]).sort(), ['137', '181', '63'], 'pointed at anywhere, only the chapter itself says it')
  await page.focus('.ruler-bar'); await page.keyboard.press('Home')
  const heard = []
  for (let step = 1; step < 66; step++) { const words = await page.getAttribute('.ruler-bar', 'aria-valuetext'); if (/anime/i.test(words)) heard.push(words); await page.keyboard.press('ArrowRight') }
  same(heard, ['Volume 7, chapter 63. Anime, end of season 1'], 'and so it is with the arrow keys')
  await page.mouse.move(5, 5); await shot(page, 'anime-flag-shelf')

  // Beside the red line, and at the very end.
  await open('same')
  const between = async (one, other) => { const [a] = await boxes(one), [b] = await page.evaluate((wanted) => [...document.querySelectorAll(wanted)].map((row) => { const { left, width } = getComputedStyle(row, '::after'), box = row.getBoundingClientRect(); return { left: box.left + parseFloat(left), right: box.left + parseFloat(left) + parseFloat(width) } }), other); return [a, b] }
  const [gold] = await boxes('.ruler-flag:not(.is-small)'), [mine] = await boxes('.ruler-place')
  ok(gold.left > mine.left && middle(gold) - middle(mine) >= 5, `behind one chapter it stands beside the red line (${(middle(gold) - middle(mine)).toFixed(1)} px)`)
  const [plateFlag, redLine] = await between('.plate-flag', '.is-plates .is-active')
  ok(middle(redLine) - middle(plateFlag) >= 5, `and so it does between two plates (${(middle(redLine) - middle(plateFlag)).toFixed(1)} px)`)
  await shot(page, 'anime-flag-same')
  // The next chapter is the last one of the anime: the red line stands at the head of its plate, and both lean about their middle.
  const plate = []
  for (const [wide, high] of [[720, 560], [1100, 700], [1366, 768], [1600, 1000], [2560, 1400]]) {
    await size(wide, high); await open('next')
    plate.push(await page.evaluate(() => {
      const row = document.querySelector('.is-plates .is-active'), words = [...row.querySelectorAll('.plate-flag > b > span')].find((one) => one.offsetWidth), { left, top, height } = row.getBoundingClientRect(), text = words.getBoundingClientRect(), line = getComputedStyle(row, '::after')
      return { says: words.textContent, isWhole: words.scrollWidth <= words.clientWidth, free: Math.round(text.left - (left + parseFloat(line.left) + parseFloat(line.width) + (top + height / 2 - text.top) * Math.tan(9.6 * Math.PI / 180))) }
    }))
  }
  await size(1600, 1000)
  ok(plate.every(({ isWhole, free }) => isWhole && free >= 0), `where the next chapter is the last one of the anime the red line lies on no letter (${plate.map(({ free }) => free)} px)`)
  same([...new Set(plate.map(({ says }) => says))].sort(), ['Anime stops here', 'The anime stops here', 'The anime stops here, season 1'], 'and a plate says as much as has room on it')
  await open('last')
  const [end] = await boxes('.ruler-flag > b'), [line] = await boxes('.ruler-place')
  ok(end.right <= line.right && await page.locator('.ruler-flag.is-back').count() === 1, 'at the very end it flies back over the ruler')
  await open('later', 5)
  same([await shown('.plate-flag'), await texts('.ruler-flag.is-quiet'), await text('.ruler .sr-only').then((words) => / After 47: (.*)$/.exec(words)?.[1]), await page.locator('[data-testid=after-anime]').count()], [['Anime, season 2'], ['Anime'], 'Anime, end of season 2', 0], 'where the anime goes on nothing says that it stops')

  // No anime, no word about it.
  await open('none')
  ok(await page.locator('.flag, .flag-sign, .flag-line').count() === 0 && !/anime/i.test(await text('#shelf')), 'a work without an anime says nothing of one')
})

await part('after', async (run) => {
  const { page, size, open, text, still, away } = run
  const plate = '[data-testid=after-anime]', rows = () => page.evaluate(() => new Set([...document.querySelectorAll('.work-does > *')].map((one) => { const { top, height } = one.getBoundingClientRect(); return Math.round((top + height / 2) / 10) })).size)
  for (const [id, wanted] of [['five', 'After the anime, chapter 4'], ['engine', 'After the anime, chapter 181'], ['arabic', 'After the anime, chapter 13'], ['same', null], ['last', null], ['none', null]]) {
    await open(id)
    same(await page.locator(plate).count() ? await page.getAttribute(plate, 'aria-label') : null, wanted, wanted ? `${id}: ${wanted}` : `${id}: nothing for somebody who is past it, or has nothing left`)
  }
  for (const [wide, high] of [[720, 560], [1100, 700], [1366, 768], [1600, 1000]]) for (const id of ['engine', 'five', 'arabic']) { await size(wide, high); await open(id); if (await rows() !== 1) ok(false, `${wide}x${high} ${id}: the plates stand in ${await rows()} rows`) }
  ok(true, 'whatever it says, the plates stand in one row')
  await size(1600, 1000); await open('engine'); await page.click(plate); await still(); await away()
  same([await text('#reader-title'), await page.getAttribute('#spread', 'data-pages'), await text('[data-testid=page-flag]')], ['Chapter 181', '13,14', 'The anime stops here, season 3'], 'it opens where the anime ends, at its page, with the flag over it')
  await page.keyboard.press('Escape'); await page.waitForSelector('#shelf-title'); await nap(400)
  same(await page.evaluate(() => document.activeElement?.dataset.focusKey), 'after-anime', 'and Back leads to the plate again')
})

await part('room', async (run) => {
  const { page, size, open, openOnSite, boxes } = run
  for (const [where, row, story, go] of [['in the library', '.work-does', '.work-story', open], ['on a site', '.site-work-does', '.site-work-story', openOnSite]]) {
    const wrong = []
    for (const [wide, high] of [[720, 560], [1100, 700], [1280, 720], [1366, 768], [1600, 1000], [1920, 1000], [2560, 1400]]) for (const id of ['tide', 'site']) {
      await size(wide, high); await go(id)
      const { says, rows, out, over, told } = await page.evaluate(([wanted, text]) => {
        const plates = [...document.querySelectorAll(`${wanted} > *`)].map((one) => ({ one, box: one.getBoundingClientRect() })).filter(({ box }) => box.height), end = document.documentElement.clientWidth, lines = new Map()
        for (const { one, box } of plates) { const line = Math.round((box.top + box.height / 2) / 10); lines.set(line, [...lines.get(line) ?? [], one.dataset.testid === 'after-anime' ? 'anime' : one.id || 'other']) }
        return {
          says: document.querySelector('[data-testid=after-anime]')?.textContent ?? 'no plate', rows: [...lines.values()], told: document.querySelector(text)?.getBoundingClientRect().width ?? null,
          out: plates.some(({ box }) => box.left < 76 || box.right > end + 1), over: plates.some(({ box: a }, i) => plates.some(({ box: b }, k) => k > i && a.left < b.right - 9 && a.right > b.left + 9 && a.top < b.bottom - 1 && a.bottom > b.top + 1))
        }
      }, [row, story])
      const isFine = rows.length === 1 ? says.startsWith('After the anime') : rows.length === 2 && rows[0].length === 2 && rows[0][1] === 'anime' && /chapter \d+$/.test(says)
      const [cloth] = await boxes('.ruler-flag > b'), isClose = !cloth || (await boxes(`${row} > *`)).some((one) => meets(cloth, one, 3))
      if (!isFine || out || over || isClose || (told !== null && told < Math.min(320, wide / 2))) wrong.push(`${id} at ${wide}x${high}: ${says}, ${rows.map((line) => line.length).join(' and ')} in a row${out ? ', beside the page' : ''}${over ? ', over each other' : ''}${isClose ? ', the flag of the ruler touches them' : ''}, the story has ${told}`)
      if (id === 'tide' && (wide === 720 || wide === 1600)) await shot(page, `anime-flag-room${row}-${wide}`)
    }
    same(wrong, [], `${where} "After the anime" stands beside the white plate in every window, and where not all of them have room the others stand under it`)
  }
})

/* ---------- the reader ---------- */
await part('reader', async (run) => {
  const { page, size, open, text, texts, boxes, until, still, away } = run, FLAG = '[data-testid=page-flag]'
  await open('engine', 19); await page.click('[data-chapter="181"]'); await still()
  same(await page.locator(FLAG).count(), 0, 'it is not on the first pages of its chapter')
  const stage = async () => { const [{ says: _says, ...box }] = await boxes('#spread'); return box }, before = await stage()
  await until(FLAG); await away()
  same([await page.getAttribute('#spread', 'data-pages'), await text(FLAG)], ['13,14', 'The anime stops here, season 3'], 'on the spread with page 14 it says so')
  const [flag] = await boxes(FLAG), [cloth] = await boxes(`${FLAG} > b`), fourteen = (await boxes('[data-page="14"]'))[0]
  ok(flag.left >= fourteen.left && cloth.right < fourteen.right && flag.left - fourteen.left < 24 && Math.max(flag.bottom, cloth.bottom) - fourteen.top <= 42, `it hangs over the head of page 14, where that page ends (${Math.round(Math.max(flag.bottom, cloth.bottom) - fourteen.top)} px of it)`)
  same(await stage(), before, 'the pages lie as they lay without it')
  const hit = (one) => page.evaluate(({ x, y }) => { const all = document.elementsFromPoint(x, y); return [all.some((at) => at.closest('.page-flag')), all.some((at) => at.closest('.page-button'))] }, { x: middle(one), y: one.top + 10 })
  same(await hit(cloth), [false, true], 'a press goes to the page under it')
  await shot(page, 'anime-flag-page')
  // The controls come: it goes down, and up again.
  await page.mouse.move(800, 20); await nap(500)
  const [down] = await boxes(`${FLAG} > b`), heading = (await boxes('.reader-heading'))[0]
  ok(down.top >= heading.bottom, `under the controls it can still be read (${Math.round(down.top)} under ${Math.round(heading.bottom)})`)
  await shot(page, 'anime-flag-controls'); await away(); await nap(300)
  ok(Math.abs((await boxes(`${FLAG} > b`))[0].top - cloth.top) < 1, 'and when they have left it is back at the edge')
  await page.keyboard.press('ArrowLeft'); await nap(150); await still()
  same([await page.getAttribute('#spread', 'data-pages'), await page.locator(FLAG).count()], ['15,16', 0], 'it leaves with its page')
  await until('.end-card')
  same([await text('.flag-note'), await page.getAttribute('.end-card', 'aria-label')], ['The anime stops here, season 3', 'The anime stops here, season 3. End of chapter. Continue to Chapter 182'], 'the card behind the last page says it, too')
  await shot(page, 'anime-flag-card')
  await page.keyboard.press('c'); await page.waitForSelector('.chapter-panel')
  same(await page.evaluate(() => { const line = document.querySelector('.chapter-panel .flag-line:not(.is-quiet)'); return [line.previousElementSibling, line, line.nextElementSibling].map((one) => one.textContent.replace(/[✓\s]+/g, ' ').replace(/ read$/, '').trim()) }), ['Chapter 181', 'The anime stops hereSeason 3, page 14', 'Chapter 182'], 'in the list of chapters a line stands behind 181')
  same(await texts('.chapter-panel .flag-line.is-quiet'), ['AnimeEnd of season 1', 'AnimeEnd of season 2'], 'and a quieter one behind each season before')
  await shot(page, 'anime-flag-panel'); await page.keyboard.press('Escape')
  // Where nobody knows the page: over the last one. Reading on, the controls are gone.
  const toTheEnd = async (on, back) => { await still(); await page.keyboard.press('End'); for (const key of [null, back, on]) { if (key) await page.keyboard.press(key); await nap(300); await still() } await away() }
  await open('arabic', 2); await page.click('[data-chapter="12"]'); await toTheEnd('ArrowLeft', 'ArrowRight')
  const last = (await boxes(`[data-page="${PAGES}"]`))[0], [over] = await boxes(FLAG)
  ok(over && over.left >= last.left && over.right <= last.right && await text(FLAG) === 'The anime has come this far, episode 1180', 'where nobody knows the page it stands over the last one')
  await open('ltr'); await page.click('[data-chapter="9"]'); await toTheEnd('ArrowRight', 'ArrowLeft')
  const [left] = await boxes(FLAG), [words] = await boxes(`${FLAG} > b`), its = (await boxes(`[data-page="${PAGES}"]`))[0]
  ok(its.right - left.right < 24 && words.right <= its.right + 8 && words.left > its.left && await page.locator(`${FLAG}.is-back`).count() === 1, 'read from left to right it stands at the other side')
  await shot(page, 'anime-flag-ltr')
  const spread = await page.getAttribute('#spread', 'data-pages')
  await page.mouse.click(middle(words), words.top + 10); await nap(300); await still()
  ok(await page.getAttribute('#spread', 'data-pages') !== spread, 'a press on it turns the page as anywhere else')
  await open('none'); await page.click('[data-chapter="9"]'); await still(); await page.keyboard.press('End'); await nap(300); await still()
  ok(await page.locator('.flag, .flag-note').count() === 0, 'and without an anime there is none')
  for (const [wide, high] of [[1100, 700], [720, 560]]) {
    await size(wide, high); await open('last', 3); await page.click('[data-chapter="23"]'); await toTheEnd('ArrowLeft', 'ArrowRight')
    const own = (await boxes(`[data-page="${PAGES}"]`))[0], [box] = await boxes(`${FLAG} > b`)
    ok(box.top >= -1.5 && box.right <= own.right && box.bottom - own.top <= 42, `${wide}x${high}: it stays on its page (${[box.left, box.right, box.top, box.bottom].map(Math.round)} on ${[own.left, own.right, own.top].map(Math.round)})`)
  }
})

await part('small', async (run) => {
  const { page, open, text, boxes, until, still, away } = run, FLAG = '[data-testid=page-flag]'
  await open('engine', 19); await page.click('[data-chapter="181"]'); await until(FLAG); await away()
  const [cloth] = await boxes(`${FLAG} > b`), [flag] = await boxes(FLAG), fourteen = (await boxes('[data-page="14"]'))[0]
  ok(cloth.bottom < fourteen.top && Math.abs(flag.bottom - fourteen.top) < 2 && cloth.top > 60, `over a small page all of it stands in the black (${Math.round(fourteen.top - cloth.bottom)} px over the page)`)
  same(await text(FLAG), 'The anime stops hereSeason 3', 'with the season under it')
  await shot(page, 'anime-flag-small')
  // On the leaf that turns: held on its way.
  await page.evaluate(() => { const animate = Element.prototype.animate; Element.prototype.animate = function (...given) { const animation = animate.apply(this, given); if (this.closest('.reader-stage')) { animation.pause(); animation.currentTime = 50; (window.held ??= []).push(animation) } return animation } })
  await page.keyboard.press('ArrowLeft'); await page.waitForSelector('.flip-leaf')
  same(await page.evaluate(() => [...document.querySelectorAll('.page-flag')].map((one) => one.closest('.flip-face, .flip-still')?.className ?? 'the spread')), ['flip-face is-front'], 'it goes along on the leaf that turns')
  await shot(page, 'anime-flag-leaf')
  await page.evaluate(() => { for (const animation of window.held.splice(0)) animation.finish() }); await still()
  same(await page.locator('.page-flag').count(), 0, 'and is gone with it')
  await page.keyboard.press('ArrowRight'); await page.waitForSelector('.flip-leaf')
  same(await page.evaluate(() => [...document.querySelectorAll('.page-flag')].map((one) => one.closest('.flip-face, .flip-still')?.className ?? 'the spread')), ['the spread'], 'on the way back it is there under the leaf')
  await page.evaluate(() => { for (const animation of window.held.splice(0)) animation.finish() }); await still()
}, { zoom: 0.45 })

await part('down', async (run) => {
  const { page, open, text, texts, boxes } = run
  const at = async (selector, block = 'center') => { await page.waitForSelector(selector, { state: 'attached' }); await page.locator(selector).first().evaluate((one, where) => one.scrollIntoView({ block: where }), block); await nap(400) }
  const opened = () => page.waitForSelector('.vpage canvas, .vpage img')
  await open('engine', 19); await page.click('[data-chapter="181"]'); await opened(); await at('[data-chapter="181"] [data-page="14"]', 'start')
  same([await page.evaluate(() => document.querySelector('[data-testid=page-flag]').closest('[data-page]').dataset.page), await text('[data-testid=page-flag]')], ['14', 'The anime stops here, season 3'], 'pages that are read downwards have it over the page it ends on')
  const [flag] = await boxes('[data-testid=page-flag]'), [page14] = await boxes('[data-chapter="181"] [data-page="14"]')
  ok(flag.top >= page14.top - 1 && flag.bottom - page14.top <= 42, 'at its head')
  await open('engine', 7); await page.click('[data-chapter="63"]'); await opened(); await at('[data-chapter="63"] [data-page="17"]', 'end'); await at('[data-chapter="64"] .flag-line')
  const [line] = await boxes('[data-chapter="64"] .flag-line'), [end] = await boxes('[data-chapter="63"] [data-page="17"]'), [name] = await boxes('[data-chapter="64"] .strip-name span')
  ok(line.top > end.bottom && line.bottom < name.top && await text('[data-chapter="64"] .flag-line') === 'AnimeEnd of season 1', 'where nobody knows the page it is a line between the two chapters, over the name of the next one')
  await open('last', 3); await page.click('[data-chapter="23"]'); await opened(); await at('.vertical-end')
  same(await texts('.vertical-end > *'), ['The anime stops hereSeason 1', 'End of chapter', 'You reached the end of the series.'], 'and at the end of the work it stands under the last page')
  await shot(page, 'anime-flag-down')
}, { mode: 'vertical' })

await part('strip', async ({ page, open, text }) => {
  await open('strip'); await page.click('[data-chapter="2"]'); await page.waitForSelector('.vpage img, .vpage canvas')
  await page.waitForFunction(() => { document.querySelector('.reader-viewport').scrollTop += 300; return (document.querySelector('[data-chapter="3"] .flag-line')?.getBoundingClientRect().top ?? 9999) < innerHeight - 200 }, null, { polling: 150 })
  same([await text('[data-chapter="3"] .flag-line'), await page.locator('[data-testid=page-flag]').count()], ['The anime stops hereSeason 2, page 2', 0], 'in a strip it is the line between the chapters: its pieces are no pages')
  await shot(page, 'anime-flag-strip')
})

/* ---------- a work on a site ---------- */
await part('site', async (run) => {
  const { page, app, size, open, openOnSite, text, texts, boxes, tell, now, still, away } = run
  await openOnSite('site')
  const rows = () => page.evaluate(() => [...document.querySelectorAll('.source-chapter-lists li')].map((row) => (row.matches('.red-across') ? '|' : row.matches('.flag-line') ? `<${row.textContent}>` : row.querySelector('b[aria-hidden]')?.textContent ?? `(${row.querySelector('b').textContent})`)))
  same(await rows(), ['74', '75', '76', '|', '77', '78', '79', '80', '<The anime stops hereSeason 2>', '81', '82', '83'], 'the list has a line behind the last chapter of the anime')
  same([await texts('.ruler.is-plain .ruler-flag:not(.is-small), .ruler.is-large .ruler-flag:not(.is-small)'), await page.locator('.is-line .flag').count(), await page.getAttribute('[data-testid=after-anime]', 'aria-label')], [['Anime'], 0, 'After the anime, chapter 81'], 'the ruler its flag, and the lines of the other sites none')
  same([...await covered(run, '.ruler-flag > b', '.site-work-does > *, .site-work-cover, .ruler-marks span')], [], 'it lies on nothing')
  await page.mouse.move(5, 5); await shot(page, 'anime-flag-site')
  const heights = await page.evaluate(() => [document.querySelector('.flag-line').offsetHeight, document.querySelector('.red-across').offsetHeight])
  same(heights[0], heights[1], 'it is as high as the red line: the rows far from the screen are counted with it')
  await page.click('[data-testid=all-chapters]'); await nap(200)
  const all = await rows()
  same([all[all.indexOf('<AnimeEnd of season 1>') - 1], all[all.indexOf('<The anime stops hereSeason 2>') - 1]], ['40', '80'], 'in the whole list the seasons before it stand, too')
  await page.click('.switcher button:has-text("Newest")'); await nap(150)
  const turned = await rows()
  same(turned[turned.indexOf('<The anime stops hereSeason 2>') + 1], '80', 'and the newest first it still stands between 80 and 81')
  await page.click('.switcher button:has-text("Oldest")'); await page.click('.site-work-tools button:has-text("Less")')

  // It opens in the reader of the site.
  await page.click('[data-testid=after-anime]'); await still()
  same(await text('#source-reader-title'), 'Chapter 81', 'the plate opens the next chapter')
  await page.keyboard.press('p'); await nap(400); await still(); await page.keyboard.press('End'); await nap(500); await still(); await away()
  same([await text('#source-reader-title'), await text('[data-testid=page-flag]')], ['Chapter 80', 'The anime stops here, season 2'], 'and the flag stands over the last page of 80')
  await page.keyboard.press('c'); await page.waitForSelector('.chapter-panel')
  same(await page.evaluate(() => /^Chapter \d+/.exec(document.querySelector('.chapter-panel .flag-line:not(.is-quiet)').previousElementSibling.textContent)[0]), 'Chapter 80', 'in its list of chapters as well')
  await page.keyboard.press('Escape')

  // 2600 chapters.
  await openOnSite('river')
  const [bar] = await boxes('.ruler-bar'), [pole] = await boxes('.site-work-ruler .ruler-flag:not(.is-small)')
  ok(Math.abs((pole.left - bar.left) / bar.width * 2600 - 1150) < 14, `among 2600 chapters it stands behind 1150 (${Math.round((pole.left - bar.left) / bar.width * 2600)})`)
  const [cloth] = await boxes('.site-work-ruler .ruler-flag > b')
  await page.mouse.click(middle(cloth), cloth.top + 8); await nap(500)
  ok((await rows()).join().includes('1150,<The anime has come this farEpisode 1180>,1151'), 'and a press on it finds that chapter among them')

  // What is known a moment later moves nothing.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.reload()); await page.waitForSelector('#collection .series-card'); await tell(null); await size(1600, 1000)
  await openOnSite('site'); await page.waitForFunction(() => /^(?:Also on|None)/.test(document.querySelector('.site-work-places [role=status]')?.textContent ?? ''), null, { timeout: 30_000 })
  const places = () => page.evaluate(() => [...document.querySelectorAll('.site-work-does > *, .site-work-ruler, .source-chapter, .red-across')].map((one) => { const { left, top } = one.getBoundingClientRect(); return [Math.round(left), Math.round(top + scrollY)] }))
  const early = await page.locator('.flag').count() ? null : await places()
  await now()
  await page.waitForSelector('.site-work-ruler .ruler-flag'); await nap(400)
  same(await places(), early, 'when it is known late the flag comes, and nothing moves for it')
  same([await page.locator('.source-chapter-lists .flag-line').count(), await page.locator('[data-testid=after-anime]').count()], [0, 0], 'the line and the plate would push others aside, and wait')
  await page.click('[data-testid=all-chapters]'); await nap(200)
  same(await page.locator('.source-chapter-lists .flag-line').count(), 2, 'until somebody opens the whole list')
  await open('site'); await openOnSite('site')
  same([await page.locator('.source-chapter-lists .flag-line').count(), await page.locator('[data-testid=after-anime]').count()], [1, 1], 'or comes back')
})

await part('again', async ({ page, tell }) => {
  // The library knows its chapters, and it is asked about once more when its site has answered: what was known stays meanwhile.
  await tell(900, true); world.slow.tale = 1800
  await page.evaluate(() => { window.seen = []; const look = () => { const now = document.querySelector('.source-chapter-open') ? `${document.querySelectorAll('.site-work-ruler .ruler-flag').length} ${document.querySelectorAll('.source-chapter-lists .flag-line').length} ${document.querySelectorAll('[data-testid=after-anime]').length}` : null; if (now && window.seen.at(-1) !== now) window.seen.push(now); window.look = requestAnimationFrame(look) }; look() })
  await page.click('.following-card'); await page.waitForSelector('.source-chapter-open'); await nap(4500)
  // In its first frame the page may have asked, and not heard yet.
  same(await page.evaluate(() => { cancelAnimationFrame(window.look); return window.seen.filter((now, i) => i || now !== '0 0 0') }), ['1 1 1'], 'while a site tells more of a work the flag, its line and the plate stay where they are')
  world.slow = {}
})

/* ---------- from the words of an entry to the flag ---------- */
await part('kept', async ({ page, open, text, texts, shown }) => {
  await open('linked')
  same([await texts('.ruler-flag:not(.is-small)'), await page.locator('.ruler-flag.is-small').count(), await page.getAttribute('[data-testid=after-anime]', 'aria-label')], [['Anime'], 1, 'After the anime, chapter 45'], 'what the app has kept is there with the page, also the first time after a start')
  ok(/After 21: Anime, end of season 1\. After 45: The anime stops here, season 2/.test(await text('.ruler .sr-only')), 'as its entry says it')
  await page.click('[data-focus-key="volume-5"]'); await nap(450)
  same(await shown('.plate-flag'), ['The anime stops here'], 'and it stands behind chapter 45')
}, {}, { version: 1, names: {}, works: { 77: { entry: 9, text: { start: 'Vol 1, Chap 1 (S1) / Vol 3, Chap 22 (S2)', end: 'Vol 3, Chap 21 (S1) / Vol 5, Chap 45 Page 6 (S2)' }, at: now, aired: { at: now, series: ['2020-01-10', '2022-01-10'], films: [] } } } })

ok(errors.length === 0, `no error in the window${errors.map((error) => `; ${error}`).join('')}`)
world.close()
if (!process.exitCode && !only.length) rmSync(BASE, { recursive: true, force: true })
