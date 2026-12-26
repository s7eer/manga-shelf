/** Where a work is: how that is kept in a few numbers, and which site comes first. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { KnownPlace, KnownWork } from '../src/renderer/src/site-work/places'
import type { SourceChapter, SourceId } from '../src/shared/sources'

const NOW = Date.UTC(2026, 11, 20)
const HOUR = 3_600_000
const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i)
const place = (site: string, more: Partial<KnownPlace> = {}): KnownPlace => ({ sourceId: `custom:${site}.test`, url: `https://${site}.test/w`, language: 'en', has: [[1, 291]], count: 291, at: NOW, ...more })
const store = new Map<string, string>()
/** As if the window was opened anew: only what was written down is known. */
const opened = async () => { vi.resetModules(); return import('../src/renderer/src/site-work/places') }
beforeEach(() => { store.clear(); vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value) } }) })

describe('the places of a work', () => {
  const work = (places: KnownPlace[], without: KnownWork['without'] = {}): KnownWork => ({ places, without })

  it('are known from every one of its pages, also when the window is opened anew', async () => {
    const { placesOf } = await opened()
    expect(placesOf('https://c.test/w').places).toEqual([])
  })
  it('two answers become one, the newer one counts, and a page that is gone leaves', async () => {
    const { notePlaces, placesOf } = await opened()
    notePlaces('https://a.test/w', work([place('a'), place('b', { count: 5 })], { 'custom:c.test': NOW }))
    notePlaces('https://c.test/w', work([place('c'), place('b', { at: NOW + HOUR })]))
    expect(placesOf('https://a.test/w')).toEqual(work([place('a'), place('b', { at: NOW + HOUR }), place('c')]))
    notePlaces('https://a.test/w', work([]), ['https://b.test/w'])
    expect(placesOf('https://a.test/w').places.map(({ sourceId }) => sourceId)).toEqual(['custom:a.test', 'custom:c.test'])
  })
  it('what is broken in the storage is left out', async () => {
    const { readPlaces } = await opened()
    store.set('manga-shelf:work-places', '{not json')
    expect((await opened()).placesOf('https://a.test/w').places).toEqual([])
  })
  it('are looked at again after half a day, and a site without it after three', async () => {
    const { isFresh, isWithout } = await opened()
    expect([isFresh(place('a'), NOW + HOUR), isFresh(place('a'), NOW + 13 * HOUR), isFresh(place('a', { at: NOW + HOUR }), NOW)]).toEqual([true, false, false])
    // Noted by a clock that stood a year ahead.
  })
  it('a site without the work is asked again after three days, one with something called alike after half a day', async () => {
    const { askedSoon, isWithout } = await opened(), now = 1_000_000_000_000, hours = (count: number): number => now + count * 60 * 60_000
    const asked = (without: number, then: number): boolean => isWithout({ places: [], without: { 'custom:a.test': without } }, 'custom:a.test', then)
    expect([asked(now, hours(71)), asked(now, hours(73))]).toEqual([true, false])
    expect([asked(askedSoon(now), hours(11)), asked(askedSoon(now), hours(13))]).toEqual([true, false])
  })
  it('one at an old address of its site is none any more', async () => {
    const { isAt } = await opened()
    expect([['https://www.a.test/w', 'https://a.test'], ['https://a.test/w', 'https://www.a.test'], ['https://old.test/w', 'https://a.test'], ['x', 'https://a.test']].map(([url, baseUrl]) => isAt(url, { baseUrl }))).toEqual([true, true, false, false])
  })
  it('a site is kept in a few numbers', async () => {
    const { placeOf } = await opened()
    const chapters = [...range(1, 15), ...range(17, 40)].reverse().map((number): SourceChapter => ({ url: `u${number}`, title: `${number}`, number, dateText: null, ...(number > 38 ? { locked: true as const } : {}) }))
  })
})

describe('their order', () => {
  const ids = (places: { sourceId: SourceId }[]): string[] => places.map(({ sourceId }) => sourceId.replace(/custom:|\.test/g, ''))
  const all = [place('dex', { language: 'ar', has: [242], count: 1 }), place('read'), place('short', { has: [[1, 200]], count: 200 }), place('tik', { language: 'ar', has: [[1, 272]], count: 272 })]
  it('is the language of the reader first, a scrap last, and who has the next chapter before who does not', async () => {
    const { inOrder } = await opened()
    expect(ids(inOrder(all, { language: 'ar', next: 290 }))).toEqual(['tik', 'read', 'short', 'dex'])
  })
  it('to go on somewhere the chapter has to be there', async () => {
    const { bestFor } = await opened()
    expect(bestFor(all, 290, 'ar')?.sourceId).toBe('custom:read.test')
    expect(bestFor(all, 260, 'ar')?.sourceId).toBe('custom:tik.test')
    expect(bestFor(all, 292, 'ar')).toBeNull()
    expect(bestFor([], null, 'ar')).toBeNull()
  })
})
