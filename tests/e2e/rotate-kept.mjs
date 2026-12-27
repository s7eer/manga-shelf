// More about turned pages: a page still loading, and other views.
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { WORDS, scan, turned } from './corner-pages.mjs'
import { drawPng } from './fixtures.mjs'
import { goHome, launchApp, ROOT } from './harness.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const nap = (ms) => new Promise((done) => setTimeout(done, ms))
const BASE = resolve(ROOT, '.tmp/rotate-kept')
rmSync(BASE, { recursive: true, force: true })
mkdirSync(BASE, { recursive: true })
const W = 1200, H = 1800
const tall = drawPng(W, H, (x, y) => (y < 200 && x < 200 ? [220, 50, 40] : y > H - 200 && x < 200 ? [40, 90, 210] : [230, 226, 216]))
const server = createServer(async (request, response) => {
  const { pathname } = new URL(request.url, 'https://fake-site.com')
  const html = (body) => { response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); response.end(`<html><head><meta property="og:site_name" content="Fake Site"></head><body>${body}</body></html>`) }
  if (pathname.startsWith('/scans/')) {
    const turnPage = pathname.match(/^\/scans\/turn\/(\d+)\.png$/)
    await nap(turnPage ? (Number(turnPage[1]) >= 3 ? 1200 : 0) : 4000)
    response.writeHead(200, { 'content-type': 'image/png' })
    return response.end(tall)
  }
  if (pathname === '/') return html('<div><a href="/comic/slow/"><img src="/covers/1.png" alt="slow"><h3><a href="/comic/slow/">Slow</a></h3></div><div><a href="/comic/turn/"><img src="/covers/1.png" alt="turn"><h3><a href="/comic/turn/">Turn</a></h3></div>')
  if (pathname === '/comic/slow/') return html('<div><img src="/covers/1.png" alt="Slow"><h1>Slow</h1></div><ul><li><a href="/comic/slow/chapter-1/">Chapter 1</a></li></ul>')
  if (pathname === '/comic/slow/chapter-1/') return html('<h1>Slow</h1><div>' + [1, 2].map((page) => `<p><img src="/scans/slow/${page}.png"></p>`).join('') + '</div>')
  if (pathname === '/comic/turn/') return html('<div><img src="/covers/1.png" alt="Turn"><h1>Turn</h1></div><ul><li><a href="/comic/turn/chapter-1/">Chapter 1</a></li></ul>')
  if (pathname === '/comic/turn/chapter-1/') return html('<h1>Turn</h1><div>' + range(1, 4).map((page) => `<p><img src="/scans/turn/${page}.png"></p>`).join('') + '</div>')
  if (pathname.startsWith('/covers/')) { response.writeHead(200, { 'content-type': 'image/png' }); return response.end(tall) }
  response.writeHead(404); response.end('no')
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))

const SITE = { id: 'custom:fake-site.com', name: 'Fake Site', baseUrl: 'https://fake-site.com', language: 'en', recipe: { render: [], works: 'comic/*', list: '/?page={n}', search: null } }
const series = {
  id: 'slow', title: 'Slow', rootPath: 'https://fake-site.com/comic/slow/', volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1,
  chapters: [{ key: '1', number: 1, label: 'Chapter 1', file: 'https://fake-site.com/comic/slow/chapter-1/', variants: [], pageCount: 2, widePages: [], turned: '11' }],
  web: { sourceId: 'custom:fake-site.com', url: 'https://fake-site.com/comic/slow/', thumbnail: null, shelved: true, checkedAt: Date.now() }
}
const turnSeries = {
  id: 'turn', title: 'Turn', rootPath: 'https://fake-site.com/comic/turn/', volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1,
  chapters: [{ key: '1', number: 1, label: 'Chapter 1', file: 'https://fake-site.com/comic/turn/chapter-1/', variants: [], pageCount: 4, widePages: [] }],
  web: { sourceId: 'custom:fake-site.com', url: 'https://fake-site.com/comic/turn/', thumbnail: null, shelved: true, checkedAt: Date.now() }
}

