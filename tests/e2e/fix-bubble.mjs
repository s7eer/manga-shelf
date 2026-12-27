// "Fix this bubble": one bubble of a translated page is translated anew by a stand-in for the translator, or written by hand. The pages are made up
// (bubble-pages.mjs), so it is known where every word stands. `node tests/e2e/fix-bubble.mjs pages write` runs only those parts.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { drawPages, from, inStrip } from './bubble-pages.mjs'
import { goHome, launchApp, pageView, ROOT, SHOTS } from './harness.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const nap = (ms) => new Promise((done) => setTimeout(done, ms))
const BASE = resolve(ROOT, '.tmp/fix-bubble'), WORK = join(BASE, 'works', 'Paper Moon'), STRIP = join(BASE, 'works', 'Tall Moon')
const STORY = join(BASE, 'story.json'), MEND = join(BASE, 'mend.json'), LOG = join(BASE, 'asked.jsonl'), LIMIT = join(BASE, 'limit'), OUT = join(BASE, 'signed-out'), OUTBOX = join(BASE, 'outbox')
rmSync(BASE, { recursive: true, force: true })
mkdirSync(OUTBOX, { recursive: true })
const { places, items } = await drawPages(join(WORK, 'Chapter 1'), join(STRIP, 'Chapter 1'))
const story = (more = {}) => writeFileSync(STORY, JSON.stringify({ items, names: [{ name: 'Tokio', arabic: 'توكيو', gender: 'm' }], ...more }))
story()
/** What the translator says to the next bubble: words for these places, seen from the box of the bad line. */
const answers = (bad, ...lines) => writeFileSync(MEND, JSON.stringify({ ms: 900, items: lines.map(([box, arabic]) => ({ box: from(box, bad), arabic })) }))
const asked = () => (existsSync(LOG) ? readFileSync(LOG, 'utf8').trim().split('\n').map((line) => JSON.parse(line).last) : [])
const env = {
  MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_CALENDAR_OFF: '1', MANGA_SHELF_FAKE_CLAUDE: resolve(ROOT, 'tests/fixtures/fake-claude.mjs'),
  MANGA_SHELF_FAKE_CODEX: resolve(ROOT, 'tests/fixtures/fake-codex.mjs'), FAKE_CLAUDE_LOG: LOG, FAKE_CLAUDE_LIMIT: LIMIT, FAKE_CLAUDE_SIGNED_OUT: OUT, FAKE_CLAUDE_STORY: STORY, FAKE_CLAUDE_MEND: MEND, FAKE_CLAUDE_PAGE_MS: '150', MANGA_SHELF_TRANSLATIONS_TO: OUTBOX
}
const errors = []
let app, page

const series = (id, title, rootPath) => ({
  id, title, rootPath, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: Date.now(),
  chapters: [{ key: '1', number: 1, label: 'Chapter 1', file: 'Chapter 1', kind: 'images', variants: [] }]
})
/** The app at a page of one of the two works. */
async function start(userData, { at = 1, strip = false, size = [1600, 1000], settings = {} } = {}) {
  if (!existsSync(join(userData, 'library.json'))) {
    mkdirSync(userData, { recursive: true })
    const works = [series('moon', 'Paper Moon', WORK), series('tall', 'Tall Moon', STRIP)]
    const place = { page: at, variant: null, updatedAt: Date.now(), chapterKey: '1' }
    writeFileSync(join(userData, 'library.json'), JSON.stringify({ version: 1, series: works, progress: { [strip ? 'tall' : 'moon']: place }, read: {}, bookmarks: {}, followed: [], readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 } }))
    writeFileSync(join(userData, 'settings.json'), JSON.stringify({ autoLookupOnline: false, autoUpdate: false, ...settings }))
  }
  ({ app, page } = await launchApp({ userData, env }))
  page.on('pageerror', (error) => errors.push(error.message))
  // The window finds its own size while it opens.
  await page.waitForSelector('#resume')
  let [wide, high] = size
  for (let tries = 0, right = 0; tries < 12 && right < 2; tries++) {
    const [w, h] = await page.evaluate(() => [innerWidth, innerHeight])
    if (w === size[0] && h === size[1]) right++
    else {
      // The frame of the window can be counted in or not.
      if (tries) { wide += size[0] - w; high += size[1] - h }
      await app.evaluate(({ BrowserWindow }, box) => { const window = BrowserWindow.getAllWindows()[0]; window.unmaximize(); window.setContentSize(...box) }, [wide, high])
    }
    await nap(250)
  }
  await page.click('#resume')
  await page.waitForSelector(strip ? '.vpage .page-translate' : '#spread .page-translate', { state: 'attached' })
}
const lettered = () => page.waitForFunction(() => {
  const layers = [...document.querySelectorAll('.page-translate')].filter((layer) => layer.dataset.state !== 'none')
  return layers.length > 0 && layers.every((layer) => layer.dataset.state === 'ready' && layer.querySelector('canvas')) && !document.querySelector('.flip-leaf')
}, null, { timeout: 20_000 })
async function translate() {
  await page.keyboard.press('t')
  await page.waitForFunction(() => document.querySelector('#translate.is-working'), null, { timeout: 10_000 }).catch(() => {})
  await page.waitForFunction(() => !document.querySelector('#translate.is-working') && !document.querySelector('#translate-note'), null, { timeout: 20_000 })
  await lettered()
  await nap(500)
}
/** The window without the controls of the reader and without the mouse on a bubble. */
const quiet = async () => { await page.mouse.move(8, 500); await nap(500) }
const shot = async (name) => page.screenshot({ path: join(SHOTS, `fix-${name}.png`), caret: 'initial' })

