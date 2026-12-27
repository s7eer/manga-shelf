// Following that follows, downloads that belong to their work, and sites of novels. Everything is played by a
// server on this computer: a manga site (fake-site.com) and the two novel sites in their own markup, with made-up works.
import { createServer } from 'node:http'
import { deflateSync, crc32 } from 'node:zlib'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { addSite, allChapters, chooseSite, goHome, launchApp, openAddSite, openSeriesSettings, openSheet, openSiteWork, ROOT, shot, sitesShown, siteWork } from './harness.mjs'
import { LARKSPUR as LARK, larkName, MAPLE_CLUB } from './made-up-sites.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const USER_DATA = resolve(ROOT, '.tmp/follow-userdata')
const DOWNLOADS = resolve(ROOT, '.tmp/follow-downloads')
rmSync(DOWNLOADS, { recursive: true, force: true })
mkdirSync(DOWNLOADS, { recursive: true })
const HOUR = 60 * 60_000

/* ---------- pictures ---------- */
const png = (width, height, [r, g, b]) => {
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]); const out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4); return out }
  const head = Buffer.alloc(13); head.writeUInt32BE(width); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 2
  const row = Buffer.alloc(width * 3 + 1); for (let x = 0; x < width; x++) row.set([r, g, b], 1 + x * 3)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(Array(height).fill(row)))), chunk('IEND', Buffer.alloc(0))])
}
const COLOURS = [[96, 52, 60], [44, 72, 92], [88, 80, 48], [58, 84, 62], [84, 58, 92], [110, 74, 44], [52, 52, 70]]
const covers = COLOURS.map((colour) => png(200, 300, colour))
const scan = png(1100, 1600, [235, 235, 230])

/* ---------- the manga site ---------- */
const names = 'Alpha Bravo Charlie Delta Echo Foxtrot Golf Hotel India Juliett Kilo Lima Mike November'.split(' ')
const works = names.map((name, index) => ({ slug: `silver-${name.toLowerCase()}`, title: `Silver ${name}`, cover: index % 7, chapters: 4 }))
const workOf = (slug) => works.find((entry) => entry.slug === slug)
const card = ({ slug, title }) => `<div><a href="/comic/${slug}/"><img src="/covers/${slug}.png" alt="${title}"></a><h3><a href="/comic/${slug}/">${title}</a></h3></div>`

