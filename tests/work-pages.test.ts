import { describe, expect, it } from 'vitest'
import { readCards } from '../src/main/sources/cards'
import { findChapters, findDetails, findWorks } from '../src/main/sources/structure'

/* Every site and every name in here is made up. */

const HOME = 'https://paper-moon.example'
const NOW = Date.parse('2026-12-25T20:00:00Z')
const STORY = 'A bridge keeper finds a road that is on no map, and every night it is a little longer than before.'

describe('the page of a work', () => {
  const read = (body: string, head = '') => findDetails(`<html><head>${head}</head><body><h1>A Quiet Road</h1>${body}</body></html>`, `${HOME}/works/a-quiet-road`)

  it('has its story behind a word that says so, where no box is called that', () => {
    const advert = '<meta name="description" content="Read A Quiet Road online for free at Paper Moon">'
    expect(read(`<ul><li><strong>Description</strong><p class="pre-wrap">${STORY}</p></li></ul>`, advert).description).toBe(STORY)
    expect(read(`<h2>القصة</h2><div>${STORY}</div>`).description).toBe(STORY)
    // A heading over a list of links is not followed by a story.
    expect(read('<strong>Summary</strong><div><a href="/a">Every chapter of the first season</a> <a href="/b">Every chapter of the second</a></div>', advert).description).toBe('Read A Quiet Road online for free at Paper Moon')
  })
  it('loses the button that unfolds its story', () => {
    expect(read(`<div class="synopsis">${STORY} <a href="#">◀ المزيد</a></div>`).description).toBe(STORY)
    expect(read(`<div class="synopsis">${STORY.slice(0, -1)} المزيد</div>`).description).toBe(`${STORY.slice(0, -1)} المزيد`)
  })
  it('names everybody who wrote it', () => {
    const by = (name: string): string => `<span><a href="/search?author=${name}">${name}</a>,</span>`
    expect(read(`<li><strong>Author(s): </strong>${by('Mara')}${by('Ilias')}</li><li><a href="/search?author=x">Somebody else</a></li>`).author).toBe('Mara, Ilias')
    expect(read('<p><span>بقلم</span> <a href="/writer/mara">مارا</a></p>').author).toBe('مارا')
    // "Writers' Road" is a work.
    expect(read('<p>The writer rests.</p><a href="/works/writers-road">Writers Road</a>').author).toBeNull()
  })
  it('shows its own cover, also when the site gives out its logo for everything', () => {
    const logo = `<meta property="og:image" content="${HOME}/up/logo.png">`
    const cover = '<img src="/up/road.jpg" alt="A Quiet Road">'
    expect(read(`<img src="/up/logo-300x300.png" alt="">${cover}`, logo).cover).toBe(`${HOME}/up/road.jpg`)
    // The large one, of which the page has a copy.
    expect(read('<img src="/up/road-193x278.jpg" alt="A Quiet Road">', `<meta property="og:image" content="${HOME}/up/road.jpg">`).cover).toBe(`${HOME}/up/road.jpg`)
    expect(read('', logo).cover).toBe(`${HOME}/up/logo.png`)
  })
})

describe('a list of works', () => {
  const card = (slug: string, name: string, inside = `<img src="/c/${slug}.jpg" alt="${name}">`): string => `<article><a class="card__cover" href="/works/${slug}">${inside}</a><h3><a class="card__name" href="/works/${slug}">${name}</a></h3></article>`
  it('keeps a work without a cover that stands in the same kind of card', () => {
    const page = `${card('a', 'Road')}${card('b', 'Sea')}${card('c', 'Hill')}${card('d', 'Tower', '<img src="/default.jpg" alt="Tower">')}<footer><a href="/works/all">All works</a></footer>`
    expect(findWorks(page, `${HOME}/works`, 'works/*')?.works.map(({ title, cover }) => [title, cover])).toEqual([['Road', `${HOME}/c/a.jpg`], ['Sea', `${HOME}/c/b.jpg`], ['Hill', `${HOME}/c/c.jpg`], ['Tower', null]])
  })
  it('calls a work by the name of its picture, without the ribbon over it', () => {
    const page = ['Road', 'Sea', 'Hill'].map((name) => `<a href="/works/${name}"><div>Official</div><div><img src="/c/${name}.jpg" alt="${name} cover"><div>${name}</div></div></a>`).join('')
    expect(findWorks(page, `${HOME}/works`, 'works/*')?.works.map(({ title }) => title)).toEqual(['Road', 'Sea', 'Hill'])
  })
  const says = (inside: string) => readCards(`<article>${inside}</article><article><a href="/works/z"><img src="/z.jpg" alt="Z"></a></article>`, `${HOME}/latest`, 'works/*', { now: NOW }).get('paper-moon.example/works/no-8')
  it('knows the chapter of a card that is one link, in the words of the work', () => {
    const icon = '<img src="/i.svg" alt="">'
    const link = (counted: string): string => `<a href="/works/no-8"><picture><source><img src="/8.jpg" alt="Tower No. 8 cover"></picture></a><a href="/chapters/01MAQ0B7CYRF2GEQE3A590M2K5"><div><div>Tower No. 8</div></div><div>${icon}<span>${counted}</span></div><div>${icon}<time datetime="2026-12-25T16:25:33Z">2026-12-25T16:25:33Z</time></div></a>`
    expect(says(link('Miracle 165'))).toEqual({ latestChapter: 'Miracle 165', latestAt: Date.parse('2026-12-25T16:25:33Z') })
    expect(says(link('S2- Episode 72'))?.latestChapter).toBe('Chapter 72')
    expect(says(link('Notice'))?.latestChapter).toBeUndefined()
  })
  it('sees a mark for adults that is a drawing with a few words behind it', () => {
    const drawing = `<svg>${'<g><path></path></g>'.repeat(6)}</svg>`
    expect(says(`<a href="/works/no-8"><img src="/8.jpg" alt="Tower"></a><span data-tip="Adult Content">${drawing}</span>`)).toEqual({ adult: true })
    expect(says(`<a href="/works/no-8"><img src="/8.jpg" alt="Tower"></a><span data-tip="Official Translation">${drawing}</span>`)).toEqual({})
  })
})

describe('a row of a chapter', () => {
  const row = (number: string, name: string): string => `<li><a href="/works/road/x${number}"><span class="row__number"><b class="sr-only">فصل ${number}</b><i title="${number}">${number}</i></span><span class="row__title">${name}</span></a></li>`
  const titles = (html: string) => findChapters(html, `${HOME}/works/road`).map(({ number, title }) => [number, title])
  it('says its number and its name apart: another number in the name is none of the chapter', () => {
    expect(titles(row('92', 'فصل جانبي 1: الجسر (الجزء 2)') + row('54', 'قصة مجموعة من المغامرين 2 (الجزء 2)') + row('53', 'الفصل رقم 53')))
      .toEqual([[92, 'Chapter 92 - فصل جانبي 1: الجسر (الجزء 2)'], [54, 'Chapter 54 - قصة مجموعة من المغامرين 2 (الجزء 2)'], [53, 'Chapter 53']])
  })
  it('has a time, and how often it was read is no part of it', () => {
    expect(findChapters('<div><a href="/works/road/7">Chapter 7</a><span><i>منذ يومين</i></span><span><i class="eye"></i> 99</span></div>', `${HOME}/works/road`)[0].dateText).toBe('منذ يومين')
  })
})
