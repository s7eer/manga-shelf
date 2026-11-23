// A tiny fake MangaDex API for tests/e2e/mangadex-covers.mjs.
// Serves /manga, /cover and the /covers/... image files from one origin, and can
// simulate a dead network (`setOffline(true)`) so the app must stay quiet.
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const PNG = readFileSync(resolve(import.meta.dirname, '../fixtures/lookup/images/re-01.png'))

const TOKYO = {
  id: 'a1b2c3d4-1111-2222-3333-444455556666',
  type: 'manga',
  attributes: {
    title: { en: 'Tokyo Ghoul:re', ja: '東京喰種:re' },
    altTitles: [{ en: 'Tokyo Ghoul Re' }],
    links: { al: '30013' },
    year: 2014
  }
}
const TOKYO_DECOY = {
  id: '11111111-aaaa-bbbb-cccc-222222222222',
  type: 'manga',
  attributes: { title: { en: 'Tokyo Ghoul' }, altTitles: [], links: {}, year: 2011 }
}
const CHOUJIN = {
  id: 'b2c3d4e5-2222-3333-4444-555566667777',
  type: 'manga',
  attributes: {
    title: { en: 'Choujin X', ja: '超人X' },
    altTitles: [{ ja: '超人X' }, { en: 'Choujin Smart' }],
    links: {},
    year: 2021
  }
}
const QUIET = {
  id: 'c3d4e5f6-3333-4444-5555-666677778888',
  type: 'manga',
  attributes: {
    title: { en: 'Quiet Offline' },
    altTitles: [],
    links: {},
    year: 2024
  }
}

/** A cover list; volume 1 has both a Japanese and an English scan. */
function coverData(manga, volumes, prefix) {
  const data = []
  for (const volume of volumes) {
    data.push({
      id: `${prefix}-${volume}-ja`,
      type: 'cover_art',
      attributes: { volume: String(volume), locale: 'ja', fileName: `${prefix}-v${volume}-ja.png` }
    })
    if (volume === 1) {
      data.push({
        id: `${prefix}-${volume}-en`,
        type: 'cover_art',
        attributes: { volume: '01', locale: 'en', fileName: `${prefix}-v${volume}-en.png` }
      })
    }
  }
  return { mangaId: manga.id, data }
}

const COVERS = {
  [TOKYO.id]: coverData(TOKYO, [...Array(16)].map((_, i) => i + 1), 'tokyo'),
  [CHOUJIN.id]: coverData(CHOUJIN, [1, 2, 3], 'choujin'),
  [QUIET.id]: coverData(QUIET, [1, 2], 'quiet')
}

/** Chapters 1..180 split like the 16 Tokyo Ghoul:re volumes, for /aggregate. */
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

/** Volume → chapter numbers served by /manga/{id}/aggregate. */
const AGGREGATES = {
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

function aggregateBody(entry, language) {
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
  return { result: 'ok', volumes }
}

const json = (res, body, status = 200) => {
  const bytes = Buffer.from(JSON.stringify(body))
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': bytes.length })
  res.end(bytes)
}

export async function startFakeMangaDex() {
  let offline = false
  const requests = []
  const images = []

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    requests.push({ url: url.pathname + url.search, userAgent: String(req.headers['user-agent'] ?? '') })
    if (offline) {
      req.socket.destroy()
      return
    }

    if (req.method === 'GET' && url.pathname.startsWith('/covers/')) {
      const parts = url.pathname.split('/').filter(Boolean)
      const mangaId = decodeURIComponent(parts[1] ?? '')
      const rawFile = decodeURIComponent(parts[2] ?? '')
      const thumb = rawFile.endsWith('.512.jpg')
      const fileName = thumb ? rawFile.slice(0, -'.512.jpg'.length) : rawFile
      images.push({ mangaId, fileName, size: thumb ? '512' : 'full' })
      res.writeHead(200, { 'content-type': 'image/png', 'content-length': PNG.length })
      res.end(PNG)
      return
    }

    if (req.method === 'GET' && url.pathname === '/manga') {
      const term = (url.searchParams.get('title') ?? '').toLowerCase()
      let data = []
      if (/tokyo\s*ghoul/.test(term)) data = [TOKYO_DECOY, TOKYO]
      else if (/choujin/.test(term)) data = [CHOUJIN]
      else if (/quiet/.test(term)) data = [QUIET]
      return json(res, { result: 'ok', response: 'collection', data, limit: 10, offset: 0, total: data.length })
    }

    if (req.method === 'GET' && url.pathname === '/cover') {
      const id = url.searchParams.get('manga[]') ?? ''
      const entry = COVERS[id]
      if (!entry) return json(res, { result: 'error', errors: [{ status: 404, title: 'not_found' }] }, 404)
      return json(res, { result: 'ok', response: 'collection', data: entry.data, limit: 100, offset: 0, total: entry.data.length })
    }

    const aggregate = /^\/manga\/([^/]+)\/aggregate$/.exec(url.pathname)
    if (req.method === 'GET' && aggregate) {
      const id = decodeURIComponent(aggregate[1])
      const entry = AGGREGATES[id]
      if (!entry) return json(res, { result: 'error', errors: [{ status: 404, title: 'not_found' }] }, 404)
      const language = url.searchParams.getAll('translatedLanguage[]').includes('en') ? 'en' : 'all'
      return json(res, aggregateBody(entry, language))
    }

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