/* ---------- the novel sites ---------- */
const LARKSPUR = 'https://larkspur.example'
const novelNames = ['طريق الفضة', 'مدينة الضباب', 'حارس الميناء', 'رسائل الشتاء', 'سفينة الرمل', 'ظل الجبل']
const day = (index) => new Date(Date.UTC(2026, 6, 1 + index)).toISOString()
let novelChapters = 40
const larkRow = (number) => `<li class="lark-series-chapter" data-ID="${5000 + number}" data-chapter-id="${5000 + number}"><a class="lark-series-chapter__link" href="${LARKSPUR}/abc${number}z-${5000 + number}/"><span class="lark-series-chapter__number" data-chapter-number="${number}"><span>${number}</span></span><span class="lark-series-chapter__title-copy" title="x">${larkName(number)}</span><span class="lark-series-chapter__meta"><span class="lark-series-chapter__volume">المجلد ${Math.ceil(number / 20)}</span><time class="lark-series-chapter__date" datetime="${day(number)}">x</time></span></a></li>`
const larkRows = (page) => Array.from({ length: novelChapters }, (_, index) => novelChapters - index).slice((page - 1) * 24, page * 24).map(larkRow).join('')
const larkEntry = (title, index) => `<article class="lark-ledger__entry" data-series-id="${index}"><a class="lark-ledger__cover" href="${LARKSPUR}/series/novel-${index}/"><img src="${LARKSPUR}/wp-content/uploads/${index}-103x150.png"></a><h3><a class="lark-ledger__entry-title-link" href="${LARKSPUR}/series/novel-${index}/">${title}</a></h3><ul><li class="lark-ledger__chapter"><a href="${LARKSPUR}/newest-${index}/"><span class="lark-ledger__chapter-num">#${index ? 12 + index : novelChapters}</span><time class="lark-ledger__chapter-time" datetime="${new Date(Date.now() - (index + 1) * HOUR).toISOString()}">x</time></a></li></ul></article>`
const larkspur = (url) => {
  if (url.searchParams.has('p')) {
    const number = Number(url.searchParams.get('p')) - 5000
    return `<style>.q8x{opacity:0;position:fixed;font-size:0}</style><h1 class="lark-chapter-context__title lark-chapter-masthead__title">${larkName(number)}</h1><span class="lark-chapter-context__number" data-chapter-number="${number}"></span>
      <div class="note"><p>حمل التطبيق</p></div><div id="lark_content" class="epcontent entry-content"><p>كان الميناء هادئًا حين وصل الرجل في الفصل ${number}.<br>“من هناك؟”</p><p class="q8x">هذه الجملة مسروقة.</p><p>—————</p>${'<p>مشى ببطء بين الصناديق، يعد خطواته واحدة بعد أخرى، ولم يسمع سوى صوت الماء.</p>'.repeat(30)}</div>`
  }
  if (url.pathname === '/') return novelNames.map(larkEntry).join('')
  if (url.pathname.endsWith('admin-ajax.php')) return JSON.stringify({ success: true, data: { html: larkRows(Number(url.searchParams.get('page'))) } })
  if (url.pathname === '/series/') return url.searchParams.get('paged') === '1' ? novelNames.map((title, index) => `<article class="lark-series-archive__item"><a href="${LARKSPUR}/series/novel-${index}/"><img src="${LARKSPUR}/wp-content/uploads/${index}-205x300.png"></a><h3><a href="${LARKSPUR}/series/novel-${index}/">${title}</a></h3></article>`).join('') : ''
  const index = Number(/^\/series\/novel-(\d)\/$/.exec(url.pathname)?.[1] ?? NaN)
  if (Number.isNaN(index)) return null
  return `<h1 class="lark-series-dossier__title">${novelNames[index]}</h1><p class="lark-series-dossier__byline"><a href="${LARKSPUR}/writer/x/">كاتب ما</a></p><div class="lark-series-dossier__cover-frame"><img src="${LARKSPUR}/wp-content/uploads/${index}-205x300.png"></div><div class="lark-series-dossier__ledger-status"><dt>الحالة</dt><dd>مستمرة</dd></div>
    <div class="lark-series-dossier__prose"><p>قصة رجل يصل إلى ميناء بعيد ويبحث عن طريق العودة.</p></div><p class="lark-series-dossier__genres"><a>مغامرة</a></p><span class="lark-series-toc__total"><b>${novelChapters}</b> فصل</span><div class="lark-series-editorial__chapter-index" data-volume-series="7" data-volume-nonce="n"><ul>${larkRows(1)}</ul></div>`
}
const maple = (url) => {
  const novel = (index) => ({ arabic: `حكاية ${index}`, english: `Tale ${index}`, slug: `tale-${index}`, about: 'حكاية.', poster: null, count: 30, state: 'مكتملة' })
  if (url.pathname === '/chapters/newest') return JSON.stringify({ results: Array.from({ length: 8 }, (_, index) => ({ number: 30, title: 'x', date: new Date(Date.now() - index * HOUR).toISOString(), novel: novel(index) })) })
  if (url.pathname === '/novels') return JSON.stringify({ results: [], next: null })
  return null
}

/** A site of novels the app knows nothing about. */
const unknown = (url) => {
  const page = (body) => `<html lang="ar"><head><meta property="og:site_name" content="Harbour Novels"></head><body>${body}</body></html>`
  const [, , slug, chapter] = url.pathname.split('/')
  const list = Array.from({ length: 12 }, (_, index) => ({ slug: `harbour-${'abcdefghijkl'[index]}`, title: `Harbour ${'Alpha Bravo Charlie Delta Echo Foxtrot Golf Hotel India Juliett Kilo Lima'.split(' ')[index]}` }))
  const query = url.searchParams.get('s')?.toLowerCase()
  if (url.pathname === '/') return page(list.filter((work) => !query || work.title.toLowerCase().includes(query)).map((work) => `<div><a href="/novel/${work.slug}/"><img src="/covers/${work.slug}.png" alt="${work.title}"></a><h3><a href="/novel/${work.slug}/">${work.title}</a></h3></div>`).join(''))
  const work = list.find((entry) => entry.slug === slug)
  if (!work) return null
  if (chapter) return page(`<h1>${work.title}</h1><div class="body">${Array.from({ length: 30 }, (_, index) => `<p>On day ${index + 1} the boat came in with the evening tide, and nobody on the quay said a word to the man at the oars.</p>`).join('')}</div>`)
  return page(`<div><img src="/covers/${slug}.png" alt="${work.title}"><h1>${work.title}</h1></div><ul>${[4, 3, 2, 1].map((number) => `<li><a href="/novel/${slug}/chapter-${number}/">Chapter ${number}</a></li>`).join('')}</ul>`)
}

