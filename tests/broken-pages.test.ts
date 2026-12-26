/**
 * Pages are written by strangers and read in the main process, which also serves
 * every picture and every click: a broken page must never keep it busy. Each page
 * here took the reader of 1.9.3 between 2 and 90 seconds.
 */
import { describe, expect, it } from 'vitest'
import { PAGES, readPage, type PageId } from '../src/shared/calendar/pages'
import { FEED_READS, readFeed } from '../src/shared/calendar/work-pages'
import { textUpTo } from '../src/main/read-up-to'
import { checkSite } from '../src/main/sources/detect-site'
import { createSourceConnectors } from '../src/main/sources'
import { stripTags } from '../src/main/sources/base'
import { byTag, parseHtml, textOf } from '../src/main/sources/html-tree'
import { withoutUnclosedTags } from '../src/main/sources/unclosed-tags'
import { blocksOf } from '../src/main/sources/novel-text'
import { imageAddresses } from '../src/main/sources/script-images'
import { chapterListPages, findChapters, findDetails, findSearchForm, findWorks, readPages } from '../src/main/sources/structure'

const WORK = 'https://some-site.com/manga/one-piece/'
/** A whole page with 30,000 works: what it takes on this computer, however slow, is the measure for the broken ones. */
const WHOLE = Array.from({ length: 30_000 }, (_, index) => `<div><a href="/manga/work-${index}/"><img src="/c/${index}.jpg"><h3>Work ${index}</h3></a></div>`).join('')
const readEverything = (html: string): void => {
  findWorks(html, 'https://some-site.com/'); findChapters(html, WORK); findDetails(html, WORK)
  readPages(html, `${WORK}chapter-1/`); chapterListPages(html, WORK); findSearchForm(html, WORK)
}
/** The time the processor needed, in ms: how long it took by the clock also says how busy the computer is with other things. */
const took = (work: () => void): number => { const start = process.cpuUsage(); work(); const { user, system } = process.cpuUsage(start); return (user + system) / 1000 }
/** Far above what any of these needs (a few ms), far below what they needed before. */
const QUICK = Math.max(1500, 3 * took(() => readEverything(WHOLE)))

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
  it.each<[string, string]>([
    ['items that are never closed', '<item>'.repeat(150_000)],
    ['ends without beginnings', '</item>'.repeat(150_000)],
    ['items without end, and one end', `${'<item>'.repeat(150_000)}</item>`],
    ['an item as long as the whole feed', `<item><title>${'a'.repeat(900_000)}</item>`.repeat(2)]
  ])('also a feed of one work: %s', (_name, xml) => {
    expect(took(() => { for (const site of ['jumpplus', 'tonari'] as const) readFeed(site, xml) })).toBeLessThan(QUICK)
  })
  it.each([0, 5, 7])('also an answer that arrives in pieces and has only %i of the items that would be enough', async (items) => {
    const bytes = new TextEncoder().encode('</item>'.repeat(items) + 'a'.repeat(3_000_000))
    const pieces = new ReadableStream({ start(controller) { for (let at = 0; at < bytes.length; at += 32_768) controller.enqueue(bytes.slice(at, at + 32_768)); controller.close() } })
    const start = performance.now()
    expect(await textUpTo(new Response(pieces), 4_000_000, FEED_READS)).toHaveLength(bytes.length)
    expect(performance.now() - start).toBeLessThan(QUICK)
  })
  it.each<[string, string]>([
    ['in one line that never ends', 'some more words <i>'.repeat(60_000)],
    ['that is marked over and over', '<b>x</b> y '.repeat(60_000)]
  ])('also the text of a novel %s', (_name, html) => {
    const holder = parseHtml(html)
    expect(took(() => blocksOf(holder, { url: WORK }))).toBeLessThan(QUICK)
  })
  it('also where only text is wanted', () => expect(took(() => stripTags('<'.repeat(200_000)))).toBeLessThan(QUICK))
  it('also while a new site is looked at', async () => {
    const page = `<html><body>${'<link '.repeat(30_000)}${'<script '.repeat(30_000)}`
    const start = performance.now()
    await checkSite('some-site.com', { fetch: async () => new Response(page), minIntervalMs: 0, maxRetries: 0, backoffMs: 0 })
    expect(performance.now() - start).toBeLessThan(QUICK * 2)
  })
})

