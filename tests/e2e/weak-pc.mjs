// A PC made slow in the tests only: six times slower, no lag unless a check asks for it. The measures of condition 6 of LAUNCH.md.
process.env.MANGA_SHELF_TEST_THROTTLE ||= '6'
const { mkdirSync, rmSync, writeFileSync } = await import('node:fs')
const { join, resolve } = await import('node:path')
const { crc32, deflateSync } = await import('node:zlib')
const { chooseSite, goHome, launchApp, ROOT, siteWork } = await import('./harness.mjs')
const { drawPng, makePng } = await import('./fixtures.mjs')
const { SITES, startWorld } = await import('./site-work-sites.mjs')
const { writeLargeLibrary } = await import('./large-library.mjs')

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const BASE = resolve(ROOT, '.tmp/weak-pc')
rmSync(BASE, { recursive: true, force: true })
mkdirSync(BASE, { recursive: true })
const world = await startWorld()

const records = {}
const report = (name, ms, extra = {}) => {
  const tail = Object.entries(extra).map(([key, value]) => `${key}=${typeof value === 'number' ? Math.round(value) : value}`).join(' ')
  records[name] = { ms: Math.round(ms), ...Object.fromEntries(Object.entries(extra).map(([key, value]) => [key, typeof value === 'number' ? Math.round(value) : value])) }
  console.log(`MEASURE ${name} ${Math.round(ms)} ms${tail ? ` (${tail})` : ''}`)
  if (ms > 1000) console.log(`SLOW ${name}: ${Math.round(ms)} ms`)
  if (extra.gap !== undefined && extra.gap > 200) console.log(`STALL ${name}: gap ${Math.round(extra.gap)} ms`)
}
const frames = (page) => page.evaluate(() => {
  const watch = window.__frames = { last: performance.now(), max: 0, raf: 0 }
  const tick = (now) => { const gap = now - watch.last; if (gap > watch.max) watch.max = gap; watch.last = now; watch.raf = requestAnimationFrame(tick) }
  watch.raf = requestAnimationFrame(tick)
})
const gapOf = (page) => page.evaluate(() => { cancelAnimationFrame(window.__frames.raf); return window.__frames.max })
async function measured(page, name, action, wait, extra = {}) {
  await frames(page)
  const began = Date.now()
  await action()
  await wait()
  const ms = Date.now() - began
  const gap = await gapOf(page)
  report(name, ms, { gap, ...extra })
  return ms
}
const memory = (app) => app.evaluate(({ app }) => Math.round(app.getAppMetrics().reduce((sum, one) => sum + (one.memory.privateBytes ?? one.memory.workingSetSize), 0) / 1024))

/* ---------- pictures ---------- */
const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]); const out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4); return out }
/** A grey picture whose rows get slowly lighter and darker. */
function piece(width, height, from = 0) {
  const rows = Buffer.alloc((width + 1) * height)
  for (let y = 0; y < height; y++) rows.fill(Math.round(170 + 60 * Math.sin((from + y) / 500)), y * (width + 1) + 1, (y + 1) * (width + 1))
  const head = Buffer.alloc(13); head.writeUInt32BE(width); head.writeUInt32BE(height, 4); head[8] = 8
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows, { level: 1 })), chunk('IEND', Buffer.alloc(0))])
}
/** A page with a white panel and rows of dark lettering. */
function drawnPage(shade) {
  const width = 600, height = 860
  const rows = Buffer.alloc((width * 3 + 1) * height, 215 - shade)
  for (let y = 0; y < height; y++) {
    rows[y * (width * 3 + 1)] = 0
    for (let x = 100; x < 500; x++) if (y > 200 && y < 420) {
      const ink = y > 270 && y < 330 && x > 200 && x < 400 && x % 12 < 5 && y % 20 < 13
      rows.fill(ink ? 10 : 255, y * (width * 3 + 1) + 1 + x * 3, y * (width * 3 + 1) + 4 + x * 3)
    }
  }
  const png = makePng(width, height, [0, 0, 0])
  const data = deflateSync(rows), idat = Buffer.concat([Buffer.alloc(4), Buffer.from('IDAT'), data, Buffer.alloc(4)])
  idat.writeUInt32BE(data.length, 0); idat.writeUInt32BE(crc32(idat.subarray(4, -4)), idat.length - 4)
  return Buffer.concat([png.subarray(0, 33), idat, png.subarray(-12)])
}
const folder = (work, chapter) => join(BASE, 'lib', work, chapter)
function chapterOf(work, chapter, pieces) {
  const dir = folder(work, chapter)
  mkdirSync(dir, { recursive: true })
  pieces.forEach((bytes, index) => writeFileSync(join(dir, `${String(index + 1).padStart(3, '0')}.png`), bytes))
}

