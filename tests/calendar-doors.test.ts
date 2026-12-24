/** The pages that print a next day themselves: the shop, KadoComi, and the pages of single works. Pieces of 24 December 2026. */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isIssuePage, issuePage, readIssuePage } from '../src/shared/calendar/issue-pages'
import { nativeKey } from '../src/shared/calendar/page-words'
import { readPage } from '../src/shared/calendar/pages'
import { isShopPage, readShop, shopPage } from '../src/shared/calendar/shop'
import { feedOn, isWorkPage, placeOf, readChapterPage, readFeed, readTitlePage, workPage } from '../src/shared/calendar/work-pages'

const TODAY = '2026-12-24'
const file = (name: string): string => readFileSync(resolve(__dirname, 'fixtures/calendar/next-days', name), 'utf8')

describe('the shop', () => {
  it('names the day of an issue that is registered', () => {
    expect(readShop(file('fujisan-next-youngjump.html'), TODAY)).toEqual({ next: '2027-01-07' })
    expect(readShop('<title>コンプエースの次号【2027年2月号 (発売日2026年12月25日)】| 雑誌/定期購読の予約はFujisan</title>', TODAY)).toEqual({ next: '2026-12-25' })
  })
  it("does not take the shop's usual day for one: no issue has a name yet", () => {
    expect(readShop(file('fujisan-next-cookie.html'), TODAY)).toEqual({ next: null })
    // Or it leads to the page of the magazine.
    expect(readShop(file('fujisan-next-afternoon.html'), TODAY)).toEqual({ next: null })
  })
  it('believes no day that is long over or far away', () => {
    const title = (day: string) => `<title>ヤングキングの次号【2027年1/15号 (発売日${day})】| 雑誌/定期購読の予約はFujisan</title>`
    expect(['2026年12月28日', '2026年09月28日', '2027年09月28日', '2027年02月30日'].map((day) => readShop(title(day), TODAY)?.next)).toEqual(['2026-12-28', null, null, null])
  })
  it('is not known again when its page was rebuilt or is an error page', () => {
    expect([readShop('<title>メンテナンス中</title>', TODAY), readShop('', TODAY), readShop('<h1>Fujisan</h1>', TODAY)]).toEqual([null, null, null])
  })
  it('opens only its pages of the next issue', () => {
    expect(isShopPage(shopPage(2680))).toBe(true)
    expect(['https://www.fujisan.co.jp/cart/', 'https://www.fujisan.co.jp.evil.com/product/1/next/', 'http://www.fujisan.co.jp/product/1/next/'].map(isShopPage)).toEqual([false, false, false])
  })
})

describe('the page of an issue on sale at Shogakukan', () => {
  it('prints the day of the next one as soon as it is fixed', () => {
    expect(readIssuePage(file('shogakukan-magazine.html'), '2776301127', TODAY)).toEqual({ code: '2776301127', next: '2027-01-04' })
    expect(readIssuePage(file('shogakukan-magazine.html').replace('に発売予定です', ''), '2776301127', TODAY)).toEqual({ code: '2776301127', next: null })
    expect(readIssuePage('<h1>メンテナンス中</h1>「x」は2027/01/04に発売予定です', '2776301127', TODAY)).toBeNull()
  })
  it('is an address of that house and of no other', () => {
    expect(isIssuePage(issuePage('2776301127'))).toBe(true)
    expect(['https://shogakukan-comic.jp/magazine?cd=1', 'https://shogakukan-comic.jp.evil.com/magazine?cd=2776301127', 'https://shogakukan-comic.jp/magazine?cd=2776301127&x=1'].some(isIssuePage)).toBe(false)
  })
})

describe('KadoComi', () => {
  it('prints the next day of each work of a label', () => {
    expect(readPage('apanta', file('kadocomi-apanta.html'), TODAY)).toEqual({ issues: {}, own: { [nativeKey('見える子ちゃん')]: { next: '2027-01-01', hour: 11 } } })
  })
  it('says itself where no day is fixed', () => {
    const own = readPage('youngaceup', file('kadocomi-comic-flapper.html'), TODAY)!.own
    expect(own[nativeKey('リコリス・リコイル')]).toEqual({ open: true })
    expect(own[nativeKey('ニセモノの錬金術師')]).toEqual({ next: '2027-01-07', hour: 11 })
    expect(Object.keys(own)).toHaveLength(4)
  })
  it('names the page its list goes on on', () => {
    const pager = (current: number) => `<nav>${[1, 2, 3].map((page) => `<a class="Pagination_paginationItemLink__KNokp"${page === current ? ' aria-current="page"' : ''} href="/label/youngaceup/serialization?p=${page}">${page}</a>`).join('')}</nav>`
    const on = (current: number) => readPage('youngaceup', file('kadocomi-apanta.html') + pager(current), TODAY)?.more
    expect([on(1), on(2), on(3)]).toEqual(['https://comic-walker.com/label/youngaceup/serialization?p=2', 'https://comic-walker.com/label/youngaceup/serialization?p=3', undefined])
  })
})