async function open(work = series) {
  const userData = join(BASE, `data-${work.id}`)
  mkdirSync(userData, { recursive: true })
  writeFileSync(join(userData, 'library.json'), JSON.stringify({ version: 1, series: [work], progress: { [work.id]: { chapterKey: '1', page: 1, variant: null, updatedAt: Date.now() } }, read: {}, bookmarks: {}, followed: [], readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 } }))
  writeFileSync(join(userData, 'settings.json'), JSON.stringify({ autoLookupOnline: false, autoUpdate: false }))
  writeFileSync(join(userData, 'sites.json'), JSON.stringify({ version: 1, sites: [SITE] }))
  const { app, page } = await launchApp({ userData, env: {
    MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_CALENDAR_OFF: '1', MANGA_SHELF_FAKE_SITE: `http://127.0.0.1:${server.address().port}`,
    MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0'
  } })
  await page.waitForSelector('#resume', { timeout: 20_000 })
  await page.click('#resume')
  await page.waitForSelector('.source-reader', { timeout: 20_000 })
  return { app, page }
}

const range = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => from + index)
void range

/** A work of pictures in a folder of its own, with the turns it is kept with. */
function fileWork(id, turned) {
  const rootPath = join(BASE, id)
  const folder = join(rootPath, 'Chapter 1')
  mkdirSync(folder, { recursive: true })
  for (const page of range(1, 4)) writeFileSync(join(folder, `${String(page).padStart(3, '0')}.png`), scan(0))
  return {
    id, title: 'Letters', rootPath, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1,
    chapters: [{ key: '1', number: 1, label: 'Chapter 1', file: 'Chapter 1', kind: 'images', variants: [], pageCount: 4, widePages: [], ...(turned ? { turned } : {}) }]
  }
}

let running = null
const parts = []
const part = (name, run) => parts.push([name, run])
part('loading', async () => {
  const { app, page } = await open()
  running = app
  await page.waitForSelector('#spread .page-button[data-page="1"]', { timeout: 4000 })
  const shape = await page.evaluate(() => { const box = document.querySelector('#spread .page-button[data-page="1"]').getBoundingClientRect(); return { width: box.width, height: box.height } })
  ok(shape.width > shape.height, `a page saved on its side has its wide shape while loading (${Math.round(shape.width)} x ${Math.round(shape.height)})`)
  await app.close()
  running = null
})

part('pending', async () => {
  const { app, page } = await open(turnSeries)
  running = app
  await page.waitForFunction(() => [...document.querySelectorAll('#spread .page-button img')].filter((image) => image.complete && image.naturalWidth > 0).length >= 2, null, { timeout: 15_000 })
  await page.locator('#spread .page-button[data-page="1"]').hover()
  await page.keyboard.press('ArrowLeft')
  await nap(150)
  await page.keyboard.press('r')
  await page.waitForFunction(() => (document.querySelector('#spread')?.dataset.pages ?? '').includes('3'), null, { timeout: 10_000 })
  await nap(300)
  const after = await page.evaluate(() => document.querySelector('#spread')?.dataset.pages ?? null)
  ok(after === '2,3', `a page turned while the next one was on its way lies with its new neighbours (${after})`)
  await app.close()
  running = null
})

