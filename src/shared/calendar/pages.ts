/**
 * What the official pages say, read from their HTML: when the next issue comes, and which works have a day of their own.
 * Pure. A page that was rebuilt gives null: then the magazine's usual rhythm stands in, and the sentence says so.
 * The samples in tests/fixtures/calendar are cut from the pages of 24 December 2026.
 */
import { absentIn } from './absent'
import { MAGAZINES } from './magazine-list'
import type { IssueRead, Rhythm } from './magazines'
import { isDay, type Day, type Weekday } from './days'
import { nextOfLabel, readGangan, readLabel, readTonari, readZenon, withPlaces, type OwnDay, type OwnDays } from './lists'
import { nativeKey, nearDay, textsAfter, weekdayFrom, wordsOf } from './page-words'

export type PageId =
  | 'jump' | 'jumpsq' | 'ultrajump' | 'jumpplus' | 'comicdays' | 'smaga' | 'bmaga' | 'magapoke' | 'sunday' | 'gessan' | 'shogakukan' | 'spirits'
  | 'gfantasy' | 'biggangan' | 'joker' | 'gangan' | 'youngace' | 'compace' | 'shonenace' | 'kurage' | 'ichijinsha' | 'champion'
  | 'youngaceup' | 'apanta' | 'zenonplus' | 'tonari' | 'ganganonline'

/** The pages that may be read by a program: for each one robots.txt allows it, or there is none (24 December 2026). */
export const PAGES: Readonly<Record<PageId, { url: string; name: string }>> = {
  jump: { url: 'https://www.shonenjump.com/j/weeklyshonenjump/', name: 'Weekly Shonen Jump' },
  jumpsq: { url: 'https://jumpsq.shueisha.co.jp/sq/yokoku.html', name: 'Jump SQ.' },
  ultrajump: { url: 'https://ultra.shueisha.co.jp/', name: 'Ultra Jump' },
  jumpplus: { url: 'https://shonenjumpplus.com/series', name: 'Shonen Jump+' },
  comicdays: { url: 'https://comic-days.com/magazine', name: 'Comic Days' },
  smaga: { url: 'https://shonenmagazine.com/smaga/', name: 'Weekly Shonen Magazine' },
  bmaga: { url: 'https://shonenmagazine.com/bmaga/', name: 'Bessatsu Shonen Magazine' },
  magapoke: { url: 'https://pocket.shonenmagazine.com/series', name: 'Magazine Pocket' },
  sunday: { url: 'https://websunday.net/sunday/next/', name: 'Weekly Shonen Sunday' },
  gessan: { url: 'https://gekkansunday.net/gekkansunday/next/', name: 'Monthly Shonen Sunday' },
  shogakukan: { url: 'https://shogakukan-comic.jp/', name: 'Shogakukan Comic' },
  spirits: { url: 'https://bigcomicbros.net/spirits/', name: 'Big Comic Spirits' },
  gfantasy: { url: 'https://magazine.jp.square-enix.com/gfantasy/', name: 'Monthly G Fantasy' },
  biggangan: { url: 'https://magazine.jp.square-enix.com/biggangan/', name: 'Monthly Big Gangan' },
  joker: { url: 'https://magazine.jp.square-enix.com/joker/new/', name: 'Monthly Gangan Joker' },
  gangan: { url: 'https://magazine.jp.square-enix.com/gangan/', name: 'Monthly Shonen Gangan' },
  youngace: { url: 'https://web-ace.jp/youngace/', name: 'Young Ace' },
  compace: { url: 'https://web-ace.jp/compace/', name: 'Comp Ace' },
  shonenace: { url: 'https://web-ace.jp/shonenace/', name: 'Shonen Ace' },
  kurage: { url: 'https://kuragebunch.com/', name: 'Kurage Bunch' },
  ichijinsha: { url: 'https://www.ichijinsha.co.jp/', name: 'Ichijinsha' },
  champion: { url: 'https://magazines.akitashoten.co.jp/w-champion', name: 'Weekly Shonen Champion' },
  youngaceup: { url: 'https://comic-walker.com/label/youngaceup/serialization', name: 'Young Ace UP' },
  apanta: { url: 'https://comic-walker.com/label/apanta/serialization', name: 'Web Comic Apanta' },
  zenonplus: { url: 'https://comic-zenon.com/series', name: 'Zenon Plus' },
  tonari: { url: 'https://tonarinoyj.jp/series', name: 'Tonari no Young Jump' },
  ganganonline: { url: 'https://www.ganganonline.com/rensai', name: 'Gangan Online' }
}
/** These lists name no day at all, only where the page of each work is: read for works whose place is not known yet. */
export const ONLY_PLACES: ReadonlySet<PageId> = new Set(['tonari', 'ganganonline'])
export const isPageId = (value: unknown): value is PageId => typeof value === 'string' && Object.hasOwn(PAGES, value)

