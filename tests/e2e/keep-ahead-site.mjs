// it comes over ONE line, as at home: what is sent for one picture is missing for another. Every name is made up.
import { createServer } from 'node:http'
import { drawPng } from './fixtures.mjs'

export const PAGES = 12
export const WIDTH = 300
export const LOCKED = 4
export const NOVEL = 'رسالة إلى الميناء'
const TICK = 20

/** Grey noise cannot be packed, so a page is as heavy as it looks: about 200 KB. */
const scan = drawPng(WIDTH, 445, () => { const light = 130 + Math.floor(Math.random() * 110); return [light, light, light] })
/** A piece of a strip, 1.4 MB: on a slow line it is on its way for seconds. */
const heavy = drawPng(WIDTH, 3000, () => { const light = 130 + Math.floor(Math.random() * 110); return [light, light, light] })
/** Hills under a low sun, in another light for each work. */
const cover = (index) => drawPng(240, 360, (x, y) => {
  const [r, g, b] = [[226, 120, 84], [88, 142, 178], [176, 92, 128], [214, 170, 92], [96, 160, 132], [140, 118, 196]][index % 6]
  if ((x - 150 + index * 12) ** 2 + (y - 130) ** 2 < 42 ** 2) return [250, 238, 214]
  const depth = [230, 270, 312].findLastIndex((line, hill) => y > line + 22 * Math.sin(x / (34 + hill * 13) + index + hill * 2)) + 1
  const light = depth ? 0.62 - depth * 0.17 : 0.55 + y / 700
  return [r * light, g * light, b * light].map(Math.round)
})

export async function startSite() {
  const works = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot'].map((name, index) => ({ slug: `silver-${name.toLowerCase()}`, title: `Silver ${name}`, chapters: 12, cover: cover(index) }))
  const site = {
    works,
    /** Chapters of Silver Alpha from this one on are made of heavy pieces. */
    heavyFrom: 7,
    /** Every request: { path, at, end, sent, dropped }. */
    seen: [],
    /** Bytes a second for everything together; 0 = as fast as this computer. */
    line: 0,
    /** Nobody answers. */
    gone: false,
    novelChapters: 12
  }
  const open = new Set()
  /** One picture's bytes, sent as the line allows. */
  const send = (response, note, bytes) => {
    const one = { response, note, bytes }
    response.on('close', () => { open.delete(one); note.dropped = note.end === null; note.end ??= Date.now() })
    open.add(one)
  }
  const line = setInterval(() => {
    const share = site.line ? Math.ceil((site.line * TICK) / 1000 / Math.max(1, open.size)) : Infinity
    for (const { response, note, bytes } of [...open]) {
      const part = bytes.subarray(note.sent, note.sent + Math.min(share, bytes.length))
      note.sent += part.length
      response.write(part)
      if (note.sent >= bytes.length) { note.end = Date.now(); response.end() }
    }
  }, TICK)

  const comics = (url) => {
    const page = (body) => `<html><head><meta property="og:site_name" content="Fake Site"></head><body>${body}</body></html>`
    const [, , slug, chapter] = url.pathname.split('/')
    if (url.pathname === '/') return page(works.map((work) => `<div><a href="/comic/${work.slug}/"><img src="/covers/${work.slug}.png" alt="${work.title}"></a><h3><a href="/comic/${work.slug}/">${work.title}</a></h3></div>`).join(''))
    const work = works.find((entry) => entry.slug === slug)
    if (!work) return null
    if (chapter) return page(`<h1>${work.title}</h1><div>${Array.from({ length: PAGES }, (_, index) => `<p><img src="/scans/${slug}/${chapter}/${index + 1}.png"></p>`).join('')}</div>`)
    return page(`<div><img src="/covers/${slug}.png" alt="${work.title}"><h1>${work.title}</h1></div><ul>${Array.from({ length: work.chapters }, (_, index) => work.chapters - index).map((number) => `<li${number === LOCKED ? ' class="locked"' : ''}><a href="/comic/${slug}/chapter-${number}/">Chapter ${number}</a></li>`).join('')}</ul>`)
  }
  const day = (index) => new Date(Date.UTC(2026, 6, 1 + index)).toISOString()
  const kolRows = () => Array.from({ length: site.novelChapters }, (_, index) => site.novelChapters - index).map(kolRow).join('')
    if (url.searchParams.has('p')) {
      const number = Number(url.searchParams.get('p')) - 5000
      const story = Array.from({ length: 30 }, (_, index) => `<p>هذه هي الفقرة ${index} من الفصل ${number}. مشى الرجل ببطء بين الصناديق، يعد خطواته واحدة بعد أخرى، ولم يسمع سوى صوت الماء تحت الرصيف الخشبي القديم.</p>`).join('')
      return `<h1 class="kol-chapter-context__title kol-chapter-masthead__title">باب ${number}</h1><span class="kol-chapter-context__number" data-chapter-number="${number}"></span><div id="kol_content" class="epcontent entry-content">${story}</div>`
    }
    if (url.pathname === '/') return [NOVEL, 'مدينة الضباب', 'حارس الجسر', 'أيام الشتاء', 'سفينة الرمل', 'ظل الجبل'].map(entry).join('')
    if (url.pathname !== '/series/novel-0/') return null
  }

  const server = createServer(async (request, response) => {
    if (site.gone) return request.socket.destroy()
    const named = /^\/@([^/]+)(\/.*)$/.exec(request.url)
    const host = named?.[1] ?? 'fake-site.com'
    const url = new URL(named?.[2] ?? request.url, `https://${host}`)
    const note = { path: `${host === 'fake-site.com' ? '' : host}${url.pathname}${url.search}`, at: Date.now(), end: null, sent: 0, dropped: false }
    site.seen.push(note)
    if (/^\/(?:covers|scans)\//.test(url.pathname)) {
      const [, kind, slug, chapter] = url.pathname.split('/')
      const whole = kind === 'scans' ? (slug === 'silver-alpha' && Number(chapter.split('-')[1]) >= site.heavyFrom ? heavy : scan) : works.find((work) => slug.startsWith(work.slug))?.cover ?? works[0].cover
      const from = Number(/bytes=(\d+)-/.exec(request.headers.range ?? '')?.[1] ?? 0)
      const bytes = whole.subarray(from)
      response.writeHead(from ? 206 : 200, { 'content-type': 'image/png', 'content-length': bytes.length, 'accept-ranges': 'bytes', etag: '"same"', ...(from ? { 'content-range': `bytes ${from}-${whole.length - 1}/${whole.length}` } : {}) })
      return send(response, note, bytes)
    }
    await new Promise((done) => setTimeout(done, 30))
    note.end = Date.now()
    response.writeHead(answer === null ? 404 : 200, { 'content-type': 'text/html; charset=utf-8' })
    response.end(answer ?? 'gone')
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  /** Where a request for this chapter begins ("silver-alpha/chapter-2/"). */
  const asked = (part) => site.seen.filter(({ path }) => path.includes(part))
  /** Pictures of these chapters that came whole, as "chapter page". */
  const whole = (slug) => [...new Set(asked(`/scans/${slug}/`).filter(({ end, dropped }) => end !== null && !dropped).map(({ path }) => path.replace(/^.*chapter-(\d+)\/(\d+)\.png$/, '$1 $2')))]
  return Object.assign(site, { asked, whole, address: `http://127.0.0.1:${server.address().port}`, close: () => { clearInterval(line); server.closeAllConnections(); server.close() } })
}
