/**
 * Chapters a site sells, or opens for everybody some weeks later: they are not told as new, nobody is led into
 * them, and on the day they open they are news. Every site in here is made up.
 */
import { describe, expect, it } from 'vitest'
import { AddedSiteConnector } from '../src/main/sources/added-site'
import { findChapters } from '../src/main/sources/structure'
import { endsLocked, neighbour, unlocked } from '../src/shared/chapter-order'
import { lookedAt, newSince, seenMarks, settleByList } from '../src/shared/new-chapters'
import type { SourceChapter } from '../src/shared/sources'
import { mergeWebChapters, webChapters } from '../src/shared/web-series'
import { madeUpSite } from './made-up-site'

const NOW = Date.parse('2026-12-24T15:00:00Z')
const HOUR = 3_600_000
const chapter = (number: number, locked = false): SourceChapter => ({ url: `https://site.test/w/${number}`, title: `Chapter ${number}`, number, dateText: null, ...(locked ? { locked: true } : {}) })
/** Newest first, as sites list them; the newest `closed` ones are locked. */
const list = (newest: number, closed: number): SourceChapter[] => Array.from({ length: newest }, (_, index) => chapter(newest - index, index < closed))
const numbers = (chapters: readonly SourceChapter[]): (number | null)[] => chapters.map((item) => item.number)

