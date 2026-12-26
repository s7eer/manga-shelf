import { describe, expect, it } from 'vitest'
import { address } from '../src/main/sources/addresses'
import { chapterPieces, nextPieces, pagePieces, templateOf } from '../src/main/sources/page-pieces'

/* Every site and every name in here is made up. */

const HOME = 'https://paper-moon.example'
const WORK = `${HOME}/series/01J76XYEV8D84PT66XXN4NVKCW/a-quiet-road`
const CHAPTER = `${HOME}/chapters/01MAJY1X7QN3VZ30GEGRJKBJZH`

describe('pieces of a page that come from an address of their own', () => {
  it('a button brings the whole list of chapters', () => {
    const page = `<button hx-post="/series/01J76XYEV8D84PT66XXN4NVKCW/subscribe">Subscribe</button><div id="chapter-list"><a href="/chapters/01MAJY1X7QN3VZ30GEGRJKBJZH">Chapter 9</a></div>
      <button hx-get="${HOME}/series/01J76XYEV8D84PT66XXN4NVKCW/all" hx-target="#chapter-list">Show all chapters</button><button hx-get="/comments/01J76XYEV8D84PT66XXN4NVKCW?of=chapters">Comments</button><button data-hx-get="https://elsewhere.example/chapters">x</button>`
    expect(chapterPieces(page, WORK)).toEqual([`${HOME}/series/01J76XYEV8D84PT66XXN4NVKCW/all`])
  })
  it('or a frame that fills itself with it', () => {
    expect(chapterPieces(`<turbo-frame id="chapters" src="${WORK}/chapters"></turbo-frame><turbo-frame id="ads" src="/ads/7"></turbo-frame>`, WORK)).toEqual([`${WORK}/chapters`])
    expect(chapterPieces('<h1>A Quiet Road</h1><a href="/chapters">Chapters</a>', WORK)).toEqual([])
  })
  it('the pages of a chapter are named in an element, or only in a script', () => {
    expect(pagePieces(`<section hx-get="/chapters/01MAJY1X7QN3VZ30GEGRJKBJZH/images?style=strip" hx-trigger="load"></section><button hx-get="/chapters/01MAJY1X7QN3VZ30GEGRJKBJZH/report">Report</button>`, CHAPTER)).toEqual([`${CHAPTER}/images?style=strip`])
    expect(pagePieces(`<section id="pages"></section><script>htmx.ajax('GET', "${CHAPTER}/images?is_prev=False", { target: el }); fetch("${CHAPTER}/report")</script>`, CHAPTER)).toEqual([`${CHAPTER}/images?is_prev=False`])
    expect(pagePieces(`<script>load("https:\\/\\/paper-moon.example\\/chapters\\/01MAJY1X7QN3VZ30GEGRJKBJZH\\/pages")</script>`, CHAPTER)).toEqual([`${CHAPTER}/pages`])
    expect(pagePieces('<script>x="https://elsewhere.example/chapters/01MAJY1X7QN3VZ30GEGRJKBJZH/images"</script>', CHAPTER)).toEqual([])
  })
  it('a list goes on behind a button', () => {
    expect(nextPieces(`<button hx-get="${HOME}/latest/2" hx-swap="outerHTML">View more</button><button hx-get="/hot?by=views">Hot</button><button hx-get="/recent/2">View more</button>`, `${HOME}/`)).toEqual(['/latest/{n}', '/recent/{n}'])
    expect(nextPieces('<div hx-get="/works?sort=new&page=2" hx-trigger="revealed"></div>', `${HOME}/`)).toEqual(['/works?sort=new&page={n}'])
  })
})

describe('what an address has of the work it was found on', () => {
  it('becomes a place for that of any other', () => {
    const cases: [string, string, string][] = [
      [`${HOME}/series/01J76XYEV8D84PT66XXN4NVKCW/all`, WORK, '/series/{2}/all'], [`${CHAPTER}/images?is_prev=False`, CHAPTER, '{url}/images?is_prev=False'], [`${WORK}/ajax/chapters/`, `${WORK}/`, '{url}/ajax/chapters/'],
      [`https://api.paper-moon.example/works/a-quiet-road/chapters`, WORK, 'https://api.{host}/works/{3}/chapters'], [`${HOME}/list?work=01J76XYEV8D84PT66XXN4NVKCW`, WORK, '/list?work={2}']
    ]
    for (const [found, url, template] of cases) {
      expect(templateOf(found, url, HOME)).toBe(template)
      expect(address(template, HOME, { url })).toBe(found)
    }
  })
  it('is not known where nothing in it is about the work', () => {
    expect(templateOf(`${HOME}/chapters/all`, WORK, HOME)).toBeNull()
    expect(templateOf('https://elsewhere.example/series/01J76XYEV8D84PT66XXN4NVKCW', WORK, HOME)).toBeNull()
  })
})
