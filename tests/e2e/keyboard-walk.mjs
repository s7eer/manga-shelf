// Shared helper for the keyboard-only suite: made-up library and sites, the audit of names, focus, clipping,
// overlap, contrast and forced colours, and the Tab walk that proves every control can be reached.
import { createServer } from 'node:http'
import { mkdirSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { drawPng, makePng, makeZip } from './fixtures.mjs'
import { launchApp, ROOT } from './harness.mjs'
import { novelSeries, storyChapter, writeChapters } from './novel-fixtures.mjs'

/** Each suite has its own, so that several can run side by side. */
export const BASE = resolve(ROOT, `.tmp/keys-data/${basename(process.argv[1], '.mjs')}`)
export const DATA = join(BASE, 'userdata')
/** The pictures of every place stay here, apart from the data each suite makes for itself. */
export const PICTURES = resolve(ROOT, '.tmp/keys')
export const SHOTS = PICTURES
mkdirSync(SHOTS, { recursive: true })

export const slugOf = (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
export const TITLES = ['Silver Road', 'Paper Moon', 'Copper Gate']

/** A site on this computer that answers as fake-site.com and second-fake-site.com: three works, three chapters each.
 *  Other hosts (the calendar's magazine pages) go to the calendar's server, which knows them. */
export async function startSites({ calendarUrl = () => '' } = {}) {
  const cover = (seed) => drawPng(240, 360, (x, y) => [50 + (seed * 37) % 150, 70 + ((x + y + seed * 13) % 150), 110 + (seed * 53) % 120])
  const page = (seed) => drawPng(300, 450, (x, y) => [40 + (seed * 17) % 90, 60 + (seed * 29) % 100, 110 + (seed * 11) % 110])
  const asked = []
  const list = (base, query) => TITLES.filter((title) => !query || title.toLowerCase().includes(query.toLowerCase()))
    .map((title) => `<div><a href="/${base}/${slugOf(title)}/"><img src="/covers/${slugOf(title)}.png" alt="${title}"></a><h3><a href="/${base}/${slugOf(title)}/">${title}</a></h3></div>`).join('')
  const server = createServer(async (request, response) => {
    asked.push(request.url)
    const host = /^\/@([^/]+)/.exec(request.url)?.[1] ?? ''
    if (host && host !== 's4.anilist.co' && calendarUrl()) {
      const chunks = []
      for await (const part of request) chunks.push(part)
      const body = Buffer.concat(chunks)
      const answer = await fetch(new URL(request.url, calendarUrl()), { method: request.method, headers: { 'content-type': request.headers['content-type'] ?? 'text/plain' }, body: request.method === 'GET' || request.method === 'HEAD' ? undefined : body })
      response.writeHead(answer.status, { 'content-type': answer.headers.get('content-type') ?? 'text/html; charset=utf-8' })
      response.end(Buffer.from(await answer.arrayBuffer()))
      return
    }
    const path = decodeURIComponent(host ? request.url.slice(host.length + 2) : request.url)
    const url = new URL(path, 'https://fake-site.com')
    const send = (type, content, status = 200) => { response.writeHead(status, { 'content-type': type }); response.end(content) }
    if (host === 's4.anilist.co' || url.pathname.startsWith('/covers/')) return send('image/png', cover(url.pathname.length + host.length))
    if (url.pathname.startsWith('/scans/')) return send('image/png', page(url.pathname.length))
    const [, base, slug, chapter] = url.pathname.split('/')
    if ((base === 'comic' || base === 'series') && !slug) return send('text/html; charset=utf-8', `<html><body>${list(base, url.searchParams.get('q') ?? url.searchParams.get('s') ?? '')}</body></html>`)
    const title = TITLES.find((one) => slugOf(one) === slug)
    if (!title) return send('text/html; charset=utf-8', 'gone', 404)
    if (!chapter) return send('text/html; charset=utf-8', `<html><body><h1>${title}</h1><img src="/covers/${slug}.png" alt="${title}"><ul>${[1, 2, 3].map((n) => `<li><a href="/${base}/${slug}/chapter-${n}/">Chapter ${n}</a></li>`).join('')}</ul></body></html>`)
    const number = chapter.replace('chapter-', '')
    return send('text/html; charset=utf-8', `<html><body><h1>${title}</h1><div>${[1, 2, 3].map((n) => `<p><img src="/scans/${slug}/${number}/${n}.png"></p>`).join('')}</div></body></html>`)
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  return { url: `http://127.0.0.1:${server.address().port}`, asked, close: () => new Promise((done) => { server.closeAllConnections(); server.close(done) }) }
}

export const SITE_LIST = { version: 1, sites: [
  { id: 'custom:fake-site.com', name: 'Harbor — الميناء', baseUrl: 'https://fake-site.com', language: 'en', recipe: { render: [], works: 'comic/*', list: '/comic/?page={n}', search: '/comic/?s={q}' } },
  { id: 'custom:second-fake-site.com', name: 'Lantern', baseUrl: 'https://second-fake-site.com', language: 'ar', recipe: { render: [], works: 'series/*', list: '/series/?page={n}', search: '/series/?s={q}' } }
] }

const now = Date.now(), HOUR = 3_600_000, DAY = 24 * HOUR
const chapterFiles = (rootPath, count, pages = 3) => {
  mkdirSync(rootPath, { recursive: true })
  for (let n = 1; n <= count; n++) writeFileSync(join(rootPath, `Chapter ${n}.cbz`), makeZip(Array.from({ length: pages }, (_, i) => ({ name: `${i + 1}.png`, data: makePng(300, 450, [40 + i * 30, 70 + n * 25, 150 - i * 20]) }))))
}
/** A series read out of files. `volumes`: chapters per volume, absent = one volume. */
export function fileSeries(id, title, count, more = {}) {
  const rootPath = join(BASE, 'books', id)
  chapterFiles(rootPath, count)
  const { volumes, ...rest } = more
  return {
    id, title, rootPath,
    volumeMap: volumes ? Array.from({ length: Math.ceil(count / volumes) }, (_, at) => Math.min(volumes, count - at * volumes)) : null,
    spreadOffset: false, readingDirection: 'rtl', addedAt: now - 90 * DAY,
    chapters: Array.from({ length: count }, (_, n) => ({ key: String(n + 1), number: n + 1, label: `Chapter ${n + 1}`, file: `Chapter ${n + 1}.cbz`, kind: 'zip', pageCount: 3, widePages: [], variants: [] })),
    ...rest
  }
}

/** Writes a library and the settings of a new person. `design` puts a look on. */
export function writeData(userData, { design, extraSettings = {} } = {}) {
  mkdirSync(join(BASE, 'books'), { recursive: true })
  const novels = join(BASE, 'novels')
  writeChapters(novels, {
    1: storyChapter({ number: 1, count: 14, title: 'Chapter 1: A Night Without Wind' }),
    2: storyChapter({ number: 2, count: 10, title: 'Chapter 2: The Light' })
  })
  const about = (id, title, status) => ({ anilist: { id, title, romaji: title, english: title, native: null, synonyms: [], description: null, genres: [], tags: [], staff: [], startYear: 2020, status, chapters: null, volumes: null, averageScore: null, siteUrl: `https://anilist.co/manga/${id}`, coverUrl: null, updatedAt: now, confidence: 100, more: { country: 'JP', bannerUrl: null, color: null, strip: false, alike: [] } } })
  const series = [
    fileSeries('road', 'Silver Road', 3),
    fileSeries('gate', 'Copper Gate', 20, { volumes: 2 }),
    fileSeries('voyage', 'Grand Voyage', 1, about(30013, 'Grand Voyage', 'RELEASING')),
    novelSeries({ id: 'light', title: 'The Lighthouse', folder: novels, chapters: [{ id: 1, label: 'Chapter 1' }, { id: 2, label: 'Chapter 2' }] })
  ]
  mkdirSync(userData, { recursive: true })
  writeFileSync(join(userData, 'library.json'), JSON.stringify({
    version: 1, series,
    progress: { road: { chapterKey: '2', page: 2, variant: null, updatedAt: now - 2 * HOUR } },
    read: { road: ['1'] }, bookmarks: {}, readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 }, followed: [], generation: 1, seriesCount: series.length
  }))
  writeFileSync(join(userData, 'sites.json'), JSON.stringify(SITE_LIST))
  writeFileSync(join(userData, 'settings.json'), JSON.stringify({ autoLookupOnline: false, autoUpdate: false, enhanceWhileReading: false, ...(design ? { look: { design } } : {}), ...extraSettings }))
}

/** What is a control, and what is visible in the layer that is on top. Kept as text so both evaluates share one copy. */
const COMMON = `(() => {
  const SEL = 'button, a[href], input:not([type=hidden]), select, textarea, summary, [role="button"], [role="link"], [role="slider"], [role="switch"], [role="checkbox"], [role="menuitem"], [role="menuitemradio"], [role="tab"], [tabindex]:not([tabindex="-1"])'
  const topRoot = () => {
    const pops = [...document.querySelectorAll('[popover]:popover-open')]
    if (pops.length) return pops[pops.length - 1]
    const dialogs = [...document.querySelectorAll('dialog[open]')]
    if (dialogs.length) return dialogs[dialogs.length - 1]
    return null
  }
  const skipped = (el, root) => {
    if (!el || !el.isConnected) return true
    if (root ? !root.contains(el) : (el.closest('dialog[open]') || el.closest('[popover]:popover-open'))) return true
    if (el.closest('[inert]')) return true
    const s = getComputedStyle(el)
    if (s.display === 'none' || s.visibility === 'hidden' || s.visibility === 'collapse') return true
    if (parseFloat(s.opacity) === 0) return true
    const r = el.getBoundingClientRect()
    if (r.width < 1 || r.height < 1) return true
    if (el.closest('.sr-only')) return true
    if (el.matches('.novel-viewport')) return true
    if (r.width <= 2 && r.height <= 2 && /(hidden|clip)/.test(s.overflow)) return true
    return false
  }
  const controls = (root = topRoot()) => [...document.querySelectorAll(SEL)].filter((el) => !skipped(el, root) && !el.hasAttribute('data-kwalk-skip'))
  const desc = (el) => {
    if (!el) return 'none'
    const id = el.id ? '#' + el.id : ''
    const test = el.dataset && el.dataset.testid ? '[data-testid=' + el.dataset.testid + ']' : ''
    const cls = typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\\s+/).slice(0, 2).join('.') : ''
    const words = (el.getAttribute('aria-label') || el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 36)
    return el.tagName.toLowerCase() + id + test + cls + (words ? ' "' + words + '"' : '')
  }
  const nameOf = (el) => {
    let name = el.getAttribute('aria-label') || ''
    if (!name) {
      const ids = el.getAttribute('aria-labelledby')
      if (ids) name = ids.split(/\\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ')
    }
    if (!name && el.matches('input, select, textarea')) {
      name = el.labels && el.labels.length ? [...el.labels].map((one) => one.textContent).join(' ') : ''
      if (!name) name = el.getAttribute('title') || ''
      if (!name) name = el.getAttribute('placeholder') || ''
    }
    if (!name) name = el.textContent || ''
    if (!name.trim()) name = el.getAttribute('title') || ''
    return name.replace(/\\s+/g, ' ').trim()
  }
  return { SEL, topRoot, skipped, controls, desc, nameOf }
})()`

/** Every control in the layer on top: its name, box and whether the name can be said. */
export const auditPage = (page, { label, contrast = false, forced = false } = {}) => page.evaluate(({ label, contrast, forced, common }) => {
  const { controls, topRoot, skipped, desc, nameOf } = eval(common)
  const problems = []
  const root = topRoot()
  const add = (kind, detail) => problems.push({ kind, detail })
  /* ---------- names ---------- */
  const all = controls(root)
  /** Pictures and names that repeat the button beside them for the mouse: one stop for the keyboard is enough. */
  const isTwin = (el) => el.matches('.own-name, .found-art')
  for (const el of all) {
    if (isTwin(el)) continue
    const name = nameOf(el)
    if (!name) { add('named', `no name: ${desc(el)}`); continue }
    if (/^(?:https?:\/\/|www\.)/i.test(name) || (/^[\w.-]+\.(?:com|org|net|example|io|eg|me|co)(?:\/|$)/i.test(name) && name !== el.textContent.trim())) add('named', `an address as name: ${desc(el)}`)
    if (!/[\p{L}\p{N}]/u.test(name)) add('named', `icon as name: ${desc(el)} "${name}"`)
  }
  /* ---------- every control can be reached ---------- */
  for (const el of all) {
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') continue
    if (el.tabIndex >= 0 || isTwin(el)) continue
    if (el.closest('[role="menu"]')) continue
    if (el.closest('.shelf-scroll') && el.matches('.volume')) continue
    add('reach', `not in the Tab order: ${desc(el)}`)
  }
  /* ---------- two in one row with one name ---------- */
  const rowSel = '.lean-row, .works, .chapters, .reader-bottom, .reader-chrome, .set-nav, .switcher, .pick, .seg, .settings-row, .look-colours, .look-found, .library-tools, .work-does, .shelf-books, .all-pages-list, .sheet-rows, .novel-dock, .novel-names, .cal-shelf, .sites-top, .bookmarks-of, ol, ul, .move-pages, .first-actions, .dialog-head, .settings-actions'
  const seen = new Map()
  for (const el of all) {
    const row = el.closest(rowSel)
    if (!row) continue
    const name = nameOf(el)
    if (!name) continue
    const list = seen.get(row) ?? new Map()
    seen.set(row, list)
    if (list.has(name)) add('named', `two in one row say "${name}": ${list.get(name)} and ${desc(el)}`)
    else list.set(name, desc(el))
  }
  /* ---------- cut text ---------- */
  const visibleText = (el) => {
    if (skipped(el, root)) return false
    if (/^(SCRIPT|STYLE|NOSCRIPT|SVG|CANVAS|OPTION|TITLE)$/i.test(el.tagName)) return false
    if (el.closest('svg')) return false
    return [...el.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim())
  }
  for (const el of document.querySelectorAll('body *')) {
    if (!visibleText(el)) continue
    const s = getComputedStyle(el)
    const rect = el.getBoundingClientRect()
    if (rect.width < 1 || rect.height < 1) continue
    if (el.closest('[inert]')) continue
    if (root && !root.contains(el)) continue
    if (!/^(block|flex|grid|inline-block|list-item|table-cell)/.test(s.display)) continue
    if (s.textOverflow === 'ellipsis' || s.webkitLineClamp !== 'none') continue
    if (el.clientWidth > 0 && el.scrollWidth - el.clientWidth > 1 && /(hidden|clip)/.test(s.overflowX)) add('text', `cut across: ${desc(el)} (${el.scrollWidth} > ${el.clientWidth})`)
    if (el.clientHeight > 0 && el.scrollHeight - el.clientHeight > 1 && /(hidden|clip)/.test(s.overflowY)) add('text', `cut down: ${desc(el)} (${el.scrollHeight} > ${el.clientHeight})`)
  }
  /* ---------- two controls lie over each other ---------- */
  /** What floats over the page by design: the reader's bars and panels, and the sheet of sites. */
  const overlay = (el) => !!el.closest('.reader-chrome, .reader-bottom, .reader-tools, .chapter-panel, .all-pages, .slider-card, .translate-note, .site-sheet')
  /** A corner button of a row or plate stands in space the row keeps free for it. */
  const corner = (a, b) => (a.matches('.chapter-more') && b.matches('.chapter-button') && a.closest('.chapter-row') === b.closest('.chapter-row'))
    || (b.matches('.chapter-more') && a.matches('.chapter-button') && a.closest('.chapter-row') === b.closest('.chapter-row'))
    || (a.matches('.source-chapter-dl') && b.matches('.source-chapter-open') && a.closest('.source-chapter') === b.closest('.source-chapter'))
    || (b.matches('.source-chapter-dl') && a.matches('.source-chapter-open') && a.closest('.source-chapter') === b.closest('.source-chapter'))
    || (a.matches('.slice-only') && b.matches('.slice-on') && a.closest('.slice') === b.closest('.slice'))
    || (b.matches('.slice-only') && a.matches('.slice-on') && a.closest('.slice') === b.closest('.slice'))
    || (a.matches('.bell') && b.matches('.own-tile, .work') && a.closest('.own, .cal-card') === b.closest('.own, .cal-card'))
    || (b.matches('.bell') && a.matches('.own-tile, .work') && a.closest('.own, .cal-card') === b.closest('.own, .cal-card'))
    || (a.matches('.from-all') && b.matches('.from-sites') && a.closest('.from') === b.closest('.from'))
    || (b.matches('.from-all') && a.matches('.from-sites') && a.closest('.from') === b.closest('.from'))
  /** What of it can be seen: a panel that scrolls hides the rest, whatever lies below the panel. */
  const seenOf = (el) => {
    let { left, right, top, bottom } = el.getBoundingClientRect()
    for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
      if (getComputedStyle(up).overflow === 'visible') continue
      const box = up.getBoundingClientRect()
      left = Math.max(left, box.left); right = Math.min(right, box.right); top = Math.max(top, box.top); bottom = Math.min(bottom, box.bottom)
    }
    return { left, right, top, bottom }
  }
  const boxes = all.map((el) => ({ el, rect: seenOf(el) })).filter(({ rect }) => rect.right > rect.left && rect.bottom > rect.top)
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j]
    if (a.el.contains(b.el) || b.el.contains(a.el)) continue
    if (corner(a.el, b.el)) continue
    if ((a.el.matches('.page-button') && overlay(b.el)) || (b.el.matches('.page-button') && overlay(a.el))) continue
    if ((overlay(a.el) && !!a.el.closest('.site-sheet') && !overlay(b.el)) || (overlay(b.el) && !!b.el.closest('.site-sheet') && !overlay(a.el))) continue
    // A notice floats over the page for a moment, with its own way back.
    if (!!a.el.closest('.notices') !== !!b.el.closest('.notices')) continue
    const wide = Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left)
    const high = Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top)
    if (wide > 2 && high > 2) add('overlap', `${desc(a.el)} lies over ${desc(b.el)} (${Math.round(wide)} x ${Math.round(high)})`)
  }
  /* ---------- outside the window ---------- */
  const clippedInX = (el) => {
    for (let n = el.parentElement; n; n = n.parentElement) {
      if (n === document.body || n === document.documentElement) return false
      if (/(hidden|clip|auto|scroll)/.test(getComputedStyle(n).overflowX)) return true
    }
    return false
  }
  if (document.documentElement.scrollWidth > innerWidth + 1) add('outside', `the page runs wider than the window (${document.documentElement.scrollWidth} > ${innerWidth})`)
  for (const { el, rect } of boxes) {
    if ((rect.left < -1 || rect.right > innerWidth + 1) && !clippedInX(el)) add('outside', `${desc(el)} stands outside the window (${Math.round(rect.left)}..${Math.round(rect.right)} of ${innerWidth})`)
    const s = getComputedStyle(el)
    if ((s.position === 'fixed' || s.position === 'sticky') && (rect.top < -1 || rect.bottom > innerHeight + 1)) add('outside', `fixed ${desc(el)} hangs out (${Math.round(rect.top)}..${Math.round(rect.bottom)} of ${innerHeight})`)
  }
  for (const dialog of document.querySelectorAll('dialog[open]')) {
    const r = dialog.getBoundingClientRect()
    if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) add('outside', `dialog #${dialog.id} is bigger than the window (${Math.round(r.left)},${Math.round(r.top)}..${Math.round(r.right)},${Math.round(r.bottom)})`)
  }
  /* ---------- contrast of words ---------- */
  if (contrast) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 1
    const cx = cv.getContext('2d', { willReadFrequently: true })
    const rgba = (color) => {
      cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000000'; cx.fillStyle = color; cx.fillRect(0, 0, 1, 1)
      const d = cx.getImageData(0, 0, 1, 1).data
      return { r: d[0], g: d[1], b: d[2], a: d[3] / 255 }
    }
    const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => m - n); return (y + 0.05) / (x + 0.05) }
    const bgOf = (el) => {
      const layers = []
      const plate = (n, ps) => {
        const p = getComputedStyle(n, ps)
        if (!p || p.content === 'none' || p.content === 'normal') return null
        if (p.backgroundImage && p.backgroundImage !== 'none') return 'image'
        const c = rgba(p.backgroundColor)
        return c.a >= 0.5 && p.position === 'absolute' ? c : null
      }
      for (let n = el; n; n = n.parentElement) {
        const s = getComputedStyle(n)
        if (s.backgroundImage && s.backgroundImage !== 'none') return null
        let painted = null
        for (const ps of ['::before', '::after']) {
          const p = plate(n, ps)
          if (p === 'image') return null
          if (p) { painted = p; break }
        }
        const own = rgba(s.backgroundColor)
        if (own.a > 0) { layers.push(own); if (own.a >= 0.99) break }
        if (painted) { layers.push(painted); if (painted.a >= 0.99) break }
      }
      let base = { r: 8, g: 9, b: 11, a: 1 }
      for (let i = layers.length - 1; i >= 0; i--) {
        const l = layers[i]
        base = { r: l.r * l.a + base.r * (1 - l.a), g: l.g * l.a + base.g * (1 - l.a), b: l.b * l.a + base.b * (1 - l.a), a: 1 }
      }
      return base
    }
    for (const el of document.querySelectorAll('body *')) {
      if (!visibleText(el)) continue
      if (el.closest('[inert]')) continue
      if (root && !root.contains(el)) continue
      const s = getComputedStyle(el)
      if (parseFloat(s.fontSize) < 4) continue
      const box = el.getBoundingClientRect()
      if (box.width < 1 || box.height < 1) continue
      if (parseFloat(s.opacity) === 0) continue
      if (el.closest('button:disabled, [aria-disabled="true"]')) continue
      const fg = rgba(s.color)
      if (fg.a < 0.1) continue
      const bg = bgOf(el)
      if (!bg) continue
      const mix = { r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a) }
      const r = ratio(mix, bg)
      if (r < 4.5) add('contrast', `${desc(el)} reads at ${r.toFixed(2)} : 1 (${s.color} on rgb(${Math.round(bg.r)}, ${Math.round(bg.g)}, ${Math.round(bg.b)}))`)
    }
  }
  /* ---------- a contrast theme: every control has an edge or a colour of its own ---------- */
  if (forced) {
    const edgeIn = (st) => ['Top', 'Right', 'Bottom', 'Left'].some((side) => parseFloat(st['border' + side + 'Width']) > 0 && st['border' + side + 'Style'] !== 'none' && st['border' + side + 'Color'] !== 'rgba(0, 0, 0, 0)') || (st.outlineStyle !== 'none' && parseFloat(st.outlineWidth) > 0)
    const bodyInk = getComputedStyle(document.body).color
    for (const el of all) {
      const s = getComputedStyle(el)
      let edge = edgeIn(s)
      if (!edge) for (const pseudo of ['::before', '::after']) { const p = getComputedStyle(el, pseudo); if (p.content && p.content !== 'none' && edgeIn(p)) edge = true }
      if (!edge && (el.tagName === 'A' || el.closest('a[href]'))) edge = true
      if (!edge && s.boxShadow && s.boxShadow !== 'none') edge = true
      if (!edge && s.forcedColorAdjust === 'none') edge = true
      if (!edge && s.backgroundColor && !/^(rgba\(0, 0, 0, 0\)|transparent)$/.test(s.backgroundColor)) edge = true
      if (!edge && s.color && s.color !== bodyInk) edge = true
      if (!edge) add('forced-edge', `no edge or colour of its own: ${desc(el)}`)
    }
  }
  return { label, count: all.length, problems }
}, { label, contrast, forced, common: COMMON })

