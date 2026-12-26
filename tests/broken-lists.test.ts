/** Lists are written by strangers too: a page that is broken must not keep the reader of cards busy (see broken-pages.test.ts). */
import { describe, expect, it } from 'vitest'
import { readCards } from '../src/main/sources/cards'
import { mostReadOn, partUnder } from '../src/main/sources/list-pages'
import { readPageData } from '../src/main/sources/page-data'
import { worksInMap } from '../src/main/sources/site-map'
import { findWorks } from '../src/main/sources/structure'

const LIST = 'https://some-site.com/manga/'
const readList = (html: string): void => {
  findWorks(html, LIST, 'manga/*'); readCards(html, LIST, 'manga/*', { now: 0 }); mostReadOn(html, LIST); readPageData(html, 0); partUnder(html, 'Work')
}
/** The time the processor needed, in ms. */
const took = (work: () => void): number => { const start = process.cpuUsage(); work(); const { user, system } = process.cpuUsage(start); return (user + system) / 1000 }
const QUICK = 1500
const many = (count: number, piece: (index: number) => string): string => Array.from({ length: count }, (_, index) => piece(index)).join('')

describe('a broken map is read quickly', () => {
  it.each<[string, string]>([
    ['an address that is nothing but blanks', `<urlset><url><loc>${' '.repeat(6_000)}<x></url></urlset>`],
    ['a picture that is nothing but blanks', `<urlset><url><loc>https://some-site.com/manga/a/</loc><image:loc>${'\n'.repeat(6_000)}<x></url></urlset>`],
    ['entries that are never closed', '<url><loc>https://some-site.com/manga/a/'.repeat(60_000)]
  ])('%s', (_name, xml) => {
    expect(took(() => worksInMap(xml, 'https://some-site.com/manga-sitemap.xml', 'manga/*'))).toBeLessThan(QUICK)
  })
})

describe('a broken list is read quickly', () => {
  it.each<[string, string]>([
    ['tags that are never closed', '<a '.repeat(100_000)],
    ['works whose links are never closed', many(30_000, (index) => `<a href="/manga/work-${index}/">`)],
    ['one work whose links are never closed', '<a href="/manga/work/">'.repeat(20_000)],
    ['the same with a picture and a name in each', many(30_000, (index) => `<a href="/manga/work-${index}/"><img src="/c/${index}.jpg"><h3>Work ${index}</h3>`)],
    ['works with their chapters in boxes that are never closed', many(5_000, (index) => `<div class="genres"><a href="/manga/work-${index}/">Work ${index}</a><span class="type">Manhwa</span><a href="/manga/work-${index}/chapter-1/">Chapter 1</a><i>2 days ago</i>`)],
    ['a whole catalog on one page', many(5_000, (index) => `<div><div><a href="/manga/work-${index}/"><img src="/c/${index}.jpg"></a><h3><a href="/manga/work-${index}/">Work ${index}</a></h3><a href="/genre/a/">Action</a><a href="/manga/work-${index}/chapter-1/">Chapter 1</a><i>2 days ago</i></div></div>`)],
    ['thousands of boxes in each other', `${'<div class="sidebar">'.repeat(50_000)}<a href="/manga/x/">X</a>`],
    ['headings that are never closed', '<h2>Work'.repeat(60_000)],
    ['data that never ends', `<script id="__NEXT_DATA__">${'{"a":['.repeat(60_000)}`]
  ])('%s', (_name, html) => {
    expect(took(() => readList(html))).toBeLessThan(QUICK)
  })
})
