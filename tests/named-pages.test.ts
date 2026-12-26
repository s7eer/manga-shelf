import { describe, expect, it } from 'vitest'
import { readPages } from '../src/main/sources/structure'

const CHAPTER = 'https://some-site.com/manga/a-road/chapter/7'
const names = (count: number, chapter = 7): string[] => Array.from({ length: count }, (_, index) => `/storage/chapters/${chapter}/pages/${index + 1}.webp?ver=17${index}`)
/** What a site made with Next.js sends along: JSON in the words of a script. */
const pushed = (data: object): string => `<script>self.__next_f.push([1,${JSON.stringify(`8:["$","$L1a",null,${JSON.stringify(data)}]`)}])</script>`
const drawn = (urls: string[]): string => `<div class="reader">${urls.map((url) => `<img src="${url}" alt="" class="page-img">`).join('')}</div>`
const cdn = (name: string): string => `https://cdn.some-site.com${name.replace('/storage', '')}`

describe('a chapter that draws two pages and names all of them in its data', () => {
  it('is read whole, at the addresses the page itself uses', () => {
    const all = names(5)
    const found = readPages(drawn(all.slice(0, 2).map(cdn)) + pushed({ chapter: { id: 7, pages: all }, nextChapter: '8' }), CHAPTER)
    expect(found.images).toEqual(all.map(cdn))
    expect(found.partial).toBe(false)
  })
  it('knows the sizes where the data has them for every page', () => {
    const all = names(3)
    const sizes = [[1008, 1050], [1387, 1920], [1066, 1600]].map(([width, height], group) => ({ width, height, group }))
    const page = (page_meta: object[]): string => drawn([cdn(all[0])]) + pushed({ chapter: { pages: all, page_sources: { local: all, ftp: [] }, page_meta } })
    expect(readPages(page(sizes), CHAPTER).sizes).toEqual([{ width: 1008, height: 1050 }, { width: 1387, height: 1920 }, { width: 1066, height: 1600 }])
    expect(readPages(page(sizes.slice(1)), CHAPTER).sizes).toEqual([null, null, null])
  })
  it('takes the list that begins with a page it shows: others belong to other chapters', () => {
    const all = names(4)
    const page = drawn(all.slice(0, 2).map(cdn)) + pushed({ next: { pages: names(9, 8) }, chapter: { pages: all } })
    expect(readPages(page, CHAPTER).images).toEqual(all.map(cdn))
    // None of them is this chapter's.
    expect(readPages(drawn(all.slice(0, 2).map(cdn)) + pushed({ next: { pages: names(9, 8) } }), CHAPTER).images).toHaveLength(2)
  })
  it('takes whole addresses as they are, also in lists of objects', () => {
    const all = Array.from({ length: 4 }, (_, index) => `https://img.other.net/x${index * 7}/p.jpg?a=1&b=${index}`)
    expect(readPages(drawn(all.slice(0, 2)) + `<script>window.data={"images":${JSON.stringify(all.map((url, order) => ({ url, order }))).replace(/\//g, '\\/').replace(/&/g, '\\u0026')}}</script>`, CHAPTER).images).toEqual(all)
  })
  it('a page that shows them all is read as it stands', () => {
    const all = names(6).map(cdn)
    expect(readPages(drawn(all) + pushed({ chapter: { pages: names(6).slice(0, 3) } }), CHAPTER).images).toEqual(all)
  })
})