/** Resets the marks used for the Tab walk and begins a new set. */
export const clearMarks = (page) => page.evaluate(() => { for (const el of document.querySelectorAll('[data-kwalk]')) el.removeAttribute('data-kwalk'); let n = 0; window.__knext = () => 'k' + (++n) })

/** Marks every control that can be reached with Tab (or with the arrows inside a menu). */
export const markReachable = (page) => page.evaluate((common) => {
  const { SEL, topRoot, skipped } = eval(common)
  const root = topRoot()
  const marked = []
  for (const el of document.querySelectorAll(SEL)) {
    if (skipped(el, root)) continue
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') continue
    if (el.closest('[inert]')) continue
    const menu = !!el.closest('[role="menu"]')
    const tab = el.tabIndex >= 0
    if (!tab && !menu) continue
    if (!el.hasAttribute('data-kwalk')) el.setAttribute('data-kwalk', window.__knext ? window.__knext() : 'k' + Math.random())
    marked.push({ key: el.getAttribute('data-kwalk'), tab, menu, desc: el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.dataset.testid ? '[data-testid=' + el.dataset.testid + ']' : '') + ' "' + (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40) + '"' })
  }
  return marked
}, COMMON)

/** What is focused right now: its mark, whether focus shows, and whether it is in sight and not under a bar. */
export const focusReport = (page) => page.evaluate((common) => {
  const { desc } = eval(common)
  // A focus ring fades in for a moment: measure what it comes to, not a step on the way.
  for (const animation of document.getAnimations()) { try { animation.finish() } catch { /* a loop that never ends has no end */ } }
  const el = document.activeElement
  if (!el || el === document.body || el === document.documentElement) return { body: true, desc: el ? el.tagName : 'none' }
  const pathOf = (node) => { const way = []; for (let n = node; n && n !== document.documentElement; n = n.parentElement) way.unshift([...n.parentElement.children].indexOf(n)); return way.join('.') }
  const key = el.getAttribute('data-kwalk') || 'path:' + pathOf(el)
  const rect = el.getBoundingClientRect()
  const inWindow = rect.left >= -1 && rect.right <= innerWidth + 1 && rect.top >= -1 && rect.bottom <= innerHeight + 1
  let coveredPoints = 0, totalPoints = 0
  for (const fx of [0.2, 0.5, 0.8]) for (const fy of [0.2, 0.5, 0.8]) {
    const x = Math.max(0, Math.min(innerWidth - 1, rect.left + rect.width * fx))
    const y = Math.max(0, Math.min(innerHeight - 1, rect.top + rect.height * fy))
    const top = document.elementFromPoint(x, y)
    totalPoints++
    if (!(top && (top === el || el.contains(top) || top.contains(el)))) coveredPoints++
  }
  const covered = totalPoints > 0 && coveredPoints / totalPoints > 0.5
  /* Compare the focused piece of the page with the same piece without focus. */
  const sig = (node, pseudo) => {
    const st = getComputedStyle(node, pseudo)
    return [st.outlineStyle, st.outlineWidth, st.outlineColor, st.boxShadow, st.backgroundColor, st.borderTopWidth, st.borderTopColor, st.borderRightWidth, st.borderRightColor, st.borderBottomWidth, st.borderBottomColor, st.borderLeftWidth, st.borderLeftColor].join('|')
  }
  const root = el.parentElement ?? el
  const diff = []
  try {
    const way = []
    for (let n = el; n && n !== root; n = n.parentElement) way.unshift([...n.parentElement.children].indexOf(n))
    const clone = root.cloneNode(true)
    clone.querySelectorAll('[id]').forEach((one) => one.removeAttribute('id'))
    clone.removeAttribute('id')
    clone.removeAttribute('popover')
    clone.style.cssText = 'position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none'
    document.body.appendChild(clone)
    let deadEl = clone
    for (const at of way) deadEl = deadEl.children[at]
    // The parent may draw its own ring for what has the focus (:focus-within, :has).
    for (const pseudo of ['', '::before', '::after']) {
      const a = sig(root, pseudo), b = sig(clone, pseudo)
      if (a !== b) diff.push({ i: 0, pseudo, live: root, before: b, after: a })
    }
    // And what has the focus may draw one, or a child of it.
    const liveKids = [el, ...el.querySelectorAll('*')], deadKids = [deadEl, ...deadEl.querySelectorAll('*')]
    for (let i = 0; i < Math.min(liveKids.length, deadKids.length); i++) {
      for (const pseudo of ['', '::before', '::after']) {
        const a = sig(liveKids[i], pseudo), b = sig(deadKids[i], pseudo)
        if (a !== b) diff.push({ i: i + 1, pseudo, live: liveKids[i], before: b, after: a })
      }
    }
    clone.remove()
  } catch { /* a clone that fails is no proof either way */ }
  const colorOf = (value) => { const m = /(?:rgba?\()([^)]+)/.exec(value || ''); if (!m) return null; const p = m[1].split(',').map(Number); return { r: p[0], g: p[1], b: p[2], a: p[3] ?? 1 } }
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => m - n); return (y + 0.05) / (x + 0.05) }
  const bgOf = (node) => {
    for (let n = node; n; n = n.parentElement) {
      const st = getComputedStyle(n)
      const c = colorOf(st.backgroundColor)
      if (c && c.a >= 0.99) return c
    }
    return { r: 8, g: 9, b: 11, a: 1 }
  }
  const NAMES = ['outlineStyle', 'outlineWidth', 'outlineColor', 'boxShadow', 'backgroundColor', 'borderTopWidth', 'borderTopColor', 'borderRightWidth', 'borderRightColor', 'borderBottomWidth', 'borderBottomColor', 'borderLeftWidth', 'borderLeftColor']
  const differences = []
  for (const { live, before, after, pseudo, i } of diff) {
    const a = after.split('|'), b = before.split('|')
    const drawn = (what) => {
      if (what === 'outlineColor') return a[0] !== 'none' && parseFloat(a[1]) > 0
      if (what.endsWith('Color')) {
        const at = NAMES.indexOf(what.replace('Color', 'Width'))
        return at >= 0 && parseFloat(a[at]) > 0
      }
      return true
    }
    for (let k = 0; k < NAMES.length; k++) {
      if (a[k] === b[k]) continue
      const what = NAMES[k]
      if (what === 'outlineColor' || what.endsWith('Color')) { if (!drawn(what)) continue }
      let contrast = 0
      if (what === 'outlineColor' || what.endsWith('Color')) {
        const c = colorOf(a[k]), bg = bgOf(live.parentElement ?? live)
        if (c && c.a > 0.1 && bg) contrast = ratio(c, bg)
      } else if (what === 'backgroundColor') {
        const c = colorOf(a[k]), old = colorOf(b[k])
        const bg = old && old.a >= 0.9 ? old : bgOf(live.parentElement ?? live)
        if (c && c.a > 0.1 && bg) contrast = ratio(c, bg)
      } else if (what.endsWith('Width') && parseFloat(a[k]) > 0) {
        const c = colorOf(a[k + 1]), bg = bgOf(live.parentElement ?? live)
        if (c && bg) contrast = ratio(c, bg)
      } else if (what === 'outlineStyle' && a[k] !== 'none') {
        const c = colorOf(a[k + 2]), bg = bgOf(live.parentElement ?? live)
        if (parseFloat(a[k + 1]) > 0 && c && bg) contrast = ratio(c, bg)
      } else if (what === 'boxShadow' && a[k] !== 'none') contrast = 3
      differences.push({ i, pseudo, what, contrast, value: a[k], was: b[k] })
    }
  }
  const good = differences.some((one) => one.contrast >= 3)
  return {
    body: false, key, marked: el.hasAttribute('data-kwalk'), ignore: el.matches('.novel-viewport'),
    desc: desc(el), tag: el.tagName.toLowerCase(), id: el.id || null, testid: el.dataset.testid || null,
    name: (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 48),
    visible: el.matches(':focus-visible'), inWindow, covered, good,
    contrasts: [...new Set(differences.map((one) => Math.round(one.contrast * 10) / 10))].slice(0, 6),
    changed: [...new Set(differences.map((one) => (one.pseudo || '') + one.what))].slice(0, 6)
  }
}, COMMON)