describe('the newest chapter of a work at Shonen Jump+ and Tonari no Young Jump', () => {
  it('is named by the feed, with its day in Japan', () =>
    expect(readFeed('jumpplus', file('jumpplus-feed.xml'))).toEqual({ url: 'https://shonenjumpplus.com/episode/9253191258425836531', came: '2026-12-14', days: ['2026-12-14', '2026-11-02', '2026-10-19'] }))
  it('prints the next day on its page', () => {
    expect(readChapterPage('jumpplus', file('jumpplus-newest-chapter.html'), TODAY)).toEqual({ next: '2027-01-25' })
    expect(readChapterPage('tonari', file('tonari-newest-chapter.html').replace('01月01日', '01月14日'), TODAY)).toEqual({ next: '2027-01-14' })
  })
  it('does not take the New Year picture of Tonari no Young Jump for a chapter', () => {
    // What the page of One-Punch Man really printed on 24 December 2026.
    expect(readChapterPage('tonari', file('tonari-newest-chapter.html'), TODAY)).toEqual({})
    // At Shonen Jump+ a chapter did come on a 1 January.
    expect(readChapterPage('jumpplus', file('jumpplus-newest-chapter.html').replace('01月25日', '01月01日'), TODAY)).toEqual({ next: '2027-01-01' })
  })
  it('knows a picture in the feed from a chapter, and at what hour the chapters come', () => {
    const item = (title: string, page: number, at: string) => `<item><title>${title}</title><link>https://tonarinoyj.jp/episode/${page}</link><pubDate>${at}</pubDate></item>`
    const feed = (...items: string[]) => readFeed('tonari', `<rss>${items.join('')}</rss>`)
    const chapter = item('[第80話] 超人X', 80, 'Mon, 21 Dec 2026 09:00:00 +0000')
    // The page of the picture is the one that prints what comes next.
    expect(feed(item('[年賀イラスト] 超人X', 81, 'Fri, 01 Jan 2027 03:00:00 +0000'), chapter)).toEqual({ url: 'https://tonarinoyj.jp/episode/81', came: '2026-12-21', hour: 18, days: ['2026-12-21'] })
    expect(feed(item('[特別イラスト12&amp;番外編19]', 82, 'Sun, 03 Jan 2027 15:00:00 +0000'), chapter)).toEqual({ url: 'https://tonarinoyj.jp/episode/82', came: '2027-01-04', days: ['2027-01-04', '2026-12-21'] })
    expect(feed(item('[告知イラスト]', 83, 'Fri, 01 Jan 2027 03:00:00 +0000'))).toEqual({ url: 'https://tonarinoyj.jp/episode/83' })
  })
  it('prints none on the page of an older chapter, and nothing is known of a page that was rebuilt', () => {
    expect(readChapterPage('jumpplus', '<div class="viewer-colophon-update-container"></div>', TODAY)).toEqual({})
    expect(readChapterPage('jumpplus', '<div class="viewer-colophon-update-container"><p class="viewer-colophon-next-update">次回更新： 未定</p></div>', TODAY)).toEqual({})
    expect([readChapterPage('jumpplus', '<p>次回更新： 01月25日</p>', TODAY), readChapterPage('jumpplus', '', TODAY)]).toEqual([null, null])
  })
  it('believes no feed of another site', () => {
    expect(readFeed('tonari', file('jumpplus-feed.xml'))).toBeNull()
    expect([readFeed('jumpplus', '<rss></rss>'), readFeed('jumpplus', '<item><link>https://shonenjumpplus.com/episode/1</link><pubDate>soon</pubDate></item>')]).toEqual([null, null])
  })
  it('has its feed named on every page of a chapter', () => {
    expect(feedOn('jumpplus', file('jumpplus-newest-chapter.html'))).toBe('17106371853091411447')
    expect(feedOn('tonari', file('jumpplus-newest-chapter.html'))).toBeNull()
  })
})

