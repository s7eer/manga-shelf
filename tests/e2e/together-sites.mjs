// The sites of together.mjs, played by a server on this computer: comics (fake-site.com, a manhwa among them), novels in
// the markup of Larkspur, and a work in the markup of Hazelwood that begins with lettered chapters. Every name is made up.
import { createServer } from 'node:http'
import { crc32, deflateSync } from 'node:zlib'
import { HAZELWOOD as HAZEL, LARKSPUR as LARK, larkName } from './made-up-sites.mjs'

/* ---------- pictures ---------- */
const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]); const out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4); return out }
/** A picture row by row: `rowAt(y)` gives the colour of a row, or a colour and the part of it that is dark ("letters"). */
export function rows(width, height, rowAt) {
  const line = width * 3 + 1
  const raw = Buffer.alloc(line * height)
  for (let y = 0; y < height; y++) {
    const [r, g, b, letters] = rowAt(y)
    for (let x = 0; x < width; x++) {
      const dark = letters && x > width * 0.25 && x < width * 0.75 && x % 12 < 5
      raw.set(dark ? [16, 16, 20] : [r, g, b], y * line + 1 + x * 3)
    }
  }
  const head = Buffer.alloc(13); head.writeUInt32BE(width); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 2
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 1 })), chunk('IEND', Buffer.alloc(0))])
}
/** A page of a comic: paper with lines of writing. */
export const paper = (width, height, tint = [236, 232, 222]) => rows(width, height, (y) => [...tint, y % 240 > 100 && y % 240 < 130 && y % 20 < 13])
/** A piece of a long strip: never dark across its whole width, so that a dark row on the screen is a gap. */
export const piece = (width, height, from = 0, tint = [235, 215, 200]) => rows(width, height, (y) => {
  const light = 0.8 + 0.18 * Math.sin((from + y) / 400)
  return [...tint.map((value) => Math.round(value * light)), (from + y) % 500 > 200 && (from + y) % 500 < 240 && y % 20 < 13]
})
const cover = (index) => rows(300, 450, (y) => [40 + index * 23, 60 + ((index * 37) % 90), 70 + ((index * 53) % 120)].map((value) => Math.round(value * (1 - y / 900))))

/* ---------- what is on the sites ---------- */
const HOUR = 60 * 60_000
const LARKSPUR = LARK.baseUrl, HAZELWOOD = HAZEL.baseUrl
export const NOVEL = 'رسالة إلى الميناء'
const novelNames = [NOVEL, 'مدينة الضباب', 'حارس الجسر', 'أيام الشتاء', 'سفينة الرمل', 'ظل الجبل']
const storyOf = (number) => Array.from({ length: 34 }, (_, index) => (index % 4 === 1
  ? `<p>“هل وصلت السفينة رقم ${index} في الفصل ${number}؟”</p>`
  : `<p>هذه هي الفقرة ${index} من الفصل ${number}. مشى الرجل ببطء بين الصناديق، يعد خطواته واحدة بعد أخرى، ولم يسمع سوى صوت الماء تحت الرصيف الخشبي القديم.</p>`)).join('')

/** The beginning of the work on Hazelwood: chapters that all have the number 0. The library of 1.9.3 kept one of them. */
export const LETTERS = [...'BCDEFGHIJKLMNOP']
const knightChapters = () => [...Array.from({ length: 30 }, (_, index) => ({ slug: String(30 - index), title: `${30 - index} - Watch ${30 - index}` })), ...[...LETTERS].reverse().map((letter) => ({ slug: `0${letter.toLowerCase()}`, title: `0${letter} - The Beginning` })), { slug: '0a', title: '0A - The Beginning' }]
export const KNIGHT = `${HAZELWOOD}/manga/silver-knight/`