export type { OwnDay }
export interface PageRead {
  /** By the magazine's id. */
  issues: Record<string, IssueRead>
  /** By nativeKey of the work's name. */
  own: OwnDays
  /** The list goes on on this page. */
  more?: string
}

const isDouble = (number: string): boolean => /\d[・･,/+-]\d/.test(number)

/** "毎週水曜日", "毎月5日20日", "毎月12日", "第2第4金曜日": how often a magazine says it comes. */
export function rhythmIn(text: string): Rhythm | null {
  const weekly = /毎週 ?(.)曜/.exec(text)
  if (weekly) { const day = weekdayFrom(weekly[1]); return day && { weekly: day } }
  const nth = /第([1-5])(?:[・,と週]{0,2}第?([1-5]))?週? ?(.)曜/.exec(text)
  if (nth) {
    const day = weekdayFrom(nth[3])
    return day && { weekday: day, nth: [nth[1], nth[2]].filter(Boolean).map(Number) }
  }
  const monthly = /毎月 ?(\d{1,2})日(?:[・,と]?(\d{1,2})日)?/.exec(text)
  const days = monthly ? [monthly[1], monthly[2]].filter(Boolean).map(Number).filter((day) => day >= 1 && day <= 31) : []
  return days.length ? { monthly: days } : null
}

const byNative = new Map(MAGAZINES.flatMap((magazine) => (magazine.native && magazine.page ? [[`${magazine.page} ${nativeKey(magazine.native)}`, magazine.id] as const] : [])))
const idOf = (page: PageId, native: string): string | undefined => byNative.get(`${page} ${nativeKey(native)}`)

const only = (id: string, issue: IssueRead | null): Record<string, IssueRead> => (issue && (issue.issue || issue.next) ? { [id]: issue } : {})
const issue = (day: Day | null | undefined, more: Partial<IssueRead> = {}): IssueRead | null => (day ? { issue: day, ...more } : null)

/** Names under headings that stand for a weekday: each name belongs to the heading before it. */
function byWeekday(html: string, headings: { at: number; day: Weekday | null }[], mark: string): Record<string, OwnDay> {
  const own: Record<string, OwnDay> = {}
  let heading = -1
  for (const { at, text } of textsAfter(html, mark)) {
    while (heading + 1 < headings.length && headings[heading + 1].at < at) heading++
    const day = headings[heading]?.day
    const key = nativeKey(text)
    if (day && key && !own[key]) own[key] = { weekday: day }
  }
  return own
}

type Reader = (html: string, today: Day) => Partial<PageRead>

/**
 * "今号の週刊少年マガジン 2026年12月23日(水)発売 ... 次号の週刊少年マガジン 週刊少年マガジン 6号 01月06日(水)発売予定!": the two Shonen
 * Magazines have a page each, built alike. Between the two days stand all works that run in it, also the ones that rest in this
 * issue: those are named in a sentence of their own.
 */
const shonenMagazine = (id: string, name: string): Reader => (html, today) => {
  const words = wordsOf(html)
  const now = new RegExp(`今号の${name} \\d{4}年(\\d{1,2})月(\\d{1,2})日 ?\\((.)\\)発売`).exec(words)
  const next = new RegExp(`次号の${name} ${name} ?[\\d・･]{1,8}\\S{0,12}号 (\\d{1,2})月(\\d{1,2})日 ?\\((.)\\)発売`).exec(words)
  const [day, ahead] = [now && nearDay(now[1], now[2], today, now[3]), next && nearDay(next[1], next[2], today, next[3])]
  const list = html.indexOf('連載作品一覧')
  const works = list < 0 ? [] : [...textsAfter(html.slice(list), '<div class="name">')].map(({ text }) => text).filter(Boolean)
  const absent = now ? absentIn(words.slice(now.index).split(`次号の${name}`)[0]) : []
  return { issues: only(id, { ...(day ? { issue: day } : {}), ...(ahead ? { next: ahead } : {}), ...(works.length > 3 ? { works } : {}), ...(absent.length ? { absent } : {}) }) }
}

