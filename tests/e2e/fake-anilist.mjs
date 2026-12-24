// A tiny fake AniList GraphQL endpoint for tests/e2e/anilist.mjs.
// `setOffline(true)` destroys connections, so the app sees a dead network and
// queues progress for a later retry.
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const COVER = readFileSync(resolve(import.meta.dirname, '../fixtures/lookup/images/re-01.png'))

const longDescription = [
  'Ken Kaneki is a quiet university student whose life changes after a date with the mysterious Rize goes horribly wrong. He wakes up in hospital with new instincts he cannot explain, and a hunger that never goes away.',
  'Now half human and half ghoul, he must learn to survive in a city where the monsters look like everyone else, where coffee shops hide secrets and where every friend may be deciding whether he is food.',
  'A dark story about hunger, identity and the people we become when nothing is left.'
].join('<br><br>')

const media = (overrides = {}) => ({
  id: 30013,
  title: { romaji: 'Tokyo Ghoul:re', english: 'Tokyo Ghoul:re', native: '東京喰種:re' },
  synonyms: ['Tokyo Kushu:re'],
  description: `<p>${longDescription}</p>`,
  format: 'MANGA',
  status: 'FINISHED',
  startDate: { year: 2014 },
  chapters: 180,
  volumes: 16,
  averageScore: 84,
  siteUrl: 'https://anilist.co/manga/30013',
  countryOfOrigin: 'JP',
  coverImage: { extraLarge: '/cover/30013.png', large: '/cover/30013.png' },
  genres: ['Action', 'Horror', 'Psychological'],
  tags: [
    { name: 'Gore', rank: 92, isMediaSpoiler: false },
    { name: 'Tragedy', rank: 80, isMediaSpoiler: false },
    { name: 'Plot twist', rank: 99, isMediaSpoiler: true }
  ],
  staff: { edges: [{ role: 'Story & Art', node: { name: { full: 'Sui Ishida' } } }] },
  ...overrides
})

const weak = media({
  id: 9,
  title: { romaji: 'Ambiguous Manga', english: 'Ambiguous Manga', native: null },
  synonyms: [],
  description: '<p>A different manga that is only a partial name match.</p>',
  chapters: 40,
  volumes: 4,
  startDate: { year: 2009 },
  averageScore: 71,
  siteUrl: 'https://anilist.co/manga/9',
  staff: { edges: [{ role: 'Story', node: { name: { full: 'Someone Else' } } }] }
})

function resultsFor(search) {
  const text = String(search ?? '').toLowerCase()
  if (/tokyo\s*ghoul/.test(text)) return [media(), weak]
  if (/ambiguous/.test(text)) return [weak]
  return []
}

const json = (res, body, status = 200) => {
  const bytes = Buffer.from(JSON.stringify(body))
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': bytes.length })
  res.end(bytes)
}

/** `countries`: where works come from that are asked for by their id (id → "KR"). */
export async function startFakeAniList({ countries = {} } = {}) {
  let offline = false
  let remoteProgress = 0
  const requests = []
  const mutations = []

  const server = createServer((req, res) => {
    const asked = { method: req.method, url: req.url }
    requests.push(asked)
    if (offline) {
      req.socket.destroy()
      return
    }
    if (req.method === 'GET' && req.url?.startsWith('/cover/')) {
      res.writeHead(200, { 'content-type': 'image/png', 'content-length': COVER.length })
      res.end(COVER)
      return
    }
    if (req.method !== 'POST') {
      res.writeHead(404)
      res.end('Not found')
      return
    }
    let raw = ''
    req.setEncoding('utf8')
    req.on('data', (chunk) => { raw += chunk })
    req.on('end', () => {
      let body
      try { body = JSON.parse(raw) } catch { return json(res, { errors: [{ message: 'Bad JSON' }] }, 400) }
      const query = String(body.query ?? '')
      const variables = body.variables ?? {}
      asked.ids = variables.ids
      if (query.includes('SaveMediaListEntry')) {
        mutations.push({ mediaId: variables.mediaId, progress: variables.progress, status: variables.status })
        remoteProgress = Math.max(remoteProgress, Number(variables.progress) || 0)
        return json(res, { data: { SaveMediaListEntry: { id: 1, mediaId: variables.mediaId, progress: variables.progress, status: variables.status } } })
      }
      if (query.includes('Viewer')) {
        return json(res, { data: { Viewer: { id: 7, name: 'Test Otaku' } } })
      }
      if (query.includes('mediaListEntry')) {
        return json(res, { data: { Media: { id: variables.id, mediaListEntry: { progress: remoteProgress, status: 'CURRENT' } } } })
      }
      if (query.includes('id_in')) {
        return json(res, { data: { Page: { media: (variables.ids ?? []).filter((id) => countries[id]).map((id) => ({ id, countryOfOrigin: countries[id], bannerImage: null, coverImage: { color: null }, tags: [], recommendations: { nodes: [] } })) } } })
      }
      if (query.includes('Page(')) {
        const candidates = resultsFor(variables.search).map((item) => ({
          ...item,
          // HTTP is fine here: the client only accepts loopback http for local tests.
          coverImage: {
            extraLarge: `http://127.0.0.1:${server.address().port}/cover/${item.id}.png`,
            large: `http://127.0.0.1:${server.address().port}/cover/${item.id}.png`
          }
        }))
        return json(res, { data: { Page: { media: candidates } } })
      }
      if (query.includes('Media(')) {
        const id = Number(variables.id)
        const found = id === 9 ? weak : media()
        return json(res, { data: { Media: found } })
      }
      return json(res, { errors: [{ message: 'Unknown query' }] }, 400)
    })
  })

  await new Promise((resolveStart) => server.listen(0, '127.0.0.1', resolveStart))
  const port = server.address().port
  return {
    port,
    endpoint: `http://127.0.0.1:${port}/graphql`,
    requests,
    mutations,
    setOffline(value) { offline = value },
    setRemoteProgress(value) { remoteProgress = value },
    close() {
      server.closeAllConnections?.()
      return new Promise((resolveClose) => server.close(() => resolveClose()))
    }
  }
}
