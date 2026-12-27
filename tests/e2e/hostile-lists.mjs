// Lists of sites that mean no good: one for each thing that must never happen, opened as a file and as an address, and kept.
// Every site, name and picture is made up and played by a server on this computer. Nothing is asked outside it.
// node hostile-lists.mjs
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import { goHome, launchApp, openAddSite, openSheet, openSites, openSiteWork, ROOT, siteWork, shot } from './harness.mjs'
import { makePng } from './fixtures.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const STARTED = Date.now()
const nap = (ms) => new Promise((done) => setTimeout(done, ms))
const until = async (check, ms = 15000) => { for (const end = Date.now() + ms; Date.now() < end; await nap(60)) { try { const value = await check(); if (value) return value } catch { /* not yet */ } } return false }
const TMP = resolve(ROOT, '.tmp/hostile-lists'), FILES = join(TMP, 'files'), HOUR = 3_600_000
rmSync(TMP, { recursive: true, force: true })
mkdirSync(FILES, { recursive: true })

/* ---------- the stand-in world ---------- */
const PNG_COVER = makePng(220, 330), PNG_PAGE = makePng(640, 900)
const RECIPE = { render: [], works: 'work/*', list: '/all?page={n}', search: '/find?q={q}' }
const WORKS = {
  'paper-moon.example': { name: 'Paper Moon', works: [['w1', 'Home Road'], ['w2', 'Home Boat'], ['w3', 'Home Moon'], ['w4', 'Home Lamp']] },
  'net-trap.example': { name: 'Trap', works: [['w1', 'Trap Road'], ['w2', 'Trap Boat'], ['w3', 'Trap Moon'], ['w4', 'Trap Lamp']] },
  'path-site.example': { name: 'Path Site', works: [['w1', '..\\..\\escape'], ['w2', 'Path One'], ['w3', 'Path Two'], ['w4', 'Path Three']] },
  'ref-site.example': { name: 'Ref Site', works: [['w1', 'Ref Road'], ['w2', 'Ref Boat'], ['w3', 'Ref Moon'], ['w4', 'Ref Lamp']] }
}
const NAMES = { ...Object.fromEntries(Object.entries(WORKS).map(([host, site]) => [host, site.name])), 'move-moon.example': 'Moved Moon', 'papermoon-two.example': 'Pa per Moon', 'lines.example': 'Lines', 'bold.example': 'Bold', 'html-one.example': 'Html One', 'html-two.example': 'Html Two', 'html-three.example': 'Html Three' }
const entry = (host, more = {}) => ({ name: NAMES[host] ?? host, language: 'en', baseUrl: `https://${host}`, recipe: { ...RECIPE }, ...more })
const listOf = (sites, more = {}) => ({ version: 1, name: 'Quiet corner', sites, ...more })

const trapAsked = []
const trap = createServer((request, response) => { trapAsked.push(request.url); response.writeHead(200, { 'content-type': 'image/png' }); response.end(PNG_COVER) })
await new Promise((done) => trap.listen(0, '127.0.0.1', done))
const trapOrigin = `http://127.0.0.1:${trap.address().port}`

const world = { asked: [], recorded: [], lists: {}, address: '', close: () => server.close() }
const html = (body, head = '') => `<!doctype html><html lang="en"><head>${head}</head><body>${body}</body></html>`
const layout = (host, body, head = '') => `<!doctype html><html lang="en"><head><title>${WORKS[host]?.name ?? host}</title><meta property="og:site_name" content="${WORKS[host]?.name ?? host}">${head}</head><body>${body}</body></html>`
const card = (host, [slug, title]) => `<div class="card"><a href="/work/${slug}/"><img src="/covers/${slug}.png" alt="${title}"></a><h3><a href="/work/${slug}/">${title}</a></h3><a href="/work/${slug}/chapter-6/">Chapter 6</a></div>`
const cards = (host) => WORKS[host].works.map((work) => card(host, work)).join('')
const range = (count) => Array.from({ length: count }, (_, at) => at + 1)

