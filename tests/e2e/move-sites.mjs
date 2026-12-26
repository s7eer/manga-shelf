// The sites of move-work.mjs, played by a server on this computer. Every name is made up. A page is a drawing of its chapter
// and its page ("24.4"), so a picture shows at once whether the right one came up.
//   Hazelwood        /manga/<slug>/            the site a work is read on
//   Harbour          /comic/<slug>/            has more chapters, with two pages of its translators at the end of each
//   Lantern          /series/<slug>/           counts the prologue as chapter 1, and calls works by other names
//   Quay, Mill       /novel/<slug>/, /tale/…   two sites of novels
import { createServer } from 'node:http'
import { drawPng } from './fixtures.mjs'
import { HAZELWOOD } from './made-up-sites.mjs'

export const OLD = HAZELWOOD.baseUrl
export const HARBOUR = 'https://fake-site.com'
export const LANTERN = 'https://second-fake-site.com'
export const QUAY = 'https://third-fake-site.com'
export const MILL = 'https://fourth-fake-site.com'
const recipe = (works, novels = false) => ({ render: [], works: `${works}/*`, list: `/${works}/?page={n}`, search: `/${works}/?s={q}`, ...(novels ? { novels: true } : {}) })
/** For userData/sites.json: they stand there as if somebody had added them. */
export const SITES = {
  version: 1,
  sites: [
    HAZELWOOD,
    { id: 'custom:fake-site.com', name: 'Harbour — الميناء', baseUrl: HARBOUR, language: 'ar', recipe: recipe('comic') },
    { id: 'custom:second-fake-site.com', name: 'Lantern', baseUrl: LANTERN, language: 'en', recipe: recipe('series') },
    { id: 'custom:third-fake-site.com', name: 'Quay', baseUrl: QUAY, language: 'en', recipe: recipe('novel', true) },
    { id: 'custom:fourth-fake-site.com', name: 'Mill', baseUrl: MILL, language: 'en', recipe: recipe('tale', true) }
  ]
}

/* ---------- pictures ---------- */
const SEGMENTS = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' }
/** Is this point of a digit's box (0 to 1 in both directions) dark? Seven strokes, as on an old clock. */
function strokeAt(digit, x, y) {
  const has = (name) => SEGMENTS[digit].includes(name)
  const w = 0.2, h = 0.11
  return (has('a') && y < h) || (has('d') && y > 1 - h) || (has('g') && Math.abs(y - 0.5) < h / 2)
    || (has('f') && x < w && y < 0.5) || (has('e') && x < w && y > 0.5) || (has('b') && x > 1 - w && y < 0.5) || (has('c') && x > 1 - w && y > 0.5)
}
/** Paper with "24.4" on it: the chapter large, a bubble with rows of small letters (for the translator), the page under it. */
function numbered(width, height, chapter, page, [r, g, b]) {
  const line = (text, top, size) => {
    const glyph = size * 0.6, gap = size * 0.18
    const total = text.length * glyph + (text.length - 1) * gap
    const left = (width - total) / 2
    return (x, y) => {
      if (y < top || y >= top + size || x < left || x >= left + total) return false
      const at = Math.floor((x - left) / (glyph + gap)), within = (x - left - at * (glyph + gap)) / glyph
      if (within >= 1) return false
      const sign = text[at]
      return sign === '.' ? within > 0.35 && within < 0.65 && y > top + size * 0.88 : strokeAt(Number(sign), within, (y - top) / size)
    }
  }
  const above = line(String(chapter), height * 0.05, Math.min(height * 0.2, width * 0.3)), below = line(String(page), height * 0.62, Math.min(height * 0.18, width * 0.3))
  const inBubble = (x, y, more = 0) => ((x / width - 0.5) / (0.29 + more)) ** 2 + ((y / height - 0.4) / (0.12 + more)) ** 2 < 1
  const letters = (x, y) => Math.abs(x / width - 0.5) < 0.17 && Math.abs(y / height - 0.4) < 0.045 && x % 11 < 5 && y % 18 < 11
  return drawPng(width, height, (x, y) => (above(x, y) || (inBubble(x, y) && letters(x, y)) ? [24, 24, 28] : inBubble(x, y) ? [255, 255, 255] : inBubble(x, y, 0.005) ? [24, 24, 28] : below(x, y) ? [196, 60, 52] : [r, g, b]))
}
const cover = ([r, g, b]) => drawPng(300, 450, (x, y) => { const light = 1 - y / 900 - (Math.hypot(x - 200, y - 150) < 70 ? -0.35 : 0); return [r, g, b].map((value) => Math.min(255, Math.round(value * light))) })

