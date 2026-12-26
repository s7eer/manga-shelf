// The sites and the lists of own-lists.mjs, played by a server on this computer. Every name is made up, every picture is drawn.
//   paper-moon      a site of comics that moves to new-moon on the way
//   ink-harbour     another one; lantern is Arabic, quiet-tales has novels, copper-mill has all of its works on its start page
//   old-harbour     leads on to ink-harbour, whose pages call themselves by their own address
//   gate            asks for proof that one is human; shut keeps programs out; velvet is for adults; bare has no works; gone does not answer
//   lists           where the lists lie
import { createServer } from 'node:http'
import { drawPng } from './fixtures.mjs'

const range = (count) => Array.from({ length: count }, (_, at) => at + 1)
const slugOf = (title) => title.toLowerCase().replace(/[^\p{L}\d]+/gu, '-')
const HOUR = 3_600_000

/* ---------- pictures ---------- */
const GROUNDS = [[40, 120, 190], [230, 180, 40], [190, 40, 60], [60, 150, 90], [130, 70, 170], [235, 120, 50], [30, 150, 160], [90, 100, 120]]
/** A moon over water: enough to tell one cover from another. */
const drawn = (wide, high, tone) => {
  const [r, g, b] = GROUNDS[tone % GROUNDS.length], [x0, y0, size] = [wide * (0.3 + (tone % 5) * 0.1), high * (0.25 + (tone % 3) * 0.08), wide * 0.2]
  return drawPng(wide, high, (x, y) => {
    if ((x - x0) ** 2 + (y - y0) ** 2 < size ** 2) return [250, 240, 214]
    const low = y > high * 0.66, light = low ? 0.45 + 0.2 * Math.sin((y + Math.sin(x / 9) * 4) / 6) : 0.6 + 0.5 * y / high
    return [r, g, b].map((part) => Math.min(255, Math.round(part * light)))
  })
}
const kept = new Map()
const picture = (key, draw) => { if (!kept.has(key)) kept.set(key, draw()); return kept.get(key) }
const toneOf = (text) => [...text].reduce((sum, letter) => sum + letter.codePointAt(0), 0)

/* ---------- the sites ---------- */
const named = (first, rest) => rest.split(' ').map((word) => `${first} ${word}`)
export const HAS = {
  'paper-moon.example': named('Paper', 'Moon Boat Crane Lamp Tiger Garden Letter Crown'),
  'new-moon.example': named('Paper', 'Moon Boat Crane Lamp Tiger Garden Letter Crown'),
  'ink-harbour.example': named('Ink', 'Harbour Road Fox Mirror Storm Ferry Bridge'),
  'lantern.example': ['قنديل الورق', 'حارس النهر', 'آخر القطار', 'مدينة الملح', 'ظل البرتقال', 'باب الشتاء'],
  'quiet-tales.example': named('Quiet', 'Valley Harbour Winter Letter Orchard Mill'),
  'copper-mill.example': named('Copper', 'Mill Wheel Kettle Lantern Coin Whistle Gate Spoon'),
  'velvet.example': named('Velvet', 'Night Room Glove Door Chair Bell'),
  'extra-01.example': named('Extra', 'One Two Three Four Five Six')
}
const NOVELS = new Set(['quiet-tales.example'])
const NAMES = { 'paper-moon.example': 'Paper Moon', 'new-moon.example': 'Paper Moon', 'ink-harbour.example': 'Ink Harbour', 'lantern.example': 'قنديل', 'quiet-tales.example': 'Quiet Tales', 'copper-mill.example': 'Copper Mill', 'velvet.example': 'Velvet Room' }
/** The list of its works lies where no check would look for it: only a recipe knows. */
export const RECIPE = { render: [], works: 'work/*', list: '/all?page={n}', search: '/find?q={q}' }
export const entry = (host, more = {}) => ({ name: NAMES[host], language: host === 'lantern.example' ? 'ar' : 'en', baseUrl: `https://${host}`, recipe: { ...RECIPE, ...(NOVELS.has(host) ? { novels: true } : {}) }, ...more })
export const listOf = (sites, more = {}) => ({ version: 1, name: 'Quiet corner', sites, ...more })

const card = (title, at) => `<div class="card"><a href="/work/${slugOf(title)}/"><img src="/covers/${encodeURIComponent(slugOf(title))}.png" alt="${title}"></a><h3><a href="/work/${slugOf(title)}/">${title}</a></h3><a href="/work/${slugOf(title)}/chapter-6/">Chapter 6</a> <time datetime="${new Date(Date.now() - (at * 5 + 1) * HOUR).toISOString()}">${at * 5 + 1} hours ago</time></div>`