/** Walks with Tab from where the focus is, then back with Shift+Tab. Returns every stop and everything wrong with it. */
export async function tabWalk(page, label, { max = 120, problems = [] } = {}) {
  const expected = await markReachable(page)
  const expectedTab = expected.filter((one) => one.tab)
  const seen = new Map(), stops = []
  let stuck = 0, last = null, atCycle = null
  const judge = (report) => {
    if (!report.visible) problems.push({ kind: 'seen', detail: `${label}: ${report.desc} has the focus and no visible ring` })
    else if (!report.good) problems.push({ kind: 'seen', detail: `${label}: ${report.desc} shows its focus faintly (${report.contrasts.join(', ') || 'no contrast'} : 1; ${report.changed.join(', ') || 'nothing changed'})` })
    if (!report.inWindow) problems.push({ kind: 'seen', detail: `${label}: ${report.desc} takes the focus outside the window` })
    if (report.covered) problems.push({ kind: 'seen', detail: `${label}: ${report.desc} takes the focus under a bar` })
  }
  const start = await focusReport(page)
  if (!start.body && !start.ignore && start.marked) { seen.set(start.key, start); stops.push(start); last = start.key; judge(start) }
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab')
    await page.waitForTimeout(15)
    const report = await focusReport(page)
    if (report.body) { problems.push({ kind: 'reached', detail: `${label}: Tab went to the top of the window (${report.desc})` }); break }
    if (report.ignore) continue
    if (report.key && seen.has(report.key)) { atCycle = report.key; break }
    if (report.key === last) { stuck++; if (stuck > 1) { problems.push({ kind: 'reached', detail: `${label}: focus stays on ${report.desc}` }); break } } else stuck = 0
    last = report.key
    if (report.key) seen.set(report.key, report)
    stops.push(report)
    judge(report)
  }
  const after = await markReachable(page)
  const allTab = new Map([...expectedTab, ...after.filter((one) => one.tab)].map((one) => [one.key, one]))
  const missing = [...allTab.values()].filter((one) => !seen.has(one.key))
  for (const one of missing.slice(0, 8)) problems.push({ kind: 'reached', detail: `${label}: Tab never reaches ${one.desc}` })
  if (missing.length > 8) problems.push({ kind: 'reached', detail: `${label}: and ${missing.length - 8} more never reached` })
  if (atCycle && stops.length > 2) {
    const startAt = stops.findIndex((one) => one.key === atCycle)
    for (let k = 1; k <= 3; k++) {
      const was = stops[(startAt - (k - 1) + stops.length) % stops.length]
      const want = stops[(startAt - k + stops.length) % stops.length]
      let back = null
      for (let tries = 0; tries < 4; tries++) {
        await page.keyboard.press('Shift+Tab')
        await page.waitForTimeout(15)
        back = await focusReport(page)
        if (!back.ignore) break
      }
      if (back.key !== want.key) { problems.push({ kind: 'reached', detail: `${label}: Shift+Tab went from ${was.desc} to ${back.desc} instead of ${want.desc}` }); break }
    }
  }
  return { expected: allTab.size, reached: seen.size, stops, problems }
}

