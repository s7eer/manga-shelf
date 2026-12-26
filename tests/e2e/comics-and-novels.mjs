// A site that has comics and novels side by side: Lotus, played by a server on this computer. What is read stands in the script of each page.
// Every name, title and sentence is made up. Its novels are novels everywhere, its comics stay what they were, and a
// library that 1.9.5 left behind, with a novel in it that was taken for a comic, goes on as if it had always known.
import { createServer } from 'node:http'
import { crc32, deflateSync } from 'node:zlib'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chooseSite, goHome, launchApp, openSheet, openSiteWork, ROOT, shot, siteWork } from './harness.mjs'
import { HAZELWOOD, LARKSPUR, LOTUS } from './made-up-sites.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const USER_DATA = resolve(ROOT, '.tmp/both-userdata')
const OLD_DATA = resolve(ROOT, '.tmp/both-old-userdata')
const DOWNLOADS = resolve(ROOT, '.tmp/both-downloads')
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
const COLOURS = [[96, 52, 60], [44, 72, 92], [88, 80, 48], [58, 84, 62], [84, 58, 92], [110, 74, 44], [52, 52, 70], [70, 90, 88]]
const covers = COLOURS.map((colour) => png(200, 300, colour))
const scan = png(1100, 1600, [235, 235, 230])
const map = `data:image/png;base64,${png(640, 360, [180, 150, 110]).toString('base64')}`

