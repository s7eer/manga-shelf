/** What the search for one work on other sites tells beside its places: where it was read before, and what is only called alike. */
import { describe, expect, it } from 'vitest'
import { readElsewhere } from '../src/renderer/src/sites/find-elsewhere'
import { findElsewhere, type Elsewhere, type WantedWork } from '../src/renderer/src/state/ask-sites'
import type { SourceInfo, SourceMangaDetails, SourceMangaSummary } from '../src/shared/sources'
import type { Progress, Series } from '../src/shared/types'

const site: SourceInfo = { id: 'custom:new.test', name: 'New', baseUrl: 'https://new.test', language: 'ar', hasSearch: true }
const item = (title: string, more: Partial<SourceMangaSummary> = {}): SourceMangaSummary => ({ sourceId: site.id, title, thumbnail: null, url: `https://new.test/w/${encodeURIComponent(title)}/`, latestChapter: null, ...more })
/** One site that answers each word with these works. */
async function look(wanted: Partial<WantedWork>, answers: Record<string, SourceMangaSummary[]>, { language = 'ar', locked = false }: { language?: 'ar' | 'en'; locked?: boolean } = {}): Promise<Elsewhere & { asked: string[] }> {
  const asked: string[] = []
  let last: Elsewhere = { places: [], alike: [], silent: [] }
  await findElsewhere([{ ...site, language }], { title: 'Silver Road', names: [], chapter: null, novel: false, url: 'https://old.test/w/', ...wanted },
    async (_id, query) => { asked.push(query); return { items: answers[query] ?? [] } },
    async (_id, url) => { asked.push(url); return { url, title: url, chapters: [{ url: `${url}1`, title: '1', number: 1, dateText: null, ...(locked ? { locked: true } : {}) }] } as unknown as SourceMangaDetails },
    (found) => { last = found })
  return { ...last, asked }
}

describe('a work on another site', () => {
  it('where it was read before, its page is known', async () => {
    const found = await look({ before: { sourceId: site.id, url: 'https://new.test/former/', at: 1 } }, {})
    expect(found.places).toMatchObject([{ before: true, work: { url: 'https://new.test/former/' } }])
    expect(found.asked).toEqual(['https://new.test/former/'])
  })
  it('is never the page that is open', async () => {
    expect((await look({}, { 'Silver Road': [item('Silver Road', { url: 'https://old.test/w/' })] })).places).toEqual([])
  })
  it('that is only called alike is offered, and not taken for it', async () => {
    const found = await look({}, { 'Silver Road': [item('Copper Gate'), item('Silver Road: Dawn'), item('Silver Road: Dusk', { kind: 'novel' })] })
    expect([found.places, found.alike.map((entry) => entry.item.title)]).toEqual([[], ['Silver Road: Dawn']])
  })
  it('is known by each name in a title that holds several', async () => {
    expect((await look({}, { 'Silver Road': [item('Gin no Michi, Silver Road')] })).places).toHaveLength(1)
  })
  it('is asked for by its Arabic name where an Arabic site knows no other', async () => {
    const arabic = { names: ['Gin no Michi', 'طريق الفضة'] }, answers = { 'طريق الفضة': [item('طريق الفضة')] }
    const found = await look(arabic, answers)
    expect([found.places.length, found.asked.slice(0, 3)]).toEqual([1, ['Silver Road', 'Gin no Michi', 'طريق الفضة']])
    expect((await look(arabic, answers, { language: 'en' })).asked).toEqual(['Silver Road', 'Gin no Michi'])
  })
  it('is none where all of its chapters are locked', async () => {
    expect((await look({}, { 'Silver Road': [item('Silver Road')] }, { locked: true })).places).toEqual([])
  })
})

describe('a work whose page is open, and that is read on another site', () => {
  const kept = (id: string, title: string, url: string, more: Partial<Series> = {}): Series => ({
    id, title, rootPath: url, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', chapters: [], addedAt: 1, web: { sourceId: 'hazelwood', url, thumbnail: null, shelved: true, checkedAt: 1 }, ...more
  })
  const read = (updatedAt: number): Progress => ({ chapterKey: '1', page: 1, variant: null, updatedAt })
  const page = { url: 'https://new.test/w/silver-road/', title: 'طريق الفضة', chapters: [{ url: 'https://new.test/1', title: '1', number: 1, dateText: null }] as SourceMangaDetails['chapters'] }
  const series = [kept('a', 'Silver Road', 'https://old.test/w/1'), kept('b', 'x', 'https://third.test/w/1', { aliases: ['silver road'] }), kept('n', 'Silver Road', 'https://old.test/n/1', { workKind: { kind: 'novel', from: 'site' } })]
  const found = (work: Partial<typeof page> & { kind?: 'novel' } = {}, all = series) => readElsewhere({ series: all, progress: { a: read(5), b: read(9) } }, { ...page, ...work })?.id

  it('is the one that was read last, by any of its names', () => {
    expect(found()).toBe('b')
    expect(found({ kind: 'novel' })).toBe('n')
    expect(found({ url: 'https://new.test/w/copper-gate/', title: 'Copper Gate' })).toBeUndefined()
  })
  it('is none where this one stands on the shelf as well, and not itself', () => {
    const here = kept('here', 'Silver Road', page.url)
    expect(found({}, [...series, here])).toBeUndefined()
    expect(found({}, [...series, { ...here, web: { ...here.web!, shelved: false } }])).toBe('b')
    expect(found({}, [here])).toBeUndefined()
  })
  it('is none where every chapter here is locked: nothing could be read on with', () => {
    expect(found({ chapters: page.chapters.map((chapter) => ({ ...chapter, locked: true as const })) })).toBeUndefined()
  })
  it('is no work of files on this computer', () => {
    const { web: _web, ...files } = kept('f', 'Silver Road', 'D:\\Manga')
    expect(found({}, [files])).toBeUndefined()
  })
})