describe('a locked chapter', () => {
  const before = seenMarks(list(65, 5))
  it('is no news, and is news on the day it opens', () => {
    expect(numbers(newSince(list(66, 6), before, 0, NOW))).toEqual([])
    expect(numbers(newSince(list(66, 5), before, 0, NOW))).toEqual([61])
    expect(numbers(newSince(list(66, 0), before, 0, NOW))).toEqual([61, 62, 63, 64, 65, 66])
  })
  it('that version 1.9.5 had marked as seen is news as well when it opens', () => {
    const followed = { sourceId: 'lotus' as const, url: 'https://site.test/w', title: 'W', thumbnail: null, followedAt: 1, seen: seenMarks(list(65, 0)) }
    const after = lookedAt(followed, { url: followed.url, seen: seenMarks(list(65, 5)) }, NOW)
    expect(numbers(newSince(list(65, 4), after.seen, 0, NOW))).toEqual([61])
  })
  it('is passed over by next and previous, and the last one that can be read says why it is the last', () => {
    const chapters = [chapter(6, true), chapter(5, true), chapter(4), chapter(3, true), chapter(2), chapter(1)]
    expect(neighbour(chapters, chapter(2).url, 1)?.number).toBe(4)
    expect(neighbour(chapters, chapter(4).url, -1)?.number).toBe(2)
    expect(neighbour(chapters, chapter(4).url, 1)).toBeNull()
    expect([endsLocked(chapters, chapter(4).url), endsLocked(chapters, chapter(2).url), endsLocked(list(4, 0), chapter(4).url)]).toEqual([true, false, false])
    // Somebody who opened a locked one all the same finds the way back.
    expect(neighbour(chapters, chapter(5).url, -1)?.number).toBe(4)
    expect(numbers(unlocked(chapters))).toEqual([4, 2, 1])
    expect(unlocked(list(4, 0))).toHaveLength(4)
  })
  it('comes into the library when it can be read, and is new there then', () => {
    const { chapters, added } = mergeWebChapters([], list(12, 3))
    expect(chapters.map((entry) => entry.key)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9'])
    expect(added).toEqual([])
    expect(mergeWebChapters(chapters, list(12, 3)).added).toEqual([])
    expect(mergeWebChapters(chapters, list(13, 3)).added).toEqual(['10'])
  })
  it('leaves the library of version 1.9.5, unless it holds the place, and also when most are locked', () => {
    const old = webChapters(list(20, 0))
    expect(mergeWebChapters(old, list(20, 14)).chapters).toHaveLength(6)
    expect(mergeWebChapters(old, list(20, 14), { held: new Set(['18']) }).chapters.map((entry) => entry.key)).toEqual(['1', '2', '3', '4', '5', '6', '18'])
    // A list that has really lost its chapters is a site in trouble, as before.
    expect(mergeWebChapters(old, list(6, 0)).chapters).toBe(old)
  })
})

describe('a site that says it in the data of its pages', () => {
  const object = (number: number, more: string): string => `$R[${70 + number}]={id:${number},slug:"chapter-${number}",number:${number},title:"",chapterStatus:"PUBLIC",featuredImage:"https://storage.lotus.example/upload/series/the-return-of-the-namgoong-clans-granddaughter/chapter-featured/145224-5344c0c8-edef-4f5b-814b-6d9d8ebfd3b1.webp",createdAt:"2026-11-0${number}T09:13:00.553Z",updatedAt:"2026-11-18T09:13:00.553Z",${more},likesCount:2,hasSale:!1}`
  const html = `<html><body><script>$_TSR.router=($R=>$R[0]={post:$R[55]={id:1810,slug:"silver-road",postTitle:"Silver Road",isNovel:!1,seriesType:"MANHWA",seriesStatus:"ONGOING"},initialChapters:$R[70]=[${[
    object(3, 'becameFreeAt:null,isPermanentlyLocked:!0,price:50,isLockedByCoins:!0,isShortLinkLocked:!1,isLocked:!0'),
    object(2, 'becameFreeAt:"2026-12-20T18:17:20.120Z",isPermanentlyLocked:!1,price:0,isLockedByCoins:!1,isShortLinkLocked:!1,isLocked:!1'),
    object(1, 'becameFreeAt:null,isPermanentlyLocked:!1,price:0,isLockedByCoins:!1,isShortLinkLocked:!1,isLocked:!1')
  ].join(',')}]})</script></body></html>`
  const site = (body: string) => madeUpSite('lotus.example', { works: 'series/*', list: '/series?page={n}' }, async () => new Response(body), { id: 'lotus', now: () => NOW })

  it('says which chapters are locked, and dates one by the day it opened for everybody', async () => {
    const { chapters } = await site(html).details('https://lotus.example/series/silver-road')
    expect(chapters.map(({ number, locked, dateText }) => [number, locked, dateText])).toEqual([[3, true, '2026-11-03T09:13:00.553Z'], [2, undefined, '2026-12-20T18:17:20.120Z'], [1, undefined, '2026-11-01T09:13:00.553Z']])
  })
  it('its list settles no work that has locked chapters: when one opens, the list does not say so', async () => {
    const row = (number: number, isLocked: boolean, createdAt: string): string => `{number:${number},isLocked:!${isLocked ? 0 : 1},createdAt:"${createdAt}"}`
    const post = (slug: string, ...chapters: string[]): string => `{id:1,slug:"${slug}",postTitle:"${slug}",isNovel:!1,seriesType:"MANHWA",chapters:[${chapters.join(',')}]}`
    const posts = [post('sells', row(65, true, '2026-12-20T10:00:00Z'), row(60, false, '2026-11-04T10:00:00Z')), ...['a1', 'b2', 'c3', 'd4', 'e5'].map((slug) => post(slug, row(9, false, '2026-12-20T10:00:00Z')))]
    const { items } = await site(`<html><body><script>$_TSR.router=($R=>$R[0]={initialPosts:[${posts.join(',')}]})($R["tsr"])</script></body></html>`).newest()
    expect(items[0]).toMatchObject({ latestAt: Date.parse('2026-11-04T10:00:00Z'), latestBy: NOW })
    const work = (slug: string) => ({ sourceId: 'lotus' as const, url: `https://lotus.example/series/${slug}`, checkedAt: NOW - 6 * HOUR, completed: false, touchedAt: NOW })
    const { quiet, ask } = settleByList([work('sells'), work('a1')], items)
    expect([quiet, ask].map((works) => works.map(({ url }) => url.split('/').pop()))).toEqual([['a1'], ['sells']])
  })
})

describe('any other site', () => {
  const row = (number: number, kind: 'locked' | 'free'): string => `<div class="ch-item  ${kind}" data-ch="${number}" data-coin="${kind === 'locked' ? 'yes' : 'no'}">
    <a href="https://a.com/silver-road-chapter-${number}/" class="ch-main-anchor"><div class="ch-info-side"><span class="ch-num">${kind === 'locked' ? '<i class="fas fa-lock"></i>' : ''} فصل ${number}</span><span class="ch-date">2026/12/${10 + number}</span></div>
    <div class="ch-price-side">${kind === 'locked' ? '<span class="coin-price">30 <i class="fas fa-coins"></i></span>' : '<span class="free-tag">مجاني</span>'}</div></a>
    <div class="ch-toggle-area"><button><i class="fas fa-eye"></i></button></div></div>`
  const read = (rows: string) => findChapters(`<h1>Silver Road</h1><div class="list">${rows}</div>`, 'https://a.com/manga/silver-road/').map(({ number, locked }) => [number, locked === true])

  it('can put a lock on the rows it sells', () => {
    expect(read(row(5, 'locked') + row(4, 'locked') + row(3, 'free') + row(2, 'free') + row(1, 'free'))).toEqual([[5, true], [4, true], [3, false], [2, false], [1, false]])
  })
  it('a lock beside the link counts too, one that stands open does not', () => {
    const item = (number: number, icon: string): string => `<li><i class="${icon}"></i><a href="/manga/silver-road/chapter-${number}/">Chapter ${number}</a></li>`
    expect(read(`<ul>${item(3, 'fa fa-lock')}${item(2, 'fa fa-lock-open')}${item(1, 'fa fa-unlock')}</ul>`)).toEqual([[3, true], [2, false], [1, false]])
  })
  it('can give a chapter it sells no link at all: only the button for the newest one leads to it', () => {
    const card = (number: number, closed: boolean, name = ''): string => `<div class="chapter-card" data-number="${number}">${closed ? '<div class="chapter-link" data-bs-toggle="modal" data-bs-target="#buyModel">' : `<a class="chapter-link" href="/series/night-watch/${number}">`}
      <div class="chapter-image-container"><img src="/c/${number}.png" alt="الفصل ${number}"><div class="chapter-status"><span class="status-badge unread"><i class="fas fa-eye-slash"></i></span>${closed ? '<span class="status-badge locked"><i class="fa fa-lock"></i></span>' : ''}</div></div>
      <div class="chapter-info"><div class="chapter-number">الفصل ${number}</div><div class="chapter-title">${name || `الفصل رقم ${number}`}</div><div class="chapter-date"><span>${20 - number} days ago</span></div></div>${closed ? '</div>' : '</a>'}</div>`
    const html = `<h1>Night Watch</h1><form><i class="fa fa-lock"></i><input type="password"></form>
      <a href="/series/night-watch/1"><span>الفصل الاول</span><span>الفصل 1</span></a><a href="/series/night-watch/12"><span>فصل جديد</span><span>الفصل 12</span></a>
      <div class="list">${card(12, true, 'نيران التناسخ')}${card(11, true)}${card(10, false)}${card(9, false)}${card(8, false)}</div><div class="modal" id="buyModel"><h5>فصل مدفوع</h5></div>`
    expect(findChapters(html, 'https://a.com/series/night-watch').map(({ number, title, locked, url, dateText }) => [number, title, locked === true, url.split('/').pop(), dateText])).toEqual([
      [1, 'Chapter 1 - الفصل الاول', false, '1', null], [12, 'Chapter 12 - نيران التناسخ', true, '12', '8 days ago'], [10, 'Chapter 10', false, '10', '10 days ago'], [9, 'Chapter 9', false, '9', '11 days ago'], [8, 'Chapter 8', false, '8', '12 days ago'],
      [11, 'Chapter 11', true, '11', '9 days ago']
    ])
  })
  it('can name a price in the row of a chapter it sells, and no address', () => {
    const item = (number: number, price = ''): string => `<li data-num="${number}"><a ${price ? `data-bs-toggle="modal" data-bs-target="#lockedChapterModal" data-coin="${price}"` : `href="https://a.com/silver-road-chapter-${number}/"`}><div class="chbox"><span class="chapternum"> Chapter ${number}</span><span class="chapterdate">December ${number}, 2026</span>${price ? `<span class="text-gold"><svg></svg> ${price}</span>` : ''}</div></a></li>`
    const html = `<h1>Silver Road</h1><div class="lastend"><a href="https://a.com/silver-road-chapter-21/"><span>New Chapter</span><span class="epcur">Chapter 21</span></a></div><ul>${item(21, '50')}${item(20, '50')}${item(19)}${item(18)}${item(17)}</ul>`
    expect(findChapters(html, 'https://a.com/comics/silver-road/').map(({ number, locked, url, dateText }) => [number, locked === true, url, dateText])).toEqual([
      [21, true, 'https://a.com/silver-road-chapter-21/', 'December 21, 2026'], [19, false, 'https://a.com/silver-road-chapter-19/', 'December 19, 2026'], [18, false, 'https://a.com/silver-road-chapter-18/', 'December 18, 2026'],
      [17, false, 'https://a.com/silver-road-chapter-17/', 'December 17, 2026'], [20, true, 'https://a.com/silver-road-chapter-20/', 'December 20, 2026']
    ])
  })
  it('a page without pictures that says it is sold is a locked chapter, also when its list did not say so', async () => {
    const answers = ['<div class="lock-card"><h1>Silver Road Chapter 21</h1><p>This chapter is locked. Please purchase it to read the full content.</p></div>', '<h1>الفصل 21</h1><p>هذا الفصل مقفل</p>', '<p>Chapter is locked up in a tower</p><div>' + [1, 2, 3].map((page) => `<img src="/scans/${page}.png">`).join('') + '</div>', '<h1>Silver Road Chapter 21</h1>']
    const pages = (html: string) => new AddedSiteConnector({ id: 'custom:a.com', name: 'A', baseUrl: 'https://a.com', language: 'en', recipe: { render: [], works: 'comics/*', list: null, search: null } }, { fetch: async () => new Response(html), minIntervalMs: 0, maxRetries: 0, backoffMs: 0 }).chapterPages('https://a.com/silver-road-chapter-21/')
    await expect(pages(answers[0])).rejects.toMatchObject({ code: 'locked' })
    await expect(pages(answers[1])).rejects.toMatchObject({ code: 'locked' })
    expect((await pages(answers[2])).images).toHaveLength(3)
    expect((await pages(answers[3])).images).toEqual([])
  })
  it('one that is opened all the same is called locked, whatever its address answers, until it is there', async () => {
    const work = `<html><head><meta property="og:url" content="https://a.com/series/night-watch"></head><h1>Night Watch</h1><ul><li><i class="fa fa-lock"></i>الفصل 4</li><li><i class="fa fa-lock"></i><a href="/series/night-watch/3">الفصل 3</a></li>${[2, 1].map((number) => `<li><a href="/series/night-watch/${number}">الفصل ${number}</a></li>`).join('')}</ul><div>${[4, 3, 2].map((number) => `<img src="/thumbs/${number}.png">`).join('')}</div></html>`
    const chapter = `<html><head><meta property="og:url" content="https://a.com/series/night-watch/4"></head><div>${[1, 2, 3, 4].map((number) => `<img src="/scans/${number}.png">`).join('')}</div></html>`
    const answers: Record<string, string> = { '/series/night-watch': work, '/series/night-watch/4': work, '/series/night-watch/3': '<h1>Buy it</h1>' }
    const site = new AddedSiteConnector({ id: 'custom:a.com', name: 'A', baseUrl: 'https://a.com', language: 'ar', recipe: { render: [], works: 'series/*', list: null, search: null } }, { fetch: async (url) => new Response(answers[url.replace('https://a.com', '')]), minIntervalMs: 0, maxRetries: 0, backoffMs: 0 })
    const { chapters } = await site.details('https://a.com/series/night-watch')
    expect(chapters.map(({ number, locked }) => [number, locked === true])).toEqual([[4, true], [3, true], [2, false], [1, false]])
    // Some send whoever asks for it back to the work: the small pictures there are no pages.
    await expect(site.chapterPages('https://a.com/series/night-watch/4')).rejects.toMatchObject({ code: 'locked' })
    await expect(site.chapterPages('https://a.com/series/night-watch/3')).rejects.toMatchObject({ code: 'locked' })
    answers['/series/night-watch/4'] = chapter
    expect((await site.chapterPages('https://a.com/series/night-watch/4')).images).toHaveLength(4)
  })
  it('a lock on every row says nothing', () => {
    expect(read(row(2, 'locked') + row(1, 'locked'))).toEqual([[2, false], [1, false]])
  })
})