/* ---------- the site ---------- */
const BASE = LOTUS.baseUrl
const work = (slug, title, novel, chapters, more = {}) => ({ slug, title, novel, chapters, locked: 0, status: 'ONGOING', ...more })
const works = [
  work('silver-road', 'Silver Road ', true, 12), work('paper-kites', 'Paper Kites', false, 8, { locked: 1 }), work('last-lighthouse', 'The Last Lighthouse', true, 5, { locked: 1 }),
  work('glass-harbour', 'Glass Harbour', false, 4), work('winter-guard', 'Winter Guard', true, 3), work('tin-soldiers', 'Tin Soldiers', false, 6), work('letters-north', 'Letters From The North', true, 9), work('quiet-engine', 'Quiet Engine', false, 7)
]
const workOf = (slug) => works.find((entry) => entry.slug === slug)
const isLocked = (entry, number) => number > entry.chapters - entry.locked
/** The names their uploaders give them: with the number, in another language, or none. */
const titleOf = (entry, number) => (!entry.novel ? '' : number === 1 ? '1 - الميناء' : number === 2 ? 'Chapter 2' : number === 3 ? 'الفصل الثـــالث' : '')
const written = (text) => (text === null ? 'null' : `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/</g, '\\x3C')}"`)
const came = (entry, number) => new Date(Date.now() - (works.indexOf(entry) + 1) * HOUR - (entry.chapters - number) * 24 * HOUR).toISOString()
const post = (entry) => ({
  id: works.indexOf(entry) + 1, slug: entry.slug, postTitle: entry.title, featuredImage: `https://storage.lotus.example/public/upload/${entry.slug}.png`, isNovel: entry.novel, seriesType: entry.novel ? 'NOVEL' : 'MANHWA', seriesStatus: entry.status, genres: [],
  chapters: [0, 1].map((back) => entry.chapters - back).filter((number) => number > 0).map((number) => ({ id: number, number, title: titleOf(entry, number), slug: `chapter-${number}`, createdAt: came(entry, number), isLocked: isLocked(entry, number) }))
})
const asScript = (value) => JSON.stringify(value).replace(/:true\b/g, ':!0').replace(/:false\b/g, ':!1').replace(/</g, '\\x3C')
const listPage = (url) => {
  const words = url.searchParams.get('searchTerm')?.toLowerCase()
  const only = url.searchParams.get('seriesType') === 'NOVEL'
  const found = (url.searchParams.get('page') ?? '1') === '1' ? works.filter((entry) => (!only || entry.novel) && (!words || entry.title.toLowerCase().includes(words))) : []
  return page(found.map(({ slug }) => `<a href="/series/${slug}"><img src="https://storage.lotus.example/public/upload/${slug}.png" alt=""></a>`).join(''), `{initialPosts:${asScript(found.map(post))}}`)
}
const page = (body, data) => `<html dir="rtl"><head><style>.none{display:none}</style></head><body><header><a href="/">مانجا اللوتس</a></header><main>${body}</main><script>$_TSR.router=($R=>$R[0]={matches:$R[1]=[${data}]})($R["tsr"])</script></body></html>`
const flag = (value) => (value ? '!0' : '!1')
const workPage = (entry) => page(`<h1>${entry.title}</h1>`, `$R[53]={data:$R[54]={slug:"${entry.slug}",post:$R[55]={id:7,slug:"${entry.slug}",postTitle:"${entry.title}",postContent:"\\x3Cp>قصة حارس يصل إلى ميناء بعيد ويبحث عن طريق العودة.\\x3C/p>",isNovel:${flag(entry.novel)},featuredImage:"https://storage.lotus.example/public/upload/${entry.slug}.png",seriesType:"${entry.novel ? 'NOVEL' : 'MANHWA'}",seriesStatus:"${entry.status}",genres:$R[56]=[$R[57]={id:16,name:"مغامرة",color:""}],author:""},initialChapters:$R[77]=[${Array.from({ length: entry.chapters }, (_, index) => entry.chapters - index).map((number, index) => `$R[${78 + index}]={id:${1000 + number},slug:"chapter-${number}",number:${number},title:${written(titleOf(entry, number))},chapterStatus:"PUBLIC",featuredImage:null,createdAt:"${came(entry, number)}",isLocked:${flag(isLocked(entry, number))},price:0}`).join(',')}]}}`)
const story = (number) => {
  const lines = Array.from({ length: 60 }, (_, index) => `<p dir="rtl">السطر ${index + 1} من الفصل ${number}: مشى الحارس على الرصيف ببطء، يعد خطواته واحدة بعد أخرى، ولم يسمع سوى صوت الماء.</p>`)
  lines.splice(20, 0, '<div>\n<p dir="ltr">***</p>\n</div>')
  return [
    '<p>&nbsp;</p>', `<p>🌸الفصل ${number}🌸</p>`, ...(number === 2 ? [`<p><img title="" style="width: 601px; transform: rotate(0.00rad) translateZ(0px);" src="${map}"></p>`] : []), ...lines,
    '<p>─────────────</p>', '<p>ترجمة: ســـارة 🌸</p>', '<p>لقراءة الفصول المتقدمة تجدونها في قناتي على التلي:</p>', '<p><a href="https://t.me/+abc">https://t.me/+abc</a></p>', '<p>لا تنسوا التّفاعل على الفصل 💗 وترك تعليق لطيف</p>'
  ].join('\n')
}
const chapterPage = (entry, number) => {
  const locked = isLocked(entry, number)
  const text = entry.novel && !locked ? story(number) : null
  const pages = entry.novel || locked ? [] : [1, 2, 3, 4].map((at) => `https://storage.lotus.example/data/${entry.slug}/c${number}/${at}.png`)
  return page(
    `<h1>${entry.title} الفصل ${number}</h1>${text ? `<section itemProp="articleBody"><div class="novel-reader-content prose" dir="rtl">${text}</div></section>` : ''}${pages.map((src) => `<img src="${src}" width="1100" height="1600">`).join('')}${locked ? '<p>افتح الفصل بالعملات</p>' : ''}<section><p>كيف كان هذا الفصل؟</p></section>`,
    `$R[54]={data:$R[55]={status:200,chapter:$R[56]={id:${1000 + number},slug:"chapter-${number}",number:${number},title:${written(titleOf(entry, number))},price:0,isNovel:${flag(entry.novel)},isLocked:${flag(locked)},isAccessible:${flag(!locked)},team:$R[57]={id:5,name:"Team",bio:""},nextChapter:null,previousChapter:null,publicContentHtml:${written(text)},publicImages:$R[60]=[],requiresProtectedFetch:${flag(locked)}}}}`
  )
}

