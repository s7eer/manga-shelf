/** The official pages, read from pieces of them saved on 24 December 2026, and pages that changed. */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isResting, isSameWork, isUpdatesPage, readReleases, readSearch, readSeries } from '../src/shared/calendar/mangaupdates'
import { nativeKey, nearDay, wordsOf } from '../src/shared/calendar/page-words'
import { PAGES, readPage, rhythmIn, type PageId } from '../src/shared/calendar/pages'

const TODAY = '2026-12-24'
const file = (name: string): string => readFileSync(resolve(__dirname, 'fixtures/calendar', name), 'utf8')
const read = (id: PageId, name = id as string, change = (html: string) => html) => readPage(id, change(file(`${name}.html`)), TODAY)

describe('words of a page', () => {
  it('leaves out tags, scripts and comments, and makes wide digits plain', () =>
    expect(wordsOf('<p>１／４&nbsp;<b>（月）</b></p><script>var a = "<p>no</p>"</script><!-- 9/9 --><img alt="表紙" src=x>発売')).toBe('1/4 (月) 表紙 発売'))
  it('takes the year in which a day is near', () => {
    expect([nearDay(1, 4, TODAY, '月'), nearDay(12, 21, TODAY, '月'), nearDay(12, 21, '2027-01-02')]).toEqual(['2027-01-04', '2026-12-21', '2026-12-21'])
  })
  it('believes no day whose weekday does not fit, and none that is far away or does not exist', () =>
    expect([nearDay(1, 4, TODAY, '木'), nearDay(6, 20, TODAY), nearDay(2, 30, TODAY)]).toEqual([null, null, null]))
  it('reads how often a magazine comes', () =>
    expect(['毎週水曜日発売', '毎月12日発売', '毎月5日20日発売', '毎月5日・20日', '第2第4金曜日発売', '毎月 第1・第3 金曜日 発売', '毎月第1金曜更新', '不定期'].map(rhythmIn)).toEqual([
      { weekly: 3 }, { monthly: [12] }, { monthly: [5, 20] }, { monthly: [5, 20] }, { weekday: 5, nth: [2, 4] }, { weekday: 5, nth: [1, 3] }, { weekday: 5, nth: [1] }, null]))
})

