/**
 * Pages are written by strangers and read in the main process, which also serves
 * every picture and every click: a broken page must never keep it busy. Each page
 * here took the reader of 1.9.3 between 2 and 90 seconds.
 */
import { describe, expect, it } from 'vitest'
import { PAGES, readPage, type PageId } from '../src/shared/calendar/pages'
import { checkSite } from '../src/main/sources/detect-site'
import { stripTags } from '../src/main/sources/base'
import { byTag, parseHtml, textOf } from '../src/main/sources/html-tree'
import { imageAddresses } from '../src/main/sources/script-images'
import { chapterListPages, findChapters, findDetails, findSearchForm, findWorks, readPages } from '../src/main/sources/structure'

const WORK = 'https://some-site.com/manga/one-piece/'
const readEverything = (html: string): void => {
  findWorks(html, 'https://some-site.com/'); findChapters(html, WORK); findDetails(html, WORK)
  readPages(html, `${WORK}chapter-1/`); chapterListPages(html, WORK); findSearchForm(html, WORK)
}
const took = (work: () => void): number => { const start = performance.now(); work(); return performance.now() - start }
/** Far above what any of these needs (a few ms), far below what they needed before. */
const QUICK = 1500

describe('a broken page is read quickly', () => {
  const slashes = (count: number) => Array.from({ length: count }, (_, index) => `a${index}`).join('/')
  it.each<[string, string]>([
    ['one address with many slashes in a script', `<script>window.token = "https://cdn.example.com/${slashes(40)}"</script>`],
    ['tags that are never closed', '<a '.repeat(100_000)],
    ['comments that are never closed', '<!--'.repeat(100_000)],
    ['quotes that are never closed', `<a "'<b '" `.repeat(40_000)],
    ['thousands of boxes in each other', `${'<div>'.repeat(50_000)}<img src="/a.jpg">${'</div>'.repeat(50_000)}`],
    ['ends without beginnings', `${'<div>'.repeat(400)}${'</b>'.repeat(200_000)}`],
    ['a row of digits without end', `<h1>One Piece</h1><a href="/manga/one-piece/chapter-1/">${'1'.repeat(200_000)}</a>`],
    ['a list handed over that never ends', 'ts_reader.run({'.repeat(60_000)],
    ['a title full of spaces', `<meta property="og:title" content="a${' '.repeat(200_000)}b"><h1>x</h1>`],
    ['thousands of pictures in one box', `<div>${Array.from({ length: 20_000 }, (_, index) => `<img src="https://c.com/1/${index}.jpg">`).join('')}</div>`],
    ['chapters whose links are never closed', Array.from({ length: 12_000 }, (_, index) => `<a href="/manga/one-piece/chapter-${index}/"><span class="sr-only">Chapter</span> ${index}`).join('')],
    ['works whose links are never closed', Array.from({ length: 30_000 }, (_, index) => `<a href="/manga/work-${index}/">`).join('')],
    ['the same with a picture and a name in each', Array.from({ length: 30_000 }, (_, index) => `<a href="/manga/work-${index}/"><img src="/c/${index}.jpg"><h3>Work ${index}</h3>`).join('')],
    ['pictures in boxes that are never closed', Array.from({ length: 20_000 }, (_, index) => `<div><img src="/p/${index}.jpg">`).join('')],
    ['summaries within summaries', `${'<div class="summary">'.repeat(500)}${'word '.repeat(200_000)}`]
  ])('%s', (_name, html) => {
    expect(took(() => readEverything(html))).toBeLessThan(QUICK)
  })
  it.each<[string, string]>([
    ['tags that are never closed', '<h3>'.repeat(100_000)],
    ['comments that are never closed', '<!--'.repeat(100_000)],
    ['scripts that are never closed', '<script>'.repeat(100_000)],
    ['the words before a day, over and over', '次号のジャンプ情報 '.repeat(20_000) + '1'.repeat(200_000)],
    ['days without end', '1/4(月)発売 2027年 5・6'.repeat(20_000)],
    ['magazines that are never closed', '<div id="アフタヌーン" class="barayomi-magazine x"><li class="barayomi-magazine-next">'.repeat(10_000)],
    ['works without a day', '<h2 class="series-list-date-week monday">月曜日'.repeat(5_000) + 'series-list-title">a'.repeat(20_000)],
    ['names without a day', '<h4>a</h4>'.repeat(20_000) + '<div class="future-episode">'.repeat(20_000)]
  ])('also on the calendar: %s', (_name, html) => {
    expect(took(() => { for (const id of Object.keys(PAGES) as PageId[]) readPage(id, html, '2026-12-24') })).toBeLessThan(QUICK * 2)
  })
  it('also where only text is wanted', () => expect(took(() => stripTags('<'.repeat(200_000)))).toBeLessThan(QUICK))
  it('also while a new site is looked at', async () => {
    const page = `<html><body>${'<link '.repeat(30_000)}${'<script '.repeat(30_000)}`
    const start = performance.now()
    await checkSite('some-site.com', { fetch: async () => new Response(page), minIntervalMs: 0, maxRetries: 0, backoffMs: 0 })
    expect(performance.now() - start).toBeLessThan(QUICK * 2)
  })
})

