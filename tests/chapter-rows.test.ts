import { describe, expect, it } from 'vitest'
import { address } from '../src/main/sources/addresses'
import { readCards } from '../src/main/sources/cards'
import { newestFirst, newestOf, withSpecialsInPlace } from '../src/main/sources/extras'
import { findChapters } from '../src/main/sources/structure'
import type { SourceChapter } from '../src/shared/sources'

/* Every site and every name in here is made up. */

const HOME = 'https://paper-moon.example'
const WORK = `${HOME}/series/01J76XYEV8D84PT66XXN4NVKCW/a-quiet-road`
const row = (id: string, name: string, time = '2026-12-24T02:28:33.143Z'): string => `<div><a href="/chapters/${id}" class="flex"><span class="me-2"><img src="/badge.svg" alt=""></span><span class="grow"><span>${name}</span><span class="flex" x-show="last === 1"><span class="hidden md:inline">Last Read</span></span></span><time datetime="${time}">${time}</time></a><input type="checkbox" value="${id}"></div>`
const id = (index: number): string => `01MAJY1X7QCH${index}VZ30GEGRJKBJZH`

describe('a list of chapters that stands alone', () => {
  const read = (names: string[]) => findChapters(names.map((name, index) => row(id(index + 4), name)).join(''), `${HOME}/series/01J76XYEV8D84PT66XXN4NVKCW/all`, WORK, { alone: true })

  it('is read whole, though no address in it speaks of the work', () => {
    const found = read(['Chapter 12.5', 'Chapter 12', 'Side Story 2', 'Volume 6', 'Chapter 11 - The Bridge'])
    expect(found.map(({ number, title }) => [number, title])).toEqual([[12.5, 'Chapter 12.5'], [12, 'Chapter 12'], [null, 'Side Story 2'], [null, 'Volume 6'], [11, 'Chapter 11 - The Bridge']])
    // "CH4" is a piece of the signs in its address, and no number.
    expect(found[0]).toEqual({ url: `${HOME}/chapters/${id(4)}`, title: 'Chapter 12.5', number: 12.5, dateText: '2026-12-24T02:28:33.143Z' })
  })
  it('counts in its own way where no name in it has the usual word', () => {
    expect(read(['Mission 12', 'Mission 11', 'Extra', 'Mission 10', 'Mission 9']).map(({ number, title }) => [number, title])).toEqual([[12, 'Mission 12'], [11, 'Mission 11'], [null, 'Extra'], [10, 'Mission 10'], [9, 'Mission 9']])
    expect(read(['Hello,Abyss 12', 'Hello,Abyss 11']).map(({ number }) => number)).toEqual([12, 11])
    expect(read(['# 3', '# 2', '# 1']).map(({ number }) => number)).toEqual([3, 2, 1])
  })
  it('says the season where the site counts anew', () => {
    expect(read(['S2- Episode 2', 'S2- Episode 1', 'Episode 80', 'Episode 79']).map(({ number, title }) => [number, title])).toEqual([[2, 'S2 - Chapter 2'], [1, 'S2 - Chapter 1'], [80, 'Chapter 80'], [79, 'Chapter 79']])
  })
  it('has no word in its names that stands in every row', () => {
    const rows = [5, 4, 3, 2, 1].map((number) => `<a href="/chapters/${id(number)}"><b>Chapter ${number}${number === 2 ? ' - Read Me' : ''}</b><i>Read me</i></a>`).join('')
    expect(findChapters(rows, `${HOME}/series/01J76XYEV8D84PT66XXN4NVKCW/all`, WORK, { alone: true }).map(({ title }) => title)).toEqual(['Chapter 5', 'Chapter 4', 'Chapter 3', 'Chapter 2 - Read Me', 'Chapter 1'])
  })
  it('has nothing of what stands around it', () => {
    expect(findChapters(`<a href="${WORK}">A Quiet Road</a><a href="#top">Up</a>${row(id(1), 'Chapter 1')}<a href="/series/01J76XYEV8D84PT66XXN4NVKCW/all?page=2">2</a>`, `${HOME}/series/01J76XYEV8D84PT66XXN4NVKCW/all`, WORK, { alone: true }).map(({ title }) => title)).toEqual(['Chapter 1'])
  })
})

describe('a row whose parts have names', () => {
  const work = `${HOME}/series/silver/`
  const line = (number: string, name: string, key: string): string => `<li class="list-chapter" data-id="${key}"><label><input type="checkbox"></label><a class="list-chapter__link" href="${HOME}/x7qsilverz9-${key}/"><span class="list-chapter__number" dir="ltr"><span class="screen-reader-text">فصل ${number}</span><span aria-hidden="true">${number}</span></span>
    <span class="list-chapter__title"><span title="${name}">${name}</span></span><span class="list-chapter__meta"><span class="list-chapter__volume">المجلد 3</span> <span class="list-chapter__views" aria-label="المشاهدات 2"><svg></svg><span class="list-chapter__views-count">2</span></span><time class="list-chapter__date" datetime="2026-12-25T20:35:14+02:00">25/12/2026</time></span></a></li>`
  const page = `<h1>طريق الفضة</h1><ul>${line('110', 'انسحاب (الجزء 3)', '311006')}${line('109', 'الفصل الخامس: الجسر', '310853')}${line('108', '—', '310767')}</ul>`

  it('says each of them, and how often it was read is no part of its name', () => {
    expect(findChapters(page, work)).toEqual([
      { url: `${HOME}/x7qsilverz9-311006/`, title: 'Chapter 110 - انسحاب (الجزء 3)', number: 110, dateText: '2026-12-25T20:35:14+02:00', volume: 'المجلد 3' },
      { url: `${HOME}/x7qsilverz9-310853/`, title: 'Chapter 109 - الفصل الخامس: الجسر', number: 109, dateText: '2026-12-25T20:35:14+02:00', volume: 'المجلد 3' },
      { url: `${HOME}/x7qsilverz9-310767/`, title: 'Chapter 108', number: 108, dateText: '2026-12-25T20:35:14+02:00', volume: 'المجلد 3' }
    ])
  })
  it('can have an address that stays, where the one it shows does not', () => {
    const at = (said: (name: string) => string | null): string | null => address('/?p={@data-id}', HOME, { url: work, said })
    expect(findChapters(page, work, work, { at }).map(({ url }) => url)).toEqual([311006, 310853, 310767].map((key) => `${HOME}/?p=${key}`))
    // A button without that number is no row of the list.
    expect(findChapters(`<a href="/x7qsilverz9-1/">الفصل 1</a>${page}`, work, work, { at })).toHaveLength(3)
  })
})

