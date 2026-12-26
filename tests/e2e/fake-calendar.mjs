// Plays everybody the calendar asks: AniList, MangaUpdates and the pages of the magazines, with days that lie around today.
import { createServer } from 'node:http'
import { drawPng } from './fixtures.mjs'

const DAY = 86_400_000
export const addDays = (day, count) => new Date(Date.parse(`${day}T00:00:00Z`) + count * DAY).toISOString().slice(0, 10)
export const tokyoToday = () => new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10)
/** The day of a moment on this computer's clock. */
export const localDay = (time) => { const at = new Date(time); return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}` }
/** The day on this computer's clock when that day begins in Japan. */
export const hereFrom = (day) => localDay(`${day}T00:00:00+09:00`)
const kanji = (day) => '日月火水木金土'[new Date(`${day}T00:00:00Z`).getUTCDay()]
const [month, date] = [(day) => Number(day.slice(5, 7)), (day) => Number(day.slice(8))]

const work = (id, english, native, more = {}) => ({
  id, title: { romaji: english, english, native }, synonyms: [], countryOfOrigin: 'JP', format: 'MANGA', status: 'RELEASING', chapters: null, popularity: 200_000 - (id % 1000), startDate: { year: 2020, month: 1, day: 6 },
  coverImage: { extraLarge: `https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/${id}.png` }, siteUrl: `https://anilist.co/manga/${id}`, ...more
})
/** The issue of Weekly Shonen Jump that is on sale, and the next one. */
export const LAST_ISSUE = addDays(tokyoToday(), -2)
export const NEXT_ISSUE = addDays(tokyoToday(), 5)
/** What the page of a work itself prints, and what the shop has registered for a magazine whose own page was rebuilt. */
export const OWN_DAY = addDays(tokyoToday(), 9)
export const SHOP_DAY = addDays(tokyoToday(), 6)
/** Known works by their real numbers, under other names: the numbers say in which magazine they come out. */
const WORKS = [
  work(30013, 'Grand Voyage', '大航海'), work(169355, 'Sword Bee', '刀の蜂'), work(106130, 'Goal Hunter', '得点王'), work(108556, 'Family Mission', '家族作戦'),
  work(132029, 'Ghost Trains', '幽霊列車'), work(86848, 'Tall Boys', '키 큰 소년들', { countryOfOrigin: 'KR' }), work(30002, 'Black Sword', '黒い剣'), work(119257, 'Reader of Worlds', '세계의 독자', { countryOfOrigin: 'KR' }),
  work(101517, 'Curse School', '呪いの学校', { status: 'FINISHED', chapters: 271 }), work(30026, 'Hunt and Hunt', '狩りと狩り', { status: 'HIATUS' }),
  work(30025, 'Steel Alchemist', '鋼の錬金術師', { status: 'FINISHED', chapters: 116 }), work(800_001, 'Quiet Garden', '静かな庭'),
  work(120980, 'Copper Machine', '구리 기계', { countryOfOrigin: 'KR' }),
  work(900_001, 'Ninja Returns', '忍者', { status: 'NOT_YET_RELEASED', startDate: { year: new Date().getFullYear() + 1, month: null, day: null } })
]
const FAMOUS = [30013, 106130, 108556, 169355, 132029, 86848, 30002, 119257]
/** The most famous ones of any state: what the search knows by heart. */
const KNOWN = [30025, 30013]
const byId = (id) => WORKS.find((one) => one.id === id)

const releases = (last, gap) => ({ results: Array.from({ length: 9 }, (_, index) => ({ record: { chapter: String(300 - index), release_date: addDays(last, -gap * index) } })) })
const today = new Date().toISOString().slice(0, 10)
/** MangaUpdates writes American days: the one whose chapter came today on this computer's clock. */
const here = [0, -1].map((ago) => addDays(localDay(Date.now()), ago)).find((day) => localDay(`${day}T16:00:00Z`) === localDay(Date.now()))
/** By MangaUpdates' number: once a week, the last time four days ago; far apart; once a week, the last time today. */
const DAYS = { 1837085795: releases(addDays(today, -4), 7), 51239621230: releases(addDays(today, -40), 100), 114563652: releases(here, 7) }

/** Where an anime stopped, by MangaUpdates' number: of a work the calendar shows, and of a finished one it never asks about. */
const SCHOOL = 777
const ANIME = { 51239621230: { start: 'Vol 1, Chap 1 (S1)', end: 'Vol 5, Chap 40 (S1)' }, [SCHOOL]: { start: 'Vol 1, Chap 1 (S1) / Vol 8, Chap 64 (S2)', end: 'Vol 8, Chap 63 (S1) / Vol 21, Chap 181 Page 14 (S2)' } }

