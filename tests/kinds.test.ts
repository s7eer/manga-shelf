import { describe, expect, it } from 'vitest'
import { betterKind, isNovel, kindFromCountry, kindFromLanguage, kindFromPage, kindFromSite, kindFromWords, kindOf, readKnownKind, readsAsStrip } from '../src/shared/kinds'
import { directionOf, splitNovelFile } from '../src/shared/novel'
import { readNovelRef } from '../src/main/novel-ipc'
import type { Series } from '../src/shared/types'

const chapter = (kind?: 'text') => ({ key: '1', number: 1, label: 'Chapter 1', file: 'a', kind, variants: [] })

describe('what a work is', () => {
  it('is manga until somebody says otherwise, and a novel as soon as it is made of text', () => {
    expect(kindOf({ chapters: [chapter()] })).toBe('manga')
    expect(kindOf({ chapters: [chapter()], workKind: { kind: 'manhwa', from: 'anilist' } })).toBe('manhwa')
    expect(kindOf({ chapters: [chapter('text')], workKind: { kind: 'manga', from: 'you' } })).toBe('novel')
    expect(isNovel({ chapters: [], workKind: { kind: 'novel', from: 'site' } })).toBe(true)
  })

  it('keeps the surer answer, and never replaces what the person chose', () => {
    expect(betterKind({ kind: 'manga', from: 'pages' }, { kind: 'manhwa', from: 'anilist' })).toEqual({ kind: 'manhwa', from: 'anilist' })
    expect(betterKind({ kind: 'manga', from: 'you' }, { kind: 'manhwa', from: 'site' })).toEqual({ kind: 'manga', from: 'you' })
    expect(betterKind({ kind: 'manga', from: 'you' }, { kind: 'novel', from: 'you' })).toEqual({ kind: 'novel', from: 'you' })
    expect(betterKind({ kind: 'manhua', from: 'site' }, null)).toEqual({ kind: 'manhua', from: 'site' })
  })

  it('drops anything else from a saved library', () => {
    expect(readKnownKind({ kind: 'manhwa', from: 'site', more: 1 })).toEqual({ kind: 'manhwa', from: 'site' })
    for (const raw of [null, 'manga', {}, { kind: 'film', from: 'you' }, { kind: 'manga' }, { kind: 'manga', from: '' }, { kind: 'manga', from: 7 }]) expect(readKnownKind(raw)).toBeUndefined()
    // An earlier version wrote the name of the site that said it.
    expect(readKnownKind({ kind: 'manga', from: 'inkwell' })).toEqual({ kind: 'manga', from: 'elsewhere' })
  })
})

describe('how a kind becomes known', () => {
  it('reads the words sites use', () => {
    expect(kindFromWords('النوع: مانهوا')).toBe('manhwa')
    expect(kindFromWords('مانها صينية')).toBe('manhua')
    expect(kindFromWords('Type: Manhua')).toBe('manhua')
    expect(kindFromWords('رواية')).toBe('novel')
    expect(kindFromWords('Light Novel')).toBe('novel')
    expect(kindFromWords('مانجا')).toBe('manga')
    expect(kindFromWords('أكشن')).toBeNull()
  })

  it('does not take a site\u2019s "manga" as proof: many write it on everything', () => {
    expect(kindFromSite('manga')).toBeNull()
    expect(kindFromSite('manhwa')).toEqual({ kind: 'manhwa', from: 'site' })
    expect(betterKind(undefined, kindFromSite('manga'))).toBeUndefined()
  })

  it('believes a site that tells them apart, but AniList more', () => {
    const said = kindFromPage({ kind: 'manga', sureKind: true })
    expect(said).toEqual({ kind: 'manga', from: 'elsewhere' })
    expect(betterKind({ kind: 'manhwa', from: 'anilist' }, said)).toEqual({ kind: 'manhwa', from: 'anilist' })
    expect(kindFromPage({ kind: 'manga' })).toBeNull()
    expect([kindFromPage({ kind: 'manhua' }), kindFromPage({ kind: 'manhua', sureKind: true })]).toEqual([{ kind: 'manhua', from: 'site' }, { kind: 'manhua', from: 'site' }])
    expect(kindFromPage({ sureKind: true })).toBeNull()
  })

  it('knows countries and languages', () => {
    expect([kindFromCountry('JP'), kindFromCountry('KR'), kindFromCountry('CN'), kindFromCountry('FR'), kindFromCountry(null)]).toEqual(['manga', 'manhwa', 'manhua', 'comic', null])
    expect(kindFromCountry('JP', 'NOVEL')).toBe('novel')
    expect([kindFromLanguage('ja'), kindFromLanguage('ko'), kindFromLanguage('zh-hk'), kindFromLanguage('en'), kindFromLanguage(undefined)]).toEqual(['manga', 'manhwa', 'manhua', 'comic', null])
  })

  it('opens as a strip what is drawn as one: a manhwa, or what the readers of AniList say', () => {
    const more = (strip: boolean) => ({ more: { country: 'CN', bannerUrl: null, color: null, strip, alike: [] } }) as unknown as Series['anilist']
    expect(readsAsStrip({ chapters: [chapter()], workKind: { kind: 'manhwa', from: 'site' } })).toBe(true)
    expect(readsAsStrip({ chapters: [chapter()], workKind: { kind: 'manhua', from: 'anilist' }, anilist: more(false) })).toBe(false)
    expect(readsAsStrip({ chapters: [chapter()], workKind: { kind: 'manhua', from: 'anilist' }, anilist: more(true) })).toBe(true)
    expect(readsAsStrip({ chapters: [chapter()] })).toBe(false)
  })
})

describe('chapters of a novel', () => {
  it('names a chapter inside a book file', () => {
    expect(splitNovelFile('Volume 1 #2.epub#c-12')).toEqual({ name: 'Volume 1 #2.epub', id: 'c-12' })
    expect(splitNovelFile('book.epub')).toBeNull()
    expect(splitNovelFile('book.epub#')).toBeNull()
  })

  it('sees which way a text runs from its own letters', () => {
    expect(directionOf('قال: «Hello» ثم مضى في طريقه')).toBe('rtl')
    expect(directionOf('He said مرحبا and left the old house')).toBe('ltr')
    expect(directionOf('123 …')).toBe('ltr')
  })

  it('takes only a whole address from the page', () => {
    expect(readNovelRef({ from: 'file', path: 'F:/a.epub', id: 'c1', x: 1 })).toEqual({ from: 'file', path: 'F:/a.epub', id: 'c1' })
    expect(readNovelRef({ from: 'site', sourceId: 'custom:example.com', url: 'https://example.com/c/1' })).toMatchObject({ from: 'site' })
    for (const raw of [null, {}, { from: 'file', path: 'a' }, { from: 'site', sourceId: '../x', url: 'https://a' }, { from: 'file', path: 'x'.repeat(5000), id: 'a' }]) expect(readNovelRef(raw)).toBeNull()
  })
})
