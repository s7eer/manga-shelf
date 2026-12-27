// The page of sites: works of all sites by days, the line to choose by, the sheet of sites, late and silent sites, the red line of the
// last visit, the reader's own works, and the search on one site. Sixteen made-up sites are played by a server on this computer.
import { createServer } from 'node:http'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { drawPng } from './fixtures.mjs'
import { chooseSite, chooseWord, goHome, launchApp, ROOT, SHOTS, SLOW } from './harness.mjs'
import { haveTable } from './known-table.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const nap = (ms) => new Promise((done) => setTimeout(done, ms))
const HOUR = 3_600_000
const only = process.argv.slice(2), part = (name) => !only.length || only.includes(name)

/* ---------- the sites ---------- */
const WORDS = 'Amber Birch Cedar Dune Ember Frost Grove Harbour Island Jade Kestrel Lantern Meadow North Orchard Prairie Quarry River Summit Thunder Valley Willow'.split(' ')
const THINGS = 'Road Harbour Moon Fox Lamp Engine Garden Orchard Bridge Compass Ferry Tower Letter Storm Mirror Bell Crown Path Shore Gate'.split(' ')
const nameOf = (at) => `${WORDS[at % WORDS.length]} ${THINGS[Math.floor(at / WORDS.length) % THINGS.length]}`
const slugOf = (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
/** Works that many know. The first of them is the best known one. */
const FAMOUS = ['One Piece', 'Solo Leveling', 'Kingdom', 'Hunter x Hunter', 'One-Punch Man', 'Berserk', 'Vagabond', 'Tower of God', 'Chainsaw Man', 'Bleach', 'Blue Lock', 'Vinland Saga', 'Dandadan', 'Haikyuu!!', 'Slam Dunk', 'Monster', 'Wind Breaker', 'Lookism', 'Attack on Titan', 'Death Note', 'Fullmetal Alchemist', 'Jujutsu Kaisen', 'Black Clover', 'Fairy Tail', 'Gintama', 'Dragon Ball', 'Claymore', 'Pluto', 'Akira', 'Dorohedoro', 'Beastars', 'Dr. Stone', 'Spy x Family', 'Horimiya', 'Noragami', 'Mob Psycho 100', 'Golden Kamuy', 'Mushishi', 'Made in Abyss', 'Blue Exorcist', 'Bakuman', 'Fire Punch', 'Blue Period', 'Kaiju No. 8', 'Gantz']
/** Works only the slow site has: more than the page keeps places free for. */
const ONLY_THERE = ['Naruto', 'Toriko', 'Rurouni Kenshin', 'Yu Yu Hakusho', 'Detective Conan', 'Great Teacher Onizuka', 'Hajime no Ippo', '20th Century Boys', 'Nana', 'Fruits Basket', 'Black Butler', 'Initial D', 'Ranma 1/2', 'Inuyasha', 'Shaman King', 'D.Gray-man']
/** Known works of some days ago. */
const OLDER = ['Eyeshield 21', 'Kuroko no Basket', 'Beelzebub', 'Soul Eater', 'Usogui', 'Kengan Ashura', 'Grand Blue', 'Barakamon', 'Trigun', 'Hellsing', 'Nodame Cantabile', 'Ajin']
const site = (at, more = {}) => ({ number: String(at + 1).padStart(2, '0'), name: `Site ${String(at + 1).padStart(2, '0')}`, language: at % 2 ? 'ar' : 'en', takes: 30 + (at * 37) % 160, works: [], asked: [], ...more })
const SITES = Array.from({ length: 16 }, (_, at) => site(at))
/** The works of a site: `[title, hours ago, chapter]`. `from`: so long ago the first one came that many know. */
const fill = (now, from = 4) => SITES.forEach((one, at) => {
  one.works = Array.from({ length: 50 }, (_, i) => [nameOf(at * 25 + i), i * 0.9 + at * 0.05 + (one.novels ? from - 4 : 0), 100 - i, now])
  const known = FAMOUS.filter((_name, i) => i % 9 === at)
  // Of Slam Dunk its site names no chapter: that is no news, and stands among the popular ones.
  known.forEach((title, i) => one.works.splice(4 + i * 9, 0, [title, from + i * 8 + at * 0.1, at === 5 && i === 1 ? 0 : 300 + at, now]))
})
SITES[14].novels = true
SITES[14].name = 'Harbour Novels'
SITES[15].name = 'موقع المنارة الطويل جدا للمانجا'
const cover = (tone) => drawPng(240, 360, (x, y) => [40 + tone * 15, 80 + y / 4, 200 - tone * 12])
const COVERS = Array.from({ length: 8 }, (_, tone) => cover(tone))
let gone = false
/** Covers take so long, some sites have no time for theirs, and this many of them were given up by the app before they came. */
const covers = { take: 0, never: [], dropped: 0, going: 0 }
const server = createServer(async (request, response) => {
  if (gone) return request.socket.destroy()
  const url = new URL(request.url, 'https://fake-site.com')
  const send = (body, type = 'text/html; charset=utf-8', status = 200) => { response.writeHead(status, { 'content-type': type }); response.end(body) }
  if (url.pathname.startsWith('/covers/')) {
    if (covers.never.some((number) => url.pathname.startsWith(`/covers/${number}`))) return send('busy', 'text/html', 503)
    if (covers.take) { covers.going++; response.on('close', () => { covers.going--; if (!response.writableEnded) covers.dropped++ }); await nap(covers.take) }
    return send(COVERS[url.pathname.length % 8], 'image/png')
  }
  const [, kind, number, slug, chapter] = /^\/(l|w|q)(\d\d)(?:\/([^/]+))?(?:\/([^/]+))?/.exec(url.pathname) ?? []
  const one = SITES.find((entry) => entry.number === number)
  if (!one) return send('gone', 'text/html', 404)
  one.asked.push(url.pathname + url.search)
  if (one.silent) return send('busy', 'text/html', 500)
  await nap(one.takes)
  if (chapter) return send(one.novels ? `<h1>Chapter</h1><div class="text">${'<p>It was a quiet evening in the harbour, and nobody had seen the ferry come in.</p>'.repeat(12)}</div>` : `<div class="reader">${[1, 2, 3].map((page) => `<img src="/covers/${number}-${slug}-${page}.png" width="800" height="1200">`).join('')}</div>`)
  if (slug) {
    const [title, , top] = one.works.find(([title]) => slugOf(title) === slug) ?? [slug, 0, 3]
    const newest = top || 42
    return send(`<h1>${title}</h1><ul class="chapters">${Array.from({ length: Math.min(12, newest) }, (_, i) => `<li><a href="/w${number}/${slug}/chapter-${newest - i}/">Chapter ${newest - i}</a></li>`).join('')}</ul>`)
  }
  const page = Number(url.searchParams.get('page') ?? 1), wanted = url.searchParams.get('q')?.toLowerCase()
  const list = wanted === undefined ? one.works : one.works.filter(([title]) => title.toLowerCase().includes(wanted))
  send(`<html><body>${list.slice((page - 1) * 25, page * 25).map(([title, hours, number_, now]) => `<div class="card"><a href="/w${number}/${slugOf(title)}/"><img src="/covers/${number}-${slugOf(title)}.png" alt="${title}"></a><h3><a href="/w${number}/${slugOf(title)}/">${title}</a></h3>${number_ ? `<a href="/w${number}/${slugOf(title)}/chapter-${number_}/">Chapter ${number_}</a>` : ''} <time datetime="${new Date(now - hours * HOUR).toISOString()}">${Math.round(hours)} hours ago</time></div>`).join('')}</body></html>`)
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const idOf = (one) => `custom:s${one.number}-fake-site.com`
const baseOf = (one) => `https://s${one.number}-fake-site.com`

/* ---------- the app ---------- */
const EMPTY = { version: 1, series: [], intentionalEmpty: true, progress: {}, read: {}, bookmarks: {}, readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 }, news: [], followed: [] }
const folderOf = (name) => resolve(ROOT, `.tmp/sites-wall-${name}`)
async function start(name, { library, fresh = true, env = {} } = {}) {
  const userData = folderOf(name)
  if (fresh) { rmSync(userData, { recursive: true, force: true }); mkdirSync(userData, { recursive: true }) }
  if (fresh) writeFileSync(resolve(userData, 'sites.json'), JSON.stringify({
    version: 1, sites: SITES.map((one) => ({ id: idOf(one), name: one.name, baseUrl: baseOf(one), language: one.language, recipe: { render: [], works: `w${one.number}/*`, list: `/l${one.number}?page={n}`, search: `/q${one.number}?q={q}`, ...(one.novels ? { novels: true } : {}) } }))
  }))
  if (fresh) haveTable(userData, [FAMOUS[0], ...ONLY_THERE, ...FAMOUS.slice(1).map((name) => (/^(?:Solo Leveling|Tower of God|Wind Breaker|Lookism)$/.test(name) ? [name, { kind: 'manhwa' }] : name)), ...OLDER])
  if (library) writeFileSync(resolve(userData, 'library.json'), JSON.stringify({ ...EMPTY, ...library }))
  const { app, page } = await launchApp({ userData, env: { MANGA_SHELF_FAKE_SITE: `http://127.0.0.1:${server.address().port}`, MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_SOURCES_BACKOFF_MS: '0', MANGA_SHELF_WATCH: 'off', ...env } })
  await page.waitForSelector('[data-testid=topbar-browse]')
  const size = async (w, h) => { await app.evaluate(({ BrowserWindow }, [w, h]) => { const window = BrowserWindow.getAllWindows()[0]; window.unmaximize(); window.setSize(w, h) }, [w, h]); await page.waitForFunction((w) => Math.abs(innerWidth - w) < 20, w); await nap(250) }
  await size(1600, 1000)
  return { app, page, size, sites: () => page.click('[data-testid=topbar-browse]') }
}
const works = (page) => page.waitForSelector('[data-testid=sites-wall] [data-testid=lean-work]', { timeout: 20000 })
const title = (page) => page.locator('#sources-title').textContent()
const plate = async (page) => (await page.locator('[data-testid=sites-plate] b').textContent()).trim()
/** Every row that is drawn: its height on the page and what its strips say. A novel and a manga with one name are two works, so their keys tell them apart. */
const rows = (page, box = '.sites-rows') => page.evaluate((box) => [...document.querySelectorAll(`${box} .lean-box`)].map((row) => ({ top: (function topOf(one) { return one ? one.offsetTop + topOf(one.offsetParent) : 0 })(row), names: [...row.querySelectorAll('[data-testid=lean-work] strong')].map((name) => name.textContent), keys: [...row.querySelectorAll('[data-testid=lean-work]')].map((one) => one.dataset.focusKey), over: row.querySelector('.lean-over')?.textContent ?? '', line: row.querySelector('.red-line') ? row.querySelector('.red-line').textContent || '|' : '', bones: row.querySelectorAll('.is-bone').length, wide: row.querySelectorAll('.is-wide').length, rest: row.querySelector('.is-rest')?.textContent ?? '', seen: row.querySelectorAll('.is-seen').length })), box)
const shot = (page, name) => page.screenshot({ path: resolve(SHOTS, `sites-wall-${name}.png`) })
const asked = (page) => SITES.reduce((sum, one) => sum + one.asked.filter((path) => path.startsWith('/l') && path.endsWith(`page=${page}`)).length, 0)

/* ---------- the first visit ---------- */
if (part('first')) {
  fill(Date.now())
  const { app, page, size, sites } = await start('first')
  await sites()
  await page.waitForSelector('.sites')
  const early = await rows(page)
  ok(await title(page) === 'Just out' && early.length >= 4 && early[0].bones === 8, `without anything followed it begins with "Just out", and every place is there from the first moment (${early.map((row) => row.bones)})`)
  await works(page); await nap(300)
  const now = await rows(page)
  ok(now[0].names.length === 8 && now[0].top === early[0].top && now[1].top === early[1].top, `then the works stand in these places (${now[0].names.slice(0, 3).join(', ')} ..., ${early.slice(0, 2).map((row) => row.top)} and ${now.slice(0, 2).map((row) => row.top)})`)
  ok(FAMOUS.includes(now[0].names[0]) && now[0].names.every((one) => FAMOUS.includes(one)) && now[0].wide === 1, 'the best known works stand in the first row, and one of them leads it')
  ok(/^(Today|Yesterday|Since yesterday)$/.test(now[1].over), `the wall goes by days (${now.map((row) => row.over).filter(Boolean).join(', ')})`)
  const all = now.flatMap((row) => row.keys)
  ok(new Set(all).size === all.length, `each work stands there once (${all.length})`)
  ok(now.some((row) => /lesser known/.test(row.rest)), `what few know waits behind a plate (${now.map((row) => row.rest).filter(Boolean)[0]})`)
  ok(await plate(page) === '16 sites', `the plate says from how many sites (${await plate(page)})`)
  await shot(page, 'first')

  // Behind the plate.
  const rest = page.locator('[data-testid=lean-rest]').first(), before = await page.locator('.is-few').count()
  await rest.scrollIntoViewIfNeeded(); await rest.click(); await nap(400)
  ok(before === 0 && await page.locator('.lean-box.is-few [data-testid=lean-work]').count() > 10 && await rest.getAttribute('aria-expanded') === 'true', 'and is opened under its row')
  await rest.click(); await nap(200)
  ok(await page.locator('.lean-box.is-few').count() === 0, 'and closed again')

  // Down the wall, and back from a work.
  const first = asked(1)
  for (let i = 0; i < 40 && !asked(2); i++) { await page.mouse.move(800, 600); await page.mouse.wheel(0, 700); await nap(120) }
  await nap(1500)
  ok(asked(2) > 0, `it goes on by itself while one scrolls: ${asked(2)} sites were asked for a further page`)
  ok(asked(1) === first, 'and none for its first page again')
  for (let i = 0; i < 40; i++) { await page.mouse.wheel(0, 900); await nap(200) }
  const drawn = await rows(page), down = drawn.flatMap((row) => row.names), lacks = FAMOUS.filter((name) => name !== 'Slam Dunk' && !down.includes(name)), twice = drawn.flatMap((row) => row.keys).filter((key, at, keys) => keys.indexOf(key) !== at)
  const wrong = [lacks.length && `without ${lacks.join(', ')}`, twice.length && `twice: ${twice.join(', ')}`, await page.locator('[data-testid=new-works]').count() && 'with a plate "New series"', drawn.at(-1).bones && `with ${drawn.at(-1).bones} empty places at the end`].filter(Boolean)
  ok(!wrong.length, `down to its end every well known work stands there, once (${[`${down.length} works`, ...wrong].join(', ')})`)
  await rest.scrollIntoViewIfNeeded(); await rest.click(); await nap(400)
  const strip = page.locator('.is-few [data-testid=lean-work]').nth(60)
  await strip.scrollIntoViewIfNeeded(); await nap(500)
  const at = await page.evaluate(() => scrollY), name = await strip.locator('strong').textContent(), key = await strip.getAttribute('data-focus-key')
  const place = await strip.boundingBox()
  await strip.locator('.lean-words').click(); await page.waitForSelector('#source-manga')
  await page.click('[data-back]'); await page.waitForSelector('.sites'); await nap(300)
  const back = await page.locator(`[data-focus-key="${key}"]`).boundingBox()
  ok(Math.abs(await page.evaluate(() => scrollY) - at) < 2 && Math.abs(back.y - place.y) < 2 && await page.evaluate(() => document.activeElement?.dataset.focusKey) === key, `coming back from ${name} lands on it, where it stood, with the plate still open (${Math.round(place.y)}, ${Math.round(back.y)})`)

  // The window gets another size: the rows are laid out anew, and what was looked at stays there.
  await page.evaluate(() => { document.activeElement.blur(); scrollTo(0, 1500) }); await nap(600)
  const top = () => page.evaluate(() => { const one = [...document.querySelectorAll('.sites-rows .lean[data-focus-key]')].find((strip) => strip.getBoundingClientRect().top > 60); return { key: one.dataset.focusKey, top: one.getBoundingClientRect().top } })
  const placeOf = (key) => page.evaluate((key) => document.querySelector(`[data-focus-key="${CSS.escape(key)}"]`)?.getBoundingClientRect().top ?? null, key)
  const stood = await top()
  await size(1100, 700); const small = await placeOf(stood.key)
  ok(small !== null && Math.abs(small - stood.top) < 12, `in a window of another size the same work stands there (${Math.round(stood.top)} and ${small === null ? 'gone' : Math.round(small)})`)
  await size(1600, 1000)

  // Popular, without days.
  await page.evaluate(() => scrollTo(0, 0))
  await page.click('[data-testid=sites-order] button:has-text("Popular")'); await works(page); await nap(300)
  const popular = await rows(page, '.sites-wall')
  ok(popular.every((row) => !row.over && !row.line) && popular[0].wide === 1, `"Popular" has no days (${popular[0].names.slice(0, 3).join(', ')} ...)`)
  const lines = await page.evaluate(() => [...document.querySelectorAll('.sites-wall .lean-row')].filter((row) => /Slam Dunk/.test(row.textContent)).map((row) => new Set([...row.querySelectorAll('.lean:not(.is-wide) .lean-words')].map((words) => Math.round(words.getBoundingClientRect().top))).size))
  ok(lines.join() === '1', `a work without a chapter has its name in one line with the others (${lines})`)
  await page.click('[data-testid=sites-order] button:has-text("New")')

  /* ---- the sheet ---- */
  await page.click('[data-testid=sites-plate]')
  const sheet = page.locator('[data-testid=site-sheet]'), slices = page.locator('[data-testid=site-slice]')
  ok(await sheet.isVisible() && await slices.count() === 16 && await page.locator('.slice.is-on').count() === 16, 'the sheet shows every site, all of them in colour')
  await shot(page, 'sheet')
  await slices.filter({ hasText: 'Site 03' }).click(); await nap(300)
  ok(await plate(page) === 'Site 03' && await page.locator('.slice.is-on').count() === 1 && await sheet.isVisible(), 'the first press means this one alone, and the sheet stays open')
  await slices.filter({ hasText: 'Site 05' }).click()
  ok(await plate(page) === '2 sites', 'the next one adds a site')
  await page.locator('.slice', { hasText: 'Site 04' }).hover(); await page.locator('.slice', { hasText: 'Site 04' }).locator('[data-testid=site-only]').click()
  ok(await plate(page) === 'Site 04', '"Only" means it alone again')
  await page.locator('.slice-language:has-text("Arabic")').click()
  ok(await plate(page) === '8 sites', `the name of a language stands for all of its sites (${await plate(page)})`)
  await page.click('[data-testid=sites-all]')
  ok(await plate(page) === '16 sites' && await page.locator('[data-testid=sites-reset]').count() === 0, 'and "All" for everything')
  await slices.filter({ hasText: 'Site 02' }).focus()
  for (const press of ['ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'Enter']) await page.keyboard.press(press)
  ok(await page.evaluate(() => document.activeElement?.title) === 'Site 04' && await page.locator('.slice.is-on').count() === 1, `the arrow keys go from site to site, and Enter chooses (${await page.evaluate(() => document.activeElement?.title)})`)
  ok(await page.evaluate(() => getComputedStyle(document.activeElement.querySelector('.slice-art')).outlineStyle) === 'solid', 'with a line around it')
  await page.keyboard.press('Escape'); await nap(150)
  ok(!await sheet.count() && await page.evaluate(() => document.activeElement?.dataset.testid) === 'sites-plate', 'Escape closes the sheet and stays on the page')
  await page.click('[data-testid=sites-reset]')
  ok(await plate(page) === '16 sites', 'the cross brings all of them back')

  /* ---- kinds and languages ---- */
  await chooseWord(page, 'Novels'); await works(page)
  ok(await plate(page) === 'Harbour Novels' && (await page.locator('[data-testid=lean-work] small').allTextContents()).every((text) => !/Site \d/.test(text)), `"Novels" leaves the sites that have some (${await plate(page)})`)
  await chooseWord(page, 'English'); await nap(200)
  ok(await page.locator('.pick button[aria-pressed=true]').first().textContent() === 'Novels', 'and goes with a language')
  await chooseWord(page, 'Manga'); await nap(300)
  ok((await page.locator('.pick button[aria-pressed=true]').allTextContents()).join() === 'Manga,English,New', 'one press changes one thing')
  await chooseWord(page, 'Everything')
  // More choices than the page keeps answers for, and back to the first one.
  for (const language of ['Arabic', 'English', 'Both']) for (const kind of ['Manga', 'Manhwa', 'Manhua', 'Novels', 'Everything']) {
    await chooseWord(page, language).catch(() => {})
    await chooseWord(page, kind).catch(() => {})
    await nap(120)
  }
  await nap(400)
  ok(await page.locator('.sites').count() === 1 && await page.locator('.sites-wall [data-testid=lean-work]').count() > 10, 'after fifteen others the first choice stands there again')

  /* ---- one site ---- */
  await chooseSite(page, 'Site 02'); await works(page); await nap(200)
  const own = await rows(page), listed = own.flatMap((row) => row.names)
  ok(own.every((row) => !row.rest) && listed.length > 20, `of one site nothing is behind a plate (${listed.length} works)`)
  ok(/^(\d+ (min|h)|\d+ days?)$/.test(await page.locator('.sites-wall .lean-words small').first().textContent()), `and the time stands where its name would be said again and again (${await page.locator('.sites-wall .lean-words small').first().textContent()})`)
  ok(await page.getAttribute('#site-search', 'placeholder') === 'Find a series on Site 02', 'the field looks there')
  await page.fill('#site-search', 'harbour'); await page.press('#site-search', 'Enter')
  await page.waitForFunction(() => document.querySelector('#sources-title').textContent === 'On Site 02' && document.querySelectorAll('[data-testid=lean-work]').length > 0, null, { timeout: 8000 }).catch(() => {})
  const found = await page.locator('[data-testid=lean-work] strong').allTextContents()
  ok(found.length > 1 && found.every((text) => /harbour/i.test(text)), `a search on it finds ${found.length} works`)
  await page.fill('#site-search', 'zzqqxx'); await page.press('#site-search', 'Enter')
  await page.waitForSelector('.source-state')
  ok(/^Nothing is called that/.test(await page.locator('.source-state').textContent()), 'and says when there is none')
  await page.click('[data-testid=all-sites]'); await nap(200)
  ok(await page.inputValue('#site-search') === 'zzqqxx' && await page.locator('[data-testid=all-sites]').count() === 0, 'the same words can be looked for on all sites')
  await page.click('.field-clear'); await works(page)
  ok(await plate(page) === 'Site 02', 'without words the page is there as it was')

  /* ---- a small window, and one for a slow PC ---- */
  await page.click('[data-testid=sites-reset]')
  await size(720, 560); await nap(300)
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), '720x560: nothing scrolls sideways')
  await page.click('[data-testid=pick-kind]'); await page.click('[data-testid=pop-menu] button:has-text("Manhwa")'); await nap(300)
  ok(/^Manhwa/.test(await page.locator('[data-testid=pick-kind]').textContent()), 'the kinds stand behind one plate')
  await page.click('[data-testid=pick-kind]'); await page.click('[data-testid=pop-menu] button:has-text("Everything")')
  await page.click('[data-testid=sites-plate]'); await nap(300)
  const box = await sheet.boundingBox()
  ok(box.x >= 76 && box.x + box.width <= 720 && box.y + box.height <= 560, `the sheet fits as well (${Math.round(box.width)}x${Math.round(box.height)})`)
  await shot(page, '720x560')
  await slices.filter({ hasText: SITES[15].name }).click(); await page.keyboard.press('Escape'); await nap(300)
  const bar = await page.locator('[data-testid=sites-bar]').boundingBox(), from = await page.locator('.from').boundingBox()
  ok(bar.height < 45 && from.x + from.width <= 720 && await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `one line stays one line with a site of a long name (${Math.round(bar.height)} px high)`)
  await shot(page, '720x560-one-site'); await page.click('[data-testid=sites-reset]')
  await size(2560, 1400); await works(page); await nap(600)
  await shot(page, '2560x1400')
  await size(1600, 1000)
  await page.evaluate(() => document.documentElement.toggleAttribute('data-light', true))
  await page.click('[data-testid=sites-plate]'); await nap(200)
  ok(await page.evaluate(() => [...document.querySelectorAll('.slice-art img, .lean-art img')].every((image) => getComputedStyle(image).filter === 'none')), 'light mode draws no filters')
  await page.keyboard.press('Escape')
  await chooseSite(page, 'Site 02')
  await app.close()

  // The next start: the choice is still there, and so is the page.
  const again = await start('first', { fresh: false })
  await again.sites(); await works(again.page)
  ok(await plate(again.page) === 'Site 02', 'what was chosen is still chosen at the next start')
  await nap(300)
  const gap = await again.page.evaluate(() => Math.round(document.querySelector('.sites-wall .lean-over').getBoundingClientRect().top - Math.max(...[...document.querySelectorAll('.sites-first .lean-words > *')].map((one) => one.getBoundingClientRect().bottom))))
  ok(gap > 8 && gap < 50, `the wall begins close under the first row, also where that has nothing of the reader's own (${gap} px)`)
  await again.app.close()
}

/* ---------- the names of days ---------- */
if (part('names')) {
  fill(Date.now())
  // Nine works since yesterday: the first row takes eight of them, so one is left on the wall, and right behind it begins the week.
  const midnight = new Date().setHours(0, 0, 0, 0), before = (hours) => (Date.now() - midnight) / HOUR + hours
  SITES[1].works = Array.from({ length: 40 }, (_, i) => [nameOf(i), i ? before(i < 9 ? 1 + i * 0.1 : i < 11 ? 72 + i : 300 + i) : 0, 100 - i, Date.now()])
  const { app, page, size, sites } = await start('names')
  await sites(); await works(page); await chooseSite(page, 'Site 02')
  /** The names in each row that has several: what they say, and where their words begin and end. */
  const names = () => page.evaluate(() => [...document.querySelectorAll('.sites-wall .lean-box')].map((row) => [...row.querySelectorAll('.lean-over')].map((name) => {
    const words = document.createRange(); words.selectNodeContents(name)
    const { left, right, height } = words.getBoundingClientRect()
    return { says: name.textContent, left: Math.round(left), right: Math.round(right), high: Math.round(height) }
  })).filter((row) => row.length > 1))
  for (const wide of [1100, 1600, 2400]) {
    await size(wide, 1000); await nap(700)
    const rows = await names()
    ok(rows.length > 0 && rows[0][0].says === 'Since yesterday' && rows.every((row) => row.every(({ left }, at) => !at || left > row[at - 1].right)), `no name of a day lies on the next one at ${wide} px: ${rows.map((row) => row.map(({ says, left, right, high }) => `${says} ${left} to ${right}, ${high} high`).join(' | ')).join(' || ')}`)
  }
  await size(1600, 1000); await nap(500); await shot(page, 'names')
  await app.close()
}

/* ---------- covers: a quick way down, and sites that have no time for theirs ---------- */
if (part('covers')) {
  fill(Date.now())
  const { app, page, sites } = await start('covers', { env: { MANGA_SHELF_SOURCES_BACKOFF_MS: '4000' } })
  await sites(); await works(page); await nap(1500)
  /** Works of the other sites on the screen, how many of them have their cover, and how many were passed that have none; then works of those eight without one. */
  const look = () => page.evaluate(() => {
    const all = [...document.querySelectorAll('[data-testid=lean-work]')].map((one) => ({ ...one.getBoundingClientRect().toJSON(), has: !!one.querySelector('.lean-art > *'), busy: /Site 0[1-8]/.test(one.textContent) })), calm = all.filter(({ busy }) => !busy)
    const seen = ({ top, bottom }) => bottom > 0 && top < innerHeight, here = calm.filter(seen)
    return { here: here.length, have: here.filter(({ has }) => has).length, passed: calm.filter(({ bottom, has }) => bottom < -innerHeight && !has).length, busy: all.filter((one) => one.busy && seen(one) && !one.has).length }
  })
  const whole = async (most) => { const from = Date.now(); for (;;) { const now = await look(), took = Date.now() - from; if (now.here === now.have || took > most) return { ...now, took }; await nap(100) } }
  // Everything a day has, also what few know: dozens of rows.
  await page.mouse.move(800, 600)
  const plates = () => page.locator('[data-testid=lean-rest]').evaluateAll((all) => all.map((one) => parseInt(one.getAttribute('aria-label'))))
  for (let i = 0; i < 200 && !(await plates()).some((count) => count > 150); i++) { await page.mouse.wheel(0, 500); await nap(150) }
  const rest = page.locator('[data-testid=lean-rest]').nth((await plates()).findIndex((count) => count > 150))
  covers.never = SITES.slice(0, 8).map(({ number }) => number)
  await rest.scrollIntoViewIfNeeded(); await rest.click(); await page.waitForSelector('.lean-box.is-few')
  // They open under the plate, which can stand at the foot of the window.
  await page.evaluate(() => scrollBy(0, document.querySelector('.lean-box.is-few').getBoundingClientRect().top - innerHeight * 0.55)); await nap(300)
  const beside = await whole(12_000)
  ok(beside.busy > 5 && beside.here > 8 && beside.here === beside.have && beside.took < 7000 * SLOW, `sites that have no time for their covers do not hold up those of the others (${beside.have} of ${beside.here} in ${beside.took} ms, ${beside.busy} beside them are missing)`)

  covers.take = 400
  // Past its end by some screens: what counts are rows that were passed by more than one.
  for (let i = 0; i < 60 && (i < 7 || await page.evaluate(() => [...document.querySelectorAll('.lean-box.is-few')].at(-1).getBoundingClientRect().bottom > innerHeight)); i++) { await page.mouse.wheel(0, 500); await nap(50) }
  const first = await look(), stopped = await whole(30_000)
  // Rows that are further away than two heights of the window are empty again.
  ok(first.passed > 4 && stopped.here > 4 && stopped.here === stopped.have && stopped.took < 22_000 * SLOW, `after a quick way down the covers on the screen come first (${stopped.have} of ${stopped.here} in ${stopped.took} ms; ${first.passed} were passed without theirs)`)
  await nap(3000)
  const later = await look()
  ok(later.passed > first.passed * 0.7, `what nobody stopped at is not asked for (${later.passed} of ${first.passed})`)
  await page.evaluate(() => scrollBy(0, -innerHeight * 3))
  const back = await whole(20_000)
  ok(back.here > 0 && back.here === back.have, `until somebody comes back to it (${back.have} of ${back.here})`)
  Object.assign(covers, { take: 0, never: [] })
  await app.close()
}

/* ---------- late and silent sites ---------- */
if (part('late')) {
  fill(Date.now())
  SITES[0].takes = 8000; SITES[3].silent = true
  SITES[0].works.splice(2, 0, ...ONLY_THERE.map((title, i) => [title, 2 + i * 0.05, 200, Date.now()]))
  SITES[4].works.splice(1, 0, ...OLDER.map((title, i) => [title, 70 + i * 0.1, 100, Date.now()]))
  // The best known work of all comes from the slowest site.
  // The others answer one after another as well, while somebody looks.
  SITES.forEach((one, at) => { if (at) one.takes = 100 + (at * 7 % 16) * 220 })
  const { app, page, size, sites } = await start('late')
  // High enough for the days below, which are pushed down first.
  await size(1600, 1390)
  await page.evaluate(() => {
    const topOf = (one) => (one ? one.offsetTop + topOf(one.offsetParent) : 0), seen = new Map()
    window.moves = []
    setInterval(() => { for (const one of document.querySelectorAll('.lean[data-focus-key]')) { const { focusKey: key } = one.dataset, top = topOf(one); if (seen.has(key) && Math.abs(seen.get(key) - top) > 2) window.moves.push(`${key} ${seen.get(key)} to ${top}`); seen.set(key, top) } }, 60)
  })
  await sites(); await works(page); await nap(700)
  const before = await rows(page), seen = before.flatMap((row) => row.names)
  ok(!seen.includes(FAMOUS[0]) && seen.length > 15, `the page does not wait for a slow site (${seen.length} works)`)
  ok(await page.locator('[data-testid=new-works]').count() === 0, 'and says nothing of it')
  // Further down: then the newest day is read to its end, and what comes for it now has no place there.
  await page.mouse.move(800, 600); await page.mouse.wheel(0, 700); await nap(500)
  await page.waitForSelector('[data-testid=new-works]', { timeout: 15000 }).catch(() => {})
  const after = await rows(page)
  const drawn = before.filter((row) => row.names.length), moved = drawn.flatMap((row, i) => (row.top === after[i].top && row.names.join() === after[i].names.slice(0, row.names.length).join() ? [] : [`${row.top} ${row.names.join()} is ${after[i].top} ${after[i].names.join()}`]))
  ok(drawn.length > 1 && !moved.length, `when it answers nothing moves (${drawn.length} rows)${moved.join('; ')}`)
  const jumps = await page.evaluate(() => window.moves)
  ok(!jumps.length, `nor did anything while the others answered one after another ${jumps.slice(0, 3).join(', ')}`)
  ok(await page.locator('[data-testid=new-works]').count() === 1, 'a plate says that there are new works')
  await shot(page, 'late')
  await page.click('[data-testid=new-works]'); await works(page)
  // Which of them stand in the first row depends on how much of the day is over: it shows the best known.
  const theirs = async () => (await rows(page)).flatMap(({ names }) => names).filter((name) => ONLY_THERE.includes(name))
  for (let i = 0; i < 50 && !(await theirs()).length; i++) await nap(100)
  const now = await theirs(), still = await page.locator('[data-testid=new-works]').count()
  ok(now.length > 0 && !still, `a press puts the page in order with them (${now.slice(0, 3).join(', ')}${still ? ', and more is new' : ''})`)

  await page.click('[data-testid=sites-plate]')
  const slice = page.locator('.slice', { hasText: 'Site 04' })
  ok(/No answer\s*Try again/.test(await slice.textContent()) && await page.locator('.thin .is-silent').count() >= 1, `a silent site says so on its slice (${(await slice.textContent()).trim()})`)
  await slice.hover(); await nap(200)
  ok(/^Site 04: .{12,}/.test(await slice.locator('[data-testid=site-slice]').getAttribute('title')) && await slice.locator('[data-testid=site-menu]').count() === 1, `pointed at, it says why, and what can be done with it is there (${await slice.locator('[data-testid=site-slice]').getAttribute('title')})`)
  await shot(page, 'silent')
  const times = SITES[3].asked.length
  SITES[3].silent = false
  await slice.locator('[data-testid=site-slice]').click()
  for (let i = 0; i < 50 && SITES[3].asked.length === times; i++) await nap(100)
  await page.waitForFunction(() => ![...document.querySelectorAll('.slice.is-silent')].some((one) => /Site 04/.test(one.textContent)), null, { timeout: 8000 }).catch(() => {})
  ok(SITES[3].asked.length > times && !/Try again/.test(await slice.textContent()), 'a press asks it again')
  SITES[3].silent = true
  await page.keyboard.press('Escape')
  await app.close()

  // On a slow line: whoever opens a work does not wait behind the covers of the wall.
  covers.take = 6000
  const slow = await start('covers')
  await slow.sites(); await works(slow.page); await nap(800)
  const own = await slow.page.locator('.sites-wall [data-testid=lean-work] strong').first()
  // A small window has fewer of them.
  const going = covers.going
  await own.click(); await slow.page.waitForSelector('#source-manga')
  for (let i = 0; i < 40 && covers.dropped < going; i++) await nap(100)
  ok(going > 1 && covers.dropped >= Math.min(going, 4), `covers that are on their way are given up when the page is left (${covers.dropped} of ${going})`)
  covers.take = 0
  await slow.page.click('[data-back]'); await works(slow.page)
  ok(await slow.page.waitForFunction(() => document.querySelectorAll('.sites-wall .lean-art img').length > 8, null, { timeout: 15000 }).then(() => true, () => false), 'and come when one is back')
  await slow.app.close()

  // One site alone that does not answer, on a day it was never read.
  const alone = await start('alone')
  await alone.sites(); await alone.page.waitForSelector('[data-testid=sites-plate]')
  await alone.page.click('[data-testid=sites-plate]'); await alone.page.waitForSelector('.slice.is-silent >> text=Site 04', { timeout: 15000 })
  await alone.page.locator('.slice', { hasText: 'Site 05' }).locator('[data-testid=site-slice]').click()
  await alone.page.locator('.slice', { hasText: 'Site 04' }).hover(); await alone.page.locator('.slice', { hasText: 'Site 04' }).locator('[data-testid=site-only]').click()
  await alone.page.keyboard.press('Escape')
  await alone.page.waitForSelector('[data-testid=site-silent]', { timeout: 10000 })
  ok(/^Site 04 did not answer/.test(await alone.page.locator('[data-testid=site-silent]').textContent()), `a site that is shown alone says why it is empty (${(await alone.page.locator('[data-testid=site-silent]').textContent()).slice(0, 60)})`)
  SITES[3].silent = false
  await alone.page.click('[data-testid=site-silent] button:has-text("Try again")')
  await works(alone.page)
  ok(await alone.page.locator('[data-testid=site-silent]').count() === 0, 'and "Try again" brings its works')
  await alone.app.close()
  SITES.forEach((one) => { one.takes = 40 })
}

/* ---------- the reader's own, the red line, the clock ---------- */
if (part('own')) {
  // Everything happens on a day that lies behind, so the hours are the same whenever this runs.
  const day = new Date(); day.setDate(day.getDate() - 2); day.setHours(22, 0, 0, 0)
  const NOW = day.getTime()
  fill(NOW)
  const own = (one, title, chapters, read) => ({
    id: `own-${slugOf(title)}`, title, rootPath: `${baseOf(one)}/w${one.number}/${slugOf(title)}/`, addedAt: 1, layout: 'chapters',
    chapters: Array.from({ length: chapters }, (_, i) => ({ key: `c${i + 1}`, number: i + 1, label: `Chapter ${i + 1}`, file: `${baseOf(one)}/w${one.number}/${slugOf(title)}/chapter-${i + 1}/`, kind: 'images', pageCount: 3, widePages: [], variants: [] })),
    web: { sourceId: idOf(one), url: `${baseOf(one)}/w${one.number}/${slugOf(title)}/`, thumbnail: null, shelved: false, checkedAt: NOW - HOUR }, read
  })
  const [a, b] = [own(SITES[1], 'Amber Garden', 100), own(SITES[2], 'Long Road Home', 40)]
  const news = (one, title, chapter, hours) => ({ sourceId: idOf(one), work: `${baseOf(one)}/w${one.number}/${slugOf(title)}/`, workTitle: title, thumbnail: null, url: `${baseOf(one)}/w${one.number}/${slugOf(title)}/chapter-${chapter}/`, title: `Chapter ${chapter}`, seenAt: NOW - hours * HOUR })
  const library = {
    // The third one is read from files. It is the same work as on the sites.
    series: [a, b, { id: 'files', title: 'Vagabond', rootPath: 'D:/Manga/Vagabond', addedAt: 1, layout: 'chapters', chapters: [{ key: 'c12', number: 12, label: 'Chapter 12', file: 'Chapter 12.cbz', kind: 'cbz', pageCount: 9, widePages: [], variants: [] }] }],
    progress: { files: { chapterKey: 'c12', page: 2, variant: null, updatedAt: NOW - 90 * HOUR }, [a.id]: { chapterKey: 'c98', page: 3, variant: null, updatedAt: NOW - 40 * HOUR }, [b.id]: { chapterKey: 'c12', page: 2, variant: null, updatedAt: NOW - 30 * HOUR } }, read: { [a.id]: ['c98'] },
    followed: [{ sourceId: idOf(SITES[1]), url: a.web.url, title: 'Amber Garden', thumbnail: null, followedAt: 1, checkedAt: Date.now() }, { sourceId: idOf(SITES[4]), url: `${baseOf(SITES[4])}/w05/${slugOf('Only Followed')}/`, title: 'Only Followed', thumbnail: null, followedAt: 1, checkedAt: Date.now() }],
    news: [news(SITES[1], 'Amber Garden', 99, 5), news(SITES[1], 'Amber Garden', 100, 5), news(SITES[4], 'Only Followed', 31, 9)]
  }
  const played = async (name, hour, visit, options = {}) => {
    const run = await start(name, { library, ...options }), now = new Date(NOW); now.setHours(hour)
    await run.page.clock.setFixedTime(now)
    await run.page.evaluate((visit) => { if (visit) localStorage.setItem('manga-shelf:sites-visit', JSON.stringify({ seen: visit, before: null })) }, visit)
    await run.sites(); await works(run.page); await nap(400)
    return run
  }
  const evening = await played('own', 22, NOW - 24.5 * HOUR)
  const { page } = evening
  const [first, ...wall] = await rows(page)
  const lines = await page.locator('[data-testid=since-row] [data-testid=lean-work]').evaluateAll((all) => all.map((one) => one.getAttribute('aria-label')))
  ok(/^Since yesterday$/.test(await title(page)) && lines[0] === 'Amber Garden, chapter 100, 2 new, you are at 98, 5 h, Site 02' && lines[1] === 'Only Followed, chapter 31, 1 new, 9 h, Site 05', `it begins with what is new for the reader (${await title(page)}: ${lines.slice(0, 2).join(' / ')})`)
  ok(/^You were hereYesterday, 21:30$/.test(first.line) && lines.at(-1) === 'Long Road Home, chapter 12, Page 2 of 3, Site 03', `then the red line, and what they are in the middle of (${lines.at(-1)})`)
  ok(!wall.flatMap((row) => row.names).includes('Amber Garden'), 'a work of theirs does not stand on the wall as well')
  // In a small window the row goes on past the edge: the wall keeps its distance there, too.
  await evening.size(1000, 700); await nap(300)
  const under = await page.evaluate(() => Math.round(document.querySelector('.sites-order button').getBoundingClientRect().top - Math.max(...[...document.querySelectorAll('.sites-first .lean-words > *')].map((one) => one.getBoundingClientRect().bottom))))
  ok(await page.locator('.sites-first .lean-row.is-long').count() === 1 && under > 6, `in a small window the words of the first row keep clear of the wall (${under} px)`)
  await evening.size(1600, 1000); await nap(300)
  const files = await page.locator('[data-testid=lean-work][aria-label^="Vagabond"]').getAttribute('aria-label').catch(() => null)
  ok(/^Vagabond, chapter \d+, You are at 12/.test(files ?? ''), `one that is read from files says where they are (${files})`)
  await shot(page, 'own')
  for (let i = 0; i < 12; i++) { await page.mouse.move(800, 600); await page.mouse.wheel(0, 800); await nap(120) }
  await nap(500)
  const down = await rows(page, '.sites-wall'), cut = down.findIndex((row) => row.line)
  ok(cut > 0 && down[cut].line === '|' && down.slice(cut + 1).filter((row) => row.names.length).every((row) => row.seen === row.names.length) && down.slice(0, cut).every((row) => !row.seen), `the wall has the line where the last visit ended, without words, and is quieter behind it (row ${cut})`)
  await page.evaluate(() => scrollTo(0, 0))

  // On from the reader's own place.
  await page.locator('[data-testid=lean-work]').first().locator('.lean-no').click()
  await page.waitForSelector('#source-reader')
  ok(/99/.test(await page.locator('#source-reader').textContent()), 'a press goes on from their own place, not at the newest chapter')
  await page.click('[data-back]'); await page.waitForSelector('.sites'); await nap(300)
  ok((await page.locator('[data-testid=since-row] [data-testid=lean-work]').first().getAttribute('aria-label')).startsWith('Amber Garden') && await title(page) === 'Since yesterday', 'coming back the row stands as it stood')
  await page.locator('[data-testid=lean-work]').first().locator('strong').click()
  ok(await page.waitForSelector('#source-manga', { timeout: 8000 }).then(() => true, () => false), 'its name leads to its page')
  await page.click('[data-back]'); await page.waitForSelector('.sites'); await nap(300)
  // Once the page stands still: a click that has to scroll first would close the menu again.
  await page.evaluate(() => { document.activeElement.blur(); scrollTo(0, 0) }); await page.mouse.move(4, 4); await nap(500)
  await page.locator('[data-testid=since-row] [data-testid=lean-work]').nth(1).locator('.lean-no').click({ button: 'right' })
  await page.waitForSelector('[data-testid=pop-menu] button', { timeout: 5000 }).catch(() => {})
  ok((await page.locator('[data-testid=pop-menu] button').allTextContents()).join() === 'Open its page,Mark as seen', `the right mouse button offers more (${(await page.locator('[data-testid=pop-menu] button').allTextContents()).join(', ')})`)
  await page.keyboard.press('Escape')
  await page.click('[data-testid=yours-menu]')
  ok(/Looked|Looking|No answer/.test(await page.locator('[data-testid=pop-menu]').textContent()), `behind the dots stands when it was looked for new chapters (${(await page.locator('[data-testid=pop-menu]').textContent())})`)
  await page.click('[data-testid=all-seen]'); await nap(400)
  ok(await title(page) === 'Nothing new for you' && !(await rows(page))[0].line, 'all of it can be taken as seen')
  await shot(page, 'quiet')
  await evening.app.close()

  // Few known works came since midnight.
  fill(NOW - 15 * HOUR, 12)
  const morning = await played('morning', 7, NOW - 24 * HOUR)
  const early = (await rows(morning.page, '.sites-wall')).find((row) => row.over)
  ok(early.over === 'Since yesterday', `at seven today and yesterday stand together (${early.over})`)
  ok((await rows(morning.page, '.sites-wall')).every((row) => !row.seen), 'and keep their colours for somebody who was here last evening')
  await morning.app.close()

  // Without a connection, some hours later.
  gone = true
  const file = resolve(folderOf('own'), 'feed.json'), kept = JSON.parse(readFileSync(file, 'utf8'))
  for (const list of Object.values(kept.lists)) list.at -= 5 * HOUR
  writeFileSync(file, JSON.stringify(kept))
  const offline = await played('own', 22, null, { fresh: false })
  await offline.page.waitForFunction(() => document.querySelector('#sources-title').textContent === 'No connection', null, { timeout: 20000 }).catch(() => {})
  ok(await title(offline.page) === 'No connection' && await offline.page.locator('[data-testid=sites-again]').count() === 1, 'without a connection the head says so, with the way out')
  ok(await offline.page.locator('.sites-wall .lean.is-away').count() > 10, 'and what was gathered last still stands there, without colour')
  await shot(offline.page, 'offline')
  gone = false
  await offline.page.click('[data-testid=sites-again]')
  await offline.page.waitForFunction(() => document.querySelector('#sources-title').textContent !== 'No connection', null, { timeout: 20000 }).catch(() => {})
  ok(await title(offline.page) !== 'No connection' && await offline.page.locator('.sites-wall .lean.is-away').count() === 0, 'it is back with the connection')
  await goHome(offline.page)
  await offline.app.close()
}
/* ---------- a wall is scrolled without waste ---------- */
if (part('light')) {
  fill(Date.now())
  SITES.forEach((one) => { one.asked.length = 0; one.silent = false; one.takes = 20 })
  // As large as many sites have them, so that a strip shows a small copy.
  const small = COVERS.splice(0, COVERS.length, ...Array.from({ length: 8 }, (_, tone) => drawPng(600, 900, (x, y) => [40 + tone * 15, 80 + y / 10, 200 - tone * 12])))
  Object.assign(covers, { take: 0, never: [], dropped: 0 })
  gone = false
  const run = await start('light'), { app, page, sites } = run
  await sites(); await works(page)
  // Days would end after a few rows.
  await page.click('[data-testid=sites-order] button:has-text("Popular")'); await works(page)
  await page.waitForFunction(() => document.querySelectorAll('.sites-wall .lean.is-there').length > 12, null, { timeout: 15000 })
  /** As a real wheel turns: from notch to notch the page glides. */
  const wheel = (ms, way = 1) => app.evaluate(({ BrowserWindow }, [ms, way]) => new Promise((done) => {
    const { webContents } = BrowserWindow.getAllWindows()[0], end = Date.now() + ms
    const timer = setInterval(() => {
      if (Date.now() >= end) { clearInterval(timer); return done() }
      webContents.sendInputEvent({ type: 'mouseWheel', x: 800, y: 600, deltaX: 0, deltaY: -120 * way, wheelTicksX: 0, wheelTicksY: -way, accelerationRatioX: 1, accelerationRatioY: 1, hasPreciseScrollingDeltas: false, canScroll: true })
    }, 45)
  }), [ms, way])
  const strips = () => page.evaluate(() => {
    const all = [...document.querySelectorAll('.sites-wall .lean-box')]
    return { rows: all.length, drawn: all.filter((row) => row.querySelector('.lean')).length, heights: all.map((row) => row.getBoundingClientRect().height), first: all[3].querySelectorAll('.lean').length, pictures: document.images.length }
  })
  await page.mouse.move(800, 600); await page.mouse.move(802, 602); await nap(400)
  ok(await page.locator('.lean[data-pointed]').count() === 1, 'the strip under the mouse opens')
  const early = await strips()
  await page.evaluate(() => {
    window.opened = []
    const look = () => {
      const moving = document.getAnimations().filter((one) => one instanceof CSSTransition && one.effect.target.closest('.lean')).map((one) => `${one.transitionProperty} of ${one.effect.target.className || one.effect.target.tagName}`)
      window.opened.push([...document.querySelectorAll('.lean[data-pointed]')].map(() => 'pointed').concat([...new Set(moving)]).join(' + ')); window.watching = setTimeout(look, 40)
    }
    // The strip that was open has closed by then.
    setTimeout(look, 800)
  })
  await wheel(2600)
  const opened = await page.evaluate(() => { clearTimeout(window.watching); return window.opened })
  ok(opened.length > 20 && opened.every((what) => !what), `while the page scrolls under the mouse no strip opens, and none fades in (${opened.length} looks, ${opened.filter(Boolean).length} with something moving: ${[...new Set(opened.filter(Boolean))].slice(0, 4).join(', ') || 'nothing'})`)
  // Between two rows there is none: a notch further there is.
  const lies = () => page.evaluate(() => document.elementFromPoint(802, 602)?.closest('.lean') != null)
  for (let i = 0; i < 4 && (await nap(400), !(await lies())); i++) await wheel(60)
  ok(await page.waitForSelector('.lean[data-pointed]', { timeout: 2000 }).then(() => true, () => false), `once it stands still, the one under the mouse does (${await lies() ? 'one lies there' : 'none lies there'})`)
  const down = await strips(), tall = await page.evaluate(() => scrollY)
  ok(down.first === 0 && down.drawn < down.rows / 2 && early.heights.every((height, at) => Math.abs(height - down.heights[at]) < 1), `rows far above are empty and as high as before (${down.drawn} of ${down.rows} rows are drawn, ${down.pictures} pictures, ${tall} px down)`)
  await wheel(3400, -1); await page.evaluate(() => scrollTo(0, 0))
  const back = await page.waitForFunction(() => { const row = document.querySelectorAll('.sites-wall .lean-box')[3], all = [...row.querySelectorAll('.lean-art > img')]; return all.length > 3 && all.every((one) => one.complete && one.naturalWidth) }, null, { timeout: 5000 }).then(() => true, () => false)
  ok(back, `and stand there again when somebody comes back (${(await strips()).first} strips)`)
  await page.waitForFunction(() => [...document.querySelectorAll('.sites-wall .lean:not(.is-rest, .is-wide) .lean-art > img')].filter((one) => one.complete).length > 12)
  const covered = await page.evaluate(() => [...document.querySelectorAll('.sites-wall .lean:not(.is-rest, .is-wide) .lean-art > img')].filter((one) => one.complete).map((one) => ({ src: one.src, wide: one.naturalWidth })))
  // Behind a plate only slivers of covers were seen, which nobody has looked at yet.
  const whole = covered.filter(({ wide }) => wide !== 240)
  ok(covered.length > 30 && whole.length <= 9, `a cover of 600 px is shown from a copy of 240 px (${covered.length - whole.length} of ${covered.length})`)
  ok(await page.waitForFunction(async (all) => (await Promise.all(all.map(async (src) => (await createImageBitmap(await (await fetch(src, { cache: 'reload' })).blob())).width))).every((width) => width === 240), whole.map(({ src }) => src), { timeout: 15000, polling: 500 }).then(() => true, () => false), `the others get theirs while the page rests (${whole.length})`)
  await run.app.close()
  COVERS.splice(0, COVERS.length, ...small)
}
/* ---------- works without a number learn quietly ---------- */
if (part('numbers')) {
  fill(Date.now())
  SITES.forEach((one, at) => { one.asked.length = 0; one.silent = false; one.takes = 8 + at % 3 })
  Object.assign(covers, { take: 0, never: [], dropped: 0 })
  gone = false
  const silentWork = (at, title, hours) => {
    const row = SITES[at].works.find(([name]) => name === title)
    if (!row) throw new Error(`no work ${title} on site ${at + 1}`)
    row[1] = hours
    row[2] = 0
  }
  const workCard = (page, name) => page.locator('[data-testid=lean-work]').filter({ hasText: name }).first()
  const askCount = (at, fragment) => SITES[at].asked.filter((path) => path.includes(fragment)).length
  const fast = { env: { MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0' } }
  const reveal = async (page, name) => {
    const card = workCard(page, name)
    let drawn = await card.count()
    for (let i = 0; i < 100 && !drawn; i++) { await page.mouse.move(800, 600); await page.mouse.wheel(0, 500); await nap(60); drawn = await card.count() }
    if (drawn) await card.scrollIntoViewIfNeeded()
    return drawn
  }
  silentWork(1, FAMOUS[1], 0.05)
  const passedTitle = SITES[2].works[0][0]
  silentWork(2, passedTitle, 0.05)
  const run = await start('numbers', fast), { app, page, sites } = run
  await sites(); await works(page)
  await page.click('[data-testid=sites-order] button:has-text("Popular")'); await works(page); await nap(100)
  await reveal(page, FAMOUS[1]); await nap(40)
  await page.evaluate(() => {
    const topOf = (one) => (one ? one.offsetTop + topOf(one.offsetParent) : 0), seen = new Map()
    window.learnMoves = []
    setInterval(() => { for (const one of document.querySelectorAll('.sites-rows .lean[data-focus-key]')) { const { focusKey: key } = one.dataset, top = topOf(one); if (seen.has(key) && Math.abs(seen.get(key) - top) > 2) window.learnMoves.push(`${key} ${seen.get(key)} to ${top}`); seen.set(key, top) } }, 50)
  })
  await nap(300)
  const before = await rows(page)
  const learned = await page.waitForFunction((name) => [...document.querySelectorAll('[data-testid=lean-work]')].some((one) => one.textContent.includes(name) && one.querySelector('.lean-no')?.textContent.trim() === '42'), FAMOUS[1], { timeout: 6000 }).then(() => true, () => false)
  await nap(200)
  const after = await rows(page), moves = await page.evaluate(() => window.learnMoves)
  const label = learned && await workCard(page, FAMOUS[1]).count() ? await workCard(page, FAMOUS[1]).getAttribute('aria-label') : ''
  ok(learned && askCount(1, '/w02/solo-leveling') === 1, `a work without a number that stands still gets one (${askCount(1, '/w02/solo-leveling')} page asked)`)
  ok(before.length === after.length && before.every((row, at) => row.top === after[at].top && row.keys.join() === after[at].keys.join()) && !moves.length, `nothing jumps and no order changes when the number arrives (${moves.length} moves)`)
  ok(/^Solo Leveling, chapter 42(?:,|$)/.test(label ?? ''), `a screen reader hears the learned number (${label})`)
  await shot(page, 'numbers')

  // A work that is only scrolled past is not asked.
  const drawn = await reveal(page, passedTitle)
  await page.evaluate(() => scrollTo(0, 0))
  await nap(4000)
  const pastSlug = `/w03/${slugOf(passedTitle)}`
  ok(drawn > 0 && SITES[2].asked.every((path) => !path.includes(pastSlug)), `a work only scrolled past is not asked (${SITES[2].asked.filter((path) => path.includes(pastSlug)).length} asked)`)

  // The learned number is kept on the disk, and arrives without a question at the next start.
  const file = resolve(folderOf('numbers'), 'chapter-numbers.json')
  await app.close()
  const kept = readFileSync(file, 'utf8')
  ok(kept.includes('/w02/solo-leveling/') && kept.length < 1024 * 1024, `the learned number is kept in one small file (${Math.round(kept.length / 1024)} KB)`)
  SITES.forEach((one) => { one.asked.length = 0 })
  const again = await start('numbers', { fresh: false, ...fast })
  await again.sites(); await works(again.page); await reveal(again.page, FAMOUS[1])
  const atOnce = await again.page.waitForFunction((name) => [...document.querySelectorAll('[data-testid=lean-work]')].some((one) => one.textContent.includes(name) && one.querySelector('.lean-no')?.textContent.trim() === '42'), FAMOUS[1], { timeout: 5000 }).then(() => true, () => false)
  await nap(2500)
  const questioned = SITES.flatMap((one) => one.asked).filter((path) => path.startsWith('/w'))
  ok(atOnce && questioned.length === 0, `after a new start the numbers are there at once without a question (${questioned.length} work pages asked)`)
  await again.app.close()

  // A chapter open in a reader stops the questions.
  fill(Date.now())
  SITES.forEach((one, at) => { one.asked.length = 0; one.silent = false; one.takes = 8 + at % 3 })
  silentWork(1, FAMOUS[1], 0.05)
  const own = (one, title, chapters, read) => ({
    id: `own-${slugOf(title)}`, title, rootPath: `${baseOf(one)}/w${one.number}/${slugOf(title)}/`, addedAt: 1, layout: 'chapters',
    chapters: Array.from({ length: chapters }, (_, i) => ({ key: `c${i + 1}`, number: i + 1, label: `Chapter ${i + 1}`, file: `${baseOf(one)}/w${one.number}/${slugOf(title)}/chapter-${i + 1}/`, kind: 'images', pageCount: 3, widePages: [], variants: [] })),
    web: { sourceId: idOf(one), url: `${baseOf(one)}/w${one.number}/${slugOf(title)}/`, thumbnail: null, shelved: false, checkedAt: Date.now() - HOUR }, read
  })
  const news = (one, title, chapter, hours) => ({ sourceId: idOf(one), work: `${baseOf(one)}/w${one.number}/${slugOf(title)}/`, workTitle: title, thumbnail: null, url: `${baseOf(one)}/w${one.number}/${slugOf(title)}/chapter-${chapter}/`, title: `Chapter ${chapter}`, seenAt: Date.now() - hours * HOUR })
  const mine = own(SITES[1], 'Amber Garden', 100, ['c98'])
  const library = {
    series: [mine],
    progress: { [mine.id]: { chapterKey: 'c98', page: 3, variant: null, updatedAt: Date.now() - 40 * HOUR } }, read: { [mine.id]: ['c98'] },
    news: [news(SITES[1], 'Amber Garden', 99, 5), news(SITES[1], 'Amber Garden', 100, 5)]
  }
  const reader = await start('numbers-reader', { library, ...fast })
  await reader.size(1600, 1390)
  await reader.sites(); await works(reader.page)
  await reader.page.click('[data-testid=sites-order] button:has-text("Popular")'); await works(reader.page)
  const onScreen = await reader.page.waitForFunction((name) => [...document.querySelectorAll('[data-testid=lean-work]')].some((one) => {
    const box = one.getBoundingClientRect()
    return one.textContent.includes(name) && box.bottom > 0 && box.top < innerHeight
  }), FAMOUS[1], { timeout: 8000 }).then(() => true, () => false)
  const beforeOpen = askCount(1, '/w02/solo-leveling')
  const ownNumber = reader.page.locator('[data-testid=since-row] [data-testid=lean-work] .lean-no').first()
  if (onScreen && await ownNumber.count()) { await ownNumber.click(); await reader.page.waitForSelector('#source-reader', { timeout: 8000 }).catch(() => {}) }
  await nap(4000)
  ok(onScreen && beforeOpen === 0 && askCount(1, '/w02/solo-leveling') === 0 && await reader.page.locator('#source-reader').count() === 1, `a chapter open in a reader stops the questions (${askCount(1, '/w02/solo-leveling')} asked)`)
  await reader.app.close()
}
server.closeAllConnections()
server.close()