export async function startSites() {
  const words = 'Alpha Bravo Charlie Delta Echo Foxtrot Golf Hotel India Juliett Kilo Lima'.split(' ')
  const works = [
    { slug: 'copper-tower', title: 'Copper Tower', chapters: 3, strip: true },
    { slug: 'silver-road', title: 'Silver Road', chapters: 2 },
    ...words.map((name) => ({ slug: `copper-${name.toLowerCase()}`, title: `Copper ${name}`, chapters: 4 }))
  ]
  const sites = { seen: [], silent: false, novelChapters: 40, works }
  const kept = new Map()
  /** Drawn once: a strip takes a moment. */
  const drawn = (name, draw) => { if (!kept.has(name)) kept.set(name, draw()); return kept.get(name) }

  const day = (index) => new Date(Date.UTC(2026, 6, 1 + index)).toISOString()
  const larkRow = (number) => `<li class="lark-series-chapter" data-ID="${5000 + number}" data-chapter-id="${5000 + number}"><a class="lark-series-chapter__link" href="${LARKSPUR}/abc${number}z-${5000 + number}/"><span class="lark-series-chapter__number" data-chapter-number="${number}"><span>${number}</span></span><span class="lark-series-chapter__title-copy" title="x">${larkName(number)}</span><span class="lark-series-chapter__meta"><span class="lark-series-chapter__volume">المجلد ${Math.ceil(number / 20)}</span><time class="lark-series-chapter__date" datetime="${day(number)}">x</time></span></a></li>`
  const larkRows = (page) => Array.from({ length: sites.novelChapters }, (_, index) => sites.novelChapters - index).slice((page - 1) * 24, page * 24).map(larkRow).join('')
  const larkEntry = (title, index) => `<article class="lark-ledger__entry" data-series-id="${index}"><a class="lark-ledger__cover" href="${LARKSPUR}/series/novel-${index}/"><img src="${LARKSPUR}/wp-content/uploads/${index}-103x150.png"></a><h3><a class="lark-ledger__entry-title-link" href="${LARKSPUR}/series/novel-${index}/">${title}</a></h3><ul><li class="lark-ledger__chapter"><a href="${LARKSPUR}/newest-${index}/"><span class="lark-ledger__chapter-num">#${index ? 12 + index : sites.novelChapters}</span><time class="lark-ledger__chapter-time" datetime="${new Date(Date.now() - (index + 1) * HOUR).toISOString()}">x</time></a></li></ul></article>`
  const larkspur = (url) => {
    if (url.searchParams.has('p')) {
      const number = Number(url.searchParams.get('p')) - 5000
      return `<h1 class="lark-chapter-context__title lark-chapter-masthead__title">${larkName(number)}</h1><span class="lark-chapter-context__number" data-chapter-number="${number}"></span><div id="lark_content" class="epcontent entry-content">${storyOf(number)}</div>`
    }
    if (url.pathname === '/') return novelNames.map(larkEntry).join('')
    if (url.pathname.endsWith('admin-ajax.php')) return JSON.stringify({ success: true, data: { html: larkRows(Number(url.searchParams.get('page'))) } })
    if (url.pathname === '/series/') return url.searchParams.get('paged') === '1' ? novelNames.map((title, index) => `<article class="lark-series-archive__item"><a href="${LARKSPUR}/series/novel-${index}/"><img src="${LARKSPUR}/wp-content/uploads/${index}-205x300.png"></a><h3><a href="${LARKSPUR}/series/novel-${index}/">${title}</a></h3></article>`).join('') : ''
    const index = Number(/^\/series\/novel-(\d)\/$/.exec(url.pathname)?.[1] ?? NaN)
    if (Number.isNaN(index)) return null
    return `<h1 class="lark-series-dossier__title">${novelNames[index]}</h1><p class="lark-series-dossier__byline"><a href="${LARKSPUR}/writer/x/">كاتب ما</a></p><div class="lark-series-dossier__cover-frame"><img src="${LARKSPUR}/wp-content/uploads/${index}-205x300.png"></div><div class="lark-series-dossier__ledger-status"><dt>الحالة</dt><dd>مستمرة</dd></div>
      <div class="lark-series-dossier__prose"><p>قصة رجل يصل إلى ميناء بعيد ويبحث عن طريق العودة.</p></div><p class="lark-series-dossier__genres"><a>مغامرة</a></p><span class="lark-series-toc__total"><b>${sites.novelChapters}</b> فصل</span><div class="lark-series-editorial__chapter-index" data-volume-series="7" data-volume-nonce="n"><ul>${larkRows(1)}</ul></div>`
  }

  const lettered = (url, method) => {
    const post = (slug, title) => `<div class="post-title"><h3><a href="${HAZELWOOD}/manga/${slug}/">${title}</a></h3></div>`
    if (url.pathname === '/manga/') return post('silver-knight', 'Silver Knight')
    if (url.pathname === '/manga/silver-knight/ajax/chapters/') {
      const page = Number(url.searchParams.get('t') ?? 1)
      return method === 'POST' ? knightChapters().slice((page - 1) * 50, page * 50).map(({ slug, title }) => `<li class="wp-manga-chapter"><a href="${KNIGHT}${slug}/">${title}</a></li>`).join('') || 'x' : null
    }
    if (url.pathname === '/manga/silver-knight/') return `<h1>Silver Knight</h1><meta property="og:image" content="${HAZELWOOD}/covers/3.png">`
    const slug = /^\/manga\/silver-knight\/([^/]+)\/$/.exec(url.pathname)?.[1]
    return slug && knightChapters().some((chapter) => chapter.slug === slug) ? [1, 2, 3, 4].map((page) => `<img class="wp-manga-chapter-img" src="${HAZELWOOD}/scans/${slug}/${page}.png">`).join('') : null
  }

  const comics = (url) => {
    const page = (body) => `<html><head><meta property="og:site_name" content="Fake Site"></head><body>${body}</body></html>`
    const [, , slug, chapter] = url.pathname.split('/')
    const query = url.searchParams.get('s')?.toLowerCase()
    if (url.pathname === '/') return page(works.filter((work) => !query || work.title.toLowerCase().includes(query)).map((work) => `<div><a href="/comic/${work.slug}/"><img src="/covers/${work.slug}.png" alt="${work.title}"></a><h3><a href="/comic/${work.slug}/">${work.title}</a></h3></div>`).join(''))
    const work = works.find((entry) => entry.slug === slug)
    if (!work) return null
    if (chapter) return page(`<h1>${work.title}</h1><div>${Array.from({ length: work.strip ? 3 : 6 }, (_, index) => `<p><img src="/scans/${slug}/${chapter}/${index + 1}.png"></p>`).join('')}</div>`)
    return page(`<div><img src="/covers/${slug}.png" alt="${work.title}"><h1>${work.title}</h1></div><ul>${Array.from({ length: work.chapters }, (_, index) => work.chapters - index).map((number) => `<li><a href="/comic/${slug}/chapter-${number}/">Chapter ${number}</a></li>`).join('')}</ul>`)
  }

  const server = createServer(async (request, response) => {
    const named = /^\/@([^/]+)(\/.*)$/.exec(request.url)
    const host = named?.[1] ?? 'fake-site.com'
    const url = new URL(named?.[2] ?? request.url, `https://${host}`)
    sites.seen.push(`${host}${url.pathname}${url.search}`)
    if (sites.silent) return request.socket.destroy()
    const send = (type, body, status = 200) => { response.writeHead(status, { 'content-type': type }); response.end(body) }
    if (/\/covers\/|\/wp-content\/uploads\//.test(url.pathname)) {
      const name = url.pathname.split('/').pop()
      const index = Math.max(0, works.findIndex((work) => name.startsWith(work.slug))) + (Number(name[0]) || 0)
      return send('image/png', drawn(`cover ${index}`, () => cover(index)))
    }
    if (url.pathname.startsWith('/scans/')) {
      const [, , work, chapter, file] = url.pathname.split('/')
      const at = Number.parseInt(file ?? chapter, 10)
      const from = Number(/\d+$/.exec(chapter ?? '')?.[0] ?? 0)
      return send('image/png', work === 'copper-tower' ? drawn(`strip ${from} ${at}`, () => piece(800, 2400 + at * 200, from * 900 + at * 2600, [225, 235, 215])) : drawn('page', () => paper(1100, 1600)))
    }
    await new Promise((done) => setTimeout(done, 20))
    const answer = host === 'larkspur.example' ? larkspur(url) : host === 'hazelwood.example' ? lettered(url, request.method) : host === 'fake-site.com' ? comics(url) : null
    if (answer === null) return send('text/html', 'gone', 404)
    return send(answer.startsWith('{') ? 'application/json' : 'text/html; charset=utf-8', answer)
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  return Object.assign(sites, { address: `http://127.0.0.1:${server.address().port}`, close: () => server.close() })
}