/* ---------- the server ---------- */
const seen = []
const busy = { now: 0, most: 0 }
let silent = false
/** Pages that answer with a web page instead of a picture, and how long every page takes. */
let broken = ''
let slow = 0
const server = createServer(async (request, response) => {
  const named = /^\/@([^/]+)(\/.*)$/.exec(request.url)
  const host = named?.[1] ?? 'fake-site.com'
  const url = new URL(named?.[2] ?? request.url, `https://${host}`)
  seen.push(`${host}${url.pathname}${url.search}`)
  if (silent) return request.socket.destroy()
  const send = (type, body, status = 200) => { response.writeHead(status, { 'content-type': type }); response.end(body) }
  if (/\/covers\/|\/wp-content\/uploads\//.test(url.pathname)) return send('image/png', covers[(workOf(url.pathname.split('/').pop().replace('.png', ''))?.cover ?? (Number(url.pathname.split('/').pop()[0]) || 0)) % 7])
  if (url.pathname.startsWith('/scans/')) {
    if (slow) await new Promise((done) => setTimeout(done, slow))
    return url.pathname === broken ? send('text/html', '<h1>Too many requests</h1>') : send('image/png', scan)
  }
  busy.most = Math.max(busy.most, ++busy.now)
  await new Promise((done) => setTimeout(done, 30))
  busy.now--
  const answer = host === 'larkspur.example' ? larkspur(url) : host === 'api.maple-club.example' ? maple(url) : host === 'novel-fake-site.com' ? unknown(url) : manga(url)
  if (answer === null) return send('text/html', 'gone', 404)
  return send(answer.startsWith('{') ? 'application/json' : 'text/html; charset=utf-8', answer)
})
function manga(url) {
  const page = (body) => `<html><head><meta property="og:site_name" content="Fake Site"></head><body>${body}</body></html>`
  const [, , slug, chapter] = url.pathname.split('/')
  const query = url.searchParams.get('s')?.toLowerCase()
  if (url.pathname === '/') return page(works.filter((work) => !query || work.title.toLowerCase().includes(query)).map(card).join(''))
  const work = workOf(slug)
  if (!work) return null
  if (chapter) return page(`<h1>${work.title}</h1><div>${[1, 2, 3, 4, 5, 6].map((number) => `<p><img src="/scans/${slug}/${chapter}/${number}.png"></p>`).join('')}</div>`)
  return page(`<div><img src="/covers/${slug}.png" alt="${work.title}"><h1>${work.title}</h1></div><ul>${Array.from({ length: work.chapters }, (_, index) => work.chapters - index).map((number) => `<li><a href="/comic/${slug}/chapter-${number}/">Chapter ${number}</a></li>`).join('')}</ul>`)
}
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const env = { MANGA_SHELF_FAKE_SITE: `http://127.0.0.1:${server.address().port}`, MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0', MANGA_SHELF_PICK_WEB_DOWNLOAD: DOWNLOADS }

/* ---------- helpers ---------- */
const openSites = async (page) => { await goHome(page); await page.click('[data-testid=topbar-browse]'); await page.waitForSelector('[data-testid=sites-plate]') }
const openWork = async (page, title) => { await openSiteWork(page, title); await page.locator('.source-chapter-open').first().waitFor() }
/** The reader's own works with something new, as the first row says them. */
const news = (page) => page.locator('[data-testid=since-row] .lean:has(.is-new)').evaluateAll((all) => all.map((one) => one.getAttribute('aria-label')))
const words = async (page, selector) => (await page.locator(selector).first().textContent()).replace(/\s+/g, ' ').trim()
const library = () => JSON.parse(readFileSync(resolve(USER_DATA, 'library.json'), 'utf8'))
/** Pretend the last look at every work was some time ago (and what was found then, too). */
const longAgo = (looked, seenAt) => {
  const lib = library()
  for (const work of lib.followed) work.checkedAt -= looked
  for (const series of lib.series) if (series.web) series.web.checkedAt -= looked
  if (seenAt) lib.news = lib.news.map((entry) => ({ ...entry, seenAt }))
  writeFileSync(resolve(USER_DATA, 'library.json'), JSON.stringify(lib))
}
const until = async (check, ms = 20_000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (await check()) return true; await new Promise((done) => setTimeout(done, 100)) } return false }

/* ---------- 1. follow, add to the library, and look again ---------- */
let { app, page } = await launchApp({ userData: USER_DATA, fresh: true, env, sites: [LARK, MAPLE_CLUB] })
await openSites(page)
await addSite(page, 'fake-site.com', 'My Site')
await page.locator('[data-testid=lean-work]').first().waitFor()
ok(await page.textContent('#sources-title') === 'Just out' && await page.locator('[data-testid=yours-menu]').count() === 0, 'without a followed work the Sites page begins with what just came out')
await openWork(page, 'Silver Golf')
await page.locator('.source-follow').click()
await page.waitForFunction(() => document.querySelector('.source-follow')?.textContent?.includes('Following'))
await openSites(page)
await openWork(page, 'Silver Alpha')
await page.click('#source-to-library')
await openSites(page)
ok(await page.textContent('#sources-title') === 'Nothing new for you', 'with one that is followed and one on the shelf it says when nothing is new in them')
ok(await page.locator('[data-testid=news-badge]').count() === 0, 'nothing is new yet, so the rail says nothing')
await page.waitForTimeout(800)
await app.close()

longAgo(7 * HOUR)
workOf('silver-golf').chapters = 6
workOf('silver-alpha').chapters = 5
busy.most = 0
;({ app, page } = await launchApp({ userData: USER_DATA, env }))
// Somebody is on the page of sites already, and a little further down, when the look after the start finds something.
await openSites(page)
await siteWork(page, 'Silver Golf').waitFor()
await page.evaluate(() => { window.scrollTo(0, 150); document.activeElement?.blur() })
const stood = await page.evaluate(() => [Math.round(window.scrollY), document.querySelector('#sources-title').textContent])
await page.waitForSelector('[data-testid=news-badge]', { timeout: 30000 })
await page.waitForSelector('[data-testid=new-works]', { timeout: 20000 }).catch(() => {})
await page.waitForTimeout(600)
const stands = await page.evaluate(() => [Math.round(window.scrollY), document.querySelector('#sources-title').textContent])
ok(stood[0] > 0 && stood.join() === stands.join() && await page.locator('[data-testid=new-works]').count() === 1, `what the app finds by itself moves nothing on the page of sites, and waits behind "New works" (${stood.join(', ')} and ${stands.join(', ')})`)
await goHome(page)
await page.waitForFunction(() => /3 new/.test(document.querySelector('[data-testid=news-badge]')?.textContent ?? ''), null, { timeout: 15000 }).catch(() => {})
ok(await words(page, '[data-testid=news-badge]') === '3 new', `after the start the rail counts what came: ${await words(page, '[data-testid=news-badge]')}`)
ok(busy.most === 1, `a site is asked one thing at a time (${busy.most} at once)`)
ok(await words(page, '.following-card .mark') === '2 new', 'the followed cover on Home counts its own')
await shot(page, 'follow-0-home')
await openSites(page)
const came = await news(page)
ok(came.length === 2, `the Sites page begins with both works (${came.join(' / ')})`)
ok(/^Since /.test(await page.textContent('#sources-title')) && came.some((words) => /^Silver Golf, chapter 6, 2 new, 1 min$/.test(words)), 'and says how many chapters are new in each')
await chooseSite(page, 'My Site')
await shot(page, 'follow-1-new')
await page.locator('[data-testid=since-row] .lean:has(.is-new)').filter({ hasText: 'Silver Golf' }).locator('.lean-no').click()
await page.waitForFunction(() => document.querySelector('.source-reader-image')?.naturalWidth === 1100)
ok(await page.locator('#source-reader').count() === 1 && seen.some((entry) => /silver-golf\/chapter-5\/$/.test(entry)), 'a press opens the first of them')
await openSites(page)
ok(await words(page, '[data-testid=news-badge]') === '2 new', 'an opened chapter is not new any more')
await page.waitForTimeout(800)
await app.close()

/* ---------- 2. by day, and "Check now" ---------- */
// At noon: so many hours back would be another day when this runs around midnight.
const yesterday = new Date()
yesterday.setDate(yesterday.getDate() - 1)
longAgo(2 * HOUR, yesterday.setHours(12, 0, 0, 0))
workOf('silver-golf').chapters = 7
seen.length = 0
;({ app, page } = await launchApp({ userData: USER_DATA, env }))
await page.waitForTimeout(10_000)
ok(!seen.some((entry) => /silver-golf|silver-alpha/.test(entry) && !/covers/.test(entry)), 'two hours after the last look nothing is asked by itself')
await openSites(page)
await page.locator('[data-testid=since-row] .lean:has(.is-new)').first().waitFor()
const before = await news(page)
ok(before.length === 2 && before.every((words) => /\b(1 day|1\d h|2\d h)$/.test(words)), `what was found the day before still waits there (${before.join(' / ')})`)
await page.click('[data-testid=yours-menu]')
await page.click('[data-testid=check-now]')
await until(async () => /^Silver Golf, chapter 7, 2 new/.test((await news(page))[0]), 15000)
ok((await news(page))[0].startsWith('Silver Golf, chapter 7, 2 new'), `"Check now" finds the chapter that came since (${(await news(page)).join(' / ')})`)
await page.click('[data-testid=yours-menu]')
ok(/Looked just now/.test(await words(page, '[data-testid=news-status]')), `and says when it looked: ${await words(page, '[data-testid=news-status]')}`)
await shot(page, 'follow-2-days')
await page.click('[data-testid=all-seen]')
await until(async () => await page.textContent('#sources-title') === 'Nothing new for you', 5000)
ok(await page.locator('[data-testid=news-badge]').count() === 0, '"Mark all as seen" empties the badge')
ok((await news(page)).length === 0 && await page.textContent('#sources-title') === 'Nothing new for you', 'and the row makes room')
await page.waitForTimeout(800)
await app.close()

// A chapter of a work that stands in the row, found while somebody looks at it.
longAgo(7 * HOUR)
workOf('silver-golf').chapters = 8
;({ app, page } = await launchApp({ userData: USER_DATA, env }))
await openSites(page)
await page.locator('[data-testid=since-row] .lean').filter({ hasText: 'Silver Golf' }).waitFor()
const calm = await page.textContent('#sources-title')
await until(async () => (await news(page)).length > 0, 30_000)
ok(calm === 'Nothing new for you' && /^Silver Golf, chapter 8, 1 new/.test((await news(page))[0] ?? '') && /^Since /.test(await page.textContent('#sources-title')), `what comes for a work in the row is said there, and the title does not deny it ("${calm}", then "${await page.textContent('#sources-title')}": ${(await news(page)).join(' / ')})`)

/* ---------- 3. downloads belong to their work ---------- */
await chooseSite(page, 'My Site')
await openWork(page, 'Silver Hotel')
broken = '/scans/silver-hotel/chapter-2/3.png'
await page.click('[data-testid=download-menu]')
ok(/All 4 chapters/.test(await words(page, '[data-testid=download-all]')), 'Download offers the whole work with its number of chapters')
ok(await page.evaluate(() => { const item = document.querySelector('[data-testid=download-all]'); const box = item.getBoundingClientRect(); return item.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height - 4)) }), 'and the menu lies over everything around it')
await shot(page, 'follow-2-menu')
await page.click('[data-testid=download-all]')
await until(async () => await page.locator('.source-chapter-dl.is-done').count() === 3 && await page.locator('.source-chapter-dl.is-error').count() === 1)
ok(await page.locator('.source-chapter-dl.is-done').count() === 3 && await page.locator('.source-chapter-dl.is-error').count() === 1, 'three chapters are saved, and the one with a page that is no picture is not')
const folder = resolve(DOWNLOADS, 'Silver Hotel')
ok(readdirSync(folder).filter((name) => !name.startsWith('.')).sort().join() === 'Chapter 1,Chapter 3,Chapter 4', `a half chapter is not in the folder: ${readdirSync(folder)}`)
await shot(page, 'follow-3-work')
await page.click('.rail-item:has-text("Downloads")')
await page.waitForSelector('#source-downloads-dialog[open]')
ok(/something other than a picture for page 3/.test(await words(page, '.dl-error')), `the reason is a sentence: ${await words(page, '.dl-error')}`)
await shot(page, 'follow-4-failed')
broken = ''
seen.length = 0
await page.click('[data-testid^=source-download-retry-]')
await until(() => existsSync(resolve(folder, 'Chapter 2')))
ok(existsSync(resolve(folder, 'Chapter 2')) && seen.filter((entry) => /scans\/silver-hotel\/chapter-2/.test(entry)).length < 6, `Retry fetches only the pages that were missing (${seen.filter((entry) => /scans\/silver-hotel\/chapter-2/.test(entry)).length} of 6)`)
await page.keyboard.press('Escape')
await page.waitForTimeout(1500)
await page.locator('.source-chapter-open:has-text("Chapter 3")').click()
await page.waitForFunction(() => document.querySelector('.source-reader-image')?.naturalWidth === 1100)
await page.keyboard.press('End')
await page.waitForTimeout(800)
await goHome(page)
await page.waitForSelector('.series-card:has-text("Silver Hotel")')
ok(await page.locator('.series-card:has-text("Silver Hotel")').count() === 1, 'the work is on the shelf once')

