// Inkwell (made-up-sites.mjs), a site that knows the volumes of its works, for missing-covers.mjs and site-volumes.mjs. It lists
// works, volumes with their chapters, and covers of volumes, and can stop answering (`setOffline(true)`), so that the app must stay quiet.
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const PNG = readFileSync(resolve(import.meta.dirname, '../fixtures/lookup/images/re-01.png'))

const TOKYO = { id: 'a1b2c3d4-1111-2222-3333-444455556666', names: { main: { en: 'Tokyo Ghoul:re', ja: '東京喰種:re' }, others: [{ en: 'Tokyo Ghoul Re' }] }, anilist: '30013', since: 2014 }
const TOKYO_DECOY = { id: '11111111-aaaa-bbbb-cccc-222222222222', names: { main: { en: 'Tokyo Ghoul' }, others: [] }, since: 2011 }
const CHOUJIN = { id: 'b2c3d4e5-2222-3333-4444-555566667777', names: { main: { en: 'Choujin X', ja: '超人X' }, others: [{ ja: '超人X' }, { en: 'Choujin Smart' }] }, since: 2021 }
const QUIET = { id: 'c3d4e5f6-3333-4444-5555-666677778888', names: { main: { en: 'Quiet Offline' }, others: [] }, since: 2024 }

/** A cover list; volume 1 has both a Japanese and an English scan. */
const coversOf = (volumes, prefix) => volumes.flatMap((volume) => [{ volume: String(volume), language: 'ja', file: `${prefix}-v${volume}-ja.png` }, ...(volume === 1 ? [{ volume: '01', language: 'en', file: `${prefix}-v${volume}-en.png` }] : [])])
const COVERS = { [TOKYO.id]: coversOf([...Array(16)].map((_, i) => i + 1), 'tokyo'), [CHOUJIN.id]: coversOf([1, 2, 3], 'choujin'), [QUIET.id]: coversOf([1, 2], 'quiet') }

/** Chapters 1..180 split like the 16 Tokyo Ghoul:re volumes. */
function tokyoVolumes() {
  const sizes = [10, 12, 12, 11, 11, 11, 11, 12, 11, 11, 11, 11, 11, 11, 11, 12]
  const volumes = []
  let chapter = 1
  for (let i = 0; i < sizes.length; i++) {
    const chapters = []
    for (let n = 0; n < sizes[i]; n++) chapters.push(String(chapter++))
    volumes.push({ volume: String(i + 1), chapters })
  }
  return volumes
}

/** The chapters of each volume. */
const VOLUMES = {
  [TOKYO.id]: { en: tokyoVolumes(), all: tokyoVolumes(), none: [] },
  [CHOUJIN.id]: {
    // Chapter 12.5 rides in volume 2 but never adds to the whole-chapter count;
    // chapters 19 and 20 are in the "none" (not yet collected) volume.
    en: [
      { volume: '1', chapters: ['1', '2', '3', '4', '5', '6'] },
      { volume: '2', chapters: ['7', '8', '9', '10', '11', '12', '12.5'] },
      { volume: '3', chapters: ['13', '14', '15', '16', '17', '18'] }
    ],
    all: [
      { volume: '1', chapters: ['1', '2', '3', '4', '5', '6'] },
      { volume: '2', chapters: ['7', '8', '9', '10', '11', '12', '12.5'] },
      { volume: '3', chapters: ['13', '14', '15', '16', '17', '18'] }
    ],
    none: ['19', '20']
  },
  [QUIET.id]: {
    en: [{ volume: '1', chapters: ['1'] }, { volume: '2', chapters: ['2'] }],
    all: [{ volume: '1', chapters: ['1'] }, { volume: '2', chapters: ['2'] }],
    none: []
  }
}

function volumesBody(entry, language) {
  const volumes = {}
  const list = language === 'en' ? entry.en : entry.all
  for (const volume of list) {
    const chapters = {}
    for (const chapter of volume.chapters) {
      chapters[`${volume.volume}-${chapter}`] = {
        chapter,
        id: `${volume.volume}-${chapter}`,
        count: 1,
        others: []
      }
    }
    volumes[volume.volume] = { volume: volume.volume, count: volume.chapters.length, chapters }
  }
  if (entry.none.length) {
    const chapters = {}
    for (const chapter of entry.none) chapters[`none-${chapter}`] = { chapter, id: `none-${chapter}`, count: 1, others: [] }
    volumes.none = { volume: 'none', count: entry.none.length, chapters }
  }
  return { volumes }
}

const json = (res, body, status = 200) => {
  const bytes = Buffer.from(JSON.stringify(body))
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': bytes.length })
  res.end(bytes)
}

export async function startKnowingSite() {
  let offline = false
  const requests = []
  const images = []

  const server = createServer((req, res) => {
    // "/@api.inkwell.example/works": the app asks this computer in the place of the site.
    const url = new URL((req.url ?? '/').replace(/^\/@[^/]+/, ''), 'http://127.0.0.1')
    requests.push({ url: url.pathname + url.search, userAgent: String(req.headers['user-agent'] ?? '') })
    if (offline) {
      req.socket.destroy()
      return
    }

    if (req.method === 'GET' && url.pathname.startsWith('/covers/')) {
      const parts = url.pathname.split('/').filter(Boolean)
      const work = decodeURIComponent(parts[1] ?? '')
      const rawFile = decodeURIComponent(parts[2] ?? '')
      const thumb = rawFile.endsWith('.512.jpg')
      const fileName = thumb ? rawFile.slice(0, -'.512.jpg'.length) : rawFile
      images.push({ work, fileName, size: thumb ? '512' : 'full' })
      res.writeHead(200, { 'content-type': 'image/png', 'content-length': PNG.length })
      res.end(PNG)
      return
    }

    if (url.pathname === '/works') {
      const term = (url.searchParams.get('title') ?? '').toLowerCase()
      return json(res, { data: /tokyo\s*ghoul/.test(term) ? [TOKYO_DECOY, TOKYO] : /choujin/.test(term) ? [CHOUJIN] : /quiet/.test(term) ? [QUIET] : [] })
    }
    if (url.pathname === '/covers') {
      const list = COVERS[url.searchParams.get('work') ?? '']
      return list ? json(res, { data: Number(url.searchParams.get('offset') ?? 0) ? [] : list }) : json(res, { error: 'not found' }, 404)
    }
    const volumes = VOLUMES[/^\/works\/([^/]+)\/volumes$/.exec(url.pathname)?.[1] ?? '']
    if (volumes) return json(res, volumesBody(volumes, url.searchParams.get('language') === 'en' ? 'en' : 'all'))

    res.writeHead(404)
    res.end('Not found')
  })

  await new Promise((resolveStart) => server.listen(0, '127.0.0.1', resolveStart))
  const port = server.address().port
  return {
    port,
    endpoint: `http://127.0.0.1:${port}`,
    requests,
    images,
    setOffline(value) { offline = value },
    close() {
      server.closeAllConnections?.()
      return new Promise((resolveClose) => server.close(() => resolveClose()))
    }
  }
}