/** Focus the view from the top, the way a new page starts. No mouse is used. */
export const focusStart = (page) => page.evaluate(() => {
  const section = document.querySelector('#scene .view') ?? document.querySelector('#scene') ?? document.body
  section.focus({ preventScroll: true })
  window.scrollTo(0, 0)
})

/** A screenshot kept for a person to look at. */
export const shot = (page, name) => page.screenshot({ path: resolve(SHOTS, `${name}.png`) })

/** The common environment of every launch. */
export function envFor(sites, fake, extra = {}) {
  return {
    MANGA_SHELF_FAKE_SITE: sites.url,
    MANGA_SHELF_SOURCES_OFF: '1',
    MANGA_SHELF_WATCH: 'off',
    MANGA_SHELF_OPEN_EXTERNAL: 'off',
    MANGA_SHELF_ANILIST_OFF: '',
    MANGA_SHELF_ANILIST_API: `${fake.url}/graphql`,
    MANGA_SHELF_ANILIST_MIN_INTERVAL_MS: '0',
    MANGA_SHELF_ANILIST_BACKOFF_MS: '10',
    MANGA_SHELF_CALENDAR_API: fake.url,
    MANGA_SHELF_CALENDAR_GAP_MS: '0',
    ...extra
  }
}

/** Sets the window so that the page itself is w x h, as the window frame and the system add their own around it. */
export async function fitWindow(app, page, w, h) {
  let want = [w, h]
  await app.evaluate(({ BrowserWindow }, [width, height]) => { const win = BrowserWindow.getAllWindows()[0]; win.unmaximize(); win.setContentSize(width, height) }, want)
  await page.waitForTimeout(180)
  for (let i = 0; i < 4; i++) {
    const [iw, ih] = await page.evaluate(() => [innerWidth, innerHeight])
    if (Math.abs(iw - w) <= 1 && Math.abs(ih - h) <= 1) break
    want = [want[0] + (w - iw), want[1] + (h - ih)]
    await app.evaluate(({ BrowserWindow }, [width, height]) => { BrowserWindow.getAllWindows()[0].setContentSize(width, height) }, want)
    await page.waitForTimeout(180)
  }
}

/** Launches the app on the made-up data at 1600 x 1000. */
export async function startKeys(sites, fake, { userData = DATA, env = {}, size = [1600, 1000] } = {}) {
  const { app, page } = await launchApp({ userData, env: envFor(sites, fake, env) })
  page.setDefaultTimeout(15_000)
  await page.waitForSelector('.rail')
  await page.waitForTimeout(200)
  await fitWindow(app, page, ...size)
  return { app, page }
}