/* closed in the middle */
await openSites(page)
await chooseSite(page, 'My Site')
await openWork(page, 'Silver India')
slow = 400
await page.click('[data-testid=download-menu]')
await page.click('[data-testid=download-all]')
await page.waitForTimeout(1500)
await app.close()
slow = 0
;({ app, page } = await launchApp({ userData: USER_DATA, env }))
await until(() => existsSync(resolve(DOWNLOADS, 'Silver India', 'Chapter 4')))
ok(['Chapter 1', 'Chapter 2', 'Chapter 3', 'Chapter 4'].every((name) => existsSync(resolve(DOWNLOADS, 'Silver India', name)) && readdirSync(resolve(DOWNLOADS, 'Silver India', name)).filter((file) => file.endsWith('.png')).length === 6), 'closed in the middle, the downloads go on at the next start until all are whole')
await page.waitForTimeout(1500)
ok(await page.locator('.series-card').count() === 3, `three works on the shelf, none of them twice (${await page.locator('.series-card').count()})`)

/* ---------- 4. novels ---------- */
await openSites(page)
await page.click('[data-testid=sites-reset]')
await page.click('.pick button:has-text("Novels")')
await openSheet(page)
const novelSites = await page.locator('.slice.is-on [data-testid=site-slice] strong').allTextContents()
ok(novelSites.sort().join() === 'Larkspur,Maple Club', `"Novels" leaves the sites that have some: ${novelSites}`)
await chooseSite(page, 'Larkspur')
await until(async () => await page.locator('[data-testid=lean-work]').count() === 6)
const newest = await siteWork(page, 'طريق الفضة').getAttribute('aria-label')
ok(/, chapter 40, 1 h$/.test(newest), `the newest chapter and its time stand under a work: ${newest}`)
await shot(page, 'follow-5-novels')
await openWork(page, 'طريق الفضة')
await allChapters(page)
ok(await page.locator('.source-chapter-open').count() === 40, 'a novel has all its chapters')
ok(await words(page, '.source-chapter-name') === larkName(1), `the first one first: ${await words(page, '.source-chapter-name')}`)
await shot(page, 'follow-6-novel')
await page.click('.source-follow')
await page.click('#source-to-library')
const chapterText = (index) => page.evaluate((id) => window.mangaShelf.readNovelChapter({ from: 'site', sourceId: 'larkspur', url: `https://larkspur.example/?p=${id}` }), 5000 + index)
const text = await chapterText(2)
const story = JSON.stringify(text)
ok(text.ok && text.value.dir === 'rtl' && text.value.blocks.length > 20, `a chapter opens as text (${text.ok && text.value.blocks.length} paragraphs)`)
ok(!/مسروقة|حمل التطبيق|</.test(story), 'without the hidden sentence, the advert, or any HTML')
await page.locator('[data-testid=source-download]').first().click()
await until(async () => await page.locator('.source-chapter-dl.is-done').count() === 1)
ok(await page.locator('.source-chapter-dl.is-done').count() === 1, 'a chapter of a novel can be saved')
await page.locator('.source-chapter-open').nth(2).click()
const opens = await page.waitForSelector('#novel .novel-chunk [data-n]', { timeout: 10_000 }).then(() => true, () => false)
ok(opens && await page.locator('#source-reader').count() === 0 && /مشى ببطء بين الصناديق/.test(await page.textContent('#novel')), 'a chapter opens in the reader for novels, not in the one for pictures')
await shot(page, 'follow-6-novel-reader')
await openSites(page)
await openAddSite(page)
await page.fill('[data-testid=site-address]', 'novel-fake-site.com')
await page.click('[data-testid=site-check]')
await page.waitForSelector('[data-testid=site-ready], [data-testid=site-problem]', { timeout: 60000 })
ok(/This is a site for novels/.test(await words(page, '#add-site-dialog')), 'adding a site recognises one for novels and says so')
await shot(page, 'follow-9-add-novels')
await page.click('[data-testid=site-accept]')
await sitesShown(page, 'Harbour Novels')
await page.click('[data-testid=sites-reset]')
await page.click('.pick button:has-text("Novels")')
await openSheet(page)
ok((await page.locator('.slice.is-on [data-testid=site-slice] strong').allTextContents()).includes('Harbour Novels'), 'it joins the sites for novels')
await page.keyboard.press('Escape')
await page.waitForTimeout(800)
await app.close()