describe('official pages', () => {
  it('Weekly Shonen Jump: this issue with its double number, and the next one', () =>
    expect(read('jump', 'wsj')?.issues.wsj).toEqual({ issue: '2026-12-21', double: true, next: '2027-01-04' }))
  it('Jump SQ. with the works that run in it, and Ultra Jump', () => {
    expect(read('jumpsq')?.issues).toEqual({ jumpsq: { next: '2027-01-04', works: ['青の祓魔師', 'D.Gray-man', '怪物事変', 'ワールドトリガー', '極楽街'] } })
    expect(read('ultrajump')?.issues).toEqual({ ultrajump: { issue: '2026-12-18' } })
  })
  it('Shonen Jump+: the weekday of each work, and its first chapter', () => {
    const own = read('jumpplus')!.own
    expect(own[nativeKey('ケントゥリア')]).toEqual({ weekday: 1, at: 'episode/17106371852950440097' })
    expect(own[nativeKey('限界OL霧切ギリ子')]).toMatchObject({ weekday: 2 })
  })
  it('Comic Days: the next day of each magazine, and when a work was in it last', () => {
    const { issues } = read('comicdays')!
    expect([issues.afternoon.next, issues.morning.next, issues.dessert.next]).toEqual(['2027-01-25', '2027-01-07', '2027-01-22'])
    expect([issues.afternoon.rhythm, issues.morning.rhythm]).toEqual([{ monthly: [25] }, { weekly: 4 }])
    expect(issues.afternoon.last![nativeKey('KRAKEN MARE')]).toBe('2026-12-24')
  })
  it('the two Shonen Magazines: this issue, the next one, and all works that run in it, also the ones that rest', () => {
    expect(read('smaga')?.issues).toEqual({ wsm: { issue: '2026-12-23', next: '2027-01-06', works: ['青のミブロ', 'ガチアクタ', '彼女、お借りします', 'はじめの一歩', 'ブルーロック'], absent: ['はじめの一歩', 'あひるの空', '戦隊大失格', 'ガチアクタ', '盤上のオリオン', 'りりむホリック', '千仙戦記'] } })
    expect(read('bmaga')?.issues.bessatsumagazine).toMatchObject({ issue: '2026-12-09', next: '2027-01-08' })
  })
  it('Weekly Shonen Champion and Big Comic Spirits: this issue is a double one', () => {
    expect(read('champion')?.issues).toEqual({ champion: { issue: '2026-12-24', double: true } })
    expect(read('spirits')?.issues).toEqual({ spirits: { issue: '2026-12-21', double: true } })
    expect(read('champion', 'champion', (html) => html.replace('No.4+5', 'No.6'))?.issues.champion).toEqual({ issue: '2026-12-24', double: false })
  })
  it('Magazine Pocket: the weekday of each work, and its page', () => expect(read('magapoke')?.own[nativeKey('あくまでクジャクの話です。')]).toEqual({ weekday: 4, at: '03344/episode/443629' }))
  it('Shogakukan: the two pages with the next issue, and the one with nineteen magazines', () => {
    expect(read('sunday')?.issues).toEqual({ sunday: { next: '2027-01-06' } })
    expect(read('gessan')?.issues).toEqual({ gessan: { next: '2027-01-12' } })
    expect(read('shogakukan')?.issues.sundaygx).toEqual({ issue: '2026-12-18', rhythm: { monthly: [19] }, code: '0412501127' })
    // It says nothing of double issues, and Big Comic Spirits has them: that one is read from a page of its own.
    expect(read('shogakukan')?.issues.spirits).toBeUndefined()
  })
  it('Square Enix and Kadokawa: the issue in the shops', () => {
    const issues = (['gfantasy', 'biggangan', 'gangan', 'youngace', 'compace'] as const).map((id) => read(id)?.issues[id].issue)
    expect(issues).toEqual(['2026-12-18', '2026-11-25', '2026-12-11', '2026-12-04', '2026-11-26'])
    expect(read('joker')?.issues).toEqual({ joker: { issue: '2026-12-22', next: '2027-01-22', absent: ['その後の一週間フレンズ', '怪人麗嬢', 'ヴァニタスの手記', '君の「ギザ歯」が見てみたい。', '履いてください、鷹峰さん', 'ラグナクリムゾン'] } })
  })
  it('Kurage Bunch: the next day of each work, which begins at noon there', () => expect(read('kurage')?.own[nativeKey('極主夫道')]).toEqual({ next: '2027-01-15', hour: 12 }))
  it('Ichijinsha: three magazines on one page', () => expect(read('ichijinsha')?.issues).toEqual({
    zerosum: { issue: '2026-11-28', next: '2026-12-25' }, rex: { issue: '2026-12-24', next: '2027-01-27' }, yurihime: { issue: '2026-12-17', next: '2027-01-18' }
  }))

  it('says nothing when a page was rebuilt', () => {
    for (const id of Object.keys(PAGES) as PageId[]) {
      expect(readPage(id, '<html><body><h1>メンテナンス中</h1><p>1/4(月)</p></body></html>', TODAY)).toBeNull()
      expect(readPage(id, '', TODAY)).toBeNull()
    }
  })
  it('keeps what it can when only a part of a page changed', () => {
    // The words over the next issue are gone; this issue is still there, with its double number.
    expect(read('jump', 'wsj', (html) => html.replaceAll('次号のジャンプ情報', '予告'))?.issues.wsj).toEqual({ issue: '2026-12-21', double: true })
    // A slip in the weekday: the day is not believed.
    expect(read('jumpsq', 'jumpsq', (html) => html.replace('1月4日（月）', '1月4日（木）'))).toBeNull()
  })
})