describe('the built-in sites, which are read by patterns', () => {
  let page = ''
  const connectors = createSourceConnectors({ fetch: async () => new Response(page, { headers: { 'content-type': 'text/html' } }), minIntervalMs: 0, backoffMs: 0, maxRetries: 0, sleep: async () => {} })
  it.each([
    '<img', '<meta', '<link rel="preload"', '<h1', '<h1<a>', '<h1>', '<a', '<a href="', '<a href="/chapters/1">', '<a href="/series/x/y">', '<article ', '<article class="kol-ledger__entry">', '<div class="post-title">',
    '<div class="chapter-item">', '<strong>Type:</strong>', '<li class="kol-series-chapter">', '<p class="kol-series-dossier__byline">', '<span class="chapter-release-date">', 'x<a>'
  ])('%s, over and over and never closed', async (mark) => {
    for (const ending of ['', '>', '</html>']) for (const connector of connectors) {
      const path = WORKS[connector.info.id]
      if (!path) continue
      page = mark.repeat(Math.ceil(60_000 / mark.length)) + ending
      const url = connector.info.baseUrl + path
      const chapter = `${url.replace(/\/$/, '')}/chapter-1`
      const reads: (() => Promise<unknown> | undefined)[] = [() => connector.details(url), () => connector.chapterPages(chapter), () => connector.browse(1), () => connector.search('one piece'), () => connector.novelChapter?.(chapter)]
      const start = performance.now()
      // What it says of such a page does not matter here.
      for (const read of reads) await Promise.resolve().then(read).catch(() => null)
      expect([connector.info.id, performance.now() - start < QUICK]).toEqual([connector.info.id, true])
    }
  })
  it('a page that is whole is read as it is, whatever it leaves open', () => {
    const page = `<html><head><meta charset="utf-8"><link rel="icon" href="/x"><script>${'for(let i=0;i<a.length;i++)if(i<b)x=1;'.repeat(40)}</script></head><body>
      <h1>One <b>Piece</b></h1>${'<p>A paragraph that is left open, as HTML allows.'.repeat(2000)}<ul>${'<li>A row<br>of two lines'.repeat(2000)}</ul>
      ${'<div data-tip="<b>bold</b>"><a href="/x">I <3 you</a></div>'.repeat(90)}<div><div>${'<img src="/1.jpg">'.repeat(3000)}</div></body></html>`
    expect(withoutUnclosedTags(page)).toBe(page)
    const json = JSON.stringify({ posts: Array.from({ length: 500 }, () => ({ title: 'a < b', content: '<p>One<p>Two' })) })
    expect(withoutUnclosedTags(json)).toBe(json)
    const rows = JSON.stringify({ html: '<li class="kol-series-chapter"><a href="/?p=1"><span>1</span> <strong>The bridge</strong></a></li>'.repeat(500) }).replaceAll('</', '<\\/')
    expect(rows).toContain('<\\/a>')
    expect(withoutUnclosedTags(rows)).toBe(rows)
  })
  it('of a broken one only what never ends is taken out, and nothing moves', () => {
    const page = `<h1>One Piece</h1>${'<a '.repeat(500)}<img src="/1.jpg">${'<article>'.repeat(500)}<p>end`
    const read = withoutUnclosedTags(page)
    expect(read).toHaveLength(page.length)
    expect([read.includes('<h1>One Piece</h1>'), read.includes('<img src="/1.jpg">'), read.includes('<p>end'), read.includes('<a '), read.includes('<article>')]).toEqual([true, true, true, false, false])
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