/* ---------- a library of 2,000 series, half with covers ---------- */
{
  const data = join(BASE, 'big')
  const library = writeLargeLibrary(data, { works: 2000, chapters: 20, covers: 1000, kinds: false })
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ autoLookupOnline: false, autoUpdate: false, look: { design: 'ink', follow: false, light: 'white', dark: 'ink', colour: 'design' } }))
  const began = Date.now()
  const { app, page } = await launchApp({ userData: data, env: { MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_CALENDAR_OFF: '1', MANGA_SHELF_ANILIST_OFF: '1', MANGA_SHELF_WATCH: 'off' } })
  page.removeAllListeners('console')
  page.setDefaultTimeout(90_000)
  await page.waitForSelector('.rail')
  const shell = Date.now() - began
  report('library.app-opens', shell)
  const opened = Date.now()
  await page.waitForSelector('.home')
  await page.waitForFunction(() => /2000 series/.test(document.querySelector('#series-count')?.textContent ?? '') && document.querySelectorAll('#collection .series-card').length > 0)
  const home = Date.now()
  report('library.opens', home - opened, { total: home - began })
  await page.waitForFunction(() => document.querySelectorAll('#collection .series-card').length === 2000)
  report('library.list-drawn', Date.now() - home)

  const target = library.series[1999].title
  const searched = Date.now()
  await page.fill('#library-search', target)
  await page.waitForFunction((title) => {
    const cards = [...document.querySelectorAll('#collection .series-card')]
    return cards.length > 0 && cards.length <= 40 && cards.some((card) => card.textContent.includes(title))
  }, target)
  report('library.search', Date.now() - searched)

  await page.fill('#library-search', '')
  await page.waitForFunction(() => document.querySelectorAll('#collection .series-card').length > 100)
  await page.evaluate(() => scrollTo(0, 0))
  await page.waitForTimeout(200)
  const scrolled = await page.evaluate(() => new Promise((done) => {
    const began = performance.now()
    scrollTo(0, document.documentElement.scrollHeight)
    let last = began, gap = 0, frames = 0
    const step = (now) => {
      gap = Math.max(gap, now - last); last = now; frames++
      if (frames >= 2) return done({ ms: now - began, gap, height: document.documentElement.scrollHeight, at: scrollY })
      requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }))
  report('library.scroll', scrolled.ms, { gap: scrolled.gap, height: scrolled.height })
  ok(scrolled.gap <= 200, `library scrolls from top to bottom without a standstill over 200 ms (gap ${Math.round(scrolled.gap)} ms)`)
  ok(scrolled.ms < 1000, `library scrolls from top to bottom in under 1 s (${Math.round(scrolled.ms)} ms)`)

  await page.evaluate(() => scrollTo(0, 0))
  await page.waitForTimeout(150)
  const openedWork = Date.now()
  await page.locator('#collection .series-card').first().click()
  await page.waitForSelector('#shelf-title')
  report('library.series-opens', Date.now() - openedWork)
  await app.close()
}