describe('what a broken page still gives', () => {
  it('a stray quote costs one tag, not the rest of the page', () => {
    const root = parseHtml(`<div title='You've read it' class='x'><a href="/1">one</a></div><p>it's <a href="/2">two</a></p>`)
    expect(byTag(root, 'a').map((link) => link.attrs.href)).toEqual(['/1', '/2'])
    expect(root.children).toHaveLength(2)
  })
  it('a tag that is never closed is text, and the next one counts', () => {
    const root = parseHtml('5 < 6 <a <b class="x">bold</b>')
    expect(byTag(root, 'b')[0].attrs.class).toBe('x')
    expect(textOf(root)).toBe('5 < 6 <a bold')
  })
  it('very deep boxes end up side by side, with everything in them', () => {
    const root = parseHtml(`${'<div>'.repeat(3000)}<i>deep</i>${'</div>'.repeat(3000)}<b>after</b>`)
    expect(byTag(root, 'div')).toHaveLength(3000)
    expect(textOf(root)).toBe('deep after')
    expect(root.children.at(-1)).toMatchObject({ tag: 'b' })
  })
  it('finds the end of a script whatever letters stand before it', () => {
    // "İ" grows to two letters in lower case, which used to shift every place after it.
    const root = parseHtml(`<p>${'İ'.repeat(50)}</p><script>let a = 1</script><p>after</p>`)
    expect(byTag(root, 'script')[0].children).toEqual(['let a = 1'])
    expect(byTag(root, 'p')).toHaveLength(2)
  })
  it('several texts at once are whole, not cut by their place in the list', () => {
    expect(byTag(parseHtml('<h1>One Piece</h1><h1>Two Pieces</h1>'), 'h1').map(textOf)).toEqual(['One Piece', 'Two Pieces'])
  })
  it('words for screen readers are no part of a chapter, unless there are no others', () => {
    const row = (number: number, inside: string) => `<li><a href="/manga/one-piece/chapter-${number}/">${inside}</a></li>`
    const rows = `<ul>${row(3, '<span class="sr-only">Chapter 3 of 3</span>Chapter 3')}${row(2, '<span class="visually-hidden">Row 9</span>Chapter 2')}${row(1, '<span class="sr-only">Chapter 1</span>')}</ul>`
    expect(findChapters(rows, WORK).map((chapter) => [chapter.number, chapter.title])).toEqual([[3, 'Chapter 3'], [2, 'Chapter 2'], [1, 'Chapter 1']])
  })
  it('a name after a long indentation is still the name', () => {
    const rows = [2, 1].map((number) => `<li><a href="/manga/one-piece/chapter-${number}/">\n${' '.repeat(900)}Chapter ${number}\n${' '.repeat(900)}3 days ago</a></li>`).join('')
    expect(findChapters(rows, WORK).map((chapter) => [chapter.number, chapter.dateText])).toEqual([[2, '3 days ago'], [1, '3 days ago']])
  })
})

describe('picture addresses in a script', () => {
  it('keeps the address to its last picture ending, with what follows the "?"', () => {
    expect(imageAddresses(String.raw`a="https:\/\/c.com\/a\/1.jpg",b='https://c.com/2.webp?w=(100)&v=2', c="https://c.com/3.png/thumb"`))
      .toEqual(['https://c.com/a/1.jpg', 'https://c.com/2.webp?w=(100)&v=2', 'https://c.com/3.png'])
  })
  it('leaves out addresses of anything else', () => expect(imageAddresses('go("https://c.com/a/b/c/d?x=1"); see https://c.com/page')).toEqual([]))
})