describe('a chapter on a card', () => {
  it('is known by its sign, or by what its element is called', () => {
    const card = (inside: string): string => `<article><a href="/works/road/"><img src="/r.jpg" alt="Road"></a><h3><a href="/works/road/">Road</a></h3><ul>${inside}</ul></article><article><a href="/works/sea/"><img src="/s.jpg" alt="Sea"></a></article>`
    const says = (inside: string) => readCards(card(inside), `${HOME}/`, 'works/*', { now: Date.parse('2026-12-25T20:00:00Z') }).get('paper-moon.example/works/road')
    const time = '<time datetime="2026-12-25T18:35:14+00:00">منذ 43 دقيقة</time>'
    expect(says(`<li><a class="card__chapter-link" href="/x7qroadz9-311006/"><span>#110</span><span>انسحاب (الجزء 3)</span>${time}</a></li><li><a href="/x7qroadz9-310853/"><span>#109</span></a></li>`)).toEqual({ latestChapter: 'Chapter 110', latestAt: Date.parse('2026-12-25T18:35:14Z') })
    expect(says(`<li class="chapter-row"><a href="/x7qroadz9-311006/" data-chapter-id="311006"><span>110</span> انسحاب</a>${time}</li>`)).toMatchObject({ latestChapter: 'Chapter 110' })
    expect(says('<li><a href="/user/7">7 readers</a></li>')).toEqual({})
  })
})

describe('the order of a list', () => {
  const plain = (number: number, name = `Chapter ${number}`): string => `<a href="/works/road/${number}">${name}</a>`
  const read = (html: string) => findChapters(html, `${HOME}/works/road`)
  it('is that of its rows, whatever buttons stand over it', () => {
    expect(read(`${plain(1, 'Start reading')}${plain(4, 'Read the newest')}${[4, 3, 2, 1].map((n) => plain(n)).join('')}`).map(({ number }) => number)).toEqual([4, 3, 2, 1])
    // A page with nothing but such buttons keeps them.
    expect(read(`${plain(1, 'Start reading')}${plain(40, 'Read the newest')}`).map(({ number }) => number)).toEqual([1, 40])
  })
  const chapter = (number: number | null, title: string, dateText: string | null = null): SourceChapter => ({ url: `${HOME}/${title}`, title, number, dateText })
  const titles = (list: SourceChapter[]) => list.map(({ title }) => title)
  it('begins with the newest, and what has no number stays beside the chapter it came after', () => {
    const list = [chapter(1, 'a'), chapter(2, 'b'), chapter(null, 'extra'), chapter(3, 'c'), chapter(4, 'd'), chapter(5, 'e')]
    expect(titles(newestFirst(list))).toEqual(['e', 'd', 'c', 'extra', 'b', 'a'])
    expect(titles(newestFirst([...list].reverse()))).toEqual(['e', 'd', 'c', 'extra', 'b', 'a'])
    expect(titles(newestFirst([list[4], list[5], list[3], list[2], list[1], list[0]]))).toEqual(['e', 'd', 'c', 'extra', 'b', 'a'])
  })
  it('is that of the site where every season begins with chapter 1', () => {
    const list = [chapter(2, 'S2 - Chapter 2'), chapter(1, 'S2 - Chapter 1'), chapter(3, 'Chapter 3'), chapter(2, 'Chapter 2'), chapter(1, 'Chapter 1')]
    expect(titles(newestFirst(list))).toEqual(titles(list))
    // "Season" in one name begins none.
    expect(titles(newestFirst([chapter(1, 'Chapter 1'), chapter(3, 'Chapter 3 - Season 2 of rain'), chapter(2, 'Chapter 2')]))).toEqual(['Chapter 3 - Season 2 of rain', 'Chapter 2', 'Chapter 1'])
  })
  it('of a novel puts extras where they came out, when the site has them behind all others', () => {
    const day = (n: number) => `2026-12-${String(n).padStart(2, '0')}T00:00:00Z`
    const list = [chapter(3, 'c', day(20)), chapter(2, 'b', day(10)), chapter(1, 'a', day(1)), chapter(null, 'extra', day(12)), chapter(null, 'old', '2020-01-01'), chapter(null, 'مقدمة', '2020-01-01')]
    expect(titles(withSpecialsInPlace(list))).toEqual(['old', 'c', 'extra', 'b', 'a', 'مقدمة'])
    expect(newestOf(withSpecialsInPlace(list))?.title).toBe('c')
    // They stand somewhere else already, or say no day: then the site knows better.
    const mixed = [list[0], list[3], list[1], list[2]]
    expect(withSpecialsInPlace(mixed)).toBe(mixed)
    expect(titles(withSpecialsInPlace([...list.slice(0, 3), chapter(null, 'extra')]))).toEqual(['c', 'b', 'a', 'extra'])
  })
})
