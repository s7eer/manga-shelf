/** What the window asks about a work that is open, and by what its chapters are known. */
import { describe, expect, it } from 'vitest'
import type { AniListMetadata } from '../src/shared/anilist'
import { chaptersIn, questionFor, titleOf } from '../src/shared/anime-question'
import type { SourceMangaDetails } from '../src/shared/sources'
import type { Series } from '../src/shared/types'

const ENTRY = { id: 101517, title: 'Jujutsu Kaisen', romaji: 'Jujutsu Kaisen', english: 'JUJUTSU KAISEN', native: '呪術廻戦', synonyms: ['Sorcery Fight'], startYear: 2018, more: { country: 'JP' } } as unknown as AniListMetadata
const PLACE = 'https://site.example/manga/jujutsu-kaisen/'
const series = (change: Partial<Series> = {}): Series => ({
  id: 'a', title: 'Jujutsu Kaisen', rootPath: 'D:/Manga/Jujutsu Kaisen', volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1,
  chapters: [1, 2, 2.5, Number.NaN, 3].map((number, index) => ({ key: `k${index}`, number, label: Number.isNaN(number) ? 'Extra' : `Chapter ${number}`, file: `ch${index}.cbz`, variants: [] })), ...change
})
const web = (change: Partial<Series> = {}): Series => series({
  rootPath: PLACE, web: { sourceId: 'paper-moon', url: PLACE, title: 'Jujutsu Kaisen S2', thumbnail: null, shelved: true, checkedAt: 1 },
  chapters: [{ key: '1', number: 1, label: 'Chapter 1', file: `${PLACE}1/`, variants: [] }], ...change
})
const site = (change: Partial<SourceMangaDetails> = {}): SourceMangaDetails => ({
  sourceId: 'paper-moon', url: PLACE, title: 'جوجوتسو كايسن', thumbnail: null, latestChapter: null, description: null, author: null, artist: null, genres: [], status: 'unknown', kind: 'manga', names: ['呪術廻戦'],
  chapters: [12, 11, 10].map((number) => ({ url: `${PLACE}${number}/`, title: String(number), number, dateText: null })), ...change
})

describe('the question', () => {
  it('has the entry of a work that is linked, and every name it goes by', () => {
    expect(questionFor({ series: series({ anilist: ENTRY, aliases: ['JJK'] }) })).toEqual({
      title: 'Jujutsu Kaisen', names: ['Jujutsu Kaisen', 'JJK'], kind: null, last: 3,
      entry: { id: 101517, title: 'Jujutsu Kaisen', romaji: 'Jujutsu Kaisen', native: '呪術廻戦', names: ['JUJUTSU KAISEN', 'Sorcery Fight'], country: 'JP', year: 2018 }
    })
  })
  it('looks for a work with an Arabic name by the one in its address', () => {
    expect(questionFor({ site: site() })).toEqual({ title: 'jujutsu kaisen', names: ['جوجوتسو كايسن', '呪術廻戦'], kind: 'manga', last: 12, entry: null })
    // The same one while its site has not answered yet: it is asked about once.
    expect(questionFor({ series: web({ title: 'جوجوتسو كايسن' }), site: null })?.title).toBe('jujutsu kaisen')
  })
  it('says what kind it is only when somebody has said so', () =>
    expect([questionFor({ series: series({ workKind: { kind: 'manhwa', from: 'you' } }), site: site() })?.kind, questionFor({ series: series(), site: site() })?.kind, questionFor({ series: series() })?.kind]).toEqual(['manhwa', 'manga', null]))
  it('is not asked for a novel, and not without a work', () => {
    const text = series().chapters.map((chapter) => ({ ...chapter, kind: 'text' as const }))
    expect([questionFor({}), questionFor({ series: null, site: null }), questionFor({ site: site({ kind: 'novel' }) }), questionFor({ series: series({ workKind: { kind: 'novel', from: 'site' } }) }), questionFor({ series: series({ chapters: text }) })]).toEqual([null, null, null, null, null])
  })
})

describe('the chapters', () => {
  it('of the library go by their keys, and those of a site by their addresses, the oldest first', () => {
    expect(chaptersIn({ series: series() }).map(({ id, number }) => [id, number])).toEqual([['k0', 1], ['k1', 2], ['k2', 2.5], ['k3', null], ['k4', 3]])
    expect(chaptersIn({ series: web(), site: site() }).map(({ id }) => id)).toEqual([`${PLACE}10/`, `${PLACE}11/`, `${PLACE}12/`])
  })
  it('go by their addresses in a reader of a site also before the site has answered, or when it never does', () => {
    expect(chaptersIn({ series: web(), site: null }).map(({ id }) => id)).toEqual([`${PLACE}1/`])
    // On the page of the library the same work has its keys.
    expect(chaptersIn({ series: web() }).map(({ id }) => id)).toEqual(['1'])
  })
  it('stand under the name their site gives the work', () => expect([titleOf({ series: web() }), titleOf({ series: web(), site: site({ title: 'Another' }) }), titleOf({ series: series() }), titleOf({})]).toEqual(['Jujutsu Kaisen S2', 'Another', 'Jujutsu Kaisen', '']))
})
