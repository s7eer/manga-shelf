// Reading novels end to end: the page and its place, chapters that follow each other, finding, contents, Arabic through a
// FAKE Claude Code, the names book, and reading aloud with voices that only say when they begin and end (nothing is heard).
// The books are real EPUB files, written by novel-fixtures.mjs.
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { launchApp, openSeriesSettings, ROOT, shot, SLOW } from './harness.mjs'
import { LARKSPUR, MAPLE_CLUB } from './made-up-sites.mjs'
import { novelSeries, storyChapter, writeChapters, writeLibrary } from './novel-fixtures.mjs'

const ok = (cond, label) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); if (!cond) process.exitCode = 1 }
const BASE = resolve(ROOT, '.tmp/novel-reader')
const NOVELS = join(BASE, 'novels')
const DATA = join(BASE, 'userdata')
const LOG = join(BASE, 'asked.jsonl')
const SHORT = join(BASE, 'short')
const LIMIT = join(BASE, 'limit')
rmSync(BASE, { recursive: true, force: true })

/** As long as a chapter can be (NOVEL_LIMITS.blocksPerChapter), with the pauses between its paragraphs. */
const LONG = 18_600
const numbers = (count) => Array.from({ length: count }, (_, index) => index + 1)
/** Web novels are full of lines without a single letter. */
const withSigns = (chapter) => { chapter.blocks[5] = { k: 'p', t: '“…”' }; return chapter }
writeChapters(NOVELS, {
  ...Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`ar${n}`, storyChapter({ number: n, count: n === 4 ? 12 : 90, arabic: true, pictures: n === 1 })])),
  ...Object.fromEntries([1, 2].map((n) => [`en${n}`, storyChapter({ number: n, count: n === 1 ? 180 : 60 })])),
  en3: withSigns(storyChapter({ number: 3 })),
  long1: { ...storyChapter({ number: 1, count: LONG, arabic: true }), title: 'طويل' },
  long2: storyChapter({ number: 2, count: 40, arabic: true }),
  book: storyChapter({ number: 1, count: 700 })
})
const label = (n) => `الفصل ${n}`
writeLibrary(DATA, [
  novelSeries({ id: 'gulf', title: 'منارة الخليج', folder: NOVELS, chapters: [1, 2, 3, 4, 5].map((n) => ({ id: `ar${n}`, label: label(n) })), newChapters: ['5'] }),
  novelSeries({ id: 'light', title: 'The Lighthouse', folder: NOVELS, chapters: [1, 2, 3].map((n) => ({ id: `en${n}`, label: `Chapter ${n}` })) }),
  // A whole book in one chapter, about 14,000 words.
  novelSeries({ id: 'whole', title: 'One Long Night', folder: NOVELS, chapters: [{ id: 'book', label: 'Chapter 1' }] }),
  // Read on a site, which names the volumes.
  {
    ...novelSeries({ id: 'site', title: 'حارس البحر', folder: 'https://larkspur.example/series/guard/', chapters: [] }),
    web: { sourceId: 'larkspur', url: 'https://larkspur.example/series/guard/', thumbnail: null, shelved: true, checkedAt: Date.now() },
    chapters: [1, 2, 3, 4].map((n) => ({ key: String(n), number: n, label: label(n), file: `https://larkspur.example/ar${n}`, kind: 'text', variants: [], volume: n < 3 ? 'المجلد 1' : 'المجلد 2' }))
  },
  // 5,000 chapters in the list; the first is a chapter of 18,600 paragraphs, the third one is missing.
  novelSeries({ id: 'endless', title: 'Endless', folder: NOVELS, chapters: numbers(5000).map((n) => ({ id: n <= 2 ? `long${n}` : `gone${n}`, label: n <= 2 ? label(n) : `Chapter ${n}: Somewhere` })) })
])
const env = {
  // The list of 5,000 chapters is made up: the folder must not be looked through again when a book in it changes.
  MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_WATCH: 'off',
  MANGA_SHELF_FAKE_CLAUDE: resolve(ROOT, 'tests/fixtures/fake-claude.mjs'), FAKE_CLAUDE_LIMIT: LIMIT, FAKE_NOVEL_LOG: LOG, FAKE_NOVEL_SHORT: SHORT, FAKE_NOVEL_DELAY: '700'
}
const asked = () => (existsSync(LOG) ? readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)) : [])
const errors = []
let app, page
const launch = async () => {
  ;({ app, page } = await launchApp({ userData: DATA, env, sites: [LARKSPUR, MAPLE_CLUB] }))
  page.on('pageerror', (error) => errors.push(error.message))
  await app.evaluate(({ BrowserWindow }) => { const win = BrowserWindow.getAllWindows()[0]; win.unmaximize(); win.setContentSize(1600, 1000) })
  await page.waitForSelector('.series-card, .work, [data-focus-key^="series-"]')
}
const saved = () => JSON.parse(readFileSync(join(DATA, 'library.json'), 'utf8'))

/** The paragraph at the line where the place is kept, and where its top is. */
const top = () => page.evaluate(() => {
  const line = 88
  const articles = [...document.querySelectorAll('[data-chapter].novel-chapter')]
  const article = articles.filter((entry) => entry.getBoundingClientRect().top <= line).at(-1) ?? articles[0]
  const found = [...article.querySelectorAll('[data-n]')].find((entry) => Number(entry.dataset.n) > 0 && entry.getBoundingClientRect().bottom > line)
  const box = found?.getBoundingClientRect()
  return { key: article.dataset.chapter, n: Number(found?.dataset.n), y: Math.round(box?.top ?? NaN), part: box ? (line - box.top) / box.height : NaN }
})
const still = async () => { for (let before = '', i = 0; i < 60; i++) { const now = JSON.stringify(await top()); if (now === before) return; before = now; await page.waitForTimeout(90) } }
const press = async (key, times = 1) => { for (let i = 0; i < times; i++) { await page.keyboard.press(key); await page.waitForTimeout(60) } await still() }
const openWork = async (id) => {
  for (let i = 0; i < 4 && !(await page.locator('#home').isVisible().catch(() => false) && !(await page.locator('#novel').count())); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(250) }
  await page.click('#home')
  await page.click(`[data-focus-key="series-${id}"]`)
  await page.waitForSelector('[data-testid=novel-work]')
}
const drawn = () => page.waitForSelector('.novel-chunk [data-n]')
const openChapter = async (id, key) => {
  await openWork(id)
  await page.click(`[data-testid=novel-work] [data-chapter="${key}"]`)
  await drawn()
  await still()
}
const quiet = () => page.evaluate(() => document.querySelector('.novel-reader').classList.contains('is-quiet'))
const barTitle = () => page.textContent('#novel-title')
/** Bring the bars back like a person does: the mouse goes to the foot of the window. */
const bars = async () => { await page.mouse.move(800, 500); await page.mouse.move(800, 985); await page.waitForTimeout(250) }
const near = (a, b, room = 2) => Math.abs(a - b) <= room
const wheel = async (distance, steps = 1) => { await page.mouse.move(800, 500); for (let i = 0; i < steps; i++) { await page.mouse.wheel(0, distance); await page.waitForTimeout(40) } await still() }
/** Until the line is well inside a paragraph: between two of them the size of the letters decides which one is on top. */
const inside = async () => { for (let i = 0, { part } = await top(); i < 20 && !(part > 0.15 && part < 0.85); i++) { await wheel(24); ({ part } = await top()) } }
/**
 * Reads on step by step like a person, with a look at the place when the text has come to rest and once more when chapters far
 * above were let go of. Gives back where the text went back, or moved, by itself.
 */