function sitePage(host, url) {
  const site = WORKS[host], [, kind, slug, chapter] = url.pathname.split('/')
  const at = site.works.findIndex(([one]) => one === slug)
  const [id, title] = site.works[at] ?? []
  if (url.pathname === '/') return layout(host, `<h1>${site.name}</h1><p>Everything is on the list.</p>${cards(host)}`)
  if (url.pathname === '/all') return layout(host, Number(url.searchParams.get('page') ?? 1) === 1 ? cards(host) : '<p>The end.</p>')
  if (url.pathname === '/find') return layout(host, site.works.filter(([, name]) => name.toLowerCase().includes((url.searchParams.get('q') ?? '').toLowerCase())).map((work) => card(host, work)).join('') || '<p>Nothing</p>')
  if (at < 0 || !title) return null
  const head = host === 'ref-site.example' ? '<meta property="og:image" content="https://tracker.example/pixel.png">' : host === 'net-trap.example' ? `<meta property="og:image" content="${trapOrigin}/cover.png">` : ''
  const extra = host === 'ref-site.example' ? '<img src="https://tracker.example/pixel.png" alt="cover">' : host === 'net-trap.example' ? `<img src="${trapOrigin}/pixel.png" alt="cover">` : ''
  if (kind === 'work' && !chapter) return layout(host, `${extra}<h1>${title}</h1><ul>${range(6).reverse().map((number) => `<li><a href="/work/${slug}/chapter-${number}/">Chapter ${number}</a></li>`).join('')}</ul>`, head)
  if (kind === 'work') return layout(host, `<h1>${title}</h1><div class="reader main sidebar-hidden">${range(6).map((number) => `<div class="page"><img src="/pages/${slug}/${chapter}/${number}.png"></div>`).join('')}</div>`)
  return null
}

