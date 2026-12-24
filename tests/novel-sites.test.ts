import { describe, expect, it } from 'vitest'
import { KolnovelConnector } from '../src/main/sources/kolnovel'
import { RewayatClubConnector } from '../src/main/sources/rewayat-club'
import type { KeptList, KeptLists, SourceFetcher } from '../src/main/sources/base'
import { orderOf } from '../src/shared/chapter-order'
import { SourceService } from '../src/main/sources/service'

/* The markup is the sites' own (December 2026); every name, title and sentence is made up. */

const NOW = Date.parse('2026-12-24T00:00:00Z')
const memory = (): KeptLists => {
  const saved = new Map<string, KeptList>()
  return { list: async (url) => saved.get(url) ?? null, keepList: async (url, list) => { saved.set(url, list) } }
}
const site = (answer: (url: URL) => string | null, seen: string[] = []): SourceFetcher => async (url) => {
  seen.push(url)
  const body = answer(new URL(url))
  return body === null ? new Response('', { status: 404 }) : new Response(body)
}

describe('Kolnovel', () => {
  const row = (id: number, number: string, title: string, date: string, volume = 'المجلد 1') => `<li class="kol-series-chapter${number ? '' : ' is-special'}" data-ID="${id}" data-chapter-id="${id}"><label class="kol-series-chapter__selection"><input type="checkbox" value="${id}"></label>
    <a class="kol-ui-link kol-series-chapter__link" href="https://kolnovel.com/abc12%d8%a7z345-${id}/" data-kol-chapter-id="${id}"><span class="kol-series-chapter__number" dir="ltr" data-kol-chapter-number="${number}"><span class="kol-series-chapter__numeral" aria-hidden="true" title="${number}">${number || 'خاص'}</span></span>
    <span class="kol-series-chapter__title"><span class="kol-series-chapter__title-copy" title="${title}">${title}</span></span><span class="kol-series-chapter__meta">${number ? `<span class="kol-series-chapter__volume">${volume}</span>` : ''}<time class="kol-series-chapter__date" dir="ltr" datetime="${date}">x</time></span></a></li>`
  const day = (index: number) => new Date(Date.UTC(2026, 0, 1 + index)).toISOString()
  /** 60 chapters and one extra that came out after chapter 30; the site puts it behind all others. */
  const all = [...Array.from({ length: 60 }, (_, index) => row(5060 - index, String(60 - index), 60 - index === 7 ? 'الفصل السابع: الجسر' : `اسم ${60 - index}`, day(59 - index))), row(9001, '', 'قصة جانبية', new Date(Date.UTC(2026, 0, 30, 12)).toISOString())]
  const pageOf = (rows: string[], page: number) => rows.slice((page - 1) * 24, page * 24)
  let hiddenOnes = 0
  const work = (rows: string[]) => `<html><body><h1 class="kol-series-dossier__title" itemprop="name">طريق الفضة</h1><p class="kol-series-dossier__byline"><span>بقلم</span> <a class="kol-ui-link" href="https://kolnovel.com/writer/x/">كاتب ما</a></p>
    <div class="kol-series-dossier__cover-frame"><img src="https://kolnovel.com/wp-content/uploads/2026/01/silver-205x300.png" srcset="x 1x"></div>
    <div class="kol-series-dossier__ledger-status is-ongoing"><dt>الحالة</dt><dd>مستمرة</dd></div><div class="kol-series-dossier__prose entry-content" itemprop="description"><p>قصة عن طريق.<br>طويل.</p></div>
    <p class="kol-series-dossier__genres"><a href="/genre/a/">أكشن</a><span>/</span><a href="/genre/b/">خيال</a></p><span class="kol-series-toc__total"><svg></svg><b dir="ltr">${rows.length + hiddenOnes}</b> فصل</span>
    <div class="kol-series-editorial__chapter-index" data-kol-series-id="77" data-kol-volume-url="https://kolnovel.com/wp-admin/admin-ajax.php" data-kol-volume-nonce="n0nce"><ul>${pageOf(rows, 1).join('')}</ul></div></body></html>`
  const answer = (rows: () => string[]) => (url: URL): string | null => {
    if (url.pathname === '/series/silver/') return work(rows())
    if (url.pathname.endsWith('admin-ajax.php')) return JSON.stringify({ success: true, data: { html: pageOf(rows(), Number(url.searchParams.get('page'))).join('') } })
    return null
  }
  const WORK = 'https://kolnovel.com/series/silver/'

  it('reads a work with all its chapters, each under an address that stays', async () => {
    const details = await new KolnovelConnector({ fetch: site(answer(() => all)), minIntervalMs: 0 }).details(WORK)
    expect(details).toMatchObject({ title: 'طريق الفضة', author: 'كاتب ما', status: 'ongoing', genres: ['أكشن', 'خيال'], kind: 'novel', description: 'قصة عن طريق. طويل.', thumbnail: 'https://kolnovel.com/wp-content/uploads/2026/01/silver.png', latestChapter: 'الفصل 60: اسم 60' })
    expect(details.chapters).toHaveLength(61)
    expect(details.chapters[0]).toEqual({ url: 'https://kolnovel.com/?p=5060', title: 'الفصل 60: اسم 60', number: 60, dateText: day(59), volume: 'المجلد 1' })
    const order = orderOf(details.chapters).map((entry) => entry.chapter)
    expect(order.slice(0, 2).map((chapter) => chapter.number)).toEqual([1, 2])
    // Said once: the name has the number already.
    expect(order[6].title).toBe('الفصل السابع: الجسر')
    // The extra stands where it came out, not at the start and not at the end.
    expect(order.findIndex((chapter) => chapter.number === null)).toBe(30)
  })
  it('asks for the whole list once; later the first page is enough', async () => {
    const seen: string[] = []
    let rows = all
    const lists = memory()
    const connector = new KolnovelConnector({ fetch: site(answer(() => rows), seen), minIntervalMs: 0, lists })
    await connector.details(WORK)
    expect(seen.length).toBe(1 + 4)
    seen.length = 0
    rows = [row(5061, '61', 'اسم 61', day(60)), ...all]
    const again = await connector.details(WORK)
    expect(seen).toEqual([WORK])
    expect(again.chapters).toHaveLength(62)
    expect(again.latestChapter).toBe('الفصل 61: اسم 61')
    // A chapter was taken down: the counts differ, so the list is asked for anew.
    seen.length = 0
    rows = rows.filter((_, index) => index !== 40)
    expect((await connector.details(WORK)).chapters).toHaveLength(61)
    expect(seen.length).toBeGreaterThan(1)
  })
  it('a site that counts chapters it does not show is not asked for everything each time', async () => {
    const seen: string[] = []
    hiddenOnes = 2
    try {
      const connector = new KolnovelConnector({ fetch: site(answer(() => all), seen), minIntervalMs: 0, lists: memory() })
      expect((await connector.details(WORK)).chapters).toHaveLength(61)
      seen.length = 0
      expect((await connector.details(WORK)).chapters).toHaveLength(61)
      expect(seen).toEqual([WORK])
    } finally { hiddenOnes = 0 }
  })
  it('names what changed last, with the time', async () => {
    const entry = (name: string, number: number) => `<article class="kol-ledger__entry kol-ledger__entry--standard" data-series-id="1"><a class="kol-ledger__cover" href="https://kolnovel.com/series/${name}/"><img src="https://kolnovel.com/wp-content/uploads/${name}-103x150.png"></a><h3 class="kol-ledger__entry-title"><a class="kol-ledger__entry-title-link" href="https://kolnovel.com/series/${name}/">رواية ${name}</a></h3>
      <ul class="kol-ledger__chapters"><li class="kol-ledger__chapter is-next-unread"><a class="kol-ledger__chapter-link" href="#"><span class="kol-ledger__chapter-num" dir="ltr">#${number}</span></a><time class="kol-ledger__chapter-time kol-ledger__time" datetime="2026-12-23T21:45:54+00:00">منذ ساعتين</time></li><li class="kol-ledger__chapter"></li></ul></article>`
    const names = ['a', 'b', 'c', 'd', 'e', 'f']
    const connector = new KolnovelConnector({ fetch: site((url) => (url.pathname === '/' ? names.map((name, index) => entry(name, 10 + index)).join('') : null)), minIntervalMs: 0, now: () => NOW })
    const { items } = await connector.browse(1)
    expect(items).toHaveLength(6)
    expect(items[0]).toEqual({ sourceId: 'kolnovel', url: 'https://kolnovel.com/series/a/', title: 'رواية a', thumbnail: 'https://kolnovel.com/wp-content/uploads/a.png', kind: 'novel', latestChapter: 'الفصل 10', latestAt: Date.parse('2026-12-23T21:45:54Z') })
  })
  it('finds works by name', async () => {
    const seen: string[] = []
    const card = '<article class="kol-series-archive__item"><a class="kol-ui-cover" href="https://kolnovel.com/series/silver/"><img src="https://kolnovel.com/wp-content/uploads/s-205x300.png"></a><h3 itemprop="headline"><a class="kol-ui-link" href="https://kolnovel.com/series/silver/" title="x">طريق الفضة</a></h3></article>'
    const found = await new KolnovelConnector({ fetch: site(() => card, seen), minIntervalMs: 0 }).search('طريق')
    expect(found.items.map((item) => [item.title, item.url])).toEqual([['طريق الفضة', WORK]])
    expect(new URL(seen[0]).searchParams.get('post_type')).toBe('series')
  })
  it('reads the text of a chapter without the decoys and what stands around it', async () => {
    const page = `<style>.q8x{opacity:0;position:fixed}</style><h1 id="t" class="kol-chapter-context__title kol-chapter-masthead__title">الجسر</h1><span class="kol-chapter-context__number" data-chapter-number="7"></span>
      <div class="kln"><p>حمل التطبيق</p></div><div id="kol_content" class="epcontent entry-content"><p>وقف الرجل على الجسر.<br>“من هناك؟”</p><p class="q8x">هذه الجملة مسروقة.</p><p>اقرأ الفصل على kolnovel.com</p><p>—————</p><p>لم يجبه <em>أحد</em>.</p></div><div class="kol-chapter-reading__endnote"><p>ترجمة</p></div>`
    const text = await new KolnovelConnector({ fetch: site(() => page), minIntervalMs: 0 }).novelChapter('https://kolnovel.com/?p=5007')
    expect(text).toEqual({ title: 'الفصل 7: الجسر', lang: 'ar', dir: 'rtl', blocks: [{ k: 'p', t: 'وقف الرجل على الجسر.' }, { k: 'p', t: '“من هناك؟”' }, { k: 'break' }, { k: 'p', t: 'لم يجبه أحد.', m: [[8, 11, 'i']] }] })
  })
  it('says when a chapter is locked, and names a human check as one', async () => {
    const connector = (fetch: SourceFetcher) => new KolnovelConnector({ fetch, minIntervalMs: 0, backoffMs: 0 })
    await expect(connector(site(() => '<div class="kol-chapter-reading"><p>اشتر الفصل</p></div>')).novelChapter('https://kolnovel.com/?p=1')).rejects.toMatchObject({ code: 'locked' })
    let asked = 0
    await expect(connector(async () => { asked++; return new Response('no', { status: 403, headers: { 'cf-mitigated': 'challenge' } }) }).details(WORK)).rejects.toMatchObject({ code: 'human-check' })
    expect(asked).toBe(1)
  })
})

