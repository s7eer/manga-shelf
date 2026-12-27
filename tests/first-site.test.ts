import { describe, expect, it } from 'vitest'
import type { SiteCheck, SiteDefinition } from '../src/shared/sites'
import type { SourceInfo } from '../src/shared/sources'
import { chapterOf, EMPTY, factsOf, LONGEST, nameLines, standing, STEPS } from '../src/renderer/src/sites/first-site-words'
import { missingSiteWords, removedSiteWords } from '../src/renderer/src/sites/list-words'
import { hostOf, sourceName } from '../src/renderer/src/sites/names'

const SITE: SiteDefinition = { id: 'custom:paper-moon.example', name: 'Paper Moon', baseUrl: 'https://paper-moon.example', language: 'en', recipe: { render: [], works: 'series/*', list: '/', search: '/?s={q}' } }
const found = (more: Partial<SiteCheck> = {}): SiteCheck => ({ ok: true, site: SITE, works: [], pageWidth: 1100, ...more })

describe('the page before the first site', () => {
  it('lights up step by step', () => {
    expect(standing({})).toEqual({ says: ['Opening', 'the site'], slices: ['is-now', '', '', '', ''] })
    expect(standing({ open: 'ok', works: 'running' })).toEqual({ says: ['Finding', 'series'], slices: ['is-done', 'is-now', '', '', ''] })
    // Between two steps nothing runs: the next one is meant.
    expect(standing({ open: 'ok', works: 'ok' }).slices).toEqual(['is-done', 'is-done', 'is-now', '', ''])
    expect(standing({ open: 'ok', works: 'ok', search: 'missing', chapters: 'running' }).slices).toEqual(['is-done', 'is-done', '', 'is-now', ''])
  })
  it('stops where it did not go on', () => {
    expect(standing({ open: 'failed' }, 'unreachable')).toEqual({ says: ['No', 'answer'], slices: ['is-stop', '', '', '', ''] })
    expect(standing({ open: 'ok', works: 'ok', search: 'missing', chapters: 'failed' }, 'no-chapters')).toEqual({ says: ['No chapters', 'found'], slices: ['is-done', 'is-done', '', 'is-stop', ''] })
    // Nobody was asked: what is wrong is the address.
    expect(standing({}, 'bad-address')).toEqual({ says: ['Not an', 'address'], slices: ['is-stop', '', '', '', ''] })
    expect(standing({ open: 'failed' }, 'certificate')).toEqual({ says: ['Wrong', 'certificate'], slices: ['is-stop', '', '', '', ''] })
  })
  it('sets a long name smaller, on at most three lines', () => {
    expect(nameLines('Paper Moon')).toMatchObject({ lines: ['Paper', 'Moon'], size: 1 })
    for (const name of ['Tin', 'Letters From The Northern Harbour Reading Room', 'Thequickbrownfoxjumpsoverthelazydog', 'مكتبة الميناء القديم للروايات المترجمة']) {
      const { lines, size } = nameLines(name)
      expect(lines.length).toBeLessThanOrEqual(3)
      expect(size).toBeLessThanOrEqual(1)
      expect(size).toBeGreaterThan(0)
    }
    expect(LONGEST).toBeGreaterThan(0)
    expect([EMPTY.length, STEPS.length]).toEqual([2, 5])
  })
  it('says what one should know before a site is added', () => {
    expect(factsOf(found())).toBe('Sharp pages, English')
    expect(factsOf(found({ pageWidth: 700, gaps: true, partly: true, site: { ...SITE, language: 'ar', recipe: { ...SITE.recipe, search: null } } }))).toBe('Good pages, Arabic. It has no search. Some chapters are missing from its lists. Some of its chapters did not open.')
    expect(factsOf(found({ novels: true }))).toBe('Novels, English')
    expect(factsOf({ ok: false, works: [], problem: 'no-works' })).toBe('')
  })
  it('names the last chapter of a work without its title', () => {
    expect(['Chapter 16 - The harbour', 'Chapter 16: The harbour', 'Chapter 16', null].map((latestChapter) => chapterOf({ title: 'A', cover: '', latestChapter }))).toEqual(['Chapter 16', 'Chapter 16', 'Chapter 16', ''])
  })
})

describe('a site that is not here', () => {
  const source: SourceInfo = { id: 'custom:paper-moon.example', name: 'Paper Moon', language: 'en', baseUrl: 'https://paper-moon.example' } as SourceInfo
  it('goes by its address, and never by a bare id', () => {
    expect(sourceName([source], source.id)).toBe('Paper Moon')
    expect(sourceName([], source.id)).toBe('paper-moon.example (not added)')
    expect(sourceName([source], 'hazelwood', 'https://www.hazelwood.example/manga/a/')).toBe('hazelwood.example (not added)')
    expect(hostOf('no address')).toBe('no address')
  })
  it('is offered by how many there are', () => expect([1, 3].map(missingSiteWords)).toEqual(['The site of your series…', 'The 3 sites of your series…']))
  it('comes back by its name when somebody has removed it', () => expect([['Paper Moon'], ['Hazelwood — البندق'], ['نادي القيقب'], ['A', 'B']].map(removedSiteWords)).toEqual(['Bring back Paper Moon', 'Bring back Hazelwood', 'Bring back \u2068نادي القيقب\u2069', 'Sites you removed…']))
})