/** Where some words stand in the window. */
const on = async ({ page: number, box: [l, t, r, b] }) => {
  const at = await page.locator(`.page-button[data-page="${number}"]`).first().boundingBox()
  return { x: at.x + l * at.width, y: at.y + t * at.height, width: (r - l) * at.width, height: (b - t) * at.height }
}
const middle = ({ x, y, width, height }) => [x + width / 2, y + height / 2]
/** How the bubble with these words looks. */
const looks = async (place) => { const { x, y, width, height } = await on(place); return (await page.screenshot({ clip: { x: Math.max(0, x - 20), y: Math.max(0, y - 12), width: width + 30, height: height + 24 } })).toString('base64') }
const menuAt = async (place, dx = 0, dy = 0) => {
  const [x, y] = middle(await on(place))
  await page.mouse.click(x + dx, y + dy, { button: 'right' })
  await page.waitForSelector('[data-testid=pop-menu]')
  return page.locator('[data-testid=pop-menu] button').allTextContents()
}
const choose = (id) => page.click(`[data-testid=${id}]`)
const marks = () => page.evaluate(() => [...document.querySelectorAll('.mend-mark')].map((mark) => mark.dataset.state))
const isStill = () => page.waitForFunction(() => !document.querySelector('.mend-mark'), null, { timeout: 15_000 })
const said = () => page.locator('[data-testid=notice]').allTextContents()
const noticed = (words) => page.waitForFunction((words) => [...document.querySelectorAll('[data-testid=notice]')].some((one) => one.textContent.includes(words)), words, { timeout: 15_000 })
const press = (words, action) => page.locator('[data-testid=notice]', { hasText: words }).last().locator('[data-testid=notice-action]', { hasText: action }).click()
/** What is kept: the lines of the translation as it came, and the mended ones, page by page. */
const jsonIn = (folder) => (existsSync(folder) ? readdirSync(folder) : []).filter((name) => /^[a-f0-9]{40}\.json$/.test(name)).map((name) => JSON.parse(readFileSync(join(folder, name), 'utf8')))
const came = (data) => jsonIn(join(data, 'translations'))[0]?.pages ?? {}
const mended = (data) => (jsonIn(join(data, 'translations', 'mends'))[0]?.mends ?? []).flatMap((mend) => mend.lines.map(({ text, by }) => `${by} ${text}`))