describe('the page of a work', () => {
  it('prints the next day at Magazine Pocket', () => expect(readTitlePage('magapoke', file('magapoke-fragrant-flower.html'), TODAY)).toEqual({ next: '2026-12-31' }))
  it('is not taken in by the day an old chapter becomes free', () => expect(readTitlePage('magapoke', file('magapoke-slime.html'), TODAY)).toEqual({}))
  it('prints the next day at Gangan Online, and how long the newest chapter is there already', () =>
    expect(readTitlePage('ganganonline', file('ganganonline-title.html'), TODAY)).toEqual({ came: '2026-12-24', next: '2027-01-28' }))
  it('believes no day whose weekday does not fit', () =>
    expect(readTitlePage('magapoke', file('magapoke-fragrant-flower.html').replace('12/31(木曜)', '12/31(月曜)'), TODAY)).toEqual({}))
  it('is not known again when it was rebuilt', () => {
    for (const site of ['magapoke', 'ganganonline'] as const) expect([readTitlePage(site, '', TODAY), readTitlePage(site, '<h1>メンテナンス中</h1><p>次回更新は12/31(木曜)予定です。</p>', TODAY)]).toEqual([null, null])
  })
})

describe('lists that only say where a work stands', () => {
  it('Tonari no Young Jump: the number of the feed', () =>
    expect(readPage('tonari', '<li id="series-13932016480028984490" class="subpage-table-list-item"><a href="https://tonarinoyj.jp/episode/1"><h4 class="title">ワンパンマン</h4></a></li><li id="series-3269754496306260262"><h4 class="title">超人X</h4></li>', TODAY)?.own)
      .toEqual({ [nativeKey('ワンパンマン')]: { at: '13932016480028984490' }, [nativeKey('超人X')]: { at: '3269754496306260262' } }))
  it('Gangan Online: the number of the work', () =>
    expect(readPage('ganganonline', '{"titles":[{"information":[],"titleId":6,"chapterId":139554,"updated":"2026.12.24更新","header":"月刊少女野崎くん","description":"x"}]}', TODAY)?.own).toEqual({ [nativeKey('月刊少女野崎くん')]: { at: '6' } }))
  it('Shonen Jump+: a work that has no weekday stands there too', () =>
    expect(readPage('jumpplus', '<h2 class="series-list-date-week other">他</h2><li><a href="https://shonenjumpplus.com/episode/17107094915405394153"><h2 class="series-list-title">ある作品</h2></a></li>', TODAY)?.own)
      .toEqual({ [nativeKey('ある作品')]: { at: 'episode/17107094915405394153' } }))
})

describe('where a work stands', () => {
  it('is known by heart for the famous ones, and told by the list of the site for others', () => {
    expect(placeOf({ id: 108556, native: 'SPY×FAMILY' }, 'jumpplus', {})).toBe('10834108156648240732')
    expect(placeOf({ id: 5, native: 'ケントゥリア' }, 'jumpplus', { [nativeKey('ケントゥリア')]: { weekday: 1, at: 'episode/17107094915405394153' } })).toBe('episode/17107094915405394153')
    expect(placeOf({ id: 5, native: null }, 'jumpplus', {})).toBeNull()
  })
  it('is an address of that site and of no other', () => {
    expect([workPage('jumpplus', '10834108156648240732'), workPage('jumpplus', 'episode/17107094915405394153'), workPage('magapoke', '01524/episode/329599'), workPage('ganganonline', '6')]).toEqual([
      'https://shonenjumpplus.com/rss/series/10834108156648240732', 'https://shonenjumpplus.com/episode/17107094915405394153', 'https://pocket.shonenmagazine.com/title/01524/episode/329599', 'https://www.ganganonline.com/title/6'])
    expect([workPage('jumpplus', '../../evil'), workPage('magapoke', '6'), workPage('ganganonline', '01524/episode/329599')]).toEqual([null, null, null])
    expect(['https://shonenjumpplus.com/episode/9253191258425836531', 'https://pocket.shonenmagazine.com/title/01524/episode/329599', 'https://www.ganganonline.com/title/6'].every(isWorkPage)).toBe(true)
    expect(['https://shonenjumpplus.com.evil.com/episode/1', 'https://shonenjumpplus.com/rss/series/1', 'javascript:alert(1)', 'https://www.ganganonline.com/title/6?x=1'].some(isWorkPage)).toBe(false)
  })
})

describe('Zenon Plus', () => {
  it('has each work under its weekday', () => {
    expect(readPage('zenonplus', file('zenon-series.html'), TODAY)?.own).toEqual({ [nativeKey('終末のワルキューレ')]: { weekday: 3, hour: 12 } })
  })
  it('gives no weekday to the finished works, which follow after Sunday', () => {
    const rest = '<h3 class="weekday-title day-7-title" id="day-7"></h3><h4 class="item-series-title"><a href="x" data-gtm="series-serial">日曜の作品</a></h4><h3 class="series-title finished" id="finished"></h3><h4 class="item-series-title"><a href="y">完結した作品</a></h4>'
    expect(readPage('zenonplus', file('zenon-series.html') + rest, TODAY)?.own).toEqual({ [nativeKey('終末のワルキューレ')]: { weekday: 3, hour: 12 }, [nativeKey('日曜の作品')]: { weekday: 7, hour: 12 } })
  })
})