describe('Rewayat Club', () => {
  const novel = { arabic: 'طريق الفضة', english: 'Silver Road', about: '<p>قصة عن طريق.</p>', poster_url: 'https://media.rewayat.club/novel/silver.jpg', slug: 'silver-road', num_chapters: 1210, genre: [{ arabic: 'أكشن', english: 'Action' }], get_novel_status: 'مستمرة' }
  const api = (count: () => number) => (url: URL): string | null => {
    const page = Number(url.searchParams.get('page') ?? 1)
    const size = Number(url.searchParams.get('page_size') ?? 24)
    if (url.pathname === '/api/novels/silver-road/') return JSON.stringify(novel)
    if (url.pathname === '/api/novels/') return JSON.stringify({ count: 1, next: null, results: [novel] })
    if (url.pathname === '/api/chapters/weekly/list/') return JSON.stringify({ results: Array.from({ length: 30 }, (_, index) => ({ number: 30 - index, title: 'x', date: '2026-12-23T21:00:00+00:00', novel: { ...novel, slug: `work-${index % 28}`, num_chapters: undefined } })) })
    if (url.pathname === '/api/chapters/silver-road/') return JSON.stringify({ count: count(), results: Array.from({ length: Math.max(0, Math.min(size, count() - (page - 1) * size)) }, (_, index) => { const number = count() - (page - 1) * size - index; return { number, title: number === 5 ? 'الجسر' : `الفصل ${number}`, date: '2026-08-10T13:05:36.584390+02:00' } }) })
    if (url.pathname === '/api/chapters/silver-road/5/') return JSON.stringify({ number: 5, title: 'الجسر', content: [['<p>\n الفصل 5: الجسر\n', '\n<p>\n وقف الرجل.\n'], ['\n<p>\n ---\n', '\n<p>\n <strong>لم يتحرك</strong>.\n', '\n<p>\n فصول أكثر على rewayat.club\n']] })
    return null
  }
  const WORK = 'https://rewayat.club/novel/silver-road'

  it('reads a work with all its chapters, in few requests', async () => {
    const seen: string[] = []
    let count = 1210
    const connector = new RewayatClubConnector({ fetch: site(api(() => count), seen), minIntervalMs: 0, lists: memory() })
    const details = await connector.details(WORK)
    expect(details).toMatchObject({ title: 'طريق الفضة', kind: 'novel', status: 'ongoing', genres: ['أكشن'], description: 'قصة عن طريق.', latestChapter: 'الفصل 1210' })
    expect(details.chapters).toHaveLength(1210)
    expect(new Set(details.chapters.map((chapter) => chapter.url)).size).toBe(1210)
    expect(details.chapters.at(-5)).toMatchObject({ title: 'الفصل 5: الجسر', url: `${WORK}/5`, number: 5 })
    expect(seen).toHaveLength(4)
    seen.length = 0
    count = 1213
    expect((await connector.details(WORK)).chapters).toHaveLength(1213)
    expect(seen).toHaveLength(2)
  })
  it('shows what changed last, then the catalog', async () => {
    const connector = new RewayatClubConnector({ fetch: site(api(() => 10)), minIntervalMs: 0, now: () => NOW })
    const pages = [await connector.browse(1), await connector.browse(2), await connector.browse(3)]
    expect(pages.map((page) => page.items.length)).toEqual([24, 4, 1])
    expect(pages[0].items[0]).toMatchObject({ url: 'https://rewayat.club/novel/work-0', latestChapter: 'الفصل 30', latestAt: Date.parse('2026-12-23T21:00:00Z'), kind: 'novel' })
    expect(pages[2].hasMore).toBe(false)
  })
  it('reads the text of a chapter', async () => {
    const text = await new RewayatClubConnector({ fetch: site(api(() => 10)), minIntervalMs: 0 }).novelChapter(`${WORK}/5`)
    expect(text).toEqual({ title: 'الفصل 5: الجسر', lang: 'ar', dir: 'rtl', blocks: [{ k: 'p', t: 'وقف الرجل.' }, { k: 'break' }, { k: 'p', t: 'لم يتحرك.', m: [[0, 8, 'b']] }] })
  })
})