part('keys', async () => {
  const { app, page } = await open(turnSeries)
  running = app
  const loaded = await page.waitForFunction(() => [...document.querySelectorAll('#spread .page-button img')].filter((image) => image.complete && image.naturalWidth > 0).length >= 2, null, { timeout: 5000 }).then(() => true, () => false)
  if (!loaded) {
    const info = await page.evaluate(() => ({ text: document.body.innerText.slice(0, 300), spread: !!document.querySelector('#spread'), boxes: document.querySelectorAll('#spread .page-button').length, imgs: [...document.querySelectorAll('#spread img')].map((image) => [image.src, image.complete, image.naturalWidth]), loading: document.querySelectorAll('.is-loading').length, error: document.querySelector('[data-testid=reader-error]')?.textContent ?? null }))
    console.log(JSON.stringify(info))
  }
  ok(loaded, 'keys: the chapter shows its pages')
  await page.mouse.move(4, 470)
  await nap(700)
  const before = await page.evaluate(() => ({ pages: document.querySelector('#spread')?.dataset.pages ?? null, spread: !!document.querySelector('#spread'), boxes: [...document.querySelectorAll('#spread .page-button')].map((box) => box.dataset.page), source: !!document.querySelector('.source-reader') }))
  await page.evaluate(() => { window.__marker = 1 })
  await page.keyboard.press('Control+r')
  await nap(500)
  ok(await page.evaluate(() => window.__marker === 1), 'Ctrl and R does not reload the window')
  const after = await page.evaluate(() => ({ pages: document.querySelector('#spread')?.dataset.pages ?? null, spread: !!document.querySelector('#spread') }))
  ok(before.pages === '1,2' && after.pages === before.pages, `Ctrl and R does not turn a page (${JSON.stringify(before)} -> ${JSON.stringify(after)})`)
  await page.keyboard.press('ContextMenu')
  const menu = await page.waitForSelector('[data-testid=pop-menu]', { timeout: 1500 }).then(() => true, () => false)
  ok(menu, 'the menu key opens the menu of the page')
  if (menu) await page.keyboard.press('Escape')
  await page.evaluate(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', code: 'KeyR', repeat: true, bubbles: true })) })
  await nap(250)
  ok(await page.evaluate(() => document.querySelector('#spread')?.dataset.pages) === '1,2', 'a key that repeats does not turn a page again')
  await page.evaluate(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ق', code: 'KeyR', bubbles: true })) })
  await nap(350)
  ok(await page.evaluate(() => document.querySelector('#spread')?.dataset.pages) === '1', 'R on the Arabic layout turns the page')
  await app.close()
  running = null
})

part('mend', async () => {
  const STORY = join(BASE, 'story-mend.json')
  const MEND = join(BASE, 'mend.json')
  const workData = fileWork('letters-mend', '1000')
  const seen = turned(WORDS, 1)
  writeFileSync(STORY, JSON.stringify({ items: range(1, 4).map((number) => [{ box: number === 1 ? seen : WORDS, arabic: 'أين القبطان الآن؟' }]), names: [] }))
  writeFileSync(MEND, JSON.stringify({ ms: 150, items: [{ box: [0, 0, 1, 1], arabic: 'أصلحت هذه الجملة' }] }))
  const userData = join(BASE, 'data-mend')
  mkdirSync(userData, { recursive: true })
  writeFileSync(join(userData, 'library.json'), JSON.stringify({ version: 1, series: [workData], progress: { 'letters-mend': { chapterKey: '1', page: 1, variant: null, updatedAt: Date.now() } }, read: {}, bookmarks: {}, followed: [], readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 } }))
  writeFileSync(join(userData, 'settings.json'), JSON.stringify({ autoLookupOnline: false, autoUpdate: false }))
  const { app, page } = await launchApp({ userData, env: {
    MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_CALENDAR_OFF: '1',
    MANGA_SHELF_FAKE_CLAUDE: resolve(ROOT, 'tests/fixtures/fake-claude.mjs'), MANGA_SHELF_FAKE_CODEX: resolve(ROOT, 'tests/fixtures/fake-codex.mjs'),
    FAKE_CLAUDE_STORY: STORY, FAKE_CLAUDE_MEND: MEND, FAKE_CLAUDE_PAGE_MS: '20'
  } })
  running = app
  await page.waitForSelector('#resume', { timeout: 20_000 })
  await page.click('#resume')
  await page.waitForSelector('#spread .page-button[data-page="1"] canvas', { timeout: 20_000 })
  await page.keyboard.press('t')
  await page.waitForFunction(() => document.querySelector('#spread .page-translate[data-page="1"] canvas') && !document.querySelector('#translate.is-working') && !document.querySelector('#translate-note'), null, { timeout: 20_000 })
  const box = await page.evaluate(() => { const page = document.querySelector('#spread .page-button[data-page="1"]').getBoundingClientRect(); const tr = document.querySelector('#spread .page-translate[data-page="1"] canvas').getBoundingClientRect(); return { left: page.left, top: page.top, width: page.width, height: page.height, tr: [tr.left, tr.top, tr.right, tr.bottom] } })
  const inside = (one) => one[0] > seen[0] - 0.05 && one[1] > seen[1] - 0.05 && one[2] < seen[2] + 0.05 && one[3] < seen[3] + 0.05
  const at = [(box.tr[0] + box.tr[2]) / 2, (box.tr[1] + box.tr[3]) / 2]
  await page.mouse.click(at[0], at[1], { button: 'right' })
  await page.waitForSelector('[data-testid=pop-menu]')
  const labels = await page.locator('[data-testid=pop-menu] button').allTextContents()
  await page.click('[data-testid=bubble-fix]')
  await page.waitForFunction(() => [...document.querySelectorAll('[data-testid=notice]')].some((one) => one.textContent.includes('Fixed.')), null, { timeout: 10_000 })
  const folder = join(userData, 'translations', 'mends')
  const mends = existsSync(folder) ? readdirSync(folder).flatMap((name) => JSON.parse(readFileSync(join(folder, name), 'utf8')).mends ?? []) : []
  const mend = mends.find((one) => one.page === 1)
  const near = (one, two) => !!one && one.every((part, index) => Math.abs(part - two[index]) < 0.01)
  ok(labels.includes('Fix this bubble'), 'a turned page finds the bubble in its menu')
  ok(near(mend?.lines[0]?.box, WORDS) && near(mend?.over[0], WORDS), `the mended line is kept where the file has it (${JSON.stringify(mend?.lines[0]?.box)})`)
  await page.waitForFunction(() => document.querySelector('#spread .page-translate[data-page="1"] canvas') && !document.querySelector('#translate.is-working'), null, { timeout: 10_000 })
  const after = await page.evaluate(() => { const page = document.querySelector('#spread .page-button[data-page="1"]').getBoundingClientRect(); const tr = document.querySelector('#spread .page-translate[data-page="1"] canvas').getBoundingClientRect(); return [(tr.left - page.left) / page.width, (tr.top - page.top) / page.height, (tr.right - page.left) / page.width, (tr.bottom - page.top) / page.height] })
  ok(inside(after), `and shown back in the bubble as it is seen (${after.map((part) => part.toFixed(2)).join(' ')})`)
  await app.close()
  running = null
})

part('home', async () => {
  const STORY = join(BASE, 'story.json')
  const SENT = join(BASE, 'sent')
  mkdirSync(SENT, { recursive: true })
  const workData = fileWork('letters', '1000')
  writeFileSync(STORY, JSON.stringify({ items: range(1, 4).map(() => [{ box: WORDS, arabic: 'أين القبطان الآن؟' }]), names: [] }))
  const userData = join(BASE, 'data-home')
  mkdirSync(userData, { recursive: true })
  writeFileSync(join(userData, 'library.json'), JSON.stringify({ version: 1, series: [workData], progress: { letters: { chapterKey: '1', page: 1, variant: null, updatedAt: Date.now() } }, read: {}, bookmarks: {}, followed: [], readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 } }))
  writeFileSync(join(userData, 'settings.json'), JSON.stringify({ autoLookupOnline: false, autoUpdate: false }))
  const { app, page } = await launchApp({ userData, env: {
    MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_CALENDAR_OFF: '1',
    MANGA_SHELF_FAKE_CLAUDE: resolve(ROOT, 'tests/fixtures/fake-claude.mjs'), MANGA_SHELF_FAKE_CODEX: resolve(ROOT, 'tests/fixtures/fake-codex.mjs'),
    FAKE_CLAUDE_STORY: STORY, FAKE_CLAUDE_KEEP: SENT, FAKE_CLAUDE_PAGE_MS: '20'
  } })
  running = app
  await page.waitForSelector('#resume', { timeout: 20_000 })
  const LEAVES = '#hero-book .hero-leaf.is-turning img, #hero-book .hero-leaf.is-near img'
  const leafSrcs = () => page.evaluate((selector) => [...document.querySelectorAll(selector)].map((image) => image.src), LEAVES)
  await page.waitForFunction((selector) => {
    const images = [...document.querySelectorAll(selector)]
    return images.length >= 1 && images.every((image) => image.complete && image.naturalWidth > 0)
  }, LEAVES, { timeout: 20_000 })
  const beforeLetters = await leafSrcs()
  await page.click('#resume')
  await page.waitForFunction(() => document.querySelectorAll('#spread .page-button canvas').length > 0, null, { timeout: 20_000 })
  await page.keyboard.press('t')
  await page.waitForFunction(() => document.querySelector('#spread .page-translate canvas') && !document.querySelector('#translate.is-working') && !document.querySelector('#translate-note'), null, { timeout: 20_000 })
  await goHome(page)
  const pictures = async (before = null) => {
    await page.waitForFunction(([selector, was]) => {
      const images = [...document.querySelectorAll(selector)]
      return images.length >= 1 && images.every((image) => image.complete && image.naturalWidth > 0) && (!was || images.some((image) => !was.includes(image.src)))
    }, [LEAVES, before], { timeout: 15_000 })
    return page.evaluate((selector) => [...document.querySelectorAll(selector)].map((image) => {
      const canvas = document.createElement('canvas')
      canvas.width = image.naturalWidth
      canvas.height = image.naturalHeight
      canvas.getContext('2d').drawImage(image, 0, 0)
      return canvas.toDataURL('image/jpeg')
    }), LEAVES)
  }
  const withTranslation = await pictures(beforeLetters)
  const beforeSrcs = await page.evaluate((selector) => [...document.querySelectorAll(selector)].map((image) => image.src), LEAVES)
  await page.click('#resume')
  await page.waitForSelector('#spread .page-button canvas', { timeout: 20_000 })
  await page.keyboard.press('t')
  await goHome(page)
  const without = await pictures(beforeSrcs)
  ok(withTranslation.length > 0 && withTranslation.length === without.length && withTranslation.some((one, at) => one !== without[at]), 'the open book on Home letters a turned page as it is seen')
  await app.close()
  running = null
})