/* ---------- 5. without a connection ---------- */
silent = true
;({ app, page } = await launchApp({ userData: USER_DATA, env }))
const kept = await page.evaluate(() => Promise.all([5001, 5002, 5020].map((id) => window.mangaShelf.readNovelChapter({ from: 'site', sourceId: 'larkspur', url: `https://larkspur.example/?p=${id}` }))))
ok(kept[0].ok && kept[1].ok && !kept[2].ok, 'without a connection the saved chapter and the one read before open again, another one does not')
await goHome(page)
await page.click('.series-card:has-text("طريق الفضة")')
await page.click('[data-testid=novel-work] [data-chapter="1"]')
const readsOn = await page.waitForSelector('#novel .novel-chunk [data-n]', { timeout: 10_000 }).then(() => true, () => false)
ok(readsOn && /الفصل 1\./.test(await page.textContent('#novel')), 'and the saved one opens from the shelf in the reader for novels')
await shot(page, 'follow-7-offline-novel')
await openSites(page)
await goHome(page)
await page.click('.series-card:has-text("Silver Hotel")')
await page.waitForSelector('#shelf-count, .series-meta')
seen.length = 0
await page.evaluate(() => { window.__pages = 0 })
await page.locator('[data-testid^=chapter-], .chapter-open, .chapter-row button').first().waitFor({ timeout: 5000 }).catch(() => {})
await shot(page, 'follow-7-offline-shelf')
await page.locator('button:has-text("Chapter 1"), button:has-text("Resume")').first().click()
await page.waitForFunction(() => document.querySelector('.source-reader-image')?.naturalWidth === 1100, null, { timeout: 15000 }).catch(() => {})
ok(await page.evaluate(() => document.querySelector('.source-reader-image')?.naturalWidth === 1100), 'a saved chapter of a manga is read from the disk')
await page.waitForTimeout(500)
await shot(page, 'follow-8-offline-reader')
await app.close()