/* ---------- a small library for the reader, Sites, the designs and memory ---------- */
const small = join(BASE, 'small')
mkdirSync(small, { recursive: true })
chapterOf('Turn Test', 'Chapter 1', Array.from({ length: 305 }, (_, i) => piece(360, 540, i * 30)))
chapterOf('Strip Test', 'Chapter 1', Array.from({ length: 60 }, (_, i) => piece(600, 1400, i * 400)))
chapterOf('Translated Test', 'Chapter 1', Array.from({ length: 6 }, (_, i) => drawnPage(i)))
chapterOf('Home Test', 'Chapter 1', Array.from({ length: 4 }, (_, i) => drawPng(400, 600, (x, y) => [120 + i * 20, 150 - y / 8, 80 + x / 10])))
const work = (id, title, pages) => ({
  id, title, rootPath: join(BASE, 'lib', title), volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: Date.now() - 3 * 86_400_000,
  chapters: [{ key: '1', number: 1, label: 'Chapter 1', file: 'Chapter 1', kind: 'images', variants: [], pageCount: pages, widePages: [] }]
})
const now = Date.now()
writeFileSync(join(small, 'library.json'), JSON.stringify({
  version: 1, series: [work('turn', 'Turn Test', 305), work('strip', 'Strip Test', 60), work('translated', 'Translated Test', 6), work('home', 'Home Test', 4)],
  progress: { home: { chapterKey: '1', page: 2, variant: null, updatedAt: now - 60_000 } }, read: {}, bookmarks: {}, followed: [], news: [],
  readerPrefs: { mode: 'single', fit: 'height', zoom: 1 }
}))
writeFileSync(join(small, 'settings.json'), JSON.stringify({ autoLookupOnline: false, autoUpdate: false, look: { design: 'ink', follow: false, light: 'white', dark: 'ink', colour: 'design' } }))
const TWELVE = Array.from({ length: 12 }, (_, at) => {
  const path = ['comic', 'tale', 'page'][at % 3]
  return { id: `custom:site${at + 1}.example`, name: `Site ${String(at + 1).padStart(2, '0')}`, baseUrl: `https://site${at + 1}.example`, language: at % 2 ? 'ar' : 'en', recipe: { render: [], works: `${path}/*`, list: `/${path}/?page={n}`, search: null } }
})
writeFileSync(join(small, 'sites.json'), JSON.stringify({ version: 1, sites: TWELVE }))

