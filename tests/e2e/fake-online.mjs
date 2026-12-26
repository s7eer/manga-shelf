// AniList, an empty Wikipedia and Inkwell, a site that knows names and volumes (made-up-sites.mjs), on this computer, for works
// that do not exist. AniList knows no Arabic name, as in real life; Inkwell lists some. `online.asked` is what was asked for,
// `online.away = true` pulls the cable, and with `online.broken = true` both are there and out of order.
import { createServer, request as ask } from 'node:http'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { drawPng } from './fixtures.mjs'

/** id at AniList, name, name in Arabic when Inkwell knows it, chapters of each volume. */
const WORKS = [[101, 'Silver Lantern', 'فانوس الفضة', [3, 3]], [102, 'Copper Lantern', null, [2, 4]], [103, 'Iron Lantern', null, [6]]]
const picture = (id) => drawPng(230, 330, (x, y) => (x < 10 || y < 10 || x > 219 || y > 319 ? [255, 255, 255] : [(id * 67) % 200, (id * 31) % 200, (id * 131) % 200]))
const uuid = (id) => `aaaaaaaa-1111-2222-3333-${String(id).padStart(12, '0')}`

/** `others`: the address of the server that plays every other site. */
export async function startOnline(folder, others) {
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'wikipedia-search.json'), JSON.stringify({ query: { search: [] } }))
  const online = { asked: [], away: false, broken: false }
  const server = createServer((request, response) => {
    if (online.away) { request.socket.destroy(); return }
    if (online.broken) { response.writeHead(503); response.end(); return }
    const [, host, path] = /^\/@([^/]+)(\/.*)$/.exec(request.url) ?? [, null, request.url], url = new URL(path, 'http://online')
    if (!/inkwell\.example$/.test(host ?? '') && !/^\/(?:graphql|cover\/)/.test(url.pathname)) {
      request.pipe(ask(others + request.url, { method: request.method, headers: request.headers }, (answer) => { response.writeHead(answer.statusCode, answer.headers); answer.pipe(response) }))
      return
    }
    const json = (body) => { response.writeHead(200, { 'content-type': 'application/json' }); response.end(JSON.stringify(body)) }
    const drawn = /^\/(?:cover|covers\/[\w-]+)\/(\d+)/.exec(url.pathname)
    if (drawn) { response.writeHead(200, { 'content-type': 'image/png' }); response.end(picture(Number(drawn[1]))); return }
    if (url.pathname === '/graphql') {
      let raw = ''
      request.on('data', (chunk) => { raw += chunk })
      request.on('end', () => {
        const { query = '', variables = {} } = JSON.parse(raw || '{}')
        online.asked.push(`AniList ${variables.search ?? variables.id ?? variables.ids}`)
        const media = ([id, name, , volumes]) => ({
          id, title: { english: name, romaji: name, native: null }, synonyms: [], chapters: volumes.reduce((sum, size) => sum + size, 0), volumes: volumes.length, popularity: 9000, format: 'MANGA', status: 'FINISHED', startDate: { year: 2015 }, averageScore: 70, countryOfOrigin: 'JP',
          description: `The story of ${name}.`, siteUrl: `https://anilist.co/manga/${id}`, genres: ['Drama'], tags: [], staff: { edges: [] }, recommendations: { nodes: [] }, bannerImage: null, coverImage: { extraLarge: `http://127.0.0.1:${server.address().port}/cover/${id}.png`, large: null }
        })
        const found = WORKS.filter(([id, name]) => (variables.search ? name.toLowerCase().includes(String(variables.search).toLowerCase()) : id === variables.id))
        json({ data: query.includes('Page(') ? { Page: { media: variables.ids ? [] : found.map(media) } } : { Media: found[0] ? media(found[0]) : null } })
      })
      return
    }
    online.asked.push(`Inkwell ${url.pathname === '/works' ? url.searchParams.get('title') : url.pathname.replace(/[a-f0-9-]{36}/, '*')}`)
    if (url.pathname === '/works') {
      const words = (url.searchParams.get('title') ?? '').toLowerCase()
      const found = WORKS.filter(([, name, arabic]) => name.toLowerCase().includes(words) || arabic?.includes(words))
      json({ data: words ? found.map(([id, name, arabic]) => ({ id: uuid(id), names: { main: { en: name }, others: arabic ? [{ ar: arabic }] : [] }, anilist: String(id), since: 2015 })) : [] })
      return
    }
    const id = Number(/(\d{12})(?:\D|$)/.exec(url.pathname + url.search)?.[1] ?? 0)
    const sizes = WORKS.find(([known]) => known === id)?.[3] ?? []
    if (url.pathname.endsWith('/volumes')) {
      let chapter = 0
      json({ volumes: Object.fromEntries(sizes.map((size, index) => [String(index + 1), { volume: String(index + 1), count: size, chapters: Object.fromEntries(Array.from({ length: size }, () => { chapter++; return [String(chapter), { chapter: String(chapter), id: uuid(chapter), others: [], count: 1 }] })) }])) })
    } else json({ data: Number(url.searchParams.get('offset') ?? 0) ? [] : sizes.map((_, index) => ({ volume: String(index + 1), language: 'ja', file: `${id + index}.png` })) })
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  const base = `http://127.0.0.1:${server.address().port}`
  online.env = {
    MANGA_SHELF_ANILIST_OFF: '', MANGA_SHELF_ANILIST_API: `${base}/graphql`, MANGA_SHELF_ANILIST_MIN_INTERVAL_MS: '0', MANGA_SHELF_ANILIST_BACKOFF_MS: '50',
    MANGA_SHELF_FAKE_SITE: base,
    MANGA_SHELF_LOOKUP_FIXTURES: folder, MANGA_SHELF_CALENDAR_OFF: '1'
  }
  online.close = () => { server.closeAllConnections(); server.close() }
  return online
}