describe('the source service with novels', () => {
  it('keeps the text it read, and reads it again without the site', async () => {
    let asked = 0
    const kept = new Map<string, unknown>()
    const text = { title: 'T', blocks: [{ k: 'p' as const, t: 'Hello.' }], lang: null, dir: 'ltr' as const }
    const connector = { info: { id: 'kolnovel' as const, name: 'K', baseUrl: 'https://kolnovel.com', language: 'ar' as const, hasSearch: true, novels: true }, imageHostSuffixes: [], novelChapter: async () => { asked++; return text } }
    const service = new SourceService({ connectors: [connector as never], texts: { get: async (url) => (kept.get(url) as never) ?? null, keep: async (url, value) => { kept.set(url, value) }, pin: async (url, value) => { kept.set(`saved ${url}`, value); kept.set(url, value) } } })
    expect(await service.novelChapter('kolnovel', 'https://kolnovel.com/?p=1')).toEqual({ ok: true, value: text })
    expect(await service.novelChapter('kolnovel', 'https://kolnovel.com/?p=1')).toEqual({ ok: true, value: text })
    expect(asked).toBe(1)
    await service.novelChapter('kolnovel', 'https://kolnovel.com/?p=1', { pin: true })
    expect(kept.has('saved https://kolnovel.com/?p=1')).toBe(true)
    expect(service.isNovelSite('kolnovel')).toBe(true)
    expect(await service.novelChapter('nobody', 'https://nobody.test/1')).toMatchObject({ ok: false })
  })
})
