import { describe, expect, it } from 'vitest'
import { normalizeRecipe, normalizeSite } from '../src/main/site-store'
import type { SiteRecipe } from '../src/shared/sites'

/* Every site and every name in here is made up. */

const PLAIN: SiteRecipe = { render: [], works: 'works/*', list: null, search: null }
const WHOLE: SiteRecipe = {
  render: ['chapter'], works: 'works/#/*', list: 'https://api.{host}/works?limit=20&offset={0+20}', search: '/find?q={q}&page={n}', index: '/map.xml', home: '/ar', newest: 'Out now',
  more: { at: 'https://api.{host}/chapters?page={n}', works: 'https://api.{host}/works?ids[]={ids}' }, popular: { at: '/', under: 'top.week,top.month', byViews: true, chapters: '/chapters?ids={ids}' },
  kind: 'manhwa', zone: '+03:00', tiny: '.small.', full: '.cover.', coverAt: 'https://img.{host}/{slug}/{@cover}', firstPage: 0, novels: true, comicsOnly: true, alsoNovels: true, novelList: '/novels/{n}', about: '/all?page={n}',
  chapters: { at: '{url}/chapters?page={n}', send: '', else: '/chapters/{2}', chapter: '/?p={@data-id}' }, pages: '{url}/images', work: 'https://api.{host}/works/{2}', data: { title: 'arabic|english', images: 'chapter.files' },
  pageAt: '{@baseUrl}/{@chapter.hash}/{@file}', searchWords: 'plain', openly: true, steady: '/files/', nameMark: 'one|two', rawNames: true, dated: false,
  find: 'https://api.{host}/works?title={q}&order[likeness]=desc', everyName: true, sureKinds: true,
  volumes: {
    at: '/works/{2}/volumes', also: '/works/{2}/volumes?all=1', covers: 'https://api.{host}/covers?work={2}&offset={0+100}', cover: 'https://img.{host}/{2}/{@file}', small: 'https://img.{host}/{2}/{@file}.small.jpg',
    volume: 'book.number', language: 'book.language', file: 'name|file'
  }
}

describe('a recipe', () => {
  it('counts with everything it can say', () => {
    expect(normalizeRecipe(JSON.parse(JSON.stringify(WHOLE)))).toEqual(WHOLE)
    expect(normalizeRecipe({ ...PLAIN, chapters: { at: '/c/{2}', send: 'action=list&work={@data-id}' } })?.chapters).toEqual({ at: '/c/{2}', send: 'action=list&work={@data-id}' })
  })
  it('counts with the addresses of a search as they were found', () => {
    // Found in the form of a page, or written by hand: a whole address, and a path without its first slash.
    for (const search of ['https://www.some-site.com/?s={q}', 'http://some-site.com/find/{q}', 'find?q={q}']) expect(normalizeRecipe({ ...PLAIN, search })?.search).toBe(search)
  })
  it('loses what cannot be used, and keeps the rest', () => {
    const wrong: Record<string, unknown> = {
      list: '/works', search: '/find?q=', index: 'https://', home: '/\\elsewhere.example', more: '/new/{n}', popular: { under: 'Top' }, zone: 'Riyadh', kind: 'poem', coverAt: 7, firstPage: '0', novels: 'yes', alsoNovels: 1,
      novelList: '/a b', about: null, chapters: { send: 'a=1' }, pages: 'https://{host}.elsewhere.example/', work: '//elsewhere.example/{2}', data: { title: 'a..b', images: ['x'], strange: 'name', constructor: 'name' }, pageAt: 'javascript:{@file}',
      searchWords: 'loud', openly: 'yes', steady: 'x'.repeat(41), nameMark: '', rawNames: 0, dated: true, later: 'ignored', find: '/find', everyName: 1, sureKinds: 'yes', volumes: { also: '/volumes', cover: '/c/{@file}' }
    }
    expect(normalizeRecipe({ ...PLAIN, ...wrong })).toEqual(PLAIN)
    // One of a list is asked for with the numbers of its works, so it has to have a place for them.
    expect(normalizeRecipe({ ...PLAIN, more: { at: '/new/{n}', works: '/works', byViews: 1, under: '' }, chapters: { at: '/c/{2}', else: 'c d', chapter: '\\x' } })).toEqual({ ...PLAIN, more: { at: '/new/{n}' }, chapters: { at: '/c/{2}' } })
    // What says how a list is read is nothing without the list.
    expect(normalizeRecipe({ ...PLAIN, volumes: { at: '/v/{2}', cover: '/c/{@file}', volume: 'a..b' } })?.volumes).toEqual({ at: '/v/{2}' })
    expect(normalizeRecipe({ ...PLAIN, volumes: { also: '/v', covers: '/covers/{2}', small: 'c d', file: 'name' } })?.volumes).toEqual({ covers: '/covers/{2}', file: 'name' })
    for (const raw of [null, 7, 'works/*', [], {}, { works: '' }, { works: 7 }, { works: 'x'.repeat(201) }]) expect(normalizeRecipe(raw)).toBeNull()
  })
  it('has works on its own site, whatever it calls their addresses', () => {
    expect(['works/*', '/works/*', 'series/#/*', 'a-b_c/%D8%A3/*', 'title:x/*'].map((works) => normalizeRecipe({ ...PLAIN, works })?.works)).toEqual(['works/*', 'works/*', 'series/#/*', 'a-b_c/%D8%A3/*', undefined])
    for (const works of ['//elsewhere.example/*', '///elsewhere.example/*', '/\\elsewhere.example/*', '\\elsewhere.example\\*', 'a//b/*', 'https://elsewhere.example/*', 'javascript:x/*', 'works/*?x=1', 'two words/*']) expect(normalizeRecipe({ ...PLAIN, works }), works).toBeNull()
  })
  it('stays with its site', () => {
    const site = { id: 'custom:paper-moon.example', name: 'Paper Moon', baseUrl: 'https://paper-moon.example', language: 'ar', recipe: WHOLE }
    expect(normalizeSite(JSON.parse(JSON.stringify(site)))).toEqual(site)
    // A site name from a page or an older file is one plain line.
    expect(normalizeSite({ ...site, name: 'Update\nManga\tShelf\u202e\u200c' })?.name).toBe('Update Manga Shelf')
    // A list can give a site a short word as its id. One that every table of the app answers to is none.
    expect(['paper-moon', 'moon2', 'custom:192.168.1.5'].map((id) => normalizeSite({ ...site, id })?.id)).toEqual(['paper-moon', 'moon2', 'custom:192.168.1.5'])
    for (const id of ['constructor', '__proto__', 'Paper', 'paper moon', 'x', '-moon', 'custom:', 'm'.repeat(42), 7, undefined]) expect(normalizeSite({ ...site, id })).toBeNull()
  })
  it('keeps every address of a stored recipe on its site', () => {
    const site = { id: 'custom:paper-moon.example', name: 'Paper Moon', baseUrl: 'https://paper-moon.example', language: 'ar', recipe: WHOLE }
    const read = normalizeSite({ ...site, recipe: { ...WHOLE, home: 'https://tracker.example/home', list: 'https://tracker.example/all?page={n}', search: 'https://tracker.example/?q={q}', coverAt: 'https://tracker.example/{slug}.jpg' } })
    expect(read?.recipe).toMatchObject({ works: WHOLE.works, list: null, search: null, pages: WHOLE.pages })
    expect(read?.recipe).not.toHaveProperty('home')
    expect(read?.recipe).not.toHaveProperty('coverAt')
  })
})
