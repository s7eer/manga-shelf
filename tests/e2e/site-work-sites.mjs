// The sites and the AniList of site-work.mjs, played by a server on this computer. Every name is made up, every picture is drawn.
//   Paper Moon  /comic/   Arabic. Silver Road from chapter 27 on, with names and dates; a river of 2600 chapters; names of every kind
//   Lantern     /tale/    English. All of Silver Road
//   Harbour     /page/    English. Silver Road without chapter 16, and only up to 80
//   Quay        /road/    never answers
//   Mill        /novel/   Arabic novels
import { createServer } from 'node:http'
import { drawPng } from './fixtures.mjs'

const DAY = 86_400_000
/** The day so many days ago, by the calendar of this PC: also right in the first hours of a day. */
const dayBefore = (days) => { const day = new Date(); day.setHours(12, 0, 0, 0); day.setDate(day.getDate() - days); return new Date(day.getTime() - day.getTimezoneOffset() * 60_000).toISOString().slice(0, 10) }
export const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i)
const site = (id, name, language, path, more = {}) => ({ id: `custom:${id}`, name, baseUrl: `https://${id}`, language, recipe: { render: [], works: `${path}/*`, list: `/${path}/?page={n}`, search: `/${path}/?s={q}`, ...more } })
export const SITES = {
  version: 1,
  sites: [
    site('fake-site.com', 'Paper Moon — القمر الورقي', 'ar', 'comic'), site('second-fake-site.com', 'Lantern', 'en', 'tale'), site('third-fake-site.com', 'Harbour', 'en', 'page'),
    site('fourth-fake-site.com', 'Quay', 'en', 'road'), site('fifth-fake-site.com', 'Mill', 'ar', 'novel', { novels: true })
  ]
}
const HOME = { comic: 'https://fake-site.com', tale: 'https://second-fake-site.com', page: 'https://third-fake-site.com', novel: 'https://fifth-fake-site.com' }
export const urlOf = (path, slug, chapter) => `${HOME[path]}/${path}/${slug}/${chapter === undefined ? '' : `chapter-${chapter}/`}`
export const LONG = 'The Clockmaker Who Never Slept Again After the Long Winter: A Story in Nine Parts'
/** Its last letter reaches far below the line. */
export const ARABIC = 'رحلة حارس المنارة القديم إلى الجزيرة البعيدة في الليل البهيم'

/* ---------- pictures ---------- */
/** Somebody drawn: hair, a face, two eyes. */
const figure = (x, y, size, hair) => {
  const a = x / size, b = y / size
  for (const side of [-0.2, 0.2]) if (((a - side) / 0.1) ** 2 + ((b + 0.06) / 0.11) ** 2 < 1) return [40, 30, 60]
  if ((a / 0.36) ** 2 + ((b - 0.05) / 0.45) ** 2 < 1 && b > -0.24) return [250, 222, 200]
  if ((a / 0.52) ** 2 + ((b + 0.12) / 0.62) ** 2 < 1 && b < 0.4) return Math.round(x) % 4 ? hair : hair.map((part) => part * 0.6)
  return b > 0.5 && Math.abs(a) < 0.5 + b * 0.4 ? [50 + b * 30, 60, 110] : null
}
const GROUNDS = [[40, 120, 190], [230, 180, 40], [190, 40, 60], [60, 150, 90], [130, 70, 170], [235, 120, 50]]
const drawn = (wide, high, at, size, [r, g, b], hair) => drawPng(wide, high, (x, y) => figure(x - wide * at, y - high * 0.45, size, hair) ?? [r, g, b].map((part) => Math.min(255, part * (0.65 + 0.5 * y / high) + ((x >> 5) + (y >> 5)) % 2 * 14)))
const kept = new Map()
const picture = (key, draw) => { if (!kept.has(key)) kept.set(key, draw()); return kept.get(key) }
const numberOf = (text) => [...text].reduce((sum, letter) => sum + letter.charCodeAt(0), 0)