const readOn = async (steps, on) => {
  // Between two chapters there is no paragraph at the line: that is behind the last one.
  const order = ({ key, n }) => Number(key) * 100_000 + (n || 99_999)
  const jumps = []
  let last = await top()
  let most = 0
  for (let i = 0; i < steps; i++) {
    await on()
    const moved = await top()
    const before = await page.locator('.novel-chapter').count()
    await page.waitForTimeout(450)
    const rested = await top()
    if (await page.locator('.novel-chapter').count() < before) most++
    if (order(moved) < order(last) || order(rested) !== order(moved) || (rested.n && !near(rested.y, moved.y))) jumps.push(`${last.key}/${last.n} -> ${moved.key}/${moved.n} -> ${rested.key}/${rested.n}`)
    last = rested
  }
  return { jumps, last, letGo: most }
}

try {
  await launch()

  /* ---------- a novel's page ---------- */
  await openWork('gulf')
  ok((await page.textContent('#shelf-title')) === 'منارة الخليج' && (await page.textContent('#shelf-count')).includes('5 chapters'), 'a novel has a page of its own, with its chapters')
  ok((await page.textContent('#chapters-title')) === '1 new for you' && await page.locator('[data-testid=chapter-new-5]').count() === 1, 'new chapters are marked')
  await shot(page, 'novel-work')

  /* ---------- the page ---------- */
  await page.click('#read')
  await drawn()
  await still()
  const look = await page.evaluate(() => {
    const paragraph = document.querySelector('.novel-chunk p')
    const style = getComputedStyle(paragraph)
    const box = paragraph.getBoundingClientRect()
    return { dir: style.direction, face: style.fontFamily, size: parseFloat(style.fontSize), line: parseFloat(style.lineHeight), width: box.width, middle: box.left + box.width / 2, title: document.querySelector('.novel-title').textContent, over: document.querySelectorAll('.novel-over').length, said: getComputedStyle(document.querySelector('.novel-said')).color, told: style.color, picture: document.querySelectorAll('.novel-picture img').length, pause: document.querySelectorAll('.novel-break').length }
  })
  ok(look.dir === 'rtl' && /Majalla|Traditional|Typesetting|Simplified|Times/.test(look.face), `Arabic runs from the right in a book face (${look.face.split(',')[0]}, ${look.size}px)`)
  ok(near(look.middle, 800, 12) && look.width < 1000, 'one column, in the middle')
  ok(look.title.startsWith('الفصل 1') && look.over === 0, 'the chapter is named once, by its own heading')
  ok(look.said !== look.told, 'what people say is brighter than the telling')
  ok(look.picture === 2 && look.pause > 2, 'pictures and pauses are in their places')
  ok(await page.evaluate(() => getComputedStyle(document.querySelector('.rail')).visibility) === 'hidden', 'nothing behind the text can be reached with Tab')
  await shot(page, 'novel-page')

  await page.evaluate(() => document.querySelector('.novel-picture').scrollIntoView())
  await page.waitForTimeout(200)
  await page.click('.novel-picture button')
  await page.waitForSelector('.novel-zoom[open]')
  await page.waitForSelector('.novel-zoom img[data-there]')
  // As large as its shape allows, with a light ground: a map is often black lines on nothing.
  ok(await page.evaluate(() => {
    const image = document.querySelector('.novel-zoom img'), box = image.getBoundingClientRect(), all = image.parentElement.getBoundingClientRect()
    const fills = Math.abs(box.height - innerHeight) < 1 || Math.abs(box.width - document.documentElement.clientWidth) < 20
    return all.height === innerHeight && fills && Math.abs(box.width / box.height - image.naturalWidth / image.naturalHeight) < 0.02 && getComputedStyle(image).backgroundColor === 'rgb(246, 246, 247)'
  }), 'a press shows a picture over the whole window, in its own shape')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(150)
  await page.keyboard.press('Space')
  await page.waitForTimeout(500)
  ok(await page.locator('.novel-zoom').count() === 0 && await page.locator('#novel').count() === 1, 'and Escape puts it back, and the keys to the text')
  await press('Home')

  /* ---------- keys, bars, percent ---------- */
  const lastLine = () => page.evaluate(() => { const all = [...document.querySelectorAll('.novel-chunk p')].filter((entry) => entry.getBoundingClientRect().bottom <= innerHeight); return Number(all.at(-1).dataset.n) })
  await press('PageDown')
  await press('PageDown')
  const seen = await lastLine()
  await press('Space')
  ok(await page.evaluate((n) => document.querySelector(`[data-n="${n}"]`).getBoundingClientRect().bottom > 0, seen), 'Space moves on by a window and skips no line')
  ok(await quiet(), 'the bars leave while reading on')
  const before = await top()
  await press('Shift+Space')
  ok((await top()).n < before.n && !(await quiet()), 'going back brings them again')
  const percent = Number((await page.textContent('[data-testid=novel-percent]')).replace('%', ''))
  ok(percent > 3 && percent < 60 && / min left|less than/.test(await page.textContent('[data-testid=novel-left]')), `percent and time left are shown (${await page.textContent('#counter')})`)
  await press('End')
  ok((await page.textContent('[data-testid=novel-percent]')) === '100%', 'End is the end of the chapter')
  await press('Home')
  ok((await page.textContent('[data-testid=novel-percent]')) === '0%' && await page.evaluate(() => document.querySelector('.novel-viewport').scrollTop) === 0, 'Home is its beginning')

  // Keys that are held, and the wheel where a mouse comes to rest.
  const scrolled = () => page.evaluate(() => document.querySelector('.novel-viewport').scrollTop)
  await page.keyboard.press('ArrowDown')
  await still()
  const tap = await scrolled()
  ok(tap > 80 && tap < 220, `Down moves on by a few lines (${tap} px)`)
  await page.keyboard.down('ArrowDown')
  await page.waitForTimeout(500)
  for (let i = 0; i < 10; i++) { await page.keyboard.down('ArrowDown'); await page.waitForTimeout(30) }
  await page.keyboard.up('ArrowDown')
  await still()
  const ran = await scrolled() - tap
  ok(ran > 450 && ran < 2200, `held down, it goes on at an even pace (${ran} px)`)
  await page.waitForTimeout(300)
  ok(await scrolled() === tap + ran, 'and stops when it is let go of')
  await press('Home')
  const pressed = Date.now()
  await page.keyboard.down('Space')
  for (let i = 0; i < 20; i++) { await page.keyboard.down('Space'); await page.waitForTimeout(20) }
  await page.keyboard.up('Space')
  // A window at once and one for every 320 ms (useNovelKeys.ts), however fast the keyboard repeats it. A busy PC holds it longer here.
  const most = (1 + Math.floor((Date.now() - pressed) / 320)) * await page.evaluate(() => document.querySelector('.novel-viewport').clientHeight)
  await still()
  const held = await scrolled()
  ok(held > 800 && held <= most, `Space held down does not run away (${held} px, at most ${most})`)
  const marked = () => page.getAttribute('#bookmark', 'aria-pressed')
  const unmarked = await marked()
  await page.keyboard.down('b')
  for (let i = 0; i < 3; i++) await page.keyboard.down('b')
  await page.keyboard.up('b')
  await page.waitForTimeout(150)
  ok(await marked() !== unmarked, 'any other key does its work once, however long it is held')
  await page.keyboard.press('b')
  await bars()
  await page.mouse.wheel(0, 300)
  await still()
  ok(near(await scrolled(), held + 300, 3), 'the wheel scrolls over the bars too')
  const letters = () => page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.novel-chunk p')).fontSize))
  const usual = await letters()
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -120)
  await page.waitForTimeout(150)
  const larger = await letters()
  await page.mouse.wheel(0, 120)
  await page.waitForTimeout(150)
  await page.keyboard.up('Control')
  ok(larger > usual && await letters() === usual, 'Ctrl and the wheel change the letters')
  await page.keyboard.press('?')
  await page.waitForSelector('#reader-help[open]')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(150)
  const beside = await scrolled()
  await press('Space')
  ok(await page.locator('#reader-help[open]').count() === 0 && await scrolled() > beside + 300, 'after the sheet of keys Space reads on')
  await page.mouse.move(800, 500)
  await press('Home')

  /* ---------- the place holds ---------- */
  await wheel(400, 11)
  await page.waitForTimeout(500)
  let place = await top()
  const holds = async (what) => {
    await page.waitForTimeout(120)
    await still()
    const now = await top()
    // In the middle of a paragraph the same words stay at the line; under a picture it is the same distance.
    const same = place.part > 0 ? near(now.part * 100, place.part * 100, 6) : near(now.y, place.y, 3)
    ok(now.key === place.key && now.n === place.n && same, `${what} keeps the paragraph on top (${place.n}, ${place.part > 0 ? `${place.part.toFixed(2)} and ${now.part.toFixed(2)} of it above` : `at ${place.y} and ${now.y}`})`)
  }
  await page.keyboard.press('+'); await page.keyboard.press('+'); await page.keyboard.press('+')
  ok(await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.novel-chunk p')).fontSize)) > look.size + 5, '+ makes the letters larger')
  await holds('a larger letter')
  await page.keyboard.press('0')
  await holds('the usual letter size')
  await bars()
  await page.click('#reader-view')
  await page.click('[data-testid=column-wide]')
  await holds('a wider column')
  await page.click('[aria-label="Lines further apart"]')
  await holds('more space between lines')
  await page.click('[data-testid=paper-sepia]')
  ok(await page.getAttribute('.novel-reader', 'data-paper') === 'sepia', 'the paper changes at once')
  await shot(page, 'novel-look')
  await page.keyboard.press('Escape')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1100, 700))
  await page.waitForTimeout(300)
  await holds('a smaller window')
  await shot(page, 'novel-small')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1600, 1000))
  await page.waitForTimeout(300)
  await holds('the larger window again')
  const grown = await page.evaluate(() => {
    const picture = [...document.querySelectorAll('.novel-picture img')].filter((entry) => entry.getBoundingClientRect().bottom < 0).at(-1)
    if (picture) picture.style.height = `${picture.getBoundingClientRect().height + 400}px`
    return !!picture
  })
  ok(grown, 'there is a picture above the place')
  await holds('a picture above it that gets its size late')
  await page.evaluate(() => { for (const picture of document.querySelectorAll('.novel-picture img')) picture.style.height = '' })
  await holds('and one that shrinks')

  // Leaving and coming back.
  place = await top()
  await page.keyboard.press('Escape')
  await page.waitForSelector('[data-testid=novel-work]')
  ok(/%/.test(await page.textContent('.is-rows .is-active .chapter-pages')), `the novel's page says how far along it is (${await page.textContent('.is-rows .is-active .chapter-pages')})`)
  await page.click('#read')
  await drawn()
  await still()
  let again = await top()
  ok(again.key === place.key && again.n === place.n && near(again.y, 88), `Resume opens at the same paragraph (${place.n}, at ${again.y}px)`)
  await app.close()
  ok(saved().progress.gulf.page === place.n && saved().progress.gulf.chapterKey === '1', 'the place is saved when the window is closed')
  await launch()
  await openWork('gulf')
  await page.click('#read')
  await drawn()
  await still()
  again = await top()
  ok(again.n === place.n && near(again.y, 88), 'also after the app was closed')
  ok(await page.getAttribute('.novel-reader', 'data-paper') === 'sepia' && await page.evaluate(() => getComputedStyle(document.querySelector('.novel-reader')).getPropertyValue('--novel-line').trim()) === '1.9', 'paper and lines are remembered')
  await bars()
  await page.click('#reader-view')
  await page.click('[data-testid=paper-black]')
  await page.click('[data-testid=column-medium]')
  await page.keyboard.press('Escape')

  /* ---------- the next chapter follows ---------- */
  await press('End')
  await page.waitForSelector('[data-chapter="2"] .novel-title')
  ok(true, 'the next chapter follows under the end of this one')
  await wheel(500, 5)
  ok((await barTitle()) === label(2), 'reading on into it, the bar names it')
  await page.waitForTimeout(1200)
  await page.keyboard.press('b')
  await press('PageDown', 5)
  await page.waitForFunction(() => !document.querySelector('.novel-chapter[data-chapter="1"]'), null, { timeout: 5000 })
  ok(true, 'the chapter far above is let go of')
  place = await top()
  await page.waitForTimeout(600)
  await holds('letting go of it')
  // Back up into the chapter that was let go of: it joins above and nothing jumps.
  await press('Home')
  await page.evaluate(() => { window.__jumps = 0; let last = null; const look = () => { const mark = document.querySelector('.novel-chapter[data-chapter="2"] .novel-title')?.getBoundingClientRect().top; if (last !== null && mark < last - 40) window.__jumps++; last = mark; window.__watch = requestAnimationFrame(look) }; look() })
  await wheel(-300, 4)
  await page.waitForSelector('.novel-chapter[data-chapter="1"]')
  await wheel(-300, 6)
  ok((await top()).key === '1' && await page.evaluate(() => { cancelAnimationFrame(window.__watch); return window.__jumps }) === 0, 'scrolling back up, the chapter before is there again and the text does not jump')
  // Window by window from the end of one chapter through the next two.
  await openChapter('light', '1')
  await press('End')
  let walk = await readOn(14, () => press('Space'))
  const jumped = () => (walk.jumps.length ? `, ${walk.jumps.length} jumps: ${walk.jumps[0]}` : '')
  ok(walk.jumps.length === 0 && walk.last.key === '3' && walk.last.n > 50 && walk.letGo >= 1, `read on with Space through two more chapters, the text never goes back (at ${walk.last.key}/${walk.last.n}, ${walk.letGo} let go of${jumped()})`)
  await openChapter('gulf', '1')
  await press('End')
  walk = await readOn(9, () => wheel(120, 6))
  ok(walk.jumps.length === 0 && walk.last.key === '2' && walk.letGo >= 1, `nor with the wheel (at ${walk.last.key}/${walk.last.n}, ${walk.letGo} let go of${jumped()})`)
  await openWork('light')
  ok(await page.locator('[data-testid=novel-work] .chapter-row.is-read').count() === 3, 'every chapter that was read to its end is marked')
  await openWork('gulf')
  ok(await page.locator('#bookmarks .chapter-row').count() === 1, 'B keeps a bookmark')
  await page.click('#bookmarks .bookmark-remove')
  ok(await page.locator('#bookmarks').count() === 0, 'and it can be removed')

  /* ---------- contents and finding ---------- */
  await page.click('[data-testid=novel-work] [data-chapter="1"]')
  await drawn()
  await press('PageDown', 2)
  await page.keyboard.press('c')
  await page.waitForSelector('#novel-contents-dialog[open]')
  await shot(page, 'novel-contents')
  await page.fill('[data-testid=contents-search]', '4')
  await page.waitForSelector('[data-testid=found-chapters]')
  ok(await page.locator('#novel-contents-dialog .chapter-row').count() === 1, 'the contents are searched as one types')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => document.querySelector('#novel-title').textContent === 'الفصل 4')
  await still()
  ok(await page.evaluate(() => document.querySelector('.novel-chapter[data-chapter="4"]').getBoundingClientRect().top) === 0, 'and open the chapter at its beginning')
  await press('n')
  ok((await barTitle()) === label(5), 'N is the next chapter')
  await press('p', 1)
  ok((await barTitle()) === label(4), 'P the one before')
  await page.keyboard.press('c')
  await page.fill('[data-testid=contents-search]', 'الفصل 1')
  await page.click('#novel-contents-dialog [data-chapter="1"]')
  await page.waitForFunction(() => document.querySelector('#novel-title').textContent === 'الفصل 1')
  await page.keyboard.press('Control+f')
  await page.keyboard.type('سفينه قديمه')
  await page.waitForFunction(() => /^1 of \d+$/.test(document.querySelector('[data-testid=find-count]')?.textContent ?? ''))
  const found = await page.textContent('[data-testid=find-count]')
  const lit = () => page.evaluate(() => [...(CSS.highlights.get('novel-here') ?? [])].map((range) => ({ text: range.toString(), y: range.getBoundingClientRect().top })))
  ok((await lit())[0]?.text === 'سفينة قديمة', `words are found however they are typed (${found}), and lit as they stand`)
  await page.keyboard.press('Enter')
  await still()
  const second = await lit()
  ok((await page.textContent('[data-testid=find-count]')).startsWith('2 of') && second[0].y > 60 && second[0].y < 900, 'Enter goes on to the next place')
  await shot(page, 'novel-find')
  await page.keyboard.press('Escape')
  ok(await page.locator('.novel-find').count() === 0 && await page.evaluate(() => CSS.highlights.size) === 0 && await page.locator('#novel').count() === 1, 'Escape closes it and nothing stays lit')

  /* ---------- a chapter of 18,600 paragraphs in a book of 5,000 chapters ---------- */
  await openWork('endless')
  let since = Date.now()
  await page.click('[data-testid=novel-work] [data-chapter="1"]')
  await drawn()
  await still()
  const opened = Date.now() - since
  const nodes = () => page.evaluate(() => document.querySelectorAll('.novel-flow *').length)
  ok(opened < 4000 * SLOW && await nodes() < 2500, `a chapter of ${LONG} paragraphs opens at once (${opened} ms, ${await nodes()} elements on the page)`)
  since = Date.now()
  await press('End')
  ok((await top()).n > LONG - 40 && Date.now() - since < 3000 * SLOW, 'its end is one key away')
  await bars()
  await page.focus('.page-scrubber-input')
  await page.evaluate(() => { const input = document.querySelector('.page-scrubber-input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '50'); input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })) })
  await still()
  place = await top()
  ok(place.n > LONG * 0.45 && place.n < LONG * 0.55 && (await page.textContent('[data-testid=novel-percent]')) === '50%', `the slider goes to the middle (paragraph ${place.n})`)
  await page.evaluate(() => document.querySelector('.novel-viewport').focus())
  // Going back into text that was never on the page: its height was a guess until now.
  const steps = []
  for (let i = 0; i < 12; i++) { await press('PageUp'); steps.push((await top()).n) }
  ok(steps.every((n, i) => i === 0 || (n < steps[i - 1] && steps[i - 1] - n < 40)), `going back through it, no window is skipped and nothing jumps (${steps.join(' ')})`)
  place = await top()
  await page.keyboard.press('+')
  await holds('a larger letter in the middle of it')
  await page.keyboard.press('0')
  // Under a chapter that shrinks by more than there is left to read below.
  await press('n')
  await wheel(-300, 2)
  await page.waitForSelector('.novel-chapter[data-chapter="1"]')
  await wheel(400, 5)
  await inside()
  place = await top()
  for (let i = 0; i < 3; i++) await page.keyboard.press('-')
  ok(place.key === '2', 'the long chapter stands above the next one')
  await holds('smaller letters under a very long chapter')
  await page.keyboard.press('0')
  await holds('and the usual ones again')
  since = Date.now()
  await page.keyboard.press('c')
  await page.waitForSelector('#novel-contents-dialog[open] .chapter-row')
  const contents = Date.now() - since
  ok(contents < 1500 * SLOW && await page.locator('#novel-contents-dialog .chapter-row').count() <= 150, `the contents of 5,000 chapters open at once (${contents} ms)`)
  await page.fill('[data-testid=contents-search]', '4711')
  await page.click('#novel-contents-dialog [data-chapter="4711"]')
  await page.waitForSelector('.novel-trouble')
  ok((await page.textContent('.novel-trouble')).includes('no longer in the book') && await page.locator('.novel-trouble button').count() === 2, 'a chapter that cannot be read says so, and offers another try and the next one')
  ok((await page.textContent('[data-testid=novel-percent]')) === '0%' && (await page.getAttribute('#next', 'title')).includes('4712'), 'the bar speaks of that chapter and leads on from it')
  await shot(page, 'novel-trouble')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(400)
  ok((await page.evaluate(() => window.mangaShelf.loadLibrary())).library.progress.endless.chapterKey === '2', 'and never takes the place of the last one that opened')

  /* ---------- Arabic ---------- */
  await openChapter('light', '1')
  await press('PageDown', 2)
  place = await top()
  // How many paragraphs are Arabic, looked at again and again.
  await page.evaluate(() => { window.__arrived = []; window.__looking = setInterval(() => window.__arrived.push(document.querySelectorAll('.novel-chunk [lang=ar]').length), 40) })
  await page.keyboard.press('t')
  await page.waitForSelector('#translate.is-working')
  await page.waitForFunction((n) => document.querySelector(`.novel-chunk [data-n="${n}"]`)?.lang === 'ar', place.n + 1, { timeout: 15_000 })
  ok(await page.locator('#translate.is-working').count() === 1, 'the first part is there while the rest is still coming, from the paragraph on screen on')
  ok(await page.evaluate(() => document.querySelector('.novel-chunk [data-n="4"]').dir) === 'ltr', 'what is not translated yet keeps its own direction')
  await holds('the Arabic that arrives')
  await page.waitForFunction(() => !document.querySelector('#translate.is-working'), null, { timeout: 30_000 })
  const parts = asked()
  const arrived = [...new Set(await page.evaluate(() => { clearInterval(window.__looking); return window.__arrived }))].filter((some) => some > 0 && some < parts[0].paragraphs)
  ok(arrived.length >= 2, `paragraphs are there as they are written, not when the whole part is (${arrived.join(', ')} of ${parts[0].paragraphs})`)
  ok(parts.length >= 3 && parts.reduce((sum, part) => sum + part.paragraphs, 0) === 180, `a chapter goes in parts (${parts.map((part) => part.paragraphs).join(', ')} paragraphs)`)
  ok(parts.every((part) => !part.leaked) && parts[0].before.length === 0 && parts[1].before.length === 6, 'the text is not on the command line, and the Arabic before a part goes along with it')
  ok(parts[1].names.Salem === 'سالم', 'and so do the names that were found')
  const texts = () => page.evaluate(() => [...document.querySelectorAll('.novel-chapter[data-chapter="1"] [data-n="20"]')].map((entry) => entry.textContent)[0])
  ok((await texts()).startsWith('هذه هي الفقرة رقم 20 من الفصل 1.'), 'every paragraph has its own translation')
  await shot(page, 'novel-arabic')
  place = await top()
  await page.keyboard.press('t')
  ok((await texts()).startsWith('This is paragraph 20'), 'T shows the original at once')
  await holds('the other language')
  await page.keyboard.press('t')
  await holds('and the Arabic again')
  ok(asked().length === parts.length, 'without asking again')
  // The next chapter is prepared once half of this one was read.
  await press('End')
  for (let i = 0; i < 100 && asked().length === parts.length; i++) await page.waitForTimeout(100)
  ok(asked().slice(parts.length).every((part) => part.names.Layan === 'ليان') && asked().length > parts.length, 'the next chapter is translated ahead, with the same names')
  await page.waitForFunction(() => document.querySelector('.novel-chapter[data-chapter="2"] .novel-title')?.textContent.startsWith('الفصل 2'), null, { timeout: 20_000 })
  ok(true, 'and is there in Arabic when the reader comes to it')
  await page.waitForTimeout(900)
  const ahead = asked().length
  await press('PageDown', 2)
  await page.waitForTimeout(700)
  ok(asked().length === ahead, 'only one chapter ahead, and not before half of this one is read')

  // A very long chapter is translated some way ahead of the reader, and no further.
  await openChapter('whole', '1')
  let count = asked().length
  const words = () => asked().slice(count).reduce((sum, part) => sum + part.paragraphs, 0)
  await page.keyboard.press('t')
  await page.waitForFunction(() => document.querySelector('.novel-chapter .novel-title').lang === 'ar' || document.querySelector('.novel-chunk p')?.lang === 'ar', null, { timeout: 15_000 })
  await page.waitForFunction(() => !document.querySelector('#translate.is-working'), null, { timeout: 30_000 })
  const some = words()
  await page.waitForTimeout(2500)
  ok(some > 150 && some < 400 && words() === some, `a chapter as long as a book is translated only some way ahead (${some} of 700 paragraphs)`)
  await press('t')
  ok((await page.evaluate(() => document.querySelector('.novel-chunk p').textContent)).startsWith('The sea'), 'and T still switches to the original')
  await press('t')
  await page.keyboard.press('PageDown')
  await press('PageDown', 9)
  for (let i = 0; i < 80 && words() === some; i++) await page.waitForTimeout(100)
  ok(words() > some, 'reading on brings the next part')
  await page.waitForFunction(() => !document.querySelector('#translate.is-working'), null, { timeout: 30_000 })
  const resting = asked().length
  await bars()
  await page.click('#reader-view')
  await page.click('#translate-again')
  await page.waitForSelector('#translate-note[data-note=working]', { timeout: 3000 })
  for (let i = 0; i < 50 && asked().length < resting + 2; i++) await page.waitForTimeout(100)
  ok(asked().length >= resting + 2 && asked()[resting].before.length === 0, 'such a chapter can be translated again, from the paragraph on screen on')
  count = resting
  await openWork('whole')
  await page.waitForTimeout(2500)
  const left = words()
  await page.waitForTimeout(2500)
  ok(words() === left && left < 700, 'and leaving the reader ends it')

  // An answer that leaves something out is asked for again, once.
  await openChapter('light', '3')
  writeFileSync(SHORT, '1')
  count = asked().length
  await page.keyboard.press('t')
  await page.waitForSelector('#translate.is-working')
  await page.waitForFunction(() => document.querySelector('.novel-chapter[data-chapter="3"] .novel-title')?.textContent.startsWith('الفصل 3') && !document.querySelector('#translate.is-working'), null, { timeout: 15_000 })
  ok(asked().length === count + 2 && asked().at(-1).again, 'an answer with a paragraph missing is asked for once more')
  await bars()
  const hasZed = () => page.evaluate(async () => (await window.mangaShelf.getWorkNames('The Lighthouse', 'ar')).some(({ name }) => name === 'Zed'))
  ok(await hasZed(), 'the second answer brought a name only this chapter has')
  writeFileSync(SHORT, '2')
  count = asked().length
  await page.click('#reader-view')
  await page.click('#translate-again')
  await page.waitForSelector('#translate-note[data-note=failed]', { timeout: 15_000 })
  ok((await page.textContent('#translate-note')).includes('twice') && asked().length === count + 2, 'wrong twice is a plain error, and no third request')
  await shot(page, 'novel-translate-failed')
  writeFileSync(LIMIT, '')
  await page.click('#translate-note button:has-text("Try again")')
  await page.waitForFunction(() => document.querySelector('#translate-note[data-note=failed]')?.textContent.includes('usage limit'), null, { timeout: 15_000 })
  ok((await page.textContent('#translate-note')).includes('What is already translated is kept'), 'a reached limit is explained')
  rmSync(LIMIT)
  await page.click('#translate-note button:has-text("Try again")')
  await page.waitForFunction(() => document.querySelector('.novel-chapter[data-chapter="3"] .novel-title')?.textContent.startsWith('الفصل 3') && !document.querySelector('#translate.is-working'), null, { timeout: 15_000 })
  ok(!(await hasZed()), 'the new translation forgets the name only the old one brought')
  const signs = await page.evaluate(() => {
    const edge = (paragraph) => { const range = document.createRange(); range.selectNodeContents(paragraph); return Math.round(range.getBoundingClientRect().right) }
    const all = [...document.querySelectorAll('.novel-chapter[data-chapter="3"] .novel-chunk p')]
    const line = all.find((paragraph) => paragraph.textContent === '“…”')
    return line && { its: edge(line), others: edge(all[all.indexOf(line) + 1]) }
  })
  ok(signs && near(signs.its, signs.others, 12), `a line of nothing but signs begins where the Arabic lines begin (${signs?.its} and ${signs?.others})`)

  // Names: shown on the novel's page, corrected there, and corrected in what was translated before.
  await openWork('light')
  await page.waitForSelector('[data-testid=names-book] .novel-name')
  ok(await page.locator('.novel-name').count() === 2, 'the names of the work are on its page')
  await page.fill('[aria-label="Salem in Arabic"]', 'سليم')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
  await page.locator('[data-testid=names-book]').scrollIntoViewIfNeeded()
  await shot(page, 'novel-names')
  await page.click('[data-testid=novel-work] [data-chapter="1"]')
  await page.waitForFunction(() => document.querySelector('.novel-chunk [data-n="3"]')?.textContent.includes('صعد سليم'), null, { timeout: 8000 })
  ok(true, 'a name corrected there is corrected in chapters that were translated before')
  const spelled = (name) => page.evaluate((wanted) => [...document.querySelectorAll('.novel-chapter[data-chapter="1"] [data-n]')].filter((entry) => entry.textContent.includes(wanted)).length, name)
  await press('End')
  await page.waitForSelector('[data-chapter="2"] .novel-chunk')
  await page.waitForTimeout(300)
  const joined = [await spelled('سليم'), await spelled('سالم')]
  await openChapter('light', '1')
  await page.waitForTimeout(300)
  const reopened = [await spelled('سليم'), await spelled('سالم')]
  ok(joined[0] > 0 && joined[1] === 0 && reopened[0] > 0 && reopened[1] === 0, `and stays corrected when the next chapter joins, and when it is opened again (${joined} and ${reopened})`)

  // Kept on disk.
  const sent = asked().length
  await app.close()
  await launch()
  await openWork('light')
  await page.click('[data-testid=novel-work] [data-chapter="1"]')
  await page.waitForFunction(() => document.querySelector('.novel-chunk [data-n="3"]')?.lang === 'ar', null, { timeout: 8000 })
  ok(asked().length === sent, 'after a restart the kept translation is shown without asking')
  // The site changed one paragraph: only that one is missing.
  const changed = storyChapter({ number: 1, count: 180 })
  changed.blocks[4] = { k: 'p', t: 'A new sentence stands here now.' }
  writeChapters(NOVELS, { en1: changed })
  await openWork('light')
  await page.click('[data-testid=novel-work] [data-chapter="1"]')
  await page.waitForFunction(() => document.querySelector('.novel-chunk [data-n="3"]')?.lang === 'ar' && [...document.querySelectorAll('.novel-chunk [data-n]')].slice(0, 12).some((entry) => entry.lang !== 'ar'), null, { timeout: 8000 }).catch(() => {})
  ok((await page.evaluate(() => document.querySelector('.novel-chunk [data-n="4"], .novel-chunk [data-n="5"]') && [...document.querySelectorAll('.novel-chunk [data-n]')].slice(0, 12).filter((entry) => entry.lang !== 'ar').map((entry) => entry.textContent))).join() === 'A new sentence stands here now.', 'a text that was changed is noticed, paragraph by paragraph')
  await page.keyboard.press('t')
  await page.waitForFunction(() => document.querySelector('.novel-chunk')?.textContent.includes('بالعربية: A new sentence'), null, { timeout: 15_000 })
  ok(asked().length === sent + 1 && asked().at(-1).paragraphs === 1, 'and only that paragraph is translated')

  /* ---------- reading aloud ---------- */
  /** Voices that say nothing: they report their beginning, and the end when the test says so. */
  const voices = (languages) => page.evaluate((list) => {
    const known = { ar: ['Microsoft Naayf - Arabic (Saudi Arabia)', 'ar-SA'], en: ['Microsoft Zira - English (United States)', 'en-US'], 'en-GB': ['Microsoft Hazel - English (Great Britain)', 'en-GB'] }
    const heard = (window.__heard = [])
    window.__finish = () => { const now = window.__now; window.__now = null; now?.onend?.() }
    window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text } }
    const fake = Object.assign(new EventTarget(), {
      getVoices: () => list.map((id) => ({ name: known[id][0], lang: known[id][1], voiceURI: id, localService: true })),
      cancel: () => { window.__now = null },
      speak: (utterance) => { heard.push({ text: utterance.text, rate: utterance.rate, voice: utterance.voice?.voiceURI }); window.__now = utterance; setTimeout(() => utterance.onstart?.(), 5) }
    })
    Object.defineProperty(window, 'speechSynthesis', { value: fake, configurable: true })
  }, languages)
  const heard = () => page.evaluate(() => window.__heard)
  const finish = async (times = 1) => { for (let i = 0; i < times; i++) { await page.waitForTimeout(30); await page.evaluate(() => window.__finish()) } await page.waitForTimeout(60) }
  const spoken = () => page.evaluate(() => { const [range] = CSS.highlights.get('novel-spoken') ?? []; const box = range?.getBoundingClientRect(); return range ? { text: range.toString(), top: Math.round(box.top), bottom: Math.round(box.bottom) } : null })

  await openWork('gulf')
  await voices(['en'])
  await page.click('[data-testid=novel-work] [data-chapter="4"]')
  await drawn()
  await still()
  await page.keyboard.press('r')
  await page.waitForSelector('[data-testid=no-voice]')
  ok((await page.textContent('[data-testid=no-voice]')).startsWith('Windows has no Arabic voice yet.') && (await heard()).length === 0, 'without an Arabic voice it says so, in words, and does not pretend to read')
  await shot(page, 'novel-no-voice')
  await app.evaluate(({ shell }) => { globalThis.__opened = []; shell.openExternal = async (url) => { globalThis.__opened.push(url) } })
  await page.click('[data-testid=speech-settings]')
  await page.waitForTimeout(200)
  ok((await app.evaluate(() => globalThis.__opened)).join() === 'ms-settings:speech', 'and opens the page of the Windows settings where voices are added')
  // The voice for a language is remembered.
  await openWork('light')
  await voices(['en', 'en-GB', 'ar'])
  await page.click('[data-testid=novel-work] [data-chapter="2"]')
  await drawn()
  if (await page.getAttribute('#translate', 'aria-pressed') === 'true') await page.keyboard.press('t')
  await still()
  await page.keyboard.press('r')
  await page.waitForTimeout(150)
  ok((await heard()).at(-1).voice === 'en' && (await heard()).at(-1).text.startsWith('Chapter 2'), 'an English text is read by an English voice')
  await bars()
  await page.click('#novel-voice')
  await page.click('#novel-voice-panel button:has-text("Hazel")')
  await page.waitForTimeout(100)
  await page.keyboard.press('r')
  await openWork('light')
  await page.click('[data-testid=novel-work] [data-chapter="2"]')
  await drawn()
  await still()
  await page.keyboard.press('r')
  await page.waitForTimeout(150)
  ok((await heard()).at(-1).voice === 'en-GB', 'the voice that was chosen for a language is remembered')
  await page.keyboard.press('r')
  await page.keyboard.press('t')
  await openWork('gulf')
  await voices(['en', 'ar'])
  await page.click('[data-testid=novel-work] [data-chapter="4"]')
  await drawn()
  await still()
  await page.keyboard.press('r')
  await page.waitForSelector('[data-testid=voice-keys]')
  await page.waitForTimeout(100)
  ok((await heard())[0].text === 'الفصل 4: ليلة بلا ريح' && (await heard())[0].voice === 'ar', 'R reads aloud from the paragraph on top, with an Arabic voice')
  ok((await spoken())?.text === 'الفصل 4: ليلة بلا ريح', 'the sentence being read is lit')
  await finish(3)
  ok((await heard()).map(({ text }) => text).slice(1).join('|') === 'كان البحر هادئًا تلك الليلة، هادئًا أكثر مما ينبغي.|صعد سالم درجات المنارة كما يصعدها منذ عشرين سنة: يعدّها في سرّه، ويتوقف عند الدرجة المئة ليسمع الريح.|لم تكن هناك ريح.', 'sentence by sentence, in order')
  await shot(page, 'novel-voice')
  await page.keyboard.press('Space')
  await finish(1)
  const paused = (await heard()).length
  ok(await page.getAttribute('[data-testid=voice-keys]', 'data-state') === 'paused' && (await page.evaluate(() => window.__now)) === null, 'Space pauses')
  await page.waitForTimeout(300)
  await page.keyboard.press('Space')
  await page.waitForTimeout(80)
  ok((await heard()).length === paused + 1 && (await heard()).at(-1).text === 'لم تكن هناك ريح.', 'and goes on with the same sentence')
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(80)
  ok((await heard()).at(-1).text.startsWith('صعد سالم'), 'the arrow back is the sentence before')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await page.waitForTimeout(80)
  ok((await heard()).at(-1).text === '«هل أشعلتَ المصباح؟»', 'the arrow on is the one after')
  await finish(9)
  await still()
  let lamp = await spoken()
  ok(lamp && lamp.top > 60 && lamp.bottom < 800, `the page follows the voice (${lamp?.top} to ${lamp?.bottom})`)
  // A press on a sentence reads from there.
  const point = await page.evaluate(() => { const paragraph = [...document.querySelectorAll('.novel-chunk p')].find((entry) => entry.textContent.startsWith('نظر إليها')); const box = paragraph.getBoundingClientRect(); return { x: box.right - 40, y: box.top + 24 } })
  await page.mouse.click(point.x, point.y)
  await page.waitForTimeout(100)
  ok((await heard()).at(-1).text.startsWith('نظر إليها طويلًا'), 'a press on a sentence reads from there')
  await bars()
  await page.click('#novel-voice')
  await page.click('[data-testid="speed-1.5"]')
  await page.waitForTimeout(100)
  ok((await heard()).at(-1).rate > 1.5, 'faster at once, from the same sentence')
  await page.click('[data-testid=sleep-chapter]')
  ok(!(await quiet()), 'the bar stays while its options are open, although the page follows the voice')
  await shot(page, 'novel-voice-panel')
  for (let i = 0; i < 12 && await page.getAttribute('[data-testid=voice-keys]', 'data-state') === 'playing'; i++) await finish(1)
  ok(await page.getAttribute('[data-testid=voice-keys]', 'data-state') === 'paused' && (await page.textContent('#counter')).includes('timer'), 'the timer stops it at the end of the chapter')
  await page.waitForSelector('.novel-chapter[data-chapter="5"] .novel-title')
  await page.keyboard.press('Space')
  await page.waitForTimeout(150)
  ok((await heard()).at(-1).text === 'الفصل 5: ليلة بلا ريح', 'going on begins the next chapter')
  await page.keyboard.press('r')
  await page.waitForTimeout(150)
  ok(await page.locator('[data-testid=voice-keys]').count() === 0 && await page.evaluate(() => window.__now === null && !CSS.highlights.has('novel-spoken')), 'R ends it')
  // Whoever picks another chapter wants to hear that one.
  await page.keyboard.press('r')
  await finish(2)
  await page.keyboard.press('c')
  await page.click('#novel-contents-dialog [data-chapter="2"]')
  await page.waitForFunction(() => document.querySelector('.novel-chapter[data-chapter="2"] .novel-chunk'))
  await page.waitForTimeout(150)
  ok((await heard()).at(-1).text.startsWith('الفصل 2') && await page.getAttribute('[data-testid=voice-keys]', 'data-state') === 'playing', 'another chapter from the contents is read aloud from its beginning')
  await finish(1)
  await page.keyboard.press('Space')
  await press('n')
  const spokenBefore = (await heard()).length
  ok(await page.getAttribute('[data-testid=voice-keys]', 'data-state') === 'paused' && (await spoken())?.text.startsWith('الفصل 3'), 'while it is paused, N only takes the voice along')
  await page.keyboard.press('Space')
  await page.waitForTimeout(80)
  ok((await heard()).length === spokenBefore + 1 && (await heard()).at(-1).text.startsWith('الفصل 3'), 'and Space goes on there')
  await page.keyboard.press('r')
  await page.evaluate(() => { document.querySelector('.novel-viewport').scrollTop = 0 })

  /* ---------- a novel that is read on a site ---------- */
  await openWork('site')
  ok((await page.locator('.novel-section summary bdi').allTextContents()).join() === 'المجلد 1,المجلد 2' && (await page.textContent('#shelf-count')).includes('2 volumes'), 'its chapters stand under the volumes the site names')
  await page.locator('.novel-section summary').nth(1).click()
  await page.click('[data-testid=novel-work] [data-chapter="3"]', { button: 'right' })
  await page.click('[role=menu] button:has-text("Mark as read up to here")')
  await page.waitForTimeout(150)
  ok(await page.locator('.novel-sections .chapter-row.is-read').count() === 3 && (await page.textContent('#read')).includes('4'), 'a right click marks chapters as read, and the next one is offered')
  await page.click('[data-testid=chapter-more-3]')
  await page.click('[role=menu] button:has-text("Mark as unread")')
  await page.waitForTimeout(150)
  ok(await page.locator('.novel-sections .chapter-row.is-read').count() === 2, 'the button beside a chapter does the same')
  await page.click('#read')
  await page.waitForSelector('.novel-trouble')
  ok(await barTitle() === 'الفصل 3' && (await page.locator('.novel-trouble button').allTextContents()).join() === 'Try again,Next chapter,Find chapter 3 on another site',
    `a site that cannot be reached says so (${(await page.textContent('.novel-trouble p')).trim()}), and where else the chapter may be can be asked`)

  /* ---------- English ---------- */
  const novelsFolder = join(DATA, 'translations', 'novels')
  const keptBefore = existsSync(novelsFolder) ? Object.fromEntries(readdirSync(novelsFolder).map((name) => [name, readFileSync(join(novelsFolder, name), 'utf8')])) : {}
  await page.evaluate(() => window.mangaShelf.setTranslatePrefs({ language: 'en' }))
  await openChapter('gulf', '4')
  ok(await page.evaluate(() => { const article = document.querySelector('.novel-chapter[data-chapter="4"]'); return article?.dir === 'rtl' && document.querySelector('.novel-chunk [data-n="2"]')?.textContent.startsWith('كان البحر') && [...(article?.querySelectorAll('.novel-chunk [data-n]') ?? [])].every((entry) => getComputedStyle(entry).direction === 'rtl' && entry.lang !== 'en') }), 'the Arabic chapter stands right to left before it is translated, every paragraph of it')
  const beforeEnglishAsked = asked().length
  await page.keyboard.press('t')
  await page.waitForSelector('#translate.is-working')
  await page.waitForFunction(() => document.querySelector('.novel-chunk [data-n="2"]')?.lang === 'en', null, { timeout: 15_000 })
  await page.waitForFunction(() => !document.querySelector('#translate.is-working'), null, { timeout: 20_000 })
  const english = await page.evaluate(() => {
    const article = document.querySelector('.novel-chapter[data-chapter="4"]')
    const line = article?.querySelector('.novel-chunk [data-n="2"]')
    return { dir: article?.dir, lang: article?.lang, lineDir: line?.dir, lineLang: line?.lang, shown: line ? getComputedStyle(line).direction : '', text: line?.textContent ?? '', title: article?.querySelector('.novel-title')?.textContent ?? '', allLtr: [...(article?.querySelectorAll('.novel-chunk [data-n]') ?? [])].every((entry) => entry.dir === 'ltr' && entry.lang === 'en') }
  })
  ok(english.dir === 'ltr' && english.lang === 'en' && english.lineDir === 'ltr' && english.lineLang === 'en' && english.shown === 'ltr' && english.allLtr, 'an English novel chapter is shown left to right, every paragraph of it')
  ok(english.text.startsWith('The sea was calm') && english.title === 'Chapter 4: A Night Without Wind', `in English, the heading too (${english.title})`)
  const englishParts = asked().slice(beforeEnglishAsked)
  ok(englishParts.length > 0 && englishParts.every((part) => part.into === 'english'), `the stand-in was asked for English (${englishParts.length} part${englishParts.length > 1 ? 's' : ''})`)
  ok(existsSync(novelsFolder) && readdirSync(novelsFolder).length > Object.keys(keptBefore).length, 'the English translation lies beside the Arabic ones')
  await voices(['en', 'en-GB', 'ar'])
  await page.keyboard.press('r')
  await page.waitForTimeout(200)
  const spokenEnglish = (await heard())[0]
  ok(spokenEnglish?.text === 'Chapter 4: A Night Without Wind' && spokenEnglish.voice?.startsWith('en'), `it is read aloud with an English voice (${spokenEnglish?.voice})`)
  await page.keyboard.press('r')
  await page.waitForTimeout(100)

  // The names of the novel in English, corrected there and corrected in what was translated before.
  await openWork('gulf')
  await page.waitForSelector('[data-testid=names-book] .novel-name')
  ok((await page.textContent('#names-title')) === 'Names in English', 'the names of the novel stand under a heading in English')
  const englishNames = await page.locator('[data-testid=names-book] .novel-name').evaluateAll((rows) => rows.map((row) => `${row.querySelector('bdi').textContent} ${row.querySelector('input').value}`))
  ok(englishNames.includes('سالم Salem') && englishNames.includes('ليان Layan'), `in the English spelling: ${englishNames.join(', ')}`)
  await page.fill('[data-testid=names-book] input[aria-label="سالم in English"]', 'Salim')
  await page.keyboard.press('Enter')
  for (let i = 0; i < 100 && !(await page.evaluate(() => window.mangaShelf.getWorkNames('منارة الخليج', 'en'))).some((entry) => entry.name === 'سالم' && entry.written === 'Salim'); i++) await page.waitForTimeout(100)
  await page.click('[data-testid=novel-work] [data-chapter="4"]')
  await drawn()
  await page.waitForFunction(() => { const chapter = document.querySelector('.novel-chapter[data-chapter="4"]'); const lines = [...(chapter?.querySelectorAll('.novel-chunk [data-n]') ?? [])].map((entry) => entry.textContent); return lines.some((line) => line.includes('Salim')) && !lines.some((line) => line.includes('Salem')) }, null, { timeout: 8000 })
  ok(true, 'a name corrected in the English book is corrected in the chapter that was translated before')

  // Back in Arabic: what was translated before is there, untouched.
  const beforeArabic = asked().length
  await page.evaluate(() => window.mangaShelf.setTranslatePrefs({ language: 'ar' }))
  await openChapter('light', '1')
  await page.waitForFunction(() => document.querySelector('.novel-chapter[data-chapter="1"] .novel-chunk [data-n="3"]')?.textContent.includes('صعد سليم'), null, { timeout: 8000 })
  const back = await page.evaluate(() => {
    const article = document.querySelector('.novel-chapter[data-chapter="1"]')
    const line = article?.querySelector('.novel-chunk [data-n="3"]')
    return { dir: article?.dir, lang: article?.lang, lineLang: line?.lang, shown: line ? getComputedStyle(line).direction : '' }
  })
  ok(back.dir === 'rtl' && back.lang === 'ar' && back.lineLang === 'ar' && back.shown === 'rtl', 'back in Arabic the Arabic translation of the chapter is shown right to left again')
  ok(asked().length === beforeArabic, 'without asking for anything')
  ok(Object.entries(keptBefore).every(([name, text]) => readFileSync(join(novelsFolder, name), 'utf8') === text), 'and every Arabic novel translation on disk is untouched')

  /* ---------- a site that is slow, or does not answer ---------- */
  /** Answers in place of the site, by chapter: `fail`, or after `delay` ms. They change at any time. */
  const site = (answers) => app.evaluate(({ ipcMain }, [how, texts]) => {
    globalThis.__site = how
    if (globalThis.__asked) return
    globalThis.__asked = []
    ipcMain.removeHandler('novel:chapter')
    ipcMain.handle('novel:chapter', async (_event, { url }) => {
      const number = Number(url.at(-1))
      globalThis.__asked.push(number)
      await new Promise((resolve) => setTimeout(resolve, globalThis.__site[number]?.delay ?? 50))
      return globalThis.__site[number]?.fail ? { ok: false, error: 'offline', message: 'The site did not answer.' } : { ok: true, value: texts[number] }
    })
  }, [answers, Object.fromEntries([1, 2, 3, 4].map((n) => [n, storyChapter({ number: n, count: 40, arabic: true })]))])
  const times = (number) => app.evaluate((_electron, wanted) => globalThis.__asked.filter((one) => one === wanted).length, number)
  const openOn = async (key) => {
    await openWork('site')
    await page.evaluate(() => { for (const section of document.querySelectorAll('.novel-section')) section.open = true })
    await page.click(`[data-testid=novel-work] [data-chapter="${key}"]`)
    await drawn()
    await still()
  }
  const topOf = (key) => page.evaluate((wanted) => Math.round(document.querySelector(`.novel-chapter[data-chapter="${wanted}"]`)?.getBoundingClientRect().top ?? NaN), key)
  await site({ 3: { fail: true } })
  await openOn('2')
  await page.waitForTimeout(400)
  ok(await times(3) === 0, 'at the beginning of a chapter the next one is not asked for yet')
  await press('End')
  await page.waitForSelector('.novel-chapter[data-chapter="3"] .novel-trouble')
  const end = await top()
  await press('n')
  await page.waitForSelector('.novel-chapter[data-chapter="3"] .novel-trouble')
  ok(near(await topOf('3'), 0) && await barTitle() === label(3) && await times(3) === 2, 'N asks once more for a chapter that did not come, and shows why it is not there')
  // While the window changes its height, the browser moves the page by itself.
  const tops = []
  for (const size of [[1100, 700], [1600, 1000]]) {
    await app.evaluate(({ BrowserWindow }, [width, height]) => BrowserWindow.getAllWindows()[0].setContentSize(width, height), size)
    await page.waitForTimeout(300)
    tops.push(await topOf('3'))
  }
  ok(tops.every((y) => near(y, 0)), `its name stays on top in a lower window, and in the usual one again (${tops})`)
  await openWork('site')
  await page.waitForTimeout(300)
  const kept = (await page.evaluate(() => window.mangaShelf.loadLibrary())).library.progress.site
  ok(kept?.chapterKey === '2' && kept.page === 40 && end.key === '2', `and leaving there keeps the end of the chapter before (${kept?.chapterKey}/${kept?.page})`)
  await openOn('2')
  await press('End')
  await page.waitForSelector('.novel-chapter[data-chapter="3"] .novel-trouble')
  await site({ 4: { delay: 2500 } })
  await press('n')
  await page.waitForSelector('.novel-chapter[data-chapter="3"] .novel-chunk [data-n]')
  await still()
  ok(near(await topOf('3'), 0), 'when the site answers again, N opens it')
  await press('p')
  await press('PageDown')
  ok(await barTitle() === label(2) && /[1-9]/.test(await page.textContent('[data-testid=novel-percent]')), 'and the bars go along with the reader back to the chapter before')
  // A chapter that takes its time, and somebody who thinks better of it.
  await openOn('3')
  await press('End')
  await press('n')
  ok(near(await topOf('4'), 0) && await page.locator('.novel-chapter[data-chapter="4"] .novel-wait').count() === 1, 'a chapter that is slow shows its name at once')
  await press('p')
  await press('PageDown')
  place = await top()
  await page.waitForSelector('.novel-chapter[data-chapter="4"] .novel-chunk', { timeout: 6000 })
  await holds('a slow chapter that arrives after somebody went back')
  await press('n')
  ok(near(await topOf('4'), 0) && (await top()).key === '4', 'and N opens it then')
  // The chapter before does not answer: it is not asked for with every turn of the wheel.
  await site({ 2: { fail: true } })
  await page.evaluate(() => window.mangaShelf.loadLibrary())
  await openOn('3')
  const wanted = await times(2)
  for (let i = 0; i < 8; i++) { await wheel(-240); await wheel(120) }
  ok(await times(2) - wanted === 1, `a chapter above that does not answer is asked for once, not with every turn of the wheel (${await times(2) - wanted})`)

  /* ---------- taking a novel out ---------- */
  await openWork('endless')
  await page.fill('[data-testid=chapter-search]', 'somewhere')
  ok((await page.textContent('[data-testid=found-chapters]')).includes('4998 chapters found, the first 200 are shown'), 'the page of the novel finds chapters too')
  await openSeriesSettings(page)
  await page.click('#settings-dialog button:has-text("Remove from library")')
  await page.click('#settings-dialog button:has-text("Remove series")')
  await page.waitForTimeout(500)
  ok(await page.locator('[data-focus-key="series-endless"]').count() === 0, 'a novel can be removed, after one question')
} catch (error) {
  ok(false, `stopped: ${error.message.split('\n').slice(0, 3).join(' ')}`)
  await shot(page, 'novel-reader-error').catch(() => {})
} finally {
  await app.close().catch(() => {})
}
ok(errors.length === 0, `no page errors (${errors.join('; ')})`)
