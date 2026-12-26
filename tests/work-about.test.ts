import { describe, expect, it } from 'vitest'
import type { AniListMedia } from '../src/shared/anilist'
import { factsOf, makersOf, searchable } from '../src/renderer/src/sites/work-about'

const media = (extra: Partial<AniListMedia>): AniListMedia => ({
  id: 1, title: 'A', romaji: null, english: null, native: null, synonyms: [], description: null, genres: [], tags: [], staff: [], startYear: null, status: null,
  chapters: null, volumes: null, averageScore: null, siteUrl: 'https://anilist.co/manga/1', coverUrl: null, format: 'MANGA', ...extra
})

describe('what AniList knows of a found work', () => {
  it('is asked by a name it understands', () => {
    expect(searchable(['سولو ليفلينج', '나 혼자만 레벨업', 'Solo Leveling'])).toBe('Solo Leveling')
    expect(searchable(['سولو ليفلينج', '나 혼자만 레벨업'])).toBe('나 혼자만 레벨업')
    expect(searchable(['ملحمة سليل الخوف'])).toBeUndefined()
  })
  it('names who wrote and who drew it, and leaves out where the text is from', () => {
    const facts = factsOf(media({ description: 'A boy leaves home.\n\n(Source: Somebody)', staff: [{ role: 'Story', name: 'Ada' }, { role: 'Art', name: 'Ben' }, { role: 'Assistant', name: 'Cy' }], status: 'FINISHED', startYear: 2018, chapters: 201 }))
    expect(facts).toEqual({ art: null, cover: null, story: 'A boy leaves home.', by: 'Ada and Ben', since: 2018, ended: true, chapters: 201 })
    expect(factsOf(media({ staff: [{ role: 'Story & Art', name: 'Ada' }] })).by).toBe('Ada')
    expect(factsOf(media({ description: '(Source: Somebody)' })).story).toBeNull()
  })
  it('one name is enough where one person did both', () => expect([makersOf('Ada', 'Ada'), makersOf(' Ada ', null), makersOf(null, 'Ben'), makersOf(null, null)]).toEqual(['Ada', 'Ada', 'Ben', null]))
})