/* ---------- the parts ---------- */
const GOOD = 'بالتوفيق الليلة يا بطل!'
const parts = {
  /** One press, the moment while it works, the mended bubble, another try, and the way back. */
  async pages() {
    const data = join(BASE, 'data-pages'), { main, forget, small, slept } = places
    await start(data)
    await quiet()
    await page.mouse.click(...middle(await on(main)), { button: 'right' }).catch(() => {})
    ok(!(await page.locator('[data-testid=bubble-fix], [data-testid=page-translate-again]').count()), 'a page without a translation has nothing of this in its menu')
    await page.keyboard.press('Escape')
    await translate()
    await quiet()
    await shot('1-before')
    const pages = await page.getAttribute('#spread', 'data-pages')
    const before = { main: await looks(main), forget: await looks(forget), slept: await looks(slept) }
    const labels = await menuAt(main, 12, 6)
    ok(labels.slice(0, 4).join() === 'Fix this bubble,Write it myself,Translate this page again,Copy picture', `the menu begins with the bubble (${labels.join(', ')})`)
    ok((await marks()).join() === 'meant', 'and a red stroke says which one is meant')
    await nap(300)
    await shot('2-menu')
    const bad = main.box, sent = asked().length
    answers(bad, [bad, GOOD])
    await choose('bubble-fix')
    await page.waitForSelector('.mend-mark[data-state=works]')
    await nap(500)
    ok(await page.getAttribute('#spread', 'data-pages') === pages && await looks(forget) === before.forget, 'nothing covers the page while it works')
    await shot('3-works')
    await noticed('Fixed.')
    await isStill()
    await shot('4-fixed')
    const after = await looks(main)
    ok(after !== before.main && await looks(forget) === before.forget && await looks(slept) === before.slept, 'the bubble has other words, and no other bubble was touched')
    ok(asked().length === sent + 1, 'it was one question')
    ok(mended(data).join() === `ai ${GOOD}` && came(data)[2].some(({ text }) => text.includes('ساقًا')), 'the mended line lies beside the translation, which stays as it came')
    const question = asked().at(-1)
    ok(question.includes('>>> اكسر ساقًا') && question.includes('الجميع هنا') && question.includes('أين القبطان') && question.includes('"Tokio":"توكيو"'), 'the lines round it, the pages beside it and the names go along')

    answers(bad, [bad, 'أبهرهم الليلة يا فتى!'])
    const again = await menuAt(main)
    ok(again.includes('Back to translation'), 'a mended bubble can go back to the translation')
    await choose('bubble-fix')
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=notice]').length > 1)
    await isStill()
    ok(asked().at(-1).includes(`["اكسر ساقًا الليلة يا فتى!","${GOOD}"]`), 'a second try is told both that were not good')
    const second = await looks(main)
    ok(second !== after, 'and says it otherwise')
    await press('Fixed.', 'Undo')
    await page.waitForFunction(() => !document.querySelector('.mend-mark'))
    await nap(600)
    ok(await looks(main) === after && mended(data).join() === `ai ${GOOD}`, 'Undo brings the first try back')
    await menuAt(main)
    await choose('bubble-back')
    await noticed('Back to the translation.')
    await nap(600)
    ok(await looks(main) === before.main && !mended(data).length, 'Back to translation brings the translation back')
    ok(!(await menuAt(main)).includes('Back to translation'), 'and then has nothing more to take back')
    await page.keyboard.press('Escape')
    ok(await page.getAttribute('#spread', 'data-pages') === pages, 'no page was turned by any of this')
    ok(!(await menuAt({ page: 2, box: [0.3, 0.25, 0.32, 0.27] })).includes('Fix this bubble'), 'far from every bubble the menu has none')
    await page.keyboard.press('Escape')
    await app.close()
  },

  /** Two bubbles that were read as one, and one whose old letters were not all taken off. */
  async joined() {
    const data = join(BASE, 'data-joined'), { first, second, white } = places
    await start(data, { at: 3 })
    await translate()
    await quiet()
    const both = items[2][0].box
    await shot('5-joined-before')
    answers(both, [first.box, 'أين القبطان؟'], [second.box, 'على السطح مع الرجال.'])
    const labels = await menuAt({ page: 3, box: both })
    ok(labels[0] === 'Fix this bubble', 'the line that lies over both bubbles is the one that is meant')
    await choose('bubble-fix')
    await noticed('Fixed.')
    await isStill()
    ok(mended(data).join() === 'ai أين القبطان؟,ai على السطح مع الرجال.', 'two bubbles that were one are two')
    await quiet()
    await shot('6-joined-after')
    const bad = items[2][1].box
    answers(bad, [white.box, 'ستصل العاصفة قبل الظهر.'])
    await menuAt({ page: 3, box: bad })
    await choose('bubble-fix')
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=notice]').length > 1)
    await isStill()
    await quiet()
    await shot('7-whitened-after')
    ok(mended(data).length === 3, 'a new box takes the old letters off anew')
    await app.close()
  },

  /** Writing by hand: an ordinary bubble, a tiny one and one at the edge. */
  async write() {
    const data = join(BASE, 'data-write'), { main, small, edge, forget } = places
    await start(data)
    await translate()
    await quiet()
    const pages = await page.getAttribute('#spread', 'data-pages'), sent = asked().length, before = await looks(main)
    const write = async (place) => { await menuAt(place); await choose('bubble-write'); await page.waitForSelector('[data-testid=write-field]') }
    const field = () => page.inputValue('[data-testid=write-field]').then((value) => value.replace(/\s+/g, ' '))
    const boxes = async () => Promise.all(['write-original', 'write-own'].map((id) => page.locator(`[data-testid=${id}]`).boundingBox()))
    const isWhole = ([one, two]) => [one, two].every(({ x, y, width, height }) => x >= -0.5 && y >= -0.5 && x + width <= innerSize[0] + 0.5 && y + height <= innerSize[1] + 0.5) && (one.y + one.height <= two.y || two.y + two.height <= one.y)
    const innerSize = await page.evaluate(() => [innerWidth, innerHeight])

    await write(main)
    await nap(300)
    ok(await field() === 'اكسر ساقًا الليلة يا فتى!', 'the words of the bubble are there to be changed')
    ok(await page.evaluate(() => document.activeElement?.dataset.testid) === 'write-field', 'with the cursor in them')
    ok(isWhole(await boxes()), 'the original stands beside it')
    await shot('8-write-as-it-was')
    await page.keyboard.press('Control+A')
    await page.keyboard.type('بالتوفيق ')
    ok(await page.inputValue('[data-testid=write-field]') === 'بالتوفيق ', 'a space at the end stays while one types')
    await page.keyboard.type('الليلة يا بطل! أرهم من تكون')
    ok(await field() === 'بالتوفيق الليلة يا بطل! أرهم من تكون', `every letter lands where it was typed (${await field()})`)
    ok((await page.inputValue('[data-testid=write-field]')).includes('\n'), 'the rows break as they will in the bubble')
    // Into the middle, over a break.
    for (let i = 0; i < 9; i++) await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('Home')
    await page.keyboard.press('Control+Home')
    await page.keyboard.type('حظا طيبا، ')
    ok(await field() === 'حظا طيبا، بالتوفيق الليلة يا بطل! أرهم من تكون', 'also at the beginning')
    await page.keyboard.press('Control+KeyZ')
    ok((await field()).length < 46, 'Ctrl and Z takes the last letter back')
    await page.keyboard.press('Control+A')
    await page.keyboard.type(GOOD)
    await nap(200)
    await shot('9-write')
    await page.mouse.move(...middle(await on(main)))
    await page.mouse.wheel(0, 360)
    await nap(500)
    ok(await page.getAttribute('#spread', 'data-pages') === pages, 'the wheel turns no page meanwhile')
    await page.keyboard.press('Escape')
    ok(!(await page.locator('[data-testid=write-bubble]').count()) && await page.locator('#reader-back').count() === 1, 'Escape closes it and not the reader')
    await noticed('Your words were not kept.')
    ok(await looks(main) === before && !mended(data).length, 'and the old words stay')
    await press('Your words', 'Bring back')
    await page.waitForSelector('[data-testid=write-field]')
    ok(await field() === GOOD, 'what was typed comes back')
    // The size and the rows are those of the finished bubble.
    await page.evaluate(() => { document.querySelector('[data-testid=write-field]').style.caretColor = 'transparent' })
    const own = (await boxes())[1], clip = { x: Math.ceil(own.x) + 4, y: Math.ceil(own.y) + 4, width: Math.floor(own.width) - 8, height: Math.floor(own.height) - 8 }
    writeFileSync(join(SHOTS, 'fix-write-while.png'), await page.screenshot({ clip }))
    await page.mouse.click(1500, 500)
    await noticed('Fixed.')
    await quiet()
    writeFileSync(join(SHOTS, 'fix-write-done.png'), await page.screenshot({ clip }))
    ok(mended(data).join() === `hand ${GOOD}`, 'a press beside it keeps them')
    ok(await page.getAttribute('#spread', 'data-pages') === pages, 'and turns no page')
    ok(asked().length === sent, 'nobody was asked')
    await shot('10-written')

    await write(small)
    await page.keyboard.press('Control+A')
    await page.keyboard.type('يا لسوء الحظ!')
    await nap(200)
    const tiny = await boxes()
    ok(isWhole(tiny), 'a tiny bubble and its original stand in the window')
    ok(await page.evaluate(() => Number.parseFloat(getComputedStyle(document.querySelector('[data-testid=write-field]')).fontSize)) >= 15, 'and its letters are large enough to be read')
    await shot('11-write-tiny')
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=notice]').length > 0)
    await write(edge)
    await page.keyboard.press('Control+A')
    await page.keyboard.type('يكفي هذا!')
    await nap(200)
    ok(isWhole(await boxes()), 'and so does one at the edge of the page')
    await shot('12-write-edge')
    await page.keyboard.press('Enter')
    await nap(800)
    ok(mended(data).length === 3, 'Enter keeps them')
    await write(forget)
    await page.keyboard.press('Enter')
    await nap(300)
    ok(mended(data).length === 3, 'words that are the same are no mend')
    await quiet()
    await shot('13-all-written')
    await app.close()
  },

  /** Several in a row, pages that are turned meanwhile, a limit in the middle, a sign-in that is missing, an answer without the bubble, and the app closed while it works. */
  async row() {
    const data = join(BASE, 'data-row'), { main, forget, slept, edge } = places
    await start(data)
    await translate()
    await quiet()
    const texts = () => mended(data).length
    // Every answer is for the box of the line that was asked about.
    writeFileSync(MEND, JSON.stringify({ ms: 1200, items: [{ box: [0, 0, 1, 1], arabic: 'كلمات جديدة' }] }))
    const sent = asked().length
    for (const place of [main, forget, slept]) { await menuAt(place); await choose('bubble-fix') }
    ok((await marks()).sort().join() === 'waits,waits,works', 'three bubbles wait in a row, and one of them is being mended')
    await shot('14-row')
    const labels = await menuAt(forget)
    ok(labels[0] === 'Fixing this bubble…' && await page.isDisabled('[data-testid=bubble-fix]'), 'one that waits cannot be asked for twice')
    await page.keyboard.press('Escape')
    const from = await page.getAttribute('#spread', 'data-pages')
    await page.keyboard.press('ArrowLeft')
    await page.waitForFunction((from) => document.querySelector('#spread')?.dataset.pages !== from, from)
    ok(!(await marks()).length, 'pages turn meanwhile')
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=notice]').length === 3, null, { timeout: 15_000 })
    ok(texts() === 3 && asked().length === sent + 3, 'and all three are mended, one question each')
    await page.keyboard.press('ArrowRight')
    await page.waitForFunction((from) => document.querySelector('#spread')?.dataset.pages === from, from)
    await lettered()
    await nap(500)
    await quiet()
    await shot('15-row-done')

    // The limit is reached while the first of two is being mended.
    await menuAt(main)
    await choose('bubble-fix')
    await menuAt(edge)
    await choose('bubble-fix')
    writeFileSync(LIMIT, '')
    await noticed('Your Claude usage limit is reached for now.')
    await isStill()
    ok(asked().length === sent + 4 && (await said()).filter((text) => text.includes('limit')).length === 1, 'at a limit nothing more is asked, and it is said once')
    ok(texts() === 3, 'and the bubbles stay as they were')
    await shot('16-limit')
    rmSync(LIMIT)
    await press('usage limit', 'Try again')
    await page.waitForFunction(() => [...document.querySelectorAll('.mend-mark')].length === 2)
    await isStill()
    ok(texts() === 4 && asked().length === sent + 6, 'Try again mends both of them')

    writeFileSync(MEND, JSON.stringify({ ms: 300, items: [] }))
    const before = await looks(slept)
    await menuAt(slept)
    await choose('bubble-fix')
    await noticed('could not be read. It stays as it was.')
    ok(await looks(slept) === before && texts() === 4, 'an answer without the bubble changes nothing')

    // Closed in the middle: the bubble is as it was, and everything else is kept.
    writeFileSync(MEND, JSON.stringify({ ms: 20_000, items: [] }))
    await menuAt(slept)
    await choose('bubble-fix')
    await page.waitForSelector('.mend-mark[data-state=works]')
    await nap(600)
    const kept = mended(data).join()
    await app.close()
    await start(data)
    await lettered()
    await quiet()
    await shot('23-reopened')
    ok(mended(data).join() === kept && await looks(slept) === before && !(await marks()).length, 'after the app was closed in the middle the bubble is as it was')
    await app.close()
  },

  /** What was mended stays: after "Translate again" of a page and of the chapter, a corrected name, a file for a friend. */
  async stays() {
    const data = join(BASE, 'data-stays'), { main, forget } = places, NAMED = 'بالتوفيق يا توكيو!'
    await start(data)
    await translate()
    await quiet()
    answers(main.box, [main.box, NAMED])
    await menuAt(main)
    await choose('bubble-fix')
    await noticed('Fixed.')
    await isStill()
    await quiet()
    const mine = await looks(main), other = await looks(forget)
    // One page anew: only that one is sent.
    const other2 = items[1].map((one) => ({ box: one.box.map((part, side) => part + (side < 2 ? 0.004 : -0.003)), arabic: `${one.arabic.split(' ')[0]} من جديد` }))
    story({ items: [other2] })
    const sent = asked().length
    await menuAt(main)
    await choose('page-translate-again')
    await page.waitForSelector('#translate.is-working')
    ok(await looks(forget) === other, 'until the new page is there the old one stays')
    await page.waitForFunction(() => !document.querySelector('#translate.is-working'), null, { timeout: 15_000 })
    await lettered()
    await nap(600)
    await quiet()
    ok(asked().length === sent + 1 && asked().at(-1).startsWith('Translate these 1 pages.'), 'one page was sent')
    ok(await looks(main) === mine && await looks(forget) !== other, 'Translate this page again leaves the mended bubble as it is')
    ok(came(data)[2].length === 4 && came(data)[2].every(({ text }) => text.includes('من جديد')) && Object.keys(came(data)).length === 6, 'and the other pages, too')
    await shot('17-page-again')
    // The whole chapter anew.
    story({ items: items.map((lines) => lines.map((one) => ({ ...one, arabic: 'ترجمة أخرى' }))) })
    await pageView(page, '#translate-again')
    await page.waitForFunction(() => document.querySelector('#translate.is-working'))
    await page.waitForFunction(() => !document.querySelector('#translate.is-working'), null, { timeout: 15_000 })
    await lettered()
    await nap(600)
    await quiet()
    ok(await looks(main) === mine && mended(data).join() === `ai ${NAMED}`, 'and so does Translate this chapter again')
    // At a limit the page stays as it is, and trying again does not mean the whole chapter.
    writeFileSync(LIMIT, '')
    await menuAt(main)
    await choose('page-translate-again')
    await page.waitForFunction(() => document.querySelector('#translate-note')?.dataset.note === 'failed', null, { timeout: 15_000 })
    ok(await looks(main) === mine, 'at a limit the page stays as it was')
    rmSync(LIMIT)
    const again = asked().length
    await page.click('#translate-note button:has-text("Try again")')
    await page.waitForFunction(() => !document.querySelector('#translate-note'), null, { timeout: 15_000 })
    ok(asked().length === again + 1 && asked().at(-1).startsWith('Translate these 1 pages.'), 'and Try again asks for this page alone')
    // A name is corrected on the page of the work.
    await goHome(page)
    await page.locator('.series-card:has-text("Paper Moon")').click()
    await page.waitForSelector('[data-testid=names-book]')
    await page.fill('[data-testid=names-book] input[aria-label="Tokio in Arabic"]', 'طوكيو')
    await page.keyboard.press('Enter')
    await nap(600)
    await page.click('[data-chapter="1"]')
    await lettered()
    await nap(500)
    await quiet()
    ok(await looks(main) !== mine && mended(data).join() === `ai ${NAMED}`, 'a corrected name is corrected in the mended line where it is shown, and what is kept stays as it was')
    await shot('18-name')
    ok(await page.evaluate(() => window.mangaShelf.getWorkNames('Paper Moon', 'ar').then((names) => names[0].written)) === 'طوكيو', 'the names book has it')
    // A file for somebody else holds what is shown.
    await pageView(page, '#save-translation')
    await noticed('Saved:')
    const [name] = readdirSync(OUTBOX), file = JSON.parse(readFileSync(join(OUTBOX, name), 'utf8'))
    ok(file.chapters[0].lines['2'].some(({ text }) => text === 'بالتوفيق يا طوكيو!') && !JSON.stringify(file).includes('tried'), 'a saved file has the mended words in their place, and nothing of what was tried')
    await app.close()
    await start(data)
    await lettered()
    await quiet()
    ok(mended(data).join() === `ai ${NAMED}`, 'after a restart it is still there')
    await app.close()
  },

  /** Hands that slip, a window of another size, a page that is left, a sign-in that is missing, the other translator, and a PC in light mode. */
  async slips() {
    const data = join(BASE, 'data-slips'), { main, small, slept, forget } = places
    story()
    await start(data, { settings: { lightMode: 'on' } })
    await translate()
    await quiet()
    const pages = () => page.getAttribute('#spread', 'data-pages'), at = await pages(), isOpen = () => page.locator('[data-testid=write-field]').count().then(Boolean)
    const field = () => page.inputValue('[data-testid=write-field]').then((value) => value.replace(/\s+/g, ' ')), OLD = 'اكسر ساقًا الليلة يا فتى!'
    const write = async (place) => { await menuAt(place); await choose('bubble-write'); await page.waitForSelector('[data-testid=write-field]') }

    // Keys that come before the bubble has opened belong to nobody.
    await menuAt(main)
    await page.evaluate(() => document.querySelector('[data-testid=bubble-write]').click())
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft')
    await page.waitForSelector('[data-testid=write-field]')
    await nap(400)
    ok(await pages() === at, 'keys that are pressed before the bubble is open turn no page')

    // The mouse marks the words and goes too far.
    const own = await page.locator('[data-testid=write-own]').boundingBox(), [x, y] = middle(own)
    await page.mouse.move(x + 20, y)
    await page.mouse.down()
    await page.mouse.move(x - 60, y, { steps: 4 })
    await page.mouse.move(own.x - 80, y + 5, { steps: 4 })
    await page.mouse.up()
    await nap(200)
    ok(await isOpen() && await field() === OLD, 'marking words with the mouse and letting go beside the bubble closes nothing')
    if (!await isOpen()) await write(main)
    await page.mouse.click(...middle(await page.locator('[data-testid=write-original]').boundingBox()))
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('Control+End')
    await page.keyboard.type(' نعم')
    ok(await field() === `${OLD} نعم` && await pages() === at, 'after a press on the original one goes on writing')

    // The window gets another size while somebody writes.
    const resize = (wide, high) => app.evaluate(({ BrowserWindow }, box) => BrowserWindow.getAllWindows()[0].setContentSize(...box), [wide, high]).then(() => nap(900))
    for (const [wide, high] of [[1100, 700], [1600, 1000]]) {
      await resize(wide, high)
      const [a, b] = middle(await on(main)), box = await page.locator('[data-testid=write-own]').boundingBox(), inner = await page.evaluate(() => [innerWidth, innerHeight])
      ok(await field() === `${OLD} نعم` && Math.abs(middle(box)[0] - a) < 14 && Math.abs(middle(box)[1] - b) < 26, `the bubble goes along with its page in a window of ${inner.join(' x ')} (${middle(box).map(Math.round)}, the page has it at ${[a, b].map(Math.round)})`)
      await shot(`24-write-${wide}`)
    }
    await page.keyboard.press('Escape')
    await nap(300)
    ok(!mended(data).length && await pages() === at, 'and Escape still keeps the old words')

    // The original pages show: nothing can be mended there.
    await page.keyboard.press('t')
    await nap(400)
    ok(!(await menuAt(main)).some((label) => /bubble|myself|again/.test(label)), 'over the original page the menu has nothing of this')
    await page.keyboard.press('Escape')
    await page.keyboard.press('t')
    await lettered()

    // A left press on the bubble turns the page, also while it is being mended. The reader is left before the answer comes.
    writeFileSync(MEND, JSON.stringify({ ms: 2500, items: [{ box: [0, 0, 1, 1], arabic: 'كلمات جديدة' }] }))
    await menuAt(main)
    await choose('bubble-fix')
    await page.waitForSelector('.mend-mark[data-state=works]')
    await shot('25-light-works')
    await page.mouse.click(...middle(await on(main)))
    await page.waitForFunction((from) => document.querySelector('#spread')?.dataset.pages !== from, at, { timeout: 5000 }).catch(() => {})
    ok(await pages() !== at, 'a left press on a bubble that is being mended turns the page')
    await goHome(page)
    await noticed('Fixed.')
    ok(mended(data).join() === 'ai كلمات جديدة', 'the answer is kept when the reader was left meanwhile')
    await press('Fixed.', 'Undo')
    await nap(500)
    ok(!mended(data).length, 'and Undo works there, too')

    // Signed out in the middle.
    await page.click('#resume')
    await lettered()
    if (await pages() !== at) { await page.keyboard.press('ArrowRight'); await page.waitForFunction((from) => document.querySelector('#spread')?.dataset.pages === from, at); await lettered() }
    await nap(400)
    writeFileSync(OUT, '')
    writeFileSync(MEND, JSON.stringify({ ms: 100, items: [] }))
    const before = await looks(slept)
    await menuAt(slept)
    await choose('bubble-fix')
    await page.waitForFunction(() => [...document.querySelectorAll('[data-testid=notice-action]')].some((one) => one.textContent === 'Open settings'), null, { timeout: 15_000 })
    await quiet()
    await shot('26-signed-out')
    ok(await looks(slept) === before, `a missing sign-in is said, and the bubble stays (${(await said()).at(-1)})`)
    rmSync(OUT)

    // The other translator.
    await page.evaluate(() => window.mangaShelf.chooseTranslator('chatgpt'))
    await menuAt(slept)
    await choose('bubble-fix')
    await noticed('Fixed.')
    await isStill()
    ok(mended(data).join() === 'ai أصلحها المترجم الثاني' && await looks(slept) !== before, 'the other translator mends it as well')
    await press('Fixed.', 'Undo')
    await nap(500)
    ok(await looks(slept) === before, 'and that can be undone')
    await page.evaluate(() => window.mangaShelf.chooseTranslator('claude'))

    // The keyboard alone.
    await page.mouse.move(8, 60)
    await page.keyboard.press('ContextMenu')
    await page.waitForSelector('[data-testid=pop-menu]')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await page.waitForSelector('[data-testid=write-field]')
    await page.keyboard.press('Control+A')
    await page.keyboard.type('باللوحة وحدها')
    await page.keyboard.press('Enter')
    await nap(700)
    ok(mended(data).join() === 'hand باللوحة وحدها', 'with the keyboard alone a bubble can be written')
    const turned = await pages()
    await page.keyboard.press('ArrowLeft')
    await page.waitForFunction((from) => document.querySelector('#spread')?.dataset.pages !== from, turned, { timeout: 5000 }).catch(() => {})
    ok(await pages() !== turned, 'and then the keys turn pages again')
    await app.close()
  },

  /** Words over a drawing, and words of all lengths in one bubble. */
  async drawing() {
    const data = join(BASE, 'data-drawing'), town = { page: 1, box: [0.12, 0.8, 0.38, 0.86] }
    story({ items: items.map((lines, at) => (at ? lines : [...lines, { box: town.box, arabic: 'المدينة نائمة' }])) })
    await start(data)
    await translate()
    await quiet()
    await menuAt(town)
    await choose('bubble-write')
    await page.waitForSelector('[data-testid=write-field]')
    await page.keyboard.press('Control+A')
    await page.keyboard.type('المدينة لا تنام أبدا')
    await nap(200)
    await shot('27-write-drawing')
    await page.keyboard.press('Enter')
    await noticed('Fixed.')
    await quiet()
    await shot('28-drawing-written')
    const { main } = places
    await menuAt(main)
    await choose('bubble-write')
    await page.waitForSelector('[data-testid=write-field]')
    await page.keyboard.press('Control+A')
    await page.keyboard.insertText('هذا كلام طويل جدا لا ينتهي أبدا. '.repeat(30))
    await nap(400)
    await shot('29-write-long')
    ok((await page.inputValue('[data-testid=write-field]')).length <= 600, 'no more fits into the field than can be kept')
    await page.keyboard.press('Enter')
    await nap(1200)
    ok(mended(data).length === 2, 'and even that is kept')
    await quiet()
    await shot('30-long-written')
    story()
    await app.close()
  },

  /** A strip, the menu key, and a chapter that is read downwards. */
  async strip() {
    const data = join(BASE, 'data-strip'), main = inStrip(places.main)
    story({ strip: items.flatMap((lines, at) => lines.map(({ box, arabic }) => ({ box: inStrip({ page: at + 1, box }).box, arabic }))) })
    await start(data, { strip: true })
    await nap(800)
    await translate()
    const go = async (place) => {
      const { y, height } = await on(place)
      await page.mouse.move(800, 500)
      for (let left = y + height / 2 - 480; Math.abs(left) > 3;) { const step = Math.max(-700, Math.min(700, left)); await page.mouse.wheel(0, step); left -= step; await nap(120) }
      await nap(700)
    }
    await go(main)
    await lettered()
    await quiet()
    await shot('19-strip-before')
    const labels = await menuAt(main)
    ok(labels.slice(0, 4).join() === 'Fix this bubble,Write it myself,Translate this part again,Copy this part', `a strip has it too (${labels.join(', ')})`)
    answers(main.box, [main.box, GOOD])
    await choose('bubble-fix')
    await page.waitForSelector('.mend-mark[data-state=works]')
    await nap(300)
    await shot('20-strip-works')
    await noticed('Fixed.')
    await isStill()
    await quiet()
    await shot('21-strip-after')
    ok(mended(data).join() === `ai ${GOOD}`, 'and it is mended there')
    const [x, y] = middle(await on(main))
    await page.mouse.move(x, y)
    await page.keyboard.press('ContextMenu')
    await page.waitForSelector('[data-testid=pop-menu]')
    ok((await page.locator('[data-testid=pop-menu] button').allTextContents()).includes('Back to translation'), 'the menu key means the bubble under the mouse')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await page.waitForSelector('[data-testid=write-field]')
    await page.keyboard.press('Control+A')
    await page.keyboard.type('حظا موفقا يا بطل!')
    await nap(200)
    await shot('22-strip-write')
    const at = await page.evaluate(() => scrollY + (document.querySelector('.reader-viewport')?.scrollTop ?? 0))
    await page.mouse.wheel(0, 400)
    await nap(300)
    ok(await page.evaluate(() => scrollY + (document.querySelector('.reader-viewport')?.scrollTop ?? 0)) === at, 'the strip stays where it is while somebody writes')
    await page.keyboard.press('Enter')
    await nap(800)
    ok(mended(data).join() === 'hand حظا موفقا يا بطل!', 'words written by hand take the place of those')
    await page.mouse.move(8, 60)
    await page.keyboard.press('ContextMenu')
    await page.waitForSelector('[data-testid=pop-menu]')
    ok((await marks()).join() === 'meant', 'without the mouse on one it means the bubble nearest to the middle')
    await page.keyboard.press('Escape')
    story()
    await app.close()
  }
}

const wanted = process.argv.slice(2)
for (const [name, run] of Object.entries(parts)) {
  if (wanted.length && !wanted.includes(name)) continue
  console.log(`--- ${name}`)
  try {
    await run()
  } catch (error) {
    ok(false, `${name}: ${error.stack}`)
    await shot(`${name}-broken`).catch(() => {})
    await app.close().catch(() => {})
  }
}
ok(!errors.length, `no page errors (${errors.join('; ')})`)