/* ---------- 6. a work the library has as a folder, a question that was closed, and works that were removed ---------- */
silent = false
const SECOND = resolve(ROOT, '.tmp/follow-userdata-2')
const SHELF = resolve(ROOT, '.tmp/follow-shelf')
const ARRIVALS = resolve(ROOT, '.tmp/follow-arrivals')
for (const folder of [SECOND, SHELF, ARRIVALS]) { rmSync(folder, { recursive: true, force: true }); mkdirSync(folder, { recursive: true }) }
const put = (root, work, number, pages = 2) => { const at = resolve(root, work, `Chapter ${number}`); mkdirSync(at, { recursive: true }); for (let page = 1; page <= pages; page++) writeFileSync(resolve(at, `00${page}.png`), scan) }
const foldersOf = (work) => (existsSync(resolve(ARRIVALS, work)) ? readdirSync(resolve(ARRIVALS, work)).filter((name) => !name.startsWith('.')).sort().join() : '')
const shelfNow = () => JSON.parse(readFileSync(resolve(SECOND, 'library.json'), 'utf8')).series.map((series) => `${series.title}: ${series.chapters.map((chapter) => chapter.key + chapter.variants.map((variant) => `+${variant.name}`).join('')).join()}`).sort().join(' | ')
const settles = (wanted, ms) => until(() => { try { return shelfNow() === wanted } catch { return false } }, ms)
put(SHELF, 'Silver Kilo', 1)
put(SHELF, 'Silver Kilo', 2)
writeFileSync(resolve(SECOND, 'sites.json'), readFileSync(resolve(USER_DATA, 'sites.json')))
writeFileSync(resolve(SECOND, 'settings.json'), JSON.stringify({ gpuAcceleration: false, autoLookupOnline: false, webDownloadFolder: ARRIVALS, downloadFolders: [{ path: ARRIVALS, layout: 'series' }] }))
writeFileSync(resolve(SECOND, 'library.json'), JSON.stringify({
  version: 1, seriesCount: 1, progress: {}, read: {}, bookmarks: {}, followed: [], readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 },
  series: [{ id: 'kilo-1', title: 'Silver Kilo', rootPath: resolve(SHELF, 'Silver Kilo'), volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, chapters: [1, 2].map((number) => ({ key: String(number), number, label: `Chapter ${number}`, file: `Chapter ${number}`, kind: 'images', variants: [] })) }]
}))
const quick = { ...env, MANGA_SHELF_DOWNLOAD_DEBOUNCE: '150', MANGA_SHELF_DOWNLOAD_POLL: '400', MANGA_SHELF_DOWNLOAD_STABLE_MS: '900' }
;({ app, page } = await launchApp({ userData: SECOND, env: quick }))
await openSites(page)
await chooseSite(page, 'My Site')
await openWork(page, 'Silver Kilo')
await until(async () => await page.locator('.source-chapter-dl.is-done').count() === 2, 5000)
ok(await page.locator('.source-chapter-dl.is-done').count() === 2, 'the page of a work knows the chapters the library has in a folder of its name')
await page.click('[data-testid=download-menu]')
ok(/^All that are missing \(2\)$/.test(await words(page, '[data-testid=download-all]')) && /^All 4, also those you have$/.test(await words(page, '[data-testid=download-again]')), 'Download offers what is missing, and all of it only by name')
await shot(page, 'follow-10-same-name')
await page.click('[data-testid=download-all]')
await settles('Silver Kilo: 1,2,3,4')
ok(shelfNow() === 'Silver Kilo: 1,2,3,4' && foldersOf('Silver Kilo') === 'Chapter 3,Chapter 4', `they join that series, and nothing is there twice (${shelfNow()} / ${foldersOf('Silver Kilo')})`)
await until(async () => await page.locator('.source-chapter-dl.is-done').count() === 4, 5000)
ok(await page.locator('.source-chapter-dl.is-done').count() === 4, 'and the page knows them all')