{
  Object.assign(world, { silent: new Set(['road']), down: new Set(), slow: {}, aniListAfter: 0 })
  const { app, page } = await launchApp({ userData: small, env: {
    MANGA_SHELF_FAKE_SITE: world.address, MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0',
    MANGA_SHELF_WATCH: 'off', MANGA_SHELF_CALENDAR_OFF: '1', MANGA_SHELF_ANILIST_OFF: '1', MANGA_SHELF_AHEAD_FIRST_MS: '600000',
    MANGA_SHELF_FAKE_CLAUDE: resolve(ROOT, 'tests/fixtures/fake-claude.mjs'), FAKE_CLAUDE_PAGE_MS: '20', ANTHROPIC_API_KEY: 'must-not-be-used'
  } })
  page.setDefaultTimeout(60_000)
  await page.waitForSelector('.series-card')

  // The wall of Sites with 12 made-up sites.
  await measured(page, 'sites.wall',
    () => page.click('[data-testid=topbar-browse]'),
    () => page.waitForFunction(() => document.querySelectorAll('[data-testid=sites-wall] [data-testid=lean-work]').length >= 8 && !document.querySelector('[data-testid=sites-wall] .is-bone')))
  await goHome(page)
  await page.waitForSelector('.series-card')

  // A strip of 60 pieces: opens, then scrolls for ten seconds.
  await page.locator('.series-card', { hasText: 'Strip Test' }).click()
  await page.waitForSelector('#shelf')
  await frames(page)
  const stripOpen = Date.now()
  await page.click('[data-chapter="1"]')
  await page.waitForSelector('.vertical-pages.is-strip')
  await page.waitForFunction(() => { const image = document.querySelector('.vpage img'); return !!image && image.complete && image.naturalWidth > 0 })
  report('strip.opens', Date.now() - stripOpen, { gap: await gapOf(page) })
  const stripScroll = await page.evaluate(() => new Promise((done) => {
    const view = document.querySelector('.reader-viewport')
    const began = performance.now()
    let last = began, gap = 0, frames = 0
    view.scrollTop = 0
    const step = (now) => {
      gap = Math.max(gap, now - last); last = now; frames++
      view.scrollBy(0, 80)
      if (now - began < 10_000) requestAnimationFrame(step)
      else done({ gap, frames, top: view.scrollTop })
    }
    requestAnimationFrame(step)
  }))
  report('strip.scroll-gap', stripScroll.gap, { frames: stripScroll.frames, scrolled: stripScroll.top, ran: 10_000 })
  ok(stripScroll.gap <= 100, `strip scrolls ten seconds without a gap over 100 ms (${Math.round(stripScroll.gap)} ms)`)
  await goHome(page)
  await page.waitForSelector('.series-card')

  // Turning twenty pages at speed, then three hundred pages for memory.
  const turnPages = (from, to) => page.evaluate(([from, to]) => new Promise((resolve) => {
    const began = performance.now()
    let next = from + 1, worst = 0, last = began
    const spread = () => document.querySelector('#spread')
    const here = () => spread()?.dataset.pages === String(next) && !!spread().querySelector(`.page-button[data-page="${next}"] canvas`)
    const press = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', code: 'ArrowLeft', bubbles: true }))
    const finish = (ok) => { watch.disconnect(); resolve({ ms: performance.now() - began, worst, ok }) }
    const watch = new MutationObserver(() => {
      if (!here()) return
      const now = performance.now(); worst = Math.max(worst, now - last); last = now
      if (next === to) return finish(true)
      next++; press()
    })
    watch.observe(document.querySelector('#reader') ?? document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-pages'] })
    window.setTimeout(() => finish(false), 90_000)
    press()
  }), [from, to])
  const beforeReader = await memory(app)
  await page.locator('.series-card', { hasText: 'Turn Test' }).click()
  await page.waitForSelector('#shelf')
  await page.click('[data-chapter="1"]')
  await page.waitForSelector('#spread .page-button[data-page="1"] canvas')
  const afterOpen = await memory(app)
  await frames(page)
  const twenty = await turnPages(1, 21)
  report('reader.turns20', twenty.ms, { gap: await gapOf(page), worst: twenty.worst })
  ok(twenty.ok, 'twenty pages turned at speed')
  const turnedAll = Date.now()
  let peak = 0, at = 21
  while (at < 301) {
    const next = Math.min(301, at + 25)
    const batch = await turnPages(at, next)
    if (!batch.ok) { ok(false, `pages up to ${next} turned for memory`); break }
    at = next
    peak = Math.max(peak, await memory(app))
  }
  await page.waitForTimeout(500)
  const after300 = await memory(app); peak = Math.max(peak, after300)
  report('memory.after300', after300, { mb: after300, start: beforeReader, opened: afterOpen, peak, turnsMs: Date.now() - turnedAll })
  ok(peak < 1500, `memory stays under 1.5 GB after 300 pages turned (${peak} MB)`)
  ok(twenty.ms < 4000 && twenty.worst < 500, `twenty pages turn without a long standstill (${Math.round(twenty.ms)} ms, worst ${Math.round(twenty.worst)} ms)`)
  await goHome(page)
  await page.waitForSelector('.series-card')

  // A translated chapter opens.
  await page.locator('.series-card', { hasText: 'Translated Test' }).click()
  await page.waitForSelector('#shelf')
  await page.click('[data-chapter="1"]')
  await page.waitForSelector('#spread .page-button canvas')
  await page.click('#translate')
  await page.waitForFunction(() => {
    const layers = [...document.querySelectorAll('#spread .page-translate')]
    return layers.length > 0 && layers.every((layer) => layer.dataset.state === 'ready' && layer.querySelector('canvas'))
  }, null, { timeout: 30_000 })
  await goHome(page)
  await page.waitForSelector('.series-card')
  await page.locator('.series-card', { hasText: 'Translated Test' }).click()
  await page.waitForSelector('#shelf')
  await frames(page)
  const translatedOpen = Date.now()
  await page.click('[data-chapter="1"]')
  await page.waitForFunction(() => {
    const layers = [...document.querySelectorAll('#spread .page-translate')]
    return layers.length > 0 && layers.every((layer) => layer.dataset.state === 'ready' && layer.querySelector('canvas'))
  })
  report('translated.opens', Date.now() - translatedOpen, { gap: await gapOf(page) })
  await goHome(page)
  await page.waitForSelector('.series-card')

  // Each of the eight designs on Home.
  for (const id of ['ink', 'white', 'paper', 'black', 'night', 'sakura', 'matcha', 'gold']) {
    const ms = await page.evaluate(async (design) => {
      const began = performance.now()
      await window.mangaShelf.setLook({ design })
      await new Promise((done) => {
        const tick = () => document.documentElement.dataset.look === design ? requestAnimationFrame(() => requestAnimationFrame(done)) : requestAnimationFrame(tick)
        tick()
      })
      return performance.now() - began
    }, id)
    report(`design.${id}`, ms)
  }
  await app.close()
}

/* ---------- a cover that did not come in the list: the name stands where it stays (THROTTLE=6, LAG=80-400) ---------- */
{
  const userData = join(BASE, 'coverless')
  mkdirSync(userData, { recursive: true })
  writeFileSync(join(userData, 'library.json'), JSON.stringify({ version: 1, series: [], progress: {}, read: {}, bookmarks: {}, followed: [], intentionalEmpty: true, readerPrefs: { mode: 'single', fit: 'height', zoom: 1 } }))
  writeFileSync(join(userData, 'sites.json'), JSON.stringify(SITES))
  writeFileSync(join(userData, 'settings.json'), JSON.stringify({ version: 1, autoUpdate: false }))
  Object.assign(world, { silent: new Set(['road']), down: new Set(), slow: { comic: 700 }, aniListAfter: 0 })
  const { app, page } = await launchApp({ userData, env: {
    MANGA_SHELF_FAKE_SITE: world.address, MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0',
    MANGA_SHELF_WATCH: 'off', MANGA_SHELF_CALENDAR_OFF: '1', MANGA_SHELF_ANILIST_OFF: '1', MANGA_SHELF_AHEAD_FIRST_MS: '600000', MANGA_SHELF_TEST_LAG: '80-400'
  } })
  page.setDefaultTimeout(20_000)
  await page.waitForSelector('.rail')
  await page.waitForSelector('[data-testid=topbar-browse]')
  await goHome(page)
  await page.click('[data-testid=topbar-browse]')
  await page.waitForSelector('.sites, [data-testid=first-site]')
  await chooseSite(page, 'Paper Moon')
  await siteWork(page, 'Copper Gate').waitFor()
  await page.waitForTimeout(700)
  await page.evaluate(() => {
    window.stood = []
    const look = () => {
      const name = document.querySelector('.site-work-name'), words = name?.querySelector('span:not(.bone, .sr-only)'), { top, width } = words?.getBoundingClientRect() ?? {}
      const still = !document.querySelector('main .view')?.getAnimations().some(({ playState }) => playState === 'running')
      const now = words && still ? `${Math.round(top + scrollY)} ${Math.round(width)}` : null
      if (now && window.stood.at(-1) !== now) window.stood.push(now)
      requestAnimationFrame(look)
    }
    look()
  })
  await siteWork(page, 'Copper Gate').locator('strong').click()
  await page.waitForSelector('.source-chapter-open')
  await page.waitForTimeout(1200)
  const stood = await page.evaluate(() => window.stood)
  ok(stood.length === 1 && await page.locator('.site-work-cover').count() === 0, `coverless name stands still from the first picture on (${stood.join(', ')})`)
  await app.close()
}

writeFileSync(join(BASE, 'measures.json'), JSON.stringify(records, null, 2))
world.close()