/* ---------- what the sites have ---------- */
const STORY = 'A lamplighter walks the last road north and counts its stones. Every evening one of them is missing, and every morning somebody has written its number on his door. He does not tell the village. He tells the river, and the river, which has heard worse, begins to answer him in the voice of his brother.'
const NAMES = ['بداية الطريق', 'الحجر الأول', 'رسالة تحت الباب', 'صوت النهر', 'الأخ الغائب']
const silver = (numbers, more = {}) => ({ slug: 'silver-road', title: 'Silver Road', numbers, story: STORY, ...more })
export const WORKS = {
  comic: [
    silver(range(27, 91), { nameOf: (n) => NAMES[n % 5], daysOf: (n) => (n === 91 ? 2 : n === 90 ? 3 : 200 - n) }),
    { slug: 'long-river', title: 'Long River', numbers: range(1, 2600), nameOf: (n) => `Bend ${n * 7 % 2600}` }, { slug: 'copper-gate', title: 'Copper Gate', numbers: range(1, 5) },
    { slug: 'clockmaker', title: LONG, numbers: range(1, 12) }, { slug: 'keeper', title: ARABIC, numbers: range(1, 9), story: 'رجل يعيش وحده فوق الصخور، ويشعل المصباح كل ليلة لسفينة غرقت قبل مئة عام.' },
    { slug: 'amber-lamp', title: 'Amber Lamp', numbers: range(1, 3) }, { slug: 'long-night', title: '灯台守の長い夜', numbers: range(1, 6) }
  ],
  tale: [silver(range(1, 91)), { slug: 'long-river-tales', title: 'Long River Tales', numbers: range(1, 4) }, ...['Birch', 'Cloud', 'Dune', 'Ember'].map((name) => ({ slug: `${name.toLowerCase()}-walk`, title: `${name} Walk`, numbers: range(1, 3) }))],
  page: [silver([...range(1, 15), ...range(17, 80)]), ...['Frost', 'Glass', 'Heron', 'Iris', 'Juniper'].map((name) => ({ slug: `${name.toLowerCase()}-page`, title: `${name} Page`, numbers: range(1, 3) }))],
  novel: [{ slug: 'last-letter', title: 'الرسالة الأخيرة', numbers: range(1, 40), nameOf: (n) => NAMES[n % 5], story: 'كاتب عجوز يرد على رسائل لم يعد أصحابها ينتظرونها.' }, ...['alif', 'ba', 'ta', 'tha', 'jim'].map((name) => ({ slug: `${name}-book`, title: `Book of ${name}`, numbers: range(1, 3) }))]
}
/** Works AniList recommends: good ones, one that few like, one that few know, and one for adults. */
const good = (id, title) => ({ id, title, averageScore: 85, popularity: 90_000 })
export const ALIKE = [good(11, 'Amber Lamp'), good(12, 'Blue Meridian'), good(13, 'Quiet Engine'), { id: 14, title: 'Dull Knife', averageScore: 55, popularity: 60_000 }, { id: 15, title: 'Nobody Knows', averageScore: 88, popularity: 300 }, { ...good(16, 'Closed Door'), isAdult: true }, good(17, 'Salt Garden')]