const READERS: Record<PageId, Reader> = {
  // "次号のジャンプ情報 2027年 5・6合併特大号 1/4(月)発売", and before it the issue in the shops with its works.
  jump(html, today) {
    const words = wordsOf(html)
    const now = /(\d{1,2})\/(\d{1,2})\((.)\)発売 \d{4}年 ?([\d・･]{1,8})\S{0,12}号/.exec(words)
    const next = /次号のジャンプ情報 (?:\d{4}年 ?)?[\d・･]{1,8}\S{0,12}号 (\d{1,2})\/(\d{1,2})\((.)\)発売/.exec(words)
    const works = [...textsAfter(html, 'c-lineupCard__title">')].map(({ text }) => text).filter(Boolean)
    const read: IssueRead = {}
    const [day, ahead] = [now && nearDay(now[1], now[2], today, now[3]), next && nearDay(next[1], next[2], today, next[3])]
    if (day) Object.assign(read, { issue: day, double: isDouble(now![4]) })
    if (ahead) read.next = ahead
    if (works.length > 4) read.works = works
    return { issues: only('wsj', read) }
  },
  // "ジャンプSQ.2月特大号 1月4日(月)発売!!", and in the menu the works that run in it: <a href="/rensai/worldtrigger/">
  jumpsq(html, today) {
    const next = /ジャンプSQ\. ?\d{1,2}月\S{0,12}号 (\d{1,2})月(\d{1,2})日\((.)\)発売/.exec(wordsOf(html))
    const day = next && nearDay(next[1], next[2], today, next[3])
    const works = [...new Set([...html.matchAll(/<a href="\/rensai\/[^"<>]{1,80}">([^<]{1,100})<\/a>/g)].map(([, name]) => wordsOf(name)))].filter(Boolean)
    return { issues: only('jumpsq', day ? { next: day, ...(works.length > 4 ? { works } : {}) } : null) }
  },
  // "2026年12月18日(金) ウルトラジャンプ2027年1月特大号発売!"
  ultrajump(html, today) {
    const now = /\d{4}年(\d{1,2})月(\d{1,2})日\((.)\) ウルトラジャンプ\d{4}年\d{1,2}月\S{0,12}号発売/.exec(wordsOf(html))
    return { issues: only('ultrajump', issue(now && nearDay(now[1], now[2], today, now[3]))) }
  },
  // <h2 class="series-list-date-week monday">, then the works of that day.
  jumpplus(html) {
    const headings = [...textsAfter(html, 'series-list-date-week ')].map(({ at }) => ({ at, day: weekdayFrom(/>(.)曜日</.exec(html.slice(at, at + 80))?.[1]) }))
    return { own: withPlaces(byWeekday(html, headings, 'series-list-title">'), html, 'series-list-title">', /\/(episode\/\d{5,30})"/g) }
  },
  // Thirteen magazines, each with its rhythm, its next day, and the last day of every work in it.
  comicdays(html) {
    const issues: Record<string, IssueRead> = {}
    const starts = [...html.matchAll(/<div id="([^"]{1,60})" class="barayomi-magazine /g)]
    starts.forEach((start, index) => {
      const id = idOf('comicdays', start[1])
      const part = html.slice(start.index, starts[index + 1]?.index)
      const next = /barayomi-magazine-next">[\s\S]{0,120}?<time datetime="(\d{4}-\d\d-\d\d)"/.exec(part)?.[1]
      if (!id || !isDay(next)) return
      const last: Record<string, Day> = {}
      for (const { at, text } of textsAfter(part, 'barayomi-magazine-series-title"><span>')) {
        const day = /datetime="(\d{4}-\d\d-\d\d)"/.exec(part.slice(Math.max(0, at - 260), at))?.[1]
        const key = nativeKey(text)
        if (isDay(day) && key && !(last[key] > day)) last[key] = day
      }
      const rhythm = rhythmIn(/barayomi-magazine-schedule">([^<]{1,40})</.exec(part)?.[1].normalize('NFKC') ?? '')
      issues[id] = { next, ...(rhythm ? { rhythm } : {}), ...(Object.keys(last).length ? { last } : {}) }
    })
    return { issues }
  },
  smaga: shonenMagazine('wsm', '週刊少年マガジン'),
  bmaga: shonenMagazine('bessatsumagazine', '別冊少年マガジン'),
  // <div id="thursday" ...>, then the works of that day. The day of the app, not of the paper magazine.
  magapoke(html) {
    const days = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']
    const headings = days.map((name, index) => ({ at: html.indexOf(`<div id="${name}"`), day: (index + 1) as Weekday })).filter(({ at }) => at >= 0).sort((a, b) => a.at - b.at)
    return { own: withPlaces(byWeekday(html, headings, 'c-series-item__ttl">'), html, 'c-series-item__ttl">', /"\/title\/(\d{1,8}\/episode\/\d{1,12})"/g) }
  },
  // "次号のサンデー 2027年 6 号 1月6日(水) 発売"
  sunday(html, today) {
    const next = /次号のサンデー (?:\d{4}年 ?)?[\d・･]{1,8} ?\S{0,12}号 (\d{1,2})月(\d{1,2})日\((.)\) ?発売/.exec(wordsOf(html))
    const day = next && nearDay(next[1], next[2], today, next[3])
    return { issues: only('sunday', day ? { next: day } : null) }
  },
  // "ゲッサン 2月号 1月12日(火)発売"
  gessan(html, today) {
    const next = /ゲッサン \d{1,2}月\S{0,8}号 (\d{1,2})月(\d{1,2})日\((.)\) ?発売/.exec(wordsOf(html))
    const day = next && nearDay(next[1], next[2], today, next[3])
    return { issues: only('gessan', day ? { next: day } : null) }
  },
  // "月刊サンデーGX 毎月19日発売 12/18最新号", one after the other for all magazines of the house. Before each name stands the link to its issue.
  shogakukan(html, today) {
    const issues: Record<string, IssueRead> = {}
    const headings = [...textsAfter(html, '<h3>', 200)]
    headings.forEach(({ at, text }, index) => {
      const id = idOf('shogakukan', text)
      if (!id || issues[id]) return
      const part = wordsOf(html.slice(at, headings[index + 1]?.at ?? at + 1200))
      const day = /(\d{1,2})\/(\d{1,2})最新号/.exec(part)
      const rhythm = rhythmIn(part)
      const code = [...html.slice(Math.max(0, at - 700), at).matchAll(/"\/magazine\?cd=(\d{6,14})"/g)].at(-1)?.[1]
      Object.assign(issues, only(id, issue(day && nearDay(day[1], day[2], today), { ...(rhythm ? { rhythm } : {}), ...(code ? { code } : {}) })))
    })
    return { issues }
  },
  // "2026年12月21日発売 ビッグコミックスピリッツ第3・4合併号": the page of the house names no double issue, this one does.
  spirits(html, today) {
    const now = /\d{4}年(\d{1,2})月(\d{1,2})日発売 ビッグコミックスピリッツ第([\d・･]{1,8})\S{0,8}号/.exec(wordsOf(html))
    return { issues: only('spirits', issue(now && nearDay(now[1], now[2], today), { double: !!now && isDouble(now[3]) })) }
  },
  // "2026/12/18 月刊「Gファンタジー」1月号本日発売!"
  gfantasy(html, today) {
    const now = /\d{4}\/(\d{1,2})\/(\d{1,2}) 月刊\S?Gファンタジー\S?\d{1,2}月\S{0,8}号本日発売/.exec(wordsOf(html))
    return { issues: only('gfantasy', issue(now && nearDay(now[1], now[2], today))) }
  },
  // "ビッグガンガン 2026年vol.12 11月25日発売!"
  biggangan(html, today) {
    const now = /\d{4}年 ?vol\. ?\d{1,2} (\d{1,2})月(\d{1,2})日発売/i.exec(wordsOf(html))
    return { issues: only('biggangan', issue(now && nearDay(now[1], now[2], today))) }
  },
  // "ガンガンJOKER 2027年1月号(12月22日発売) ... ※今月号の「ヴァニタスの手記」は休載いたします。次回予告 ガンガンJOKER 2027年2月号(1月22日発売)"
  joker(html, today) {
    const words = wordsOf(html)
    const [now, next] = [...words.matchAll(/(次回予告 )?ガンガンJOKER \d{4}年\d{1,2}月\S{0,8}号 ?\((\d{1,2})月(\d{1,2})日発売\)/g)]
      .reduce<(RegExpExecArray | null)[]>((found, one) => { found[one[1] ? 1 : 0] ??= one; return found }, [null, null])
    const [day, ahead] = [now && nearDay(now[2], now[3], today), next && nearDay(next[2], next[3], today)]
    const absent = now ? absentIn(words.slice(now.index).split('次回予告')[0]) : []
    return { issues: only('joker', { ...(day ? { issue: day } : {}), ...(ahead ? { next: ahead } : {}), ...(absent.length ? { absent } : {}) }) }
  },
  // "少年ガンガン 1月号 12月11日発売!"
  gangan(html, today) {
    const now = /少年ガンガン \d{1,2}月\S{0,8}号 (\d{1,2})月(\d{1,2})日発売/.exec(wordsOf(html))
    return { issues: only('gangan', issue(now && nearDay(now[1], now[2], today))) }
  },
  youngace: (html, today) => ({ issues: only('youngace', issue(aceDay(html, today))) }),
  compace: (html, today) => ({ issues: only('compace', issue(aceDay(html, today))) }),
  shonenace: (html, today) => ({ issues: only('shonenace', issue(aceDay(html, today))) }),
  // The one page that prints the next day of each WORK: "極主夫道 ... 次回 : 01月15日".
  kurage(html, today) {
    const own: Record<string, OwnDay> = {}
    const names = [...textsAfter(html, '<h4>')]
    let name = -1
    for (const { at } of textsAfter(html, 'future-episode">')) {
      while (name + 1 < names.length && names[name + 1].at < at) name++
      const said = /(\d{1,2})月(\d{1,2})日/.exec(html.slice(at, at + 160))
      const next = said && nearDay(said[1], said[2], today)
      const key = nativeKey(names[name]?.text ?? '')
      // "火曜と金曜正午に更新中": it changes at noon, not when the day begins.
      if (next && key && !own[key]) own[key] = { next, hour: 12 }
    }
    return { own }
  },
  // "<h2>コミック百合姫</h2> ... 2027年2月号12月17日発売! ... 毎月18日発売 次号は1/18(月)!"
  ichijinsha(html, today) {
    const issues: Record<string, IssueRead> = {}
    const headings = [...textsAfter(html, '<h2>', 60)]
    headings.forEach(({ at, text }, index) => {
      const id = idOf('ichijinsha', text)
      if (!id) return
      const part = wordsOf(html.slice(at, headings[index + 1]?.at ?? at + 3000))
      const [now, next] = [/(\d{1,2})月(\d{1,2})日発売/.exec(part), /次号は(\d{1,2})\/(\d{1,2})\((.)\)/.exec(part)]
      const [day, ahead] = [now && nearDay(now[1], now[2], today), next && nearDay(next[1], next[2], today, next[3])]
      Object.assign(issues, only(id, { ...(day ? { issue: day } : {}), ...(ahead ? { next: ahead } : {}) }))
    })
    return { issues }
  },
  // "新年No.4+5 表紙 最新号 12/24 (木) 発売!"
  champion(html, today) {
    const now = /No\. ?(\d{1,2}(?:\+\d{1,2})?) 表紙 最新号 (\d{1,2})\/(\d{1,2}) ?\( ?(.) ?\) ?発売/.exec(wordsOf(html))
    return { issues: only('champion', issue(now && nearDay(now[2], now[3], today, now[4]), { double: !!now && isDouble(now[1]) })) }
  },
  youngaceup: (html) => ({ own: readLabel(html), more: nextOfLabel(html, PAGES.youngaceup.url) }),
  apanta: (html) => ({ own: readLabel(html), more: nextOfLabel(html, PAGES.apanta.url) }),
  zenonplus: (html) => ({ own: readZenon(html) }),
  tonari: (html) => ({ own: readTonari(html) }),
  ganganonline: (html) => ({ own: readGangan(html) })
}
/** "発売日: 2026 年 12 月 4 日" */
const aceDay = (html: string, today: Day): Day | null => {
  const now = /発売日: ?\d{4} ?年 ?(\d{1,2}) ?月 ?(\d{1,2}) ?日/.exec(wordsOf(html))
  return now && nearDay(now[1], now[2], today)
}

/** What a page says on this day. Null when nothing was recognised on it: the page was rebuilt, or it is an error page. */
export function readPage(id: PageId, html: string, today: Day): PageRead | null {
  const { issues = {}, own = {}, more } = READERS[id](html, today)
  return Object.keys(issues).length || Object.keys(own).length ? { issues, own, ...(more ? { more } : {}) } : null
}
