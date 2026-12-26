// One page out of all sites, asked for the way the window asks: each work once, slow and silent sites, an order that stays while
// somebody scrolls, further pages, and the same page at once at the next start, also without a connection. Fourteen made-up
// sites with nearly 600 works are played by a server on this computer. Somebody has a table that says which of them many know.
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { drawPng } from './fixtures.mjs'
import { launchApp, ROOT } from './harness.mjs'
import { haveTable } from './known-table.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const nap = (ms) => new Promise((done) => setTimeout(done, ms))
const USER_DATA = resolve(ROOT, '.tmp/all-sites-userdata')
rmSync(USER_DATA, { recursive: true, force: true }); mkdirSync(USER_DATA, { recursive: true })

/* ---------- fourteen sites ---------- */
const WORDS = 'Amber Birch Cedar Dune Ember Frost Grove Harbour Island Jade Kestrel Lantern Meadow North Orchard Prairie Quarry River Summit Thunder Valley Willow'.split(' ')
const THINGS = 'Road Harbour Moon Fox Lamp Engine Garden Orchard Bridge Compass Ferry Tower Letter Storm Mirror Bell Crown Path Shore Gate'.split(' ')
const nameOf = (at) => `${WORDS[at % WORDS.length]} ${THINGS[Math.floor(at / WORDS.length) % THINGS.length]}${at >= WORDS.length * THINGS.length ? ` ${at}` : ''}`
const slugOf = (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const SITES = Array.from({ length: 14 }, (_, at) => {
  const number = String(at + 1).padStart(2, '0')
  // Two pages of twenty-five works. The last five of each page stand at the head of the same page of the next site as well.
  const works = [0, 1].flatMap((page) => Array.from({ length: 25 }, (_one, index) => nameOf(page * 300 + at * 20 + index)))
  return { number, works, takes: 40 + ((at * 137) % 500), language: at % 2 ? 'ar' : 'en', down: false }
})
/** Known works: two that everybody reads, and two that are left out. */
haveTable(USER_DATA, [['Solo Leveling', { kind: 'manhwa' }], 'Kingdom', ['Interspecies Reviewers', { rating: 'erotica', flags: 'love' }], ['Freezing', { rating: 'suggestive', flags: 'love harem' }]], 1)
SITES[2].works.splice(20, 0, 'Solo Leveling'); SITES[5].works.splice(21, 0, 'Solo Leveling', 'Kingdom'); SITES[3].works.splice(3, 0, 'Interspecies Reviewers', 'Freezing')
const cover = drawPng(240, 360, (x, y) => [60, 80 + y / 4, 120])
const asked = []
let gone = false
const server = createServer(async (request, response) => {
  if (gone) return request.socket.destroy()
  const url = new URL(request.url, 'https://fake-site.com')
  const send = (body, type = 'text/html; charset=utf-8', status = 200) => { response.writeHead(status, { 'content-type': type }); response.end(body) }
  if (url.pathname.startsWith('/covers/')) return send(cover, 'image/png')
  const [, number, slug] = /^\/(?:l|w)(\d\d)(?:\/([^/]+))?/.exec(url.pathname) ?? []
  const site = SITES.find((one) => one.number === number)
  if (!site) return send('gone', 'text/html', 404)
  asked.push(url.pathname + url.search)
  if (site.hangs) return
  await nap(site.takes)
  if (site.refuses) return send('no', 'text/html', 403)
  if (slug) return send(`<h1>${slug}</h1><ul>${[3, 2, 1].map((one) => `<li><a href="/w${number}/${slug}/chapter-${one}/">Chapter ${one}</a></li>`).join('')}</ul>`)
  const page = Number(url.searchParams.get('page') ?? 1)
  send(`<html><body>${site.works.slice((page - 1) * 25, page * 25).map((title) => `<div class="card"><a href="/w${number}/${slugOf(title)}/"><img src="/covers/${number}-${slugOf(title)}.png" alt="${title}"></a><h3><a href="/w${number}/${slugOf(title)}/">${title}</a></h3></div>`).join('')}</body></html>`)
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
SITES[12].hangs = true
SITES[13].refuses = true
const idOf = (site) => `custom:s${site.number}-fake-site.com`
writeFileSync(resolve(USER_DATA, 'sites.json'), JSON.stringify({
  version: 1, sites: SITES.map((site) => ({ id: idOf(site), name: `Site ${site.number}`, baseUrl: `https://s${site.number}-fake-site.com`, language: site.language, recipe: { render: [], works: `w${site.number}/*`, list: `/l${site.number}?page={n}`, search: null } }))
}))
// Somebody follows a work that is left out otherwise.
writeFileSync(resolve(USER_DATA, 'library.json'), JSON.stringify({
  version: 1, series: [], intentionalEmpty: true, progress: {}, read: {}, bookmarks: {}, readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 }, news: [],
  followed: [{ sourceId: idOf(SITES[3]), url: `https://s04-fake-site.com/w04/freezing/`, title: 'Freezing', thumbnail: null, followedAt: 1 }]
}))
const env = { MANGA_SHELF_FAKE_SITE: `http://127.0.0.1:${server.address().port}`, MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_SOURCES_BACKOFF_MS: '0', MANGA_SHELF_WATCH: 'off' }

/* ---------- the app ---------- */
const start = async () => {
  const started = await launchApp({ userData: USER_DATA, env })
  await started.page.evaluate(() => { window.changes = 0; window.mangaShelf.onFeedChanged(() => { window.changes++ }) })
  return started
}
const POPULAR = { order: 'popular', kind: null, language: null, sites: null }, NEW = { ...POPULAR, order: 'new' }
let { app, page } = await start()
/** One call, and how long the window waited for it. */
const feed = (ask, count) => page.evaluate(async ([wish, most]) => { const began = performance.now(); const answer = await window.mangaShelf.feed(wish, most); return { ...answer, took: Math.round(performance.now() - began) } }, [ask, count])
/** Like the page: it asks again whenever something came, until every site has answered or is out of patience. */
const settle = async (ask, count, ms = 15_000) => {
  let answer = await feed(ask, count), calls = 1
  for (const end = Date.now() + ms; Date.now() < end;) {
    const before = await page.evaluate(() => window.changes)
    if (answer.sites.filter((site) => site.state === 'asking').length <= 1 && answer.works.length) { await nap(2800); return { ...await feed(ask, count), calls } }
    await page.waitForFunction((count) => window.changes > count, before, { timeout: 5000 }).catch(() => {})
    answer = await feed(ask, count); calls++
  }
  return { ...answer, calls }
}
const titles = (answer) => answer.works.map((work) => work.title)
/** The one that hangs is asked a second time beside the first by its connector. */
const firstPages = () => asked.filter((path) => path.endsWith('page=1') && !path.startsWith('/l13')).length

/* ---------- the first start ---------- */
const first = await feed(NEW, 30)
ok(first.works.length === 0 && first.sites.filter((site) => site.state === 'asking').length >= 14, `the first answer comes at once, with nothing in it yet (${first.took} ms, ${first.sites.length} sites are asked)`)
/** While everything arrives the app has to stay quick: how long does the smallest question take? */
const slowest = page.evaluate(async () => { let most = 0; for (const end = performance.now() + 4000; performance.now() < end;) { const began = performance.now(); await window.mangaShelf.getSettings(); most = Math.max(most, performance.now() - began); await new Promise((done) => setTimeout(done, 15)) } return Math.round(most) })
const whole = await settle(NEW, 600)
ok(whole.works.length > 240, `then the works of the sites that answer (${whole.works.length} works after ${whole.calls} calls)`)
ok(await slowest < 250, `while they come nothing in the app waits longer than ${await slowest} ms`)
const names = titles(whole)
ok(new Set(names).size === names.length && new Set(whole.works.map((work) => work.id)).size === names.length, 'each work stands there once')
const both = whole.works.filter((work) => work.places.length > 1)
ok(both.length >= 40 && both.every((work) => new Set(work.places.map((place) => place.sourceId)).size === work.places.length), `with every site that has it (${both.length} works on several sites)`)
const state = (answer, site) => answer.sites.find((one) => one.sourceId === idOf(site))
ok(state(whole, SITES[12]).state === 'asking' && state(whole, SITES[13]).state === 'silent' && state(whole, SITES[13]).trouble?.shut === true, `one site never answers and one refuses, and the others do not wait for them (${state(whole, SITES[13]).trouble?.message})`)
ok(whole.sites.filter((site) => site.state === 'here').length === 12, `the twelve others are here (${whole.sites.map((site) => `${site.sourceId.replace(/custom:|-fake-site.com/g, '')} ${site.state}`).join(', ')})`)

/* ---------- what is left out, and the well known first ---------- */
const popular = await settle(POPULAR, 60)
ok(popular.works[0]?.title === 'Solo Leveling' && popular.works[0].places.length === 2 && popular.works[0].kind === 'manhwa' && titles(popular).indexOf('Kingdom') === 1, `the well known ones come first (${titles(popular).slice(0, 4).join(', ')})`)
ok(!names.includes('Interspecies Reviewers'), 'an explicit work does not stand there')
ok(names.includes('Freezing'), `one that would be left out does, because somebody follows it (${names.length} works)`)
const arabic = await feed({ ...NEW, language: 'ar' }, 60)
ok(arabic.works.every((work) => work.places[0].language === 'ar') && arabic.sites.length < whole.sites.length, `with a language chosen a work opens in it (${arabic.works.length} works)`)
ok((await feed({ ...NEW, sites: [idOf(SITES[0])] }, 60)).works.every((work) => work.places.length === 1 && work.places[0].sourceId === idOf(SITES[0])), 'and with one site chosen only there')

/* ---------- the order stays while somebody scrolls ---------- */
const top = titles(await feed(NEW, 30))
let shown = await feed(NEW, 30)
for (let count = 60; count <= 660 && shown.more; count += 60) { shown = await feed(NEW, count); await nap(350) }
shown = await settle(NEW, 660)
ok(titles(shown).slice(0, 30).join() === top.join(), 'what was on screen stays where it was')
ok(shown.works.length > whole.works.length && asked.some((path) => path.endsWith('page=2')), `and more works come behind it from the next pages (${shown.works.length})`)
ok(new Set(titles(shown)).size === shown.works.length, 'still each of them once')
ok(shown.works.length <= 660 && firstPages() === 13, `no site was asked for its first page twice (${firstPages()} times, ${asked.length} requests in all)`)
const quick = await feed(NEW, 600)
ok(quick.took < 150, `${quick.works.length} works are handed over in ${quick.took} ms`)

/* ---------- the next start, without a connection ---------- */
await nap(200)
await app.close()
const file = resolve(USER_DATA, 'feed.json')
ok(existsSync(file) && readFileSync(file, 'utf8').length < 3_000_000, `it is kept on the disk (${existsSync(file) ? Math.round(readFileSync(file, 'utf8').length / 1024) : 0} KB)`)
// Two hours later.
const kept = JSON.parse(readFileSync(file, 'utf8'))
for (const list of Object.values(kept.lists)) list.at -= 7_200_000
writeFileSync(file, JSON.stringify(kept))
gone = true
;({ app, page } = await start())
const again = await feed(NEW, 600)
ok(again.works.length >= whole.works.length, `the page stands there at once at the next start (${again.works.length} works in ${again.took} ms)`)
ok(again.took < 700, 'without anybody waiting for it')
const offline = await settle(NEW, 600, 6000)
ok(offline.works.length === again.works.length && offline.sites.every((site) => site.state !== 'here'), `without a connection it stays, and says who is silent (${offline.works.length} works, ${offline.sites.map((site) => site.state).join(' ')})`)
const loads = (url) => page.evaluate((address) => new Promise((done) => { const image = new Image(); image.onload = () => done(image.naturalWidth); image.onerror = () => done(0); image.src = `manga://web/${encodeURIComponent(address)}`; setTimeout(() => done(-1), 8000) }), url)
gone = false
ok(await loads(again.works.find((work) => work.thumbnail).thumbnail) === 240, 'a cover of a site that was not asked in this run is shown')

/* ---------- somebody asks for it anew ---------- */
SITES[0].works.unshift('Brand New Tale')
await page.evaluate(() => window.mangaShelf.refreshFeed())
const fresh = await settle(NEW, 60)
ok(titles(fresh).slice(0, 30).includes('Brand New Tale') && fresh.sites.filter((site) => site.state === 'here').length === 12, `a refresh asks every site again, and what is new comes up (place ${titles(fresh).indexOf('Brand New Tale') + 1})`)

await app.close()
server.closeAllConnections()
server.close()