export async function startWorld() {
  const world = { asked: [], silent: new Set(['road']), down: new Set(), slow: {}, aniListAfter: 0, close: () => server.close(), address: '' }
  const aniList = (search) => {
    if (!/silver road/i.test(search)) return []
    const title = (name) => ({ romaji: name, english: name, native: null })
    return [{
      id: 5, title: title('Silver Road'), synonyms: [], description: STORY, format: 'MANGA', status: 'RELEASING', startDate: { year: 2020 }, chapters: null, volumes: null, averageScore: 84, siteUrl: 'https://anilist.co/manga/5', countryOfOrigin: 'JP',
      coverImage: { extraLarge: null, large: null, medium: null, color: null }, bannerImage: 'https://s4.anilist.co/banner/silver-road.png', genres: [], tags: [], staff: { edges: [{ role: 'Story', node: { name: { full: 'Mara Lind' } } }, { role: 'Art', node: { name: { full: 'Ivo Sand' } } }] },
      recommendations: { nodes: ALIKE.map(({ id, title: name, ...more }) => ({ mediaRecommendation: { id, type: 'MANGA', format: 'MANGA', isAdult: false, genres: [], countryOfOrigin: 'JP', title: title(name), coverImage: { large: `https://s4.anilist.co/covers/${id}.png` }, ...more } })) }
    }]
  }
  const server = createServer(async (request, response) => {
    const [, host, rest] = /^\/@([^/]+)(\/.*)$/.exec(request.url) ?? [null, '', request.url], url = new URL(rest, 'https://fake-site.com'), [, path, slug, chapter] = url.pathname.split('/')
    const send = (type, body, status = 200) => { response.writeHead(status, { 'content-type': type }); response.end(body) }
    if (path === 'graphql') {
      let body = ''
      for await (const part of request) body += part
      const { query, variables } = JSON.parse(body)
      // The names of the works on the page of a site are looked up by themselves, one after the other.
      world.asked.push(/perPage: 6\b/.test(query) ? 'names' : 'anilist')
      if (world.aniListAfter) await new Promise((done) => setTimeout(done, world.aniListAfter))
      return send('application/json', JSON.stringify({ data: { Page: { media: aniList(variables.search ?? '') } } }))
    }
    if (path === 'banner') return send('image/png', picture('banner', () => drawn(1900, 400, 0.72, 210, GROUNDS[0], GROUNDS[5])))
    // One work has lost its cover.
    if (path === 'covers' && slug === 'copper-gate.png') return send('text/html', 'gone', 404)
    if (path === 'covers') return send('image/png', picture(url.pathname, () => { const i = numberOf(slug); return drawn(230, 330, 0.5, 90, GROUNDS[i % 6], GROUNDS[(i + 2) % 6]) }))
    if (path === 'scans') return send('image/png', picture(`scan ${chapter}`, () => drawPng(500, 720, (x, y) => [230, 225 - y / 20, 210 - (Number(chapter) * 13) % 90])))
    world.asked.push(url.pathname + url.search)
    if (world.slow[path]) await new Promise((done) => setTimeout(done, world.slow[path]))
    if (world.silent.has(path) || world.silent.has('all')) return request.socket.destroy()
    if (world.down.has(path) || world.down.has('all')) return send('text/html', 'down', 500)
    const works = WORKS[path], html = (body) => send('text/html; charset=utf-8', `<html><body>${body}</body></html>`)
    if (!works) return host || path ? send('text/html', 'gone', 404) : html('')
    if (!slug) {
      const wanted = (url.searchParams.get('s') ?? '').toLowerCase()
      return html(works.filter(({ title }) => title.toLowerCase().includes(wanted)).map((work) => `<div><a href="/${path}/${work.slug}/"><img src="/covers/${work.slug}.png" alt="${work.title}"></a><h3><a href="/${path}/${work.slug}/">${work.title}</a></h3></div>`).join('') || '<p>Nothing</p>')
    }
    const work = works.find((entry) => entry.slug === slug)
    if (!work || work.gone) return send('text/html', 'gone', 404)
    if (!chapter) {
      const date = (n) => { const days = work.daysOf?.(n); return days === undefined ? '' : `<span>${dayBefore(days)}</span>` }
      return html(`<div><img src="/covers/${slug}.png" alt="${work.title}"><h1>${work.title}</h1>${work.story ? `<div class="summary"><p>${work.story}</p></div>` : ''}</div><ul>${[...work.numbers].reverse().map((n) => `<li><a href="/${path}/${slug}/chapter-${n}/">Chapter ${n}${work.nameOf ? ` - ${work.nameOf(n)}` : ''}</a>${date(n)}</li>`).join('')}</ul>`)
    }
    const n = chapter.replace('chapter-', '')
    return html(`<h1>${work.title}</h1>${path === 'novel' ? `<div class="text">${range(1, 40).map((line) => `<p>سطر ${line} من الفصل ${n}: مضى الرجل يحمل المصباح على طول الرصيف، وعدّ خطواته، ولم يلتفت إلى الماء مرة واحدة.</p>`).join('')}</div>` : `<div>${range(1, 6).map((page) => `<p><img src="/scans/${slug}/${n}/${page}.png"></p>`).join('')}</div>`}`)
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  return Object.assign(world, { address: `http://127.0.0.1:${server.address().port}` })
}

/** A work as the library keeps it, read on this page. */
export const keptWork = (id, title, path, slug, numbers, more = {}) => ({
  id, title, rootPath: urlOf(path, slug), volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: Date.now() - 40 * DAY,
  chapters: numbers.map((number) => ({ key: String(number), number, label: `Chapter ${number}`, file: urlOf(path, slug, number), variants: [], pageCount: 6, ...(more.workKind ? { kind: 'text' } : {}) })),
  web: { sourceId: `custom:${new URL(urlOf(path, slug)).host}`, url: urlOf(path, slug), thumbnail: null, shelved: true, checkedAt: Date.now() }, ...more
})