part('looked into', async () => {
  const work = fileWork('looked', '0100'), folder = join(work.rootPath, 'Chapter 1'), userData = join(BASE, 'data-looked')
  mkdirSync(userData, { recursive: true })
  writeFileSync(join(userData, 'library.json'), JSON.stringify({ version: 1, series: [work], progress: {}, read: {}, bookmarks: {}, followed: [], readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 } }))
  writeFileSync(join(userData, 'settings.json'), JSON.stringify({ autoLookupOnline: false, autoUpdate: false }))
  const { app, page } = await launchApp({ userData, env: { MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_CALENDAR_OFF: '1' } })
  running = app
  await page.waitForSelector('.series-card')
  await nap(1500)
  // Windows notes the time of the last look, and another program leaves a file of its own.
  utimesSync(folder, new Date(), statSync(folder).mtime)
  writeFileSync(join(folder, 'Thumbs.db'), 'x')
  await nap(5000)
  const kept = JSON.parse(readFileSync(join(userData, 'library.json'), 'utf8')).series[0].chapters[0]
  ok(kept.turned === '0100', `a folder that somebody looked into keeps its turned pages (${kept.turned})`)
  await app.close()
  running = null
})

const wanted = process.argv.slice(2)
for (const [name, run] of parts) {
  if (wanted.length && !wanted.includes(name)) continue
  console.log(`--- ${name}`)
  await run().catch(async (error) => {
    ok(false, `${name}: ${String(error?.stack ?? error).slice(0, 600)}`)
    await running?.close().catch(() => {})
    running = null
  })
}
server.close()