export async function startWorld() {
  /** `asked`: every question, as "host/path". `down`: who does not answer at the moment. `lists`: what lies at lists.example. */
  const world = { asked: [], down: new Set(['gone.example', 'new-moon.example']), lists: {}, slow: 0, address: '', close: () => server.close() }
  const site = (host, url) => {
    const titles = HAS[host], page = (body, head = '') => `<!doctype html><html lang="${host === 'lantern.example' ? 'ar' : 'en'}"><head><title>${NAMES[host] ?? host}</title><meta property="og:site_name" content="${NAMES[host] ?? host}">${head}</head><body>${body}</body></html>`
    const [, kind, slug, chapter] = decodeURIComponent(url.pathname).split('/'), at = titles.findIndex((title) => slugOf(title) === slug)
    if (url.pathname === '/') return page(`<h1>Welcome</h1><p>Everything is on the list.</p><a href="/all">All works</a>${titles.slice(0, host === 'copper-mill.example' ? titles.length : 2).map(card).join('')}`, host === 'velvet.example' ? '<meta name="rating" content="adult">' : '')
    if (kind === 'all') return Number(url.searchParams.get('page') ?? 1) === 1 ? page(titles.map(card).join('')) : page('<p>The end.</p>')
    if (kind === 'find') return page(titles.filter((title) => title.toLowerCase().includes(url.searchParams.get('q').toLowerCase())).map(card).join('') || '<p>Nothing</p>')
    if (kind !== 'work' || at < 0) return null
    if (!chapter) return page(`<div><img src="/covers/${encodeURIComponent(slug)}.png" alt="${titles[at]}"><h1>${titles[at]}</h1></div><ul>${range(6).reverse().map((number) => `<li><a href="/work/${slug}/chapter-${number}/">Chapter ${number}</a></li>`).join('')}</ul>`)
    if (NOVELS.has(host)) return page(`<h1>${chapter}</h1><div class="text">${range(40).map((line) => `<p>Line ${line} of ${chapter}. The boats came in with the evening, one after the other, and nobody on the pier said a word about the weather.</p>`).join('')}</div>`)
    return page(`<h1>${titles[at]}</h1><div>${range(6).map((number) => `<p><img src="/pages/${encodeURIComponent(slug)}/${chapter}/${number}.png"></p>`).join('')}</div>`)
  }
  const server = createServer(async (request, response) => {
    const [, host = '', path = request.url] = /^\/@([^/]+)(\/.*)$/.exec(request.url) ?? [], url = new URL(path, `https://${host || 'nobody.example'}`)
    const send = (type, body, status = 200) => { response.writeHead(status, { 'content-type': type }); response.end(body) }
    const html = (body, status) => send('text/html; charset=utf-8', body, status)
    world.asked.push(`${host}${path}`)
    if (host === 'lists.example') {
      const list = world.lists[url.pathname]
      if (list === undefined) return html('<title>404</title>', 404)
      if (list === null) return request.socket.destroy()
      if (list.leadsTo) { response.writeHead(302, { location: list.leadsTo }); return response.end() }
      return typeof list === 'string' ? send(list.startsWith('<') ? 'text/html' : 'text/plain', list) : send('application/json', JSON.stringify(list))
    }
    if (world.slow) await new Promise((done) => setTimeout(done, world.slow))
    if (world.down.has(host)) return request.socket.destroy()
    if (host === 'old-harbour.example') return html(`<html><head><title>Ink Harbour</title><link rel="canonical" href="https://ink-harbour.example${url.pathname}"></head><body>Moved</body></html>`)
    if (host === 'gate.example') return html('<title>Just a moment...</title><script>window._cf_chl_opt={}</script>')
    if (host === 'shut.example') return html('<h1>No programs, please</h1>', 403)
    if (host === 'bare.example') return html('<title>Bare</title><h1>A page about boats</h1><p>There is nothing to read here.</p>')
    if (!HAS[host]) return html('gone', 404)
    if (path === '/robots.txt') return html('gone', 404)
    if (path.startsWith('/covers/')) return send('image/png', picture(path, () => drawn(240, 360, toneOf(path))))
    if (path.startsWith('/pages/')) return send('image/png', picture(path.slice(-6), () => drawn(900, 1300, toneOf(path))))
    const answer = site(host, url)
    return answer === null ? html('gone', 404) : html(answer)
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  world.address = `http://127.0.0.1:${server.address().port}`
  return world
}
