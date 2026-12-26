import { describe, expect, it } from 'vitest'
import { readCards } from '../src/main/sources/cards'
import { findDetails, findWorks, linkPattern } from '../src/main/sources/structure'

/* Every site and every name in here is made up. */

const HOME = 'https://paper-moon.example'
const NOW = Date.parse('2026-12-25T20:00:00Z')
const patternOf = (path: string): string | null => linkPattern(new URL(path, HOME))

describe('the number of a work in its address', () => {
  it('can have letters in it', () => {
    expect(['/series/01J76XYEV8D84PT66XXN4NVKCW/a-quiet-road', '/series/3f2a1b9c-0d4e-4f6a-8b7c-9d0e1f2a3b4c/a-quiet-road', '/series/AY3x935D/a-quiet-road', '/series/02pm61g8/a-quiet-road', '/series/b7K5/a-quiet-road', '/series/27/a-quiet-road'].map(patternOf))
      .toEqual(Array(6).fill('series/#/*'))
  })
  it('is no word with a digit behind it', () => {
    expect(['/manga2/a-road', '/top10/a-road', '/en/a-road', '/3d2y/a-road', '/tower-of-2/a-road'].map(patternOf)).toEqual(['manga2/*', 'top10/*', 'en/*', '3d2y/*', 'tower-of-2/*'])
  })
  it('makes one family of works, whose cards are found', () => {
    const card = (id: string, slug: string): string => `<article><a href="/series/${id}/${slug}"><picture><source srcset="/c/small/${id}.webp" width="200"><img src="/c/${id}.jpg" alt="${slug} cover"></picture></a><a href="/chapters/${id}X"><div>${slug}</div><span>Chapter 240</span><time datetime="2026-12-25T19:03:54.086Z">x</time></a></article>`
    const html = ['01J76XYEV8D84PT66XXN4NVKCW', '01KAV3E7678T04K9FS3R9BGB5K', '01MAQ2694AZ0Q749KRFPY6QF72', '01J76XY7E9FNDZ1DBBM6PBJPFK'].map((id, index) => card(id, `Road ${'ABCD'[index]}`)).join('')
    const found = findWorks(html, `${HOME}/`)!
    expect([found.pattern, found.works.map((work) => work.title)]).toEqual(['series/#/*', ['Road A', 'Road B', 'Road C', 'Road D']])
    const cards = readCards(html, `${HOME}/`, found.pattern, { now: NOW })
    expect([...cards.values()].map(({ latestChapter, latestAt }) => [latestChapter, latestAt])).toEqual(Array(4).fill(['Chapter 240', Date.parse('2026-12-25T19:03:54.086Z')]))
  })
})

describe('what a card says', () => {
  const says = (inside: string, zone?: string) => readCards(`<div><a href="/works/road/"><img src="/r.jpg" alt="Road"></a>${inside}</div><div><a href="/works/sea/"><img src="/s.jpg" alt="Sea"></a></div>`, `${HOME}/`, 'works/*', { now: NOW, zone }).get('paper-moon.example/works/road')

  it('the surest of the times in a row counts, not the first one', () => {
    const row = '<div class="meta"><span><a href="/works/road/73/">73</a></span></div><div class="on"><span class="all"><span class="moment">2026-12-25 20:26:56</span><span class="views"><i class="fa fa-eye"></i> 94</span></span></div>'
    expect(says(row, '+03:00')).toMatchObject({ latestChapter: 'Chapter 73', latestAt: Date.parse('2026-12-25T17:26:56Z') })
    expect(says(row, '+03:00')).not.toHaveProperty('latestBy')
  })
  it('its genres stand behind a label, in words of their own', () => {
    expect(says('<section><strong>Tag(s): </strong><span>Action,</span> <span>Slice of Life,</span> <span>Drama</span></section>')?.genres).toEqual(['Action', 'Slice of Life', 'Drama'])
    expect(says('<div class="card__genres"><span class="card__genres-label">التصنيفات</span><span class="card__genres-list"><span>أكشن</span><span aria-hidden="true"> · </span><span>خيال علمي</span></span></div>')?.genres).toEqual(['أكشن', 'خيال علمي'])
  })
  it('a mark without a letter, or the name of the site, is no genre', () => {
    expect(says('<div class="genres"><a href="/genre/full/">100%</a> <a href="/genre/own/">Paper-Moon</a> <a href="/genre/action/">Action</a></div>')?.genres).toEqual(['Action'])
  })
  it('a line that names the kind means it, also when it says manga; a badge that does is on everything', () => {
    expect(says('<div><strong>Type:</strong> <span>Manhwa</span></div>')?.kind).toBe('manhwa')
    expect(says('<div><strong>Type:</strong> <span>Manga</span></div>')?.kind).toBe('manga')
    expect(says('<div><strong>Type:</strong> <span>OEL</span></div>')?.kind).toBe('comic')
    expect(says('<span class="badge">Manga</span>')?.kind).toBeUndefined()
  })
  it('its mark for adults can be a picture that only says so when it is pointed at', () => {
    expect(says('<span class="tooltip" data-tip="Adult Content"><svg></svg></span>')?.adult).toBe(true)
    expect(says('<span title="18+"><svg></svg></span>')?.adult).toBe(true)
    expect(says('<span class="tooltip" data-tip="Adult cats"><svg></svg></span>')?.adult).toBeUndefined()
  })
})

describe('the page of a work', () => {
  it('has no genre without a letter, and none called like the site', () => {
    const html = '<h1>Road</h1><div class="genres-content"><a href="/genre/full/">100%</a>, <a href="/genre/own/">paper-moon</a>, <a href="/genre/action/">Action</a></div>'
    expect(findDetails(html, `${HOME}/works/road/`).genres).toEqual(['Action'])
  })
})
