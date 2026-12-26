// Home in the cases its first design did not think of: a manhwa whose cover is the first piece of its strip, two chapter
// numbers side by side, a long number beside a name, long names among the new chapters, a library nobody has read in yet,
// small windows, novels without a picture, a Japanese name. AniList's wide pictures are drawn here.
// `node tests/e2e/home-care.mjs numbers` runs one part.
import { createServer } from 'node:http'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { drawPng, makePng, makeZip } from './fixtures.mjs'
import { launchApp, ROOT, shot } from './harness.mjs'
import { HAZELWOOD } from './made-up-sites.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const nap = (ms) => new Promise((done) => setTimeout(done, ms))
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => from + index)
const BASE = resolve(ROOT, '.tmp/home-care')
rmSync(BASE, { recursive: true, force: true })

/* ---------- works and pictures ---------- */
/** A wide picture, calm but for one busy place: `face` is where, 0 to 100. */
const banner = (face) => drawPng(950, 200, (x, y) => (Math.abs(x - face * 9.5) < 60 && y > 30 && y < 170 ? ((x + y) % 3 ? [236, 190, 160] : [30, 20, 20]) : [30, 110, 90]))
const server = createServer((request, response) => {
  const face = Number(/banner\/(\d+)-/.exec(request.url)?.[1] ?? NaN)
  if (Number.isNaN(face)) { response.statusCode = 404; response.end(); return }
  response.setHeader('Content-Type', 'image/png')
  response.end(banner(face))
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const HOUR = 3_600_000, now = Date.now()
const art = (face) => ({ anilist: { id: 1000 + face, title: 'x', romaji: null, english: null, native: null, synonyms: [], description: null, genres: [], tags: [], staff: [], startYear: null, status: null, chapters: null, volumes: null, averageScore: null, siteUrl: `https://anilist.co/manga/${1000 + face}`, coverUrl: null, updatedAt: now, confidence: 100, more: { country: 'JP', bannerUrl: `https://s4.anilist.co/file/anilistcdn/media/manga/banner/${face}-test.png`, color: null, strip: false, alike: [] } } })
const pages = new Map()
const cbz = (width, height) => {
  const key = `${width} ${height}`
  if (!pages.has(key)) pages.set(key, makeZip(range(1, 9).map((n) => ({ name: `${n}.png`, data: makePng(width, height, [40 + n * 20, 90, 200 - n * 15]) }))))
  return pages.get(key)
}
/** A work whose chapters begin at `first`. */
function work(id, title, first, { shape = [300, 450], text = false, ...more } = {}) {
  const rootPath = join(BASE, 'books', id)
  mkdirSync(rootPath, { recursive: true })
  const chapters = range(first, first + 2).map((n) => {
    const file = `Chapter ${n}.${text ? 'txt' : 'cbz'}`
    writeFileSync(join(rootPath, file), text ? `Chapter ${n}\n\nIt rained.\n\nIt rained again.` : cbz(...shape))
    return { key: String(n), number: n, label: `Chapter ${n}`, file: text ? `${file}#1` : file, kind: text ? 'text' : 'zip', pageCount: 9, widePages: [], variants: [] }
  })
  return { id, title, rootPath, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', chapters, addedAt: now - 90 * 24 * HOUR, ...more }
}
const at = (chapterKey, page, hours) => ({ chapterKey: String(chapterKey), page, variant: null, updatedAt: now - hours * HOUR })

/* ---------- the app ---------- */
const errors = []
let running = null
async function open(name, series, progress, more = {}) {
  const userData = join(BASE, `userdata-${name}`)
  mkdirSync(userData, { recursive: true })
  writeFileSync(join(userData, 'library.json'), JSON.stringify({ version: 1, series, progress, read: {}, bookmarks: {}, readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 }, followed: [], news: [], ...more }))
  writeFileSync(join(userData, 'settings.json'), JSON.stringify({ autoLookupOnline: false, autoUpdate: false, enhanceWhileReading: false }))
  const { app, page } = await launchApp({ userData, sites: [HAZELWOOD], env: { MANGA_SHELF_FAKE_SITE: `http://127.0.0.1:${server.address().port}`, MANGA_SHELF_WATCH: 'off', MANGA_SHELF_SOURCES_OFF: '1' } })
  running = app
  page.on('pageerror', (error) => errors.push(error.message))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.waitForSelector('.lead')
  const size = async (width, height) => {
    await app.evaluate(({ BrowserWindow }, box) => { const window = BrowserWindow.getAllWindows()[0]; window.unmaximize(); window.setContentSize(...box) }, [width, height])
    await nap(400)
  }
  await size(1366, 728)
  await nap(1200)
  return { page, size, close: async () => { running = null; await app.close() } }
}
const parts = []
const part = (name, run) => parts.push([name, run])

part('numbers', async () => {
  const works = [work('a', 'Silver Road', 12, art(27)), work('b', 'Copper Gate', 73, art(41)), work('c', 'Paper Moon', 5, art(48)), work('d', 'Iron Tower', 9, art(62)), work('e', 'Ash Garden', 48, art(85))]
  const { page, size, close } = await open('numbers', works, { a: at(12, 4, 3), b: at(73, 3, 20), c: at(5, 9, 30), d: at(9, 9, 40), e: at(48, 9, 50) })
  for (const [width, height] of [[1100, 720], [1366, 728], [1920, 1040]]) {
    await size(width, height)
    const { beside, count } = await page.evaluate(() => {
      const all = [...document.querySelectorAll('.tile .pic-no')].map((one) => {
        const pic = one.closest('.pic').getBoundingClientRect(), words = document.createRange()
        words.selectNodeContents(one)
        const { width } = words.getBoundingClientRect()
        const [left, right] = one.closest('.tile').matches('.is-flipped') ? [pic.right - width, pic.right] : [pic.left, pic.left + width]
        return { no: one.textContent, left, right, top: pic.top, bottom: pic.bottom }
      })
      const beside = all.flatMap((a) => all.filter((b) => a !== b && b.left >= a.right - 4 && b.left - a.right < 60 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 10).map((b) => `${a.no}|${b.no}`))
      return { beside, count: all.length }
    })
    ok(count === 4 && !beside.length, `at ${width} px no two numbers are read as one (${beside.join() || `${count} numbers`})`)
  }
  await size(1366, 728)
  await shot(page, 'home-care-numbers')
  await close()
})

part('names', async () => {
  const works = [work('a', 'Silver Road', 12, art(27)), work('b', 'One Harbour', 848, art(41)), work('c', 'Vinland', 173, art(48)), work('d', 'Iron Tower', 38, art(62))]
  const { page, size, close } = await open('names', works, { a: at(12, 4, 3), b: at(848, 4, 20), c: at(173, 9, 30), d: at(38, 9, 40) })
  for (const width of [960, 1280, 1366, 1920]) {
    await size(width, 760)
    const { shown, title } = await page.evaluate(() => { const name = document.querySelector('.tile.is-large .cap strong'); return { shown: Math.round(name.clientWidth / name.scrollWidth * 100), title: name.textContent } })
    ok(shown >= 99, `at ${width} px the name beside 848 is there: ${title}, ${shown} %`)
  }
  await close()
  const long = '月の下で猫と暮らすことになった元騎士の静かな日常と長い旅の記録について'
  const other = await open('japanese', [work('j', long, 1, art(27))], { j: at(1, 2, 3) })
  const lead = await other.page.evaluate(() => ({ size: parseFloat(getComputedStyle(document.querySelector('.lead-name')).fontSize), lines: [...document.querySelectorAll('.lead-name span')].map((line) => line.textContent.trim()) }))
  ok(lead.size >= 26 && lead.lines.length > 1 && lead.lines.join('') === long, `a Japanese name stands on ${lead.lines.length} lines in letters of ${Math.round(lead.size)} px`)
  await other.close()
})

part('news', async () => {
  const titles = ['The Last Lighthouse Keeper of the Northern Sea', 'حارس البحر الأخير', 'Return of the Mount Tea Sect']
  const url = (n) => `https://hazelwood.example/manga/w${n}/`
  const news = titles.map((workTitle, n) => ({ sourceId: 'hazelwood', work: url(n), workTitle, thumbnail: null, url: `${url(n)}1/`, title: `Chapter ${100 + n}`, seenAt: now - (n + 1) * HOUR }))
  const followed = titles.map((title, n) => ({ sourceId: 'hazelwood', url: url(n), title, thumbnail: null, followedAt: now - 1e9, checkedAt: now, kind: 'manga' }))
  const { page, size, close } = await open('news', [work('a', 'Silver Road', 12, art(27)), work('b', 'Copper Gate', 73, art(41))], { a: at(12, 4, 3), b: at(73, 3, 20) }, { news, followed })
  for (const width of [1100, 1366, 1920]) {
    await size(width, 760)
    const names = await page.evaluate(() => [...document.querySelectorAll('.came strong')].map((name) => ({
      whole: name.scrollWidth <= name.clientWidth + 1 && name.scrollHeight <= name.clientHeight + 1, lines: Math.round(name.clientHeight / parseFloat(getComputedStyle(name).lineHeight))
    })))
    ok(names.length === 3 && names[1].whole && names[2].whole && names[0].lines === 2, `at ${width} px a name of 28 letters among three new chapters is whole, and one of 46 has two lines (${names.map(({ whole, lines }) => `${lines}${whole ? '' : ', cut'}`).join(' | ')})`)
  }
  await size(1366, 728)
  await shot(page, 'home-care-news')
  await close()
})

part('beginner', async () => {
  const works = range(1, 12).map((n) => work(`k${n}`, `Copper Gate ${n}`, 1, art((n * 17) % 90 + 5)))
  const { page, size, close } = await open('beginner', works, { k1: at(1, 3, 1) })
  for (const [width, height] of [[1100, 720], [1366, 728], [2200, 1200]]) {
    await size(width, height)
    const covered = await page.evaluate(() => ['.library-find', '#library-sort', '#add'].filter((selector) => {
      const element = document.querySelector(selector), box = element.getBoundingClientRect()
      return [[0.1, 0.2], [0.5, 0.5], [0.9, 0.2]].some(([x, y]) => { const top = document.elementFromPoint(box.left + box.width * x, box.top + box.height * y); return !!top && !element.contains(top) && !top.contains(element) })
    }))
    const { foot, field } = await page.evaluate(() => ({ foot: Math.round(document.querySelector('.hero-book-board').getBoundingClientRect().bottom), field: Math.round(document.querySelector('.library-find').getBoundingClientRect().top) }))
    ok(!covered.length && foot <= field, `at ${width} px the open book ends above the search field (${foot} < ${field}${covered.length ? `, covered: ${covered.join()}` : ''})`)
  }
  await size(1366, 728)
  await shot(page, 'home-care-beginner')
  await close()
})

part('small', async () => {
  const works = [work('a', 'Silver Road', 141, art(27)), work('b', 'Iron Tower', 6, art(41)), work('c', 'Lanterns', 7, art(62))]
  const { page, size, close } = await open('small', works, { a: at(141, 4, 3), b: at(6, 3, 20), c: at(7, 2, 30) })
  for (const width of [720, 780, 820, 900, 960]) {
    await size(width, 600)
    const { on, cut, inside } = await page.evaluate(() => {
      const book = [...document.querySelectorAll('.hero-leaf, .hero-book-board')].map((one) => one.getBoundingClientRect())
      const left = Math.min(...book.map((box) => box.left)), foot = Math.max(...book.map((box) => box.bottom))
      const words = [...document.querySelectorAll('.lead-go b, #hero-when')].filter((one) => one.checkVisibility()).map((one) => { const words = document.createRange(); words.selectNodeContents(one); return Math.min(one.getBoundingClientRect().right, words.getBoundingClientRect().right) })
      const lead = document.querySelector('.lead').getBoundingClientRect(), wall = document.querySelector('.wall .pic').getBoundingClientRect()
      return { on: Math.round(Math.max(...words) - left), cut: Math.round(foot - wall.top), inside: document.querySelector('.lead-go').getBoundingClientRect().bottom <= Math.max(lead.bottom, wall.top) }
    })
    ok(on <= 0 && inside, `at ${width} px the words beside Resume end before the book (${-on} px)`)
    if (width <= 860) ok(cut <= 2, `and the first picture begins under its foot (${-cut} px)`)
  }
  await size(720, 600)
  await shot(page, 'home-care-small')
  await close()
})

part('covers', async () => {
  const novel = (id, title) => work(id, title, 1, { text: true, readingDirection: 'ltr', workKind: { kind: 'novel', from: 'file' } })
  const titles = ['Overlord', "Omniscient Reader's Viewpoint", 'That Time I Got Reincarnated as a Slime', 'I Was Thrown Out of the Guild for Being Too Kind, So I Opened a Small Tea House', 'حكاية الفتى الذي عبر البحر الطويل وحده']
  const works = [work('a', 'Regressed Baker', 1, { shape: [400, 6000] }), work('b', 'Silver Road', 1), ...titles.map((title, index) => novel(`n${index}`, title))]
  const { page, size, close } = await open('covers', works, Object.fromEntries(works.map(({ id }, index) => [id, at(1, 2, 2 + index * 30)])))
  for (const [width, height] of [[820, 700], [1366, 860], [2560, 1370]]) {
    await size(width, height)
    await page.evaluate(() => document.querySelector('.library').scrollIntoView())
    await nap(500)
    const { tall, printed } = await page.evaluate(() => ({
      tall: [...document.querySelectorAll('.tome:has(.cover-art) .tome-book')].map((book) => { const { width, height } = book.getBoundingClientRect(); return height / width }),
      printed: [...document.querySelectorAll('.work-blank.is-printed')].map((one) => {
        const cover = one.closest('.work-cover').getBoundingClientRect(), words = document.createRange()
        words.selectNodeContents(one)
        const box = words.getBoundingClientRect()
        return { text: [...one.children].map((line) => line.textContent).join(' '), out: Math.round(Math.max(cover.top - box.top, box.bottom - cover.bottom, cover.left - box.left, box.right - cover.right)) }
      })
    }))
    ok(tall.length === 2 && tall.every((ratio) => ratio < 1.6), `at ${width} px the first piece of a strip stands in the shape of a book (${tall.map((ratio) => ratio.toFixed(2)).join(', ')})`)
    ok(printed.length === titles.length && printed.every(({ text, out }) => out <= 0 && titles.includes(text)), `and the whole name of every novel is on its cover, with no word broken (${printed.filter(({ text, out }) => out > 0 || !titles.includes(text)).map(({ text, out }) => `${text}: ${out} px out`).join('; ') || `${printed.length} names`})`)
  }
  await size(1366, 860)
  await page.evaluate(() => document.querySelector('.library').scrollIntoView())
  await shot(page, 'home-care-covers')
  await close()
})

/* ---------- run ---------- */
const wanted = process.argv.slice(2)
for (const [name, run] of parts) {
  if (wanted.length && !wanted.includes(name)) continue
  console.log(`-- ${name}`)
  try { await run() } catch (error) { ok(false, `${name} stopped: ${error.message.split('\n')[0]}`) }
  if (running) { await running.close().catch(() => {}); running = null }
}
server.close()
ok(errors.length === 0, `no errors in the window${errors.length ? `: ${errors[0]}` : ''}`)