/** `others(url, method)`: what other sites answer, as text, or null for "not found". Undefined = that is none of them. */
export async function startFakeCalendar(others = () => undefined) {
  /** `portal`: every page is the one of a hotel that wants a name first. `broken`: AniList answers, but with no list. */
  const state = { offline: false, rebuilt: false, portal: false, broken: false, asked: [] }
  const server = createServer(async (request, response) => {
    let body = ''
    for await (const part of request) body += part
    const path = decodeURIComponent(request.url)
    const send = (value, type = 'text/html; charset=utf-8') => { response.setHeader('content-type', type); response.end(value) }
    const json = (value) => send(JSON.stringify(value), 'application/json')
    if (path.startsWith('/@s4.anilist.co/')) { send(drawPng(230, 345, (x, y) => [40 + (x % 80), 60 + (y % 120), Number(/(\d+)\.png/.exec(path)?.[1] ?? 0) % 200]), 'image/png'); return }
    if (state.offline) { request.socket.destroy(); return }
    if (path === '/graphql') {
      const { query, variables = {} } = JSON.parse(body)
      if (query.includes('Media(id')) { state.asked.push('anilist about'); json({ data: { Media: { ...byId(variables.id), relations: { edges: [] } } } }); return }
      const kind = query.includes('NOT_YET_RELEASED') ? 'coming' : query.includes('id_in') ? 'ids' : query.includes('POPULARITY_DESC') ? (query.includes('RELEASING') ? 'famous' : 'known') : query.includes('$search') ? 'search' : 'other'
      state.asked.push(`anilist ${kind}${kind === 'search' ? ` ${variables.search}` : ''}`)
      if (state.broken && kind !== 'search') { json({ data: null }); return }
      const words = String(variables.search ?? '').toLowerCase()
      const media = kind === 'coming' ? [byId(900_001)] : kind === 'ids' ? WORKS.filter(({ id }) => variables.ids.includes(id)) : kind === 'famous' ? (variables.page === 1 ? FAMOUS.map(byId) : []) : kind === 'known' ? (variables.page === 1 ? KNOWN.map(byId) : []) : kind === 'search' ? WORKS.filter(({ title }) => title.english.toLowerCase().includes(words)) : []
      json({ data: { Page: { media } } })
      return
    }
    const host = /^\/@([^/]+)/.exec(path)?.[1]
    const other = host && others(new URL(`https://${path.slice(2)}`), request.method)
    if (other !== undefined) { if (other === null) response.statusCode = 404; send(other ?? 'gone'); return }
    state.asked.push(path.replace(/^\/@/, ''))
    if (state.portal && host !== 'api.mangaupdates.com') { send('<h1>Welcome to our hotel. Please sign in.</h1>'); return }
    if (host === 'api.mangaupdates.com') {
      if (path.endsWith('/releases/search')) json(DAYS[JSON.parse(body).search] ?? { results: [] })
      else if (path.endsWith('/series/search')) json({ results: JSON.parse(body).search === 'Curse School' ? [{ record: { series_id: SCHOOL, title: 'Curse School', type: 'Manga', year: '2020' } }] : [] })
      else {
        const id = Number(path.split('/').pop())
        json({ series_id: id, title: 'x', type: 'Manga', year: '2020', status: '3 Volumes (Ongoing)', associated: id === SCHOOL ? [{ title: '呪いの学校' }] : [], publications: [], anime: ANIME[id] ?? { start: null, end: null } })
      }
    } else if (host === 'www.shonenjump.com') {
      send(state.rebuilt ? '<h1>Welcome</h1>' : `<h1>今号の週刊少年ジャンプ</h1><p>${month(LAST_ISSUE)}/${date(LAST_ISSUE)}(${kanji(LAST_ISSUE)})発売 2027年 3号</p><h1>次号のジャンプ情報</h1><p>2027年 4号 ${month(NEXT_ISSUE)}/${date(NEXT_ISSUE)}(${kanji(NEXT_ISSUE)})発売</p>`)
    } else if (host === 'shonenjumpplus.com' && path.includes('/rss/series/')) {
      // Of one work the site answers with its newest chapter, whose page prints when the next comes. Of the other it does not: then the weekday has to do.
      if (path.endsWith('10834108156648240732')) send(`<rss><item><title>[1話]</title><link>https://shonenjumpplus.com/episode/1001</link><pubDate>${new Date(Date.parse(`${addDays(tokyoToday(), -5)}T00:00:00+09:00`)).toUTCString()}</pubDate></item></rss>`, 'application/xml')
      else { response.statusCode = 500; response.end() }
    } else if (host === 'shonenjumpplus.com' && path.includes('/episode/')) {
      send(`<div class="viewer-colophon-update-container"><p class="viewer-colophon-next-update">次回更新： ${OWN_DAY.slice(5, 7)}月${OWN_DAY.slice(8)}日</p></div>${' '.repeat(300)}`)
    } else if (host === 'shonenjumpplus.com') {
      const names = { monday: '月', tuesday: '火', wednesday: '水', thursday: '木', friday: '金', saturday: '土', sunday: '日' }
      send(Object.entries(names).map(([name, sign]) => `<h2 class="series-list-date-week ${name}">${sign}曜日</h2>${sign === kanji(addDays(tokyoToday(), 3)) ? '<h2 class="series-list-title">家族作戦</h2><h2 class="series-list-title">幽霊列車</h2>' : ''}`).join(''))
    } else if (host === 'www.fujisan.co.jp') {
      send(`<html><head><title>週刊少年マガジンの次号【2027年1/22号 (発売日${SHOP_DAY.slice(0, 4)}年${SHOP_DAY.slice(5, 7)}月${SHOP_DAY.slice(8)}日)】| 雑誌/定期購読の予約はFujisan</title></head><body>${'x'.repeat(200_000)}</body></html>`)
    } else if (host === 'shonenmagazine.com') send('<p>This page was rebuilt</p>')
    else { response.statusCode = 404; response.end() }
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  const url = `http://127.0.0.1:${server.address().port}`
  return { url, state, close: () => new Promise((done) => { server.closeAllConnections(); server.close(done) }) }
}