/* ---------- what is on the sites ---------- */
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => from + index)
const words = 'Alpha Bravo Charlie Delta Echo Foxtrot Golf Hotel'.split(' ')
/** So that every catalog has enough works to be one. */
const others = (names) => words.map((name) => ({ slug: `${names}-${name.toLowerCase()}`, title: `${names[0].toUpperCase()}${names.slice(1)} ${name}`, chapters: range(1, 3), pages: 6 }))

/** `more`: hosts of a suite of its own, with what they answer: a page, data, or null for one that is not there. */
export async function startSites(more = {}) {
  const old = [
    { slug: 'silver-road', title: 'Silver Road', chapters: [...range(1, 10), 10.5, ...range(11, 30)], pages: 8 },
    { slug: 'paper-moon', title: 'Paper Moon', chapters: range(1, 12), pages: 4, strip: 3600 },
    // Its translators put a page of their own in front of every chapter.
    { slug: 'copper-gate', title: 'البوابة النحاسية', chapters: range(1, 20), pages: 9, front: 1 },
    // Its second season alone, counted from 1.
    { slug: 'tower-of-salt-s2', title: 'Tower of Salt S2', chapters: range(1, 30), pages: 8 },
    ...others('amber')
  ]
  const harbour = [
    { slug: 'silver-road', title: 'Silver Road', chapters: range(1, 45), pages: 10 },
    { slug: 'paper-moon', title: 'Paper Moon', chapters: range(1, 14), pages: 24, strip: 600 },
    // Both seasons in one, counted through: 78 chapters of the first one come before.
    { slug: 'tower-of-salt', title: 'Tower of Salt', chapters: range(1, 110), pages: 8, off: 78 },
    ...others('cedar')
  ]
  const lantern = [
    // Its first chapter is the prologue, so its 25 is the 24 of the others.
    { slug: 'gin-no-michi', title: 'Gin no Michi', chapters: range(1, 41), pages: 8, off: 1 },
    { slug: 'silver-road-dawn', title: 'Silver Road: Dawn', chapters: range(1, 5), pages: 8 },
    { slug: 'copper-gate', title: 'Copper Gate', chapters: range(1, 26), pages: 8 },
    ...others('dune')
  ]
  const quay = [{ slug: 'the-long-way', title: 'The Long Way', chapters: range(1, 20) }, ...others('elm')]
  const mill = [{ slug: 'long-way', title: 'The Long Way', chapters: range(1, 25) }, ...others('fern')]
  const paths = {
    manga: { works: old, tint: [236, 232, 222], home: OLD }, comic: { works: harbour, tint: [222, 232, 238], home: HARBOUR }, series: { works: lantern, tint: [240, 226, 214], home: LANTERN },
    novel: { works: quay, home: QUAY, novels: true }, tale: { works: mill, home: MILL, novels: true }
  }
  const sites = { seen: [], silent: new Set(), slow: {}, paths }
  const kept = new Map()
  const drawn = (name, draw) => { if (!kept.has(name)) kept.set(name, draw()); return kept.get(name) }

  const html = (body, name) => `<html><head><meta property="og:site_name" content="${name}"></head><body>${body}</body></html>`
  const story = (chapter, site) => range(1, 40).map((line) => `<p>Line ${line} of chapter ${chapter}: the man with the lantern went on along the quay, counted his steps, and did not look back at the ${site === 'novel' ? 'harbour' : 'water'} once.</p>`).join('')
  /** One of the sites of its own kind: a list, a search, the page of a work, a chapter. */
  function plain(site, url) {
    const { works, novels } = paths[site]
    const [, , slug, chapter] = url.pathname.split('/')
    const query = url.searchParams.get('s')?.toLowerCase()
    if (!slug) return html(works.filter((work) => !query || query.split(/\s+/).every((word) => work.title.toLowerCase().includes(word))).map((work) => `<div><a href="/${site}/${work.slug}/"><img src="/covers/${site}/${work.slug}.png" alt="${work.title}"></a><h3><a href="/${site}/${work.slug}/">${work.title}</a></h3></div>`).join(''), site)
    const work = works.find((entry) => entry.slug === slug)
    if (!work || work.gone) return null
    if (!chapter) return html(`<div><img src="/covers/${site}/${slug}.png" alt="${work.title}"><h1>${work.title}</h1></div><ul>${[...work.chapters].reverse().map((number) => `<li><a href="/${site}/${slug}/chapter-${number}/">Chapter ${number}</a></li>`).join('')}</ul>`, site)
    const number = chapter.replace('chapter-', '')
    if (novels) return html(`<h1>${work.title}</h1><div class="text">${story(number, site)}</div>`, site)
    return html(`<h1>${work.title}</h1><div>${range(1, work.pages).map((page) => `<p><img src="/scans/${site}/${slug}/${number}/${page}.png"></p>`).join('')}</div>`, site)
  }
  /** Hazelwood, in the theme that most sites have. Its links are those of the address it is asked at. */
  function themed(url, method) {
    const [, , slug, chapter] = url.pathname.split('/')
    if (!slug || slug === 'page') {
      const query = url.searchParams.get('s')?.toLowerCase()
      return old.filter((work) => !query || work.title.toLowerCase().includes(query)).map((work) => `<div class="page-item-detail"><a href="${url.origin}/manga/${work.slug}/"><img src="${url.origin}/covers/manga/${work.slug}.png" alt="${work.title}"></a><div class="post-title"><h3><a href="${url.origin}/manga/${work.slug}/">${work.title}</a></h3></div></div>`).join('') || 'x'
    }
    const work = old.find((entry) => entry.slug === slug)
    if (!work || work.gone) return null
    if (url.pathname.endsWith('/ajax/chapters/')) {
      const page = Number(url.searchParams.get('t') ?? 1)
      return method === 'POST' ? [...work.chapters].reverse().slice((page - 1) * 50, page * 50).map((number) => `<li class="wp-manga-chapter"><a href="${url.origin}/manga/${slug}/${String(number).replace('.', '-')}/">${number}${number === 10.5 ? ' - استراحة' : ''}</a></li>`).join('') || 'x' : null
    }
    if (!chapter) return `<body class="wp-manga-template-default"><h1>${work.title}</h1><meta property="og:image" content="${url.origin}/covers/manga/${slug}.png">`
    return range(1, work.pages).map((page) => `<img class="wp-manga-chapter-img" src="${url.origin}/scans/manga/${slug}/${chapter.replace('-', '.')}/${page}.png">`).join('')
  }

  const server = createServer(async (request, response) => {
    const named = /^\/@([^/]+)(\/.*)$/.exec(request.url)
    const url = new URL(named?.[2] ?? request.url, named ? `https://${named[1]}` : HARBOUR)
    const parts = url.pathname.split('/')
    const site = /(?:^|-)hazelwood\.example$/.test(named?.[1] ?? '') ? 'manga' : ['covers', 'scans'].includes(parts[1]) ? parts[2] : parts[1]
    sites.seen.push(`${site} ${url.pathname}${url.search}`)
    if (sites.silent.has(site) || sites.silent.has(url.hostname) || sites.silent.has('all')) return request.socket.destroy()
    if (sites.slow[site]) await new Promise((done) => setTimeout(done, sites.slow[site]))
    const send = (type, body, status = 200) => { response.writeHead(status, { 'content-type': type }); response.end(body) }
    if (more[url.hostname] && !['covers', 'scans'].includes(parts[1])) {
      const said = more[url.hostname](url)
      return said === null ? send('text/html', 'gone', 404) : typeof said === 'string' ? send('text/html; charset=utf-8', said) : send('application/json', JSON.stringify(said))
    }
    if (parts[1] === 'covers') {
      const index = [...parts[3]].reduce((sum, sign) => sum + sign.charCodeAt(0), 0)
      return send('image/png', drawn(url.pathname, () => cover([70 + (index % 5) * 30, 60 + (index % 7) * 18, 80 + (index % 3) * 45])))
    }
    if (parts[1] === 'scans') {
      const [, , , slug, chapter, file] = parts
      const { works, tint } = paths[site]
      const work = works.find((entry) => entry.slug === slug)
      const page = Number.parseInt(file, 10)
      const shown = Math.max(0, Number(chapter) - (work.off ?? 0))
      // What the translators put behind the chapter, or in front of it.
      const front = work.front ?? 0
      const own = (site === 'comic' && !work.strip && page > 8) || page <= front
      return send('image/png', drawn(url.pathname, () => (work.strip ? strip(work, page, shown, tint) : own ? cover([90, 120, 130]) : numbered(550, 800, shown, page - front, tint))))
    }
    const answer = site === 'manga' ? themed(url, request.method) : paths[site] ? plain(site, url) : url.pathname === '/' ? plain('comic', new URL('/comic/', HARBOUR)) : null
    return answer === null ? send('text/html', 'gone', 404) : send('text/html; charset=utf-8', answer)
  })
  /** A piece of a long strip: a number every 1200 px, the same ones however it is cut. */
  function strip(work, page, chapter, [r, g, b]) {
    const from = (page - 1) * work.strip
    return drawPng(400, work.strip / 2, (x, y) => {
      const whole = from + y * 2, index = Math.floor(whole / 1200), within = (whole % 1200) / 1200
      const text = String(index + 1).padStart(2, '0')
      const top = 0.35, size = 0.3
      if (within >= top && within < top + size) for (const [at, left] of [[0, 120], [1, 210]]) if (x >= left && x < left + 70 && strokeAt(Number(text[at]), (x - left) / 70, (within - top) / size)) return [196, 60, 52]
      return [r - (index % 2) * 10, g - (index % 2) * 10, b]
    })
  }
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  return Object.assign(sites, { address: `http://127.0.0.1:${server.address().port}`, close: () => server.close() })
}

/* ---------- a library that reads them ---------- */
const keyed = (number, file, novel) => ({ key: String(number), number, label: `Chapter ${number}`, file, variants: [], ...(novel ? { kind: 'text' } : {}) })
/** A work as the library keeps it, read on the page `${home}/${path}/${slug}/`. */
export const kept = (id, title, sourceId, page, numbers, urlOf, more = {}) => ({
  id, title, rootPath: page, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: Date.now() - 40 * 86_400_000,
  chapters: numbers.map((number) => keyed(number, urlOf(number), more.workKind?.kind === 'novel')),
  web: { sourceId, url: page, thumbnail: null, shelved: true, checkedAt: Date.now() }, ...more
})
export const onOld = (slug) => ({ page: `${OLD}/manga/${slug}/`, urlOf: (number) => `${OLD}/manga/${slug}/${String(number).replace('.', '-')}/` })
export const onSite = (home, path, slug) => ({ page: `${home}/${path}/${slug}/`, urlOf: (number) => `${home}/${path}/${slug}/chapter-${number}/` })