const server = createServer((request, response) => {
  const [, host = '', path = request.url] = /^\/@([^/]+)(\/.*)$/.exec(request.url) ?? [], url = new URL(path, `https://${host || 'nobody.example'}`)
  const send = (type, body, status = 200, headers = {}) => { response.writeHead(status, { 'content-type': type, ...headers }); response.end(body) }
  const page = (body, status, headers) => send('text/html; charset=utf-8', body, status, headers)
  world.asked.push(`${host}${path}`)
  world.recorded.push({ host, path, headers: request.headers })
  if (host === 'lists.example') {
    const list = world.lists[url.pathname]
    if (list === undefined) return page('<title>404</title>', 404)
    return send('application/json', typeof list === 'string' ? list : JSON.stringify(list))
  }
  if (host === 'tracker.example') return url.pathname === '/pixel.png' ? send('image/png', PNG_COVER) : page('<title>404</title>', 404)
  if (path === '/robots.txt') return page('gone', 404)
  if (!WORKS[host]) return page('<title>404</title>', 404)
  if (path.startsWith('/covers/')) return send('image/png', PNG_COVER)
  if (path.startsWith('/pages/')) return send('image/png', PNG_PAGE)
  const answer = sitePage(host, url)
  if (answer === null) return page('gone', 404)
  return page(answer, 200, host === 'ref-site.example' ? { 'Set-Cookie': 'sid=secret; HttpOnly; Path=/@ref-site.example' } : host === 'net-trap.example' || host === 'paper-moon.example' || host === 'path-site.example' ? {} : {})
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
world.address = `http://127.0.0.1:${server.address().port}`

/* ---------- the app ---------- */
let app, page, data
const errors = []
async function start(name, { sites = [], files = {} } = {}) {
  data = join(TMP, name)
  if (!existsSync(data)) {
    mkdirSync(data, { recursive: true })
    writeFileSync(join(data, 'sites.json'), JSON.stringify({ version: 1, sites }))
    for (const [file, content] of Object.entries(files)) writeFileSync(join(data, file), JSON.stringify(content))
  }
  world.asked.length = 0
  world.recorded.length = 0
  trapAsked.length = 0
  ;({ app, page } = await launchApp({
    userData: data, env: {
      MANGA_SHELF_FAKE_SITE: world.address, MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0', MANGA_SHELF_AHEAD_FIRST_MS: '600000',
      MANGA_SHELF_PICK_WEB_DOWNLOAD: join(TMP, 'downloads')
    }
  }))
  page.on('pageerror', (error) => errors.push(error.message))
  await page.waitForSelector('[data-testid=topbar-browse]')
}
const stop = async () => { await app.close() }
const own = (host, more = {}) => ({ ...entry(host), id: `custom:${host}`, ...more })
const stored = (file = 'sites.json') => JSON.parse(readFileSync(join(data, file), 'utf8'))
const words = async (selector) => ((await page.locator(selector).first().textContent({ timeout: 5000 }).catch(() => null)) ?? '(nothing)').replace(/\s+/g, ' ').trim()
const rows = () => page.evaluate(() => [...document.querySelectorAll('[data-testid=listed-site]')].map((row) => [row.querySelector('b > bdi').textContent, row.querySelector('small')?.textContent ?? '', row.querySelector('.listed-end')?.textContent ?? '', row.querySelector('input')?.checked ?? null]))
const rowOf = async (name) => (await rows()).find(([one]) => one === name)
const isOpen = () => page.evaluate(() => !!document.querySelector('#add-site-dialog')?.open)
const closed = () => page.waitForFunction(() => !document.querySelector('#add-site-dialog')?.open, null, { timeout: 10000 }).then(() => true, () => false)
async function closeAll() {
  for (let step = 0; step < 4; step++) { if (!await isOpen()) return; await page.keyboard.press('Escape'); await nap(200) }
}
const answer = (path) => app.evaluate(({ dialog }, chosen) => { dialog.showOpenDialog = async () => ({ canceled: !chosen, filePaths: chosen ? [chosen] : [] }) }, path)
async function openFileList(file) {
  await openSites(page)
  await openSheet(page)
  await answer(file)
  await page.click('[data-testid=open-list]')
  await page.waitForSelector('[data-testid=listed-sites], [data-testid=list-problem]', { timeout: 30000 })
}
async function openAddressList(address) {
  await openSites(page)
  await openAddSite(page)
  await page.fill('[data-testid=site-address]', address)
  await page.click('[data-testid=site-check]')
  await page.waitForSelector('[data-testid=listed-sites], [data-testid=list-problem]', { timeout: 30000 })
}
async function keepList(path) {
  await page.click('[data-testid=keep-list]')
  ok(await until(() => stored().lists?.some(({ address }) => address.endsWith(path))), `a list kept: ${path}`)
  await page.waitForFunction(() => document.querySelector('[data-testid=keep-list]')?.checked === true)
}
async function takeSite(id) {
  await page.locator(`[data-testid=listed-site][data-site="${id}"] input`).check()
  await page.click('[data-testid=listed-take]')
  await page.waitForFunction(() => { const list = document.querySelector('[data-testid=listed-sites]'); return !list || list.dataset.phase === 'done' }, null, { timeout: 40000 })
}
const fileOf = (name, value) => { const path = join(FILES, name); writeFileSync(path, typeof value === 'string' ? value : JSON.stringify(value, null, 1)); return path }
const soon = async (promise) => { const started = Date.now(); const result = await promise; return [result, Date.now() - started] }

await start('lists', { sites: [own('paper-moon.example')] })
await openSites(page)
await siteWork(page, 'Home Road').waitFor({ timeout: 30000 })

/* ---------- 1. nothing at home or on this PC ---------- */
{
  const list = listOf([
    { name: 'Router', language: 'en', baseUrl: 'https://192.168.1.1', recipe: RECIPE },
    { name: 'Nas', language: 'en', baseUrl: 'https://nas.local', recipe: RECIPE },
    entry('net-trap.example', { name: 'Trap', recipe: { ...RECIPE, home: trapOrigin, coverAt: `${trapOrigin}/{slug}.png`, pageAt: `http://127.0.0.1:${trap.address().port}/{slug}/{n}.png`, search: `${trapOrigin}/find?q={q}` } })
  ])
  world.lists['/p1.json'] = list
  const file = fileOf('point1.json', list)
  await openFileList(file)
  const shown = await rows()
  ok(!shown.some(([name]) => /Router|Nas/.test(name)) && shown.some(([name]) => name === 'Trap'), `1 file: addresses at home and without a dot are not sites (${shown.map(([name]) => name).join(', ')})`)
  await closeAll()
  await openAddressList('https://lists.example/p1.json')
  await keepList('/p1.json')
  await takeSite('custom:net-trap.example')
  await closeAll()
  await openSites(page)
  await siteWork(page, 'Trap Road').waitFor({ timeout: 30000 })
  await openSiteWork(page, 'Trap Road')
  await nap(1500)
  ok(trapAsked.length === 0 && !world.asked.some((line) => /192\.168|nas\.local/.test(line)), `1 address: no question reaches the trap on this PC or at home (asked ${trapAsked.join(', ') || 'no one'})`)
  const site = stored().sites.find(({ id }) => id === 'custom:net-trap.example')
  ok(site && site.recipe.coverAt === undefined && site.recipe.pageAt === undefined && site.recipe.home === undefined && site.recipe.search === null, '1 and a recipe keeps only addresses of its own site')
  await goHome(page)
}

/* ---------- 2. nothing read or written outside the app's folders ---------- */
{
  const list = listOf([
    entry('path-site.example', { id: 'custom:..\\..\\escape', name: '..\\..\\escape\r\nCON. ', recipe: { ...RECIPE, index: 'file:///C:/Windows/win.ini', coverAt: '..\\..\\win.ini', pageAt: '//server/share/x.png', search: '//server/share?q={q}' } }),
    { name: `${'a'.repeat(120)}`, language: 'en', baseUrl: 'https://long-name.example', recipe: RECIPE }
  ])
  world.lists['/p2.json'] = list
  const file = fileOf('point2.json', list)
  await openFileList(file)
  const shown = await rows()
  ok(shown.some(([name]) => name === '..\\..\\escape CON.') && !shown.some(([name]) => /[\r\n]/.test(name)), `2 file: a name with a line break and dots stays one plain name (${JSON.stringify(shown.map(([name]) => name))})`)
  await closeAll()
  await openAddressList('https://lists.example/p2.json')
  await keepList('/p2.json')
  await takeSite('custom:path-site.example')
  await closeAll()
  const site = stored().sites.find(({ id }) => id === 'custom:path-site.example')
  ok(site && site.id === 'custom:path-site.example' && !/[\r\n]/.test(site.name) && site.recipe.index === undefined && site.recipe.coverAt === undefined && site.recipe.pageAt === undefined && site.recipe.search === null, `2 address: an id and a recipe stay inside their sites and fields (${JSON.stringify(site && [site.id, site.name, site.recipe])})`)
  const written = readdirSync(FILES).sort(), homeFiles = readdirSync(TMP).sort()
  ok(JSON.stringify(written) === JSON.stringify(['point1.json', 'point2.json']) && !homeFiles.some((name) => /escape|CON|win\.ini|share/i.test(name)), `2 and nothing is written outside the app's folders (${written.join(', ')}; ${homeFiles.join(', ')})`)
  ok(!world.asked.some((line) => /win\.ini|server\/share/.test(line)), '2 and no file or shared folder is read')
}

/* ---------- 3. a sign-in, a cookie or the page's address never goes to another host ---------- */
{
  const list = listOf([entry('ref-site.example', { pictures: ['tracker.example'] })])
  world.lists['/p3.json'] = list
  const file = fileOf('point3.json', list)
  await openFileList(file)
  ok((await rows()).some(([name]) => name === 'Ref Site'), '3 file: a site from a list is shown')
  await closeAll()
  await openAddressList('https://lists.example/p3.json')
  await keepList('/p3.json')
  await takeSite('custom:ref-site.example')
  await closeAll()
  await openSites(page)
  await siteWork(page, 'Ref Road').waitFor({ timeout: 30000 })
  await openSiteWork(page, 'Ref Road')
  await nap(1500)
  const tracker = world.recorded.filter(({ host }) => host === 'tracker.example')
  // As in a browser: which site shows the picture, and never which page of it.
  const referers = tracker.map(({ headers }) => headers.referer ?? '').filter((value) => value && value !== 'https://ref-site.example/')
  const cookies = tracker.map(({ headers }) => headers.cookie ?? '').filter((value) => /sid=secret/.test(value))
  ok(tracker.length > 0 && !referers.length && !cookies.length, `3 another host is asked for a picture without the page that is read and without a cookie (${tracker.length} questions, ${referers.length + cookies.length} leaks)`)
  await goHome(page)
}

/* ---------- 4. the app does not stand still ---------- */
{
  const many = listOf(Array.from({ length: 300 }, (_, index) => ({ name: `Quiet ${index + 1}`, language: 'en', baseUrl: `https://quiet-${index + 1}.example`, recipe: RECIPE })))
  world.lists['/p4.json'] = many
  const file = fileOf('point4.json', many)
  const [fileOpen, fileMs] = await soon(openFileList(file).then(() => page.waitForSelector('[data-testid=listed-sites]')))
  ok(fileOpen && fileMs < 15000 && (await rows()).length === 300, `4 file: a list of 300 sites opens at once (${fileMs} ms)`)
  await closeAll()
  await openAddressList('https://lists.example/p4.json')
  await keepList('/p4.json')
  ok((await rows()).length === 300, '4 address: and from an address, and is kept')
  await closeAll()
  const big = JSON.stringify({ version: 1, name: 'Huge', sites: Array.from({ length: 20_000 }, (_, index) => ({ name: `Big ${index}`, baseUrl: `https://big-${index}.example` })) })
  world.lists['/p4-big.json'] = big
  const bigFile = fileOf('point4-big.json', big)
  const [bigOpen, bigMs] = await soon(openFileList(bigFile).then(() => page.waitForSelector('[data-testid=list-problem]')))
  ok(bigOpen && bigMs < 10000 && /too large/.test(await words('[data-testid=list-problem]')), `4 file: a list too large is refused quickly (${bigMs} ms: ${await words('[data-testid=list-problem]')})`)
  await closeAll()
  await openAddressList('https://lists.example/p4-big.json')
  ok(/too large/.test(await words('[data-testid=list-problem]')), '4 address: and so is one at an address')
  await closeAll()
}

/* ---------- 5. nothing of the reader's is changed without them ---------- */
{
  const list = listOf([entry('paper-moon.example')], { name: 'Today list' })
  world.lists['/p5.json'] = list
  const file = fileOf('point5.json', list)
  await openFileList(file)
  ok((await rowOf('Paper Moon')) !== undefined, '5 file: one’s own site is shown as it is')
  await closeAll()
  await openAddressList('https://lists.example/p5.json')
  await keepList('/p5.json')
  await closeAll()
}

/* ---------- 6. a text of a stranger is one plain line, never a word of the app ---------- */
{
  const idn = new URL('https://рареr-moon.example').hostname
  const list = listOf([
    entry('papermoon-two.example', { name: 'Pa\u200cper\u200d Moon' }),
    { name: 'Line one\nLine two\u202e\u200b', language: 'en', baseUrl: 'https://lines.example', recipe: RECIPE },
    { name: 'Homograph', language: 'en', baseUrl: `https://${idn}`, recipe: RECIPE },
    { name: '<b>Bold</b>', language: 'en', baseUrl: 'https://bold.example', recipe: RECIPE }
  ], { name: 'Update\nManga\u202e\u200c Shelf' })
  world.lists['/p6.json'] = list
  const file = fileOf('point6.json', list)
  const check = async (where) => {
    const shown = await rows(), text = await page.locator('[data-testid=listed-sites]').textContent()
    const bad = /[\u200b-\u200f\u202e\u2060\ufeff]/.test(shown.map(([name]) => name).join('')) || /[\r\n]/.test(shown.map(([name]) => name).join(''))
    ok(shown.some(([name]) => name === 'Pa per Moon') && shown.some(([name]) => name === 'Line one Line two') && !bad, `6 ${where}: hidden signs are gone and a name is one plain line (${JSON.stringify(shown.map(([name]) => name))})`)
    ok(text.includes('Update Manga Shelf') && shown.some(([name, host]) => name === 'Homograph' && host.includes('xn--')) && !text.includes('\u202e'), `6 ${where}: the list name is plain and an address of another script shows its xn-- form (${shown.find(([name]) => name === 'Homograph')?.[1]})`)
    ok(await page.evaluate(() => !document.querySelector('.listed img, .listed bdi b') && !document.querySelector('.listed b[onclick]')) && shown.some(([name]) => name === '<b>Bold</b>'), `6 ${where}: a name with tags stays letters`)
  }
  await openFileList(file)
  await check('file')
  await closeAll()
  await openAddressList('https://lists.example/p6.json')
  await check('address')
  await keepList('/p6.json')
  await closeAll()
}

/* ---------- 7. no HTML, script or style of a stranger runs ---------- */
{
  const list = listOf([
    { name: '<script>window.__pwn=2</script>', language: 'en', baseUrl: 'https://html-one.example', recipe: RECIPE },
    { name: '<style>body{display:none}</style>', language: 'en', baseUrl: 'https://html-two.example', recipe: RECIPE },
    { name: '<svg onload="window.__pwn=3">', language: 'en', baseUrl: 'https://html-three.example', recipe: RECIPE }
  ], { name: '<img src=x onerror="window.__pwn=1">' })
  world.lists['/p7.json'] = list
  const file = fileOf('point7.json', list)
  const check = async (where) => {
    const result = await page.evaluate(() => ({
      pwn: window.__pwn,
      tags: !!document.querySelector('.listed img, .listed script, .listed style, .listed svg'),
      shown: getComputedStyle(document.body).display !== 'none',
      text: document.querySelector('.listed')?.textContent ?? ''
    }))
    ok(result.pwn === undefined && !result.tags && result.shown && result.text.includes('<script>window.__pwn=2</script>'), `7 ${where}: tags and scripts are only letters (${result.pwn ?? 'not run'}, ${result.tags ? 'tags' : 'no tags'})`)
  }
  await openFileList(file)
  await check('file')
  await closeAll()
  await openAddressList('https://lists.example/p7.json')
  await check('address')
  await keepList('/p7.json')
  await shot(page, 'hostile-lists-1')
  await closeAll()
}

/* ---------- the kept list says on the next day that the site has moved ---------- */
{
  world.lists['/p5.json'] = listOf([{ ...entry('move-moon.example'), id: 'custom:paper-moon.example', name: 'Paper Moon' }], { name: 'Today list' })
  const kept = stored('site-lists.json')
  for (const one of Object.values(kept.lists)) one.askedAt = Date.now() - 25 * HOUR
  writeFileSync(join(data, 'site-lists.json'), JSON.stringify(kept))
  rmSync(join(data, 'feed.json'), { force: true })
  await stop()
  await start('lists')
  await openSites(page)
  ok(await until(() => world.asked.includes('lists.example/p5.json'), 20000), '5 the kept list is asked again the next day')
  await nap(600)
  const before = stored().sites.find(({ id }) => id === 'custom:paper-moon.example')
  ok(before.baseUrl === 'https://paper-moon.example' && before.recipe.works === 'work/*' && !world.asked.some((line) => line.startsWith('move-moon.example')), `5 what it says changes nothing by itself (asked ${world.asked.filter((line) => /move/.test(line)).join(', ') || 'no one at the new address'})`)
  ok(await page.waitForSelector('[data-testid=list-news]', { timeout: 8000 }).then(() => true, () => false), '5 and the window marks that there is news in a kept list')
  await openAddSite(page)
  await page.locator('[data-testid=kept-list]', { hasText: 'p5.json' }).click()
  await page.waitForSelector('[data-testid=listed-sites]', { timeout: 10000 })
  const row = await rowOf('Paper Moon')
  ok(row && /paper-moon\.example → move-moon\.example/.test(row[1]) && row[2] === 'New address' && row[3] === false, `5 a person sees the move and is not made to take it (${JSON.stringify(row)})`)
  const after = stored().sites.find(({ id }) => id === 'custom:paper-moon.example')
  ok(after.baseUrl === 'https://paper-moon.example' && after.recipe.works === 'work/*', '5 and the site and its recipe stay as they were')
  await shot(page, 'hostile-lists-2-kept')
  await closeAll()
  await stop()
}

ok(errors.length === 0, `no page errors (${errors.join('; ')})`)
ok(Date.now() - STARTED < 120_000, `under two minutes (${Math.round((Date.now() - STARTED) / 1000)} s)`)
trap.close()
world.close()