/* ---------- the server ---------- */
const seen = []
let silent = false
const server = createServer((request, response) => {
  const named = /^\/@([^/]+)(\/.*)$/.exec(request.url)
  const url = new URL(named?.[2] ?? request.url, `https://${named?.[1] ?? 'fake-site.com'}`)
  if (silent) return request.socket.destroy()
  const send = (type, body, status = 200) => { response.writeHead(status, { 'content-type': type }); response.end(body) }
  if (url.hostname === 'storage.lotus.example') return send('image/png', url.pathname.startsWith('/data/') ? scan : covers[Math.max(0, works.findIndex((entry) => url.pathname.endsWith(`/${entry.slug}.png`)))])
  if (url.hostname !== 'lotus.example') return send('text/html', 'gone', 404)
  seen.push(`${url.pathname}${url.search}`)
  if (url.pathname === '/' || url.pathname === '/series') return send('text/html; charset=utf-8', listPage(url))
  const [, , slug, chapter] = url.pathname.split('/')
  const entry = workOf(slug)
  const number = Number(/^chapter-(\d+)$/.exec(chapter ?? '')?.[1] ?? 0)
  if (!entry || (chapter && (!number || number > entry.chapters))) return send('text/html', 'gone', 404)
  return send('text/html; charset=utf-8', chapter ? chapterPage(entry, number) : workPage(entry))
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const env = { MANGA_SHELF_FAKE_SITE: `http://127.0.0.1:${server.address().port}`, MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0', MANGA_SHELF_PICK_WEB_DOWNLOAD: DOWNLOADS }
const SITES = [LOTUS, LARKSPUR, HAZELWOOD]

/* ---------- helpers ---------- */
const words = async (page, selector) => ((await page.locator(selector).first().textContent({ timeout: 5000 }).catch(() => '')) ?? '').replace(/\s+/g, ' ').trim()
const openSites = async (page) => { await goHome(page); await page.click('[data-testid=topbar-browse]'); await page.waitForSelector('[data-testid=sites-plate]') }
const group = (page, name) => page.click(`.pick button:has-text("${name}")`)
const chooseLotus = async (page) => { await chooseSite(page, 'Lotus'); await page.locator('[data-testid=lean-work]').first().waitFor() }
const openWork = async (page, title) => { await openSiteWork(page, title); await page.locator('.source-chapter-open').first().waitFor() }
const until = async (check, ms = 15_000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (await check()) return true; await new Promise((done) => setTimeout(done, 100)) } return false }
const inNovel = (page, text) => page.waitForFunction((wanted) => document.querySelector('#novel')?.textContent?.includes(wanted), text, { timeout: 15_000 }).then(() => true, () => false)
/** The first paragraph under the top bar. */
const lineAt = (page) => page.evaluate(() => { const top = document.querySelector('.novel-viewport').getBoundingClientRect().top + 80; return [...document.querySelectorAll('#novel [data-n]')].find((element) => element.getBoundingClientRect().bottom > top)?.textContent ?? '' })
const libraryIn = (folder) => JSON.parse(readFileSync(resolve(folder, 'library.json'), 'utf8'))
const settled = (page) => page.waitForTimeout(900)

/* ---------- 1. both kinds in one list ---------- */
let { app, page: window } = await launchApp({ userData: USER_DATA, fresh: true, env, sites: SITES })
await openSites(window)
await chooseLotus(window)
await until(async () => await window.locator('[data-testid=lean-work]').count() === 8)
/** By their names: the number of the newest chapter, and what is said of it. */
const cards = async () => Object.fromEntries(await window.locator('[data-testid=lean-work]').evaluateAll((all) => all.map((one) => [one.querySelector('strong').textContent, `${one.querySelector('.cut-number')?.textContent ?? ''} ${one.querySelector('small')?.textContent ?? ''}`.trim()])))
const both = await cards()
ok(Object.keys(both).length === 8, `Lotus shows what is new there, comics and novels (${Object.keys(both).length})`)
ok(/^12 Novel, 1 h$/.test(both['Silver Road']) && /^3 Novel, /.test(both['Winter Guard']), `a novel is called one, and its chapter by its number: ${both['Silver Road']} / ${both['Winter Guard']}`)
ok(both['Paper Kites'] === '7 1 day', `a comic beside it has its number and its time, those of the newest chapter that is not locked: ${both['Paper Kites']}`)
await window.waitForTimeout(500)
await shot(window, 'both-1-list')

/* ---------- 2. under Novels ---------- */
await window.evaluate(() => window.scrollTo(0, 0))
seen.length = 0
await group(window, 'Novels')
await until(async () => await window.locator('[data-testid=lean-work]').count() === 4)
ok(Object.keys(await cards()).sort().join() === 'Letters From The North,Silver Road,The Last Lighthouse,Winter Guard', `there Lotus shows its novels, and only those: ${Object.keys(await cards())}`)
ok(!Object.values(await cards()).some((line) => /Novel/.test(line)), 'where every work is a novel it is not said of each')
ok(seen.some((entry) => /seriesType=NOVEL/.test(entry)), 'the site itself is asked for them, so its pages are full')
await shot(window, 'both-2-novels')
await window.click('[data-testid=sites-reset]')
await openSheet(window)
const novels = await window.locator('.slice.is-on [data-testid=site-slice]').evaluateAll((all) => all.map((one) => one.querySelector('strong').textContent))
ok(novels.sort().join() === 'Larkspur,Lotus', `among the sites with novels it stands beside those that have nothing else: ${novels}`)
await window.locator('[data-testid=site-slice]').filter({ hasText: 'Lotus' }).click()
await window.keyboard.press('Escape')
await window.fill('#site-search', 'li')
await window.press('#site-search', 'Enter')
await until(async () => Object.keys(await cards()).join() === 'The Last Lighthouse')
ok(Object.keys(await cards()).join() === 'The Last Lighthouse', `a search there finds novels: ${Object.keys(await cards())}`)
await window.click('.field-clear')
await group(window, 'Everything')
await until(async () => await window.locator('[data-testid=lean-work]').count() === 8)
ok(Object.keys(await cards()).length === 8, 'under "Everything" it has all its works again')

/* ---------- 3. a novel, from its page into its reader ---------- */
await openWork(window, 'Silver Road')
ok(await words(window, '[data-testid=source-kind]') === 'A novel', 'its page says that it is a novel')
const names = (await window.locator('.source-chapter-open').evaluateAll((rows) => rows.map((row) => `${row.querySelector('b').textContent} ${row.querySelector('.source-chapter-name')?.textContent ?? ''}`.trim())))
ok(names.slice(0, 4).join(' | ') === '1 الميناء | 2 | 3 | 4', `its chapters have their number once, whatever their uploader wrote: ${names.slice(0, 4).join(' | ')}`)
await shot(window, 'both-3-work')
await window.locator('.source-chapter-open').nth(1).click()
ok(await inNovel(window, 'السطر 1 من الفصل 2') && await window.locator('#source-reader').count() === 0, 'a chapter opens in the reader for novels')
await window.waitForFunction(() => document.querySelector('.novel-picture img')?.naturalWidth === 640, null, { timeout: 5000 }).catch(() => {})
const read = await window.evaluate(() => ({
  title: document.querySelector('.novel-title')?.textContent, dir: document.querySelector('.novel-chapter')?.dir, first: document.querySelector('#novel [data-n="1"]')?.textContent,
  breaks: document.querySelector('.novel-chapter')?.querySelectorAll('hr').length, picture: document.querySelector('.novel-picture img')?.naturalWidth, text: document.querySelector('#novel').textContent
}))
ok(read.title === 'الفصل 2' && read.dir === 'rtl' && /^السطر 1/.test(read.first), `with its name over it once, from right to left (${read.title}, ${read.dir})`)
ok(read.picture === 640, 'the picture that stands in the text is shown')
await shot(window, 'both-4-reader')
await window.keyboard.press('End')
await window.waitForTimeout(800)
const foot = await window.evaluate(() => { const all = [...document.querySelectorAll('.novel-chapter[data-chapter="2"] [data-n]')].map((element) => element.textContent); return all.slice(-2) })
ok(/^السطر 60/.test(foot[0]) && foot[1] === 'ترجمة: ســـارة 🌸', `the text ends with who translated it, and not with their adverts: ${foot[1]}`)
await shot(window, 'both-5-end')
ok(!/t\.me|قناتي|تعليق|اللوتس|كيف كان/.test(await window.evaluate(() => document.querySelector('#novel').textContent)), 'no channel, no request for comments, nothing of the page around it')
ok(await until(async () => await window.locator('.novel-chapter[data-chapter="3"] [data-n]').count() > 0), 'the next chapter follows under it')

/* the place */
await window.keyboard.press('n')
await window.waitForTimeout(600)
await window.evaluate(() => { const target = [...document.querySelectorAll('.novel-chapter[data-chapter="3"] [data-n]')].find((element) => element.textContent.startsWith('السطر 30 ')); target.scrollIntoView({ block: 'start' }) })
await window.waitForTimeout(900)
const left = await lineAt(window)
await goHome(window)
await settled(window)
ok(/Silver Road/.test(await window.textContent('main')), 'the novel stands on Home while it is read')
await shot(window, 'both-6-home')
await window.locator('button:has-text("Resume")').first().click()
await inNovel(window, 'السطر 30 من الفصل 3')
await window.waitForTimeout(700)
ok(left && await lineAt(window) === left, `Resume goes back to the very line: ${(await lineAt(window)).slice(0, 24)}`)

/* ---------- 4. a locked chapter ---------- */
await openSites(window)
await chooseLotus(window)
await openWork(window, 'The Last Lighthouse')
await window.locator('.source-chapter-open').nth(4).click()
await window.waitForSelector('.novel-trouble', { timeout: 15_000 }).catch(() => {})
ok(/This chapter could not be opened.*This chapter is locked on its site/.test(await words(window, '.novel-trouble')), `a locked chapter is called locked: ${await words(window, '.novel-trouble')}`)
await shot(window, 'both-7-locked')

/* ---------- 5. followed, saved, and on the shelf ---------- */
await openSites(window)
await chooseLotus(window)
await openWork(window, 'Letters From The North')
await window.click('.source-follow')
await window.waitForFunction(() => document.querySelector('.source-follow')?.textContent?.includes('Following'))
await window.click('#source-to-library')
await window.locator('[data-testid=source-download]').first().click()
await until(async () => await window.locator('.source-chapter-dl.is-done').count() === 1)
ok(await window.locator('.source-chapter-dl.is-done').count() === 1 && !existsSync(resolve(DOWNLOADS, 'Letters From The North')), 'a chapter is saved as text, without a folder of pictures')
await window.click('.rail-item:has-text("Downloads")')
await window.waitForSelector('#source-downloads-dialog[open]')
ok(/Letters From The North/.test(await words(window, '#source-downloads-dialog')), 'and the list of downloads has it')
await window.keyboard.press('Escape')

/* ---------- 6. its comics are what they were ---------- */
await openSites(window)
await chooseLotus(window)
await openWork(window, 'Paper Kites')
ok(await window.locator('[data-testid=source-kind]').count() === 0 && /^8 chapters7 came /.test(await words(window, '#source-chapters-title')), `the page of a comic does not, and a locked chapter is no news: ${await words(window, '#source-chapters-title')}`)
ok(await window.locator('[data-testid=chapter-locked]').count() === 1 && await window.locator('.source-chapter:nth-child(8) [data-testid=chapter-locked]').count() === 1, 'it says which chapters its site keeps locked')
await window.click('[data-testid=download-menu]')
await window.locator('[role=menuitem]').first().waitFor()
ok((await window.locator('[role=menuitem]').allTextContents()).join() === 'All 7 chapters', `and does not offer them for download: ${await window.locator('[role=menuitem]').allTextContents()}`)
await window.keyboard.press('Escape')
await window.locator('.source-chapter-open').first().click()
await window.waitForFunction(() => document.querySelector('.source-reader-image')?.naturalWidth === 1100, null, { timeout: 15_000 }).catch(() => {})
ok(await window.locator('#source-reader').count() === 1 && await window.locator('#novel').count() === 0 && await window.evaluate(() => document.querySelector('.source-reader-image')?.naturalWidth === 1100), 'a comic opens on its pages, in the reader for pages')
await shot(window, 'both-8-comic')
await window.click('[data-back]')
await window.locator('.source-chapter-open').first().waitFor()
await window.locator('.source-chapter-open').nth(7).click()
await window.waitForFunction(() => /locked/.test(document.querySelector('#source-reader')?.textContent ?? ''), null, { timeout: 15_000 }).catch(() => {})
ok(/This chapter is locked on its site/.test(await window.locator('#source-reader').textContent()), 'and a locked one of its chapters is called locked')
await window.click('[data-back]')
await window.locator('.source-chapter-open').first().waitFor()
await window.locator('.source-chapter-open').nth(6).click()
await window.waitForFunction(() => document.querySelector('.source-reader-image')?.naturalWidth === 1100, null, { timeout: 15_000 }).catch(() => {})
await window.keyboard.press('n')
await window.waitForTimeout(500)
ok(/Chapter 7/.test(await words(window, '#source-reader')) && /The next chapter is locked on its site/.test(await window.locator('body').textContent()), 'nobody is led into it: after the last chapter that can be read the reader says why there is no next one')
await openSites(window)
const reading = async (kind) => { await group(window, kind); await window.waitForTimeout(500); return (await window.locator('[data-testid=since-row] .lean:has(.is-here) strong').allTextContents()).join(' | ') }
await window.locator('[data-testid=since-row] .lean:has(.is-here)').first().waitFor({ timeout: 8000 }).catch(() => {})
const [every, comics, texts] = [await reading('Everything'), await reading('Manhwa'), await reading('Novels')]
ok(every.split(' | ').length === 2 && comics && texts && comics !== texts && !comics.includes(' | ') && !texts.includes(' | '), `what is being read on sites goes with the kind: ${every}; ${comics}; ${texts}`)
await group(window, 'Everything')
await settled(window)
await app.close()

/* ---------- 7. a new chapter ---------- */
{
  const lib = libraryIn(USER_DATA)
  const novel = lib.series.find((series) => series.web?.url === `${BASE}/series/letters-north`)
  ok(novel?.workKind?.kind === 'novel' && novel.chapters.every((chapter) => chapter.kind === 'text') && lib.followed[0].kind === 'novel', 'the library keeps it as a novel')
  for (const entry of lib.followed) entry.checkedAt -= 7 * HOUR
  for (const series of lib.series) if (series.web) series.web.checkedAt -= 7 * HOUR
  writeFileSync(resolve(USER_DATA, 'library.json'), JSON.stringify(lib))
}
workOf('letters-north').chapters = 10
;({ app, page: window } = await launchApp({ userData: USER_DATA, env }))
await window.waitForSelector('[data-testid=news-badge]', { timeout: 30_000 }).catch(() => {})
await openSites(window)
const first = window.locator('[data-testid=since-row] [data-testid=lean-work]').first(), told = await first.getAttribute('aria-label')
ok(/^Letters From The North, chapter 10, 1 new/.test(told), `a new chapter is found: ${told}`)
await first.locator('.lean-no').click()
ok(await inNovel(window, 'السطر 1 من الفصل 10'), 'and opens in the reader for novels')
await settled(window)
await app.close()

/* ---------- 8. without a connection ---------- */
silent = true
;({ app, page: window } = await launchApp({ userData: USER_DATA, env }))
const opens = await window.evaluate((base) => Promise.all([1, 10, 4].map((number) => window.mangaShelf.readNovelChapter({ from: 'site', sourceId: 'lotus', url: `${base}/series/letters-north/chapter-${number}` }))), BASE)
ok(opens[0].ok && opens[1].ok && !opens[2].ok, 'without a connection the saved chapter and the one read before open, another one does not')
await app.close()
silent = false

/* ---------- 9. what 1.9.5 left behind ---------- */
rmSync(OLD_DATA, { recursive: true, force: true })
mkdirSync(OLD_DATA, { recursive: true })
const urlOf = (slug, number) => `${BASE}/series/${slug}${number ? `/chapter-${number}` : ''}`
const asComic = (slug, title, chapters, more = {}) => ({
  id: `${slug}-1`, title, rootPath: urlOf(slug), volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1,
  chapters: Array.from({ length: chapters }, (_, index) => ({ key: String(index + 1), number: index + 1, label: `Chapter ${index + 1}`, file: urlOf(slug, index + 1), variants: [] })),
  // Looked at a moment ago: nothing asks the site by itself before the person does something.
  web: { sourceId: 'lotus', url: urlOf(slug), thumbnail: `https://storage.lotus.example/public/upload/${slug}.png`, shelved: true, checkedAt: Date.now() }, ...more
})
writeFileSync(resolve(OLD_DATA, 'settings.json'), JSON.stringify({ gpuAcceleration: false, autoLookupOnline: false, webDownloadFolder: DOWNLOADS }))
writeFileSync(resolve(OLD_DATA, 'library.json'), JSON.stringify({
  version: 1, seriesCount: 2, bookmarks: {}, readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 },
  series: [
    asComic('silver-road', 'Silver Road', 12, { volumeMap: [6, 6], volumeMapSource: 'inkwell', workKind: { kind: 'manhwa', from: 'anilist' }, anilist: { id: 77, title: 'Silver Road', status: 'RELEASING', genres: [], synonyms: [] } }),
    asComic('paper-kites', 'Paper Kites', 8)
  ],
  progress: { 'silver-road-1': { chapterKey: '4', page: 1, variant: null, updatedAt: Date.now() }, 'paper-kites-1': { chapterKey: '2', page: 1, variant: null, updatedAt: Date.now() - 1000 } },
  read: { 'silver-road-1': ['1', '2', '3'], 'paper-kites-1': ['1'] },
  followed: [{ sourceId: 'lotus', url: urlOf('winter-guard'), title: 'Winter Guard', thumbnail: null, followedAt: Date.now() - HOUR, checkedAt: Date.now() - HOUR }],
  news: [{ sourceId: 'lotus', work: urlOf('winter-guard'), workTitle: 'Winter Guard', thumbnail: null, url: urlOf('winter-guard', 3), title: 'الفصل 3', seenAt: Date.now() - HOUR }]
}))
writeFileSync(resolve(OLD_DATA, 'source-downloads.json'), JSON.stringify({ version: 2, jobs: [{ id: 'old-1', sourceId: 'lotus', seriesTitle: 'Silver Road', chapterTitle: 'الفصل 5', chapterUrl: urlOf('silver-road', 5), number: 5, maxRealNumber: 12, workUrl: urlOf('silver-road'), status: 'error', error: 'This chapter has no pages. It may be locked on the site.', pagesTotal: null, pagesDone: 0, folder: null, createdAt: 1, updatedAt: 2 }] }))
;({ app, page: window } = await launchApp({ userData: OLD_DATA, env, sites: SITES }))
await window.waitForSelector('.series-card')
await shot(window, 'both-9-old-home')
await window.locator('button:has-text("Resume")').first().click()
let flashed = false
for (let index = 0; index < 40 && !await window.locator('#novel .novel-chunk [data-n]').count(); index++) { flashed ||= /no pages|could not/i.test(await window.locator('#source-reader').textContent({ timeout: 50 }).catch(() => '')); await window.waitForTimeout(50) }
ok(await inNovel(window, 'السطر 1 من الفصل 4') && await window.locator('#source-reader').count() === 0, 'a novel that was kept as a comic opens in the reader for novels, at the same chapter')
ok(!flashed, 'and nothing says on the way that it has no pages')
await shot(window, 'both-10-old-novel')
await window.keyboard.press('Escape')
await window.waitForSelector('.series-card', { timeout: 5000 }).catch(() => {})
ok(await window.locator('.series-card').count() > 0, 'Back leads home, not to a reader that cannot show it')
await settled(window)
{
  const lib = libraryIn(OLD_DATA)
  const novel = lib.series.find((series) => series.id === 'silver-road-1')
  ok(novel.chapters.every((chapter, index) => chapter.kind === 'text' && chapter.key === String(index + 1)) && novel.workKind.kind === 'novel', 'the library knows now what it is, and every chapter keeps its key')
  ok(lib.read['silver-road-1'].join() === '1,2,3' && lib.progress['silver-road-1'].chapterKey === '4', 'what was marked as read stays so')
  ok(!novel.anilist && novel.volumeMap === null, 'and what was looked up for a comic of its name is gone')
  ok(lib.series.find((series) => series.id === 'paper-kites-1').chapters.every((chapter) => chapter.kind === undefined), 'the comic beside it was not touched')
}
await window.click('.rail-item:has-text("Downloads")')
await window.click('[data-testid^=source-download-retry-]')
await until(async () => await window.locator('.dl-job.status-done').count() === 1)
ok(await window.locator('.dl-job.status-done').count() === 1, `a download that had failed for want of pages is saved when it is tried again: ${await words(window, '.dl-job')}`)
await window.keyboard.press('Escape')
await openSites(window)
await window.click('[data-testid=yours-menu]')
await window.click('[data-testid=check-now]')
await until(async () => libraryIn(OLD_DATA).followed[0].kind === 'novel', 10_000)
await settled(window)
ok(libraryIn(OLD_DATA).followed[0].kind === 'novel', 'a work that was followed as a comic is known as a novel after the next look at it')
await siteWork(window, 'Winter Guard').locator('.lean-no').click()
ok(await inNovel(window, 'السطر 1 من الفصل 3') && await window.locator('#source-reader').count() === 0, 'a row of news from before opens the novel too')
await goHome(window)
await window.click('.series-card:has-text("Silver Road")')
await window.waitForSelector('[data-testid=novel-work]', { timeout: 5000 }).catch(() => {})
ok(await window.locator('[data-testid=novel-work]').count() === 1, 'its page on the shelf is the page of a novel')
await window.waitForTimeout(500)
await shot(window, 'both-11-old-work')
await app.close()
server.close()