/* another program writes a work whose name is only alike */
const question = () => page.locator('#download-match-dialog[open]')
put(ARRIVALS, 'Silver Kilo Returns', 1)
await question().waitFor({ timeout: 15000 })
await page.keyboard.press('Escape')
put(ARRIVALS, 'Silver Kilo Returns', 2)
await page.waitForTimeout(3500)
ok(await question().count() === 0, 'a question that was closed does not come back with the next chapter')
await page.click('[data-testid=notice] button:has-text("Choose now")')
await question().waitFor({ timeout: 5000 })
ok(/2 chapters/.test(await words(page, '#download-match-dialog')), '"Choose now" brings it back, with the chapter that came since')
await page.click('[data-testid=download-match-confirm]')
await settles('Silver Kilo Returns: 1,2 | Silver Kilo: 1,2,3,4')
ok(shelfNow() === 'Silver Kilo Returns: 1,2 | Silver Kilo: 1,2,3,4', `a new work is a work of its own (${shelfNow()})`)

/* both kinds of works are removed, one of them in the middle of its downloads */
const remove = async (title) => {
  await goHome(page)
  await page.locator('.series-card').filter({ has: page.getByText(title, { exact: true }) }).first().click()
  await openSeriesSettings(page)
  await page.click('button:has-text("Remove from library")')
  await page.click('.settings-actions .reader-control.danger')
}
await openSites(page)
await openWork(page, 'Silver Lima')
// Slow enough for the clicks below on a busy PC: the fourth chapter comes after about five seconds.
slow = 600
await page.click('[data-testid=download-menu]')
await page.click('[data-testid=download-all]')
await until(() => foldersOf('Silver Lima').includes('Chapter 1'))
await remove('Silver Lima')
await remove('Silver Kilo Returns')
await page.waitForTimeout(4000)
slow = 0
ok(shelfNow() === 'Silver Kilo: 1,2,3,4' && !foldersOf('Silver Lima').includes('Chapter 4'), `what is removed is gone, and its downloads stop (${shelfNow()} / ${foldersOf('Silver Lima')})`)
await app.close()
;({ app, page } = await launchApp({ userData: SECOND, env: quick }))
await page.waitForSelector('.series-card')
await page.waitForTimeout(5000)
ok(shelfNow() === 'Silver Kilo: 1,2,3,4', `it stays away after the next start (${shelfNow()})`)
await shot(page, 'follow-11-removed')
await app.close()
put(ARRIVALS, 'Silver Kilo Returns', 3)
;({ app, page } = await launchApp({ userData: SECOND, env: quick }))
await page.waitForSelector('.series-card')
await question().waitFor({ timeout: 8000 }).then(() => page.click('[data-testid=download-match-confirm]'), () => {})
await settles('Silver Kilo Returns: 1,2,3 | Silver Kilo: 1,2,3,4')
ok(shelfNow() === 'Silver Kilo Returns: 1,2,3 | Silver Kilo: 1,2,3,4', `a chapter that came while the app was closed brings a removed work back (${shelfNow()})`)
await app.close()
server.close()