describe('MangaUpdates', () => {
  const json = (name: string): unknown => JSON.parse(file(`mangaupdates-${name}.json`))
  const onePiece = { names: ['One Piece'], native: 'ONE PIECE', country: 'JP', year: 1997 }

  it('reads a search, a work and its releases', () => {
    expect(readSearch(json('search-one-piece'))[0]).toEqual({ id: 55099564912, title: 'One Piece', type: 'Manga', year: 1997, hit: 'One Piece' })
    expect(readSeries(json('series-one-piece'))).toMatchObject({ id: 55099564912, url: 'https://www.mangaupdates.com/series/pb8uwds/one-piece', magazines: ['Shuukan Shounen Jump'], resting: false })
    expect(readReleases(json('releases-one-piece')).slice(0, 2)).toMatchObject([{ chapter: 1202, day: '2026-12-20', label: '1202' }, { chapter: 1201, day: '2026-12-06', label: '1201' }])
  })
  it('keeps what an entry says of an anime as it was written, with its lines', () => {
    const entry = json('series-one-piece') as { anime?: unknown }, animeOf = (anime: unknown) => readSeries({ ...entry, anime })?.anime
    expect(animeOf({ start: 'Vol 1, Chap 1', end: ' Vol 8, Chap 63 (S1)\nVol 16, Chap 137 (S2) ' })).toEqual({ start: 'Vol 1, Chap 1', end: 'Vol 8, Chap 63 (S1)\nVol 16, Chap 137 (S2)' })
    for (const nothing of [undefined, null, 'x', {}, { start: null, end: null }, { start: '', end: ' ' }]) expect(animeOf(nothing)).toBeNull()
  })
  it('reads the numbers people write, and side stories without one', () => {
    const rows = ['1202', '251-252', '81a', '10-10.6', 'Spin-Off 8', 'Extras', '', null].map((chapter) => ({ record: { chapter, release_date: '2026-12-01' } }))
    const read = readReleases({ results: [...rows, { record: { chapter: '5', release_date: '0000-00-00' } }] })
    expect(read.map(({ chapter, label }) => [chapter, label])).toEqual([[1202, '1202'], [252, '251-252'], [81, '81a'], [10.6, '10-10.6'], [null, 'Spin-Off 8'], [null, 'Extras']])
  })
  it('takes the volume for a season only where a work has seasons, and knows who brought a chapter', () => {
    const body = { results: [{ record: { chapter: '35', volume: '3', release_date: '2026-12-23', groups: [{ name: 'LINE Webtoon', group_id: 1 }, { name: '' }, 5] } }, { record: { chapter: '36', volume: 'S3', release_date: '2026-12-23' } }] }
    expect(readReleases(body, true)).toEqual([{ day: '2026-12-23', chapter: 35, season: 3, label: '35', groups: ['LINE Webtoon'] }, { day: '2026-12-23', chapter: 36, season: null, label: '36', groups: [] }])
    expect(readReleases(body).map(({ season }) => season)).toEqual([null, null])
  })
  it('knows a work that rests by the first word on its state', () => {
    expect(['25 Volumes (Hiatus)', '68 Chapters (Hiatus 31/01/2026)\nS1: 47 Chapters (Complete)', '3877 Chapters (Hiatus Since 2025.12.22)'].map(isResting)).toEqual([true, true, true])
    expect(['116 Volumes (Ongoing)', 'S1: 117 Chapters (Complete) 1~117\nS2: 6 Chapters (Ongoing)', '15 Volumes (Ongoing)\n13 Volumes (Hiatus)', ''].map(isResting)).toEqual([false, false, false, false])
  })
  it('takes an entry only when it is the work', () => {
    const entry = readSeries(json('series-one-piece'))!
    expect(isSameWork({ ...onePiece, native: 'ワンピース' }, entry)).toBe(true)
    // By our letters it needs the year too.
    expect(isSameWork(onePiece, entry)).toBe(true)
    expect(isSameWork({ ...onePiece, year: 2014 }, entry)).toBe(false)
    expect(isSameWork({ ...onePiece, native: 'ワンピース', country: 'KR' }, entry)).toBe(false)
    expect(isSameWork({ ...onePiece, native: 'ワンピース' }, { ...entry, type: 'Novel' })).toBe(false)
  })
  it('opens only pages of works', () => {
    expect([isUpdatesPage('https://www.mangaupdates.com/series/pb8uwds/one-piece'), isUpdatesPage('https://www.mangaupdates.com.evil.com/series/a'), isUpdatesPage('javascript:alert(1)')]).toEqual([true, false, false])
  })
  it('survives answers that are no answers', () => {
    for (const body of [null, 'x', [], { results: 'no' }, { results: [null, { record: 3 }] }]) {
      expect(readSearch(body)).toEqual([])
      expect(readReleases(body)).toEqual([])
      expect(readSeries(body)).toBeNull()
    }
  })
})
