/** What goes along when a site has another address: works, chapters, news, and nothing of anybody else. No network. */
import { describe, expect, it } from 'vitest'
import { withMovedSites, movedUrl } from '../src/shared/site-moves'
import type { SourceId } from '../src/shared/sources'
import { emptyLibrary, type Library, type Series } from '../src/shared/types'

const OLD = 'https://old-site.com'
const NEW = 'https://new-site.com'
const SITE: SourceId = 'custom:old-site.com'
const move = { id: SITE, baseUrl: NEW, former: [OLD, 'https://first-site.com'] }

const work = (id: string, sourceId: SourceId, url: string, extra: Partial<Series> = {}): Series => ({
  id, title: id, rootPath: url, spreadOffset: false, readingDirection: 'rtl', volumeMap: null, addedAt: 1,
  chapters: [1, 2].map((number) => ({ key: String(number), number, label: `Chapter ${number}`, file: `${url}chapter-${number}/`, variants: [] })),
  web: { sourceId, url, thumbnail: `${new URL(url).origin}/covers/${id}.jpg`, shelved: true, checkedAt: 5 }, ...extra
})
const library = (parts: Partial<Library>): Library => ({ ...emptyLibrary(), ...parts })

describe('an address', () => {
  it('keeps its path and its question', () => {
    expect(movedUrl(`${OLD}/manga/a-work/?page=2`, NEW, [OLD])).toBe(`${NEW}/manga/a-work/?page=2`)
    expect(movedUrl(`${OLD}/manga/a-work/`, `${NEW}/`)).toBe(`${NEW}/manga/a-work/`)
  })
  it('is written as before behind the name of the site: its own lists write it so too', () => {
    expect(movedUrl(`${OLD}/series/عمل/الفصل 1`, NEW, [OLD])).toBe(`${NEW}/series/عمل/الفصل 1`)
    expect(movedUrl(`${OLD}/manga/%d8%b9/?p=1#2`, NEW, [OLD])).toBe(`${NEW}/manga/%d8%b9/?p=1#2`)
    expect(movedUrl(OLD, NEW, [OLD])).toBe(NEW)
  })
  it('is the same one with and without www, and from the time before https', () => {
    expect([`https://www.old-site.com/a/`, `http://old-site.com/a/`].map((url) => movedUrl(url, NEW, [OLD]))).toEqual([`${NEW}/a/`, `${NEW}/a/`])
    expect(movedUrl(`${OLD}/a/`, 'https://www.old-site.com', ['https://old-site.com'])).toBe('https://www.old-site.com/a/')
    expect(movedUrl('https://www.old-site.com/a/#x', 'https://www.old-site.com', ['https://old-site.com'])).toBe('https://www.old-site.com/a/#x')
  })
  it('stays when it was never the site’s own', () => {
    for (const url of ['https://pictures.com/a.jpg', `${NEW}/manga/a/`, 'https://en.old-site.com/manga/a/', 'D:/Manga/A work', '']) expect(movedUrl(url, NEW, [OLD]), url).toBe(url)
  })
})

describe('a library after a site has moved', () => {
  it('knows the way back of a work that went to another site, and leaves the others as they are', () => {
    const gone = work('a', 'hazelwood', 'https://hazelwood.example/manga/a/')
    const back = { sourceId: SITE, url: `${OLD}/manga/a/`, shown: { sourceId: SITE, url: `${OLD}/manga/a/` } }
    const before = library({ series: [{ ...gone, web: { ...gone.web!, before: back } } as unknown as Series, work('b', 'hazelwood', 'https://hazelwood.example/manga/b/')] })
    const after = withMovedSites(before, [move])
    expect(after.series[0].web).toEqual({ ...gone.web, before: { sourceId: SITE, url: `${NEW}/manga/a/`, shown: { sourceId: SITE, url: `${NEW}/manga/a/` } } })
    expect([after.series[0].chapters, after.series[1]]).toEqual([gone.chapters, before.series[1]])
    expect(after.series[1]).toBe(before.series[1])
    // Nothing left to move: it is the very same library.
    expect(withMovedSites(after, [move])).toBe(after)
  })
  it('has the works, chapters and news of that site at the new address, and their places', () => {
    const before = library({
      series: [work('a', SITE, `${OLD}/manga/a/`), work('b', 'hazelwood', 'https://hazelwood.example/manga/b/'), work('c', SITE, 'https://first-site.com/manga/c/')],
      followed: [{ sourceId: SITE, url: `${OLD}/manga/d/`, title: 'D', thumbnail: `${OLD}/covers/d.jpg`, followedAt: 3, seen: ['x1'], checkedAt: 9 }, { sourceId: 'hazelwood', url: 'https://hazelwood.example/manga/b/', title: 'B', thumbnail: null, followedAt: 2, seen: ['y1'], checkedAt: 9 }],
      news: [{ sourceId: SITE, work: `${OLD}/manga/d/`, workTitle: 'D', thumbnail: null, url: `${OLD}/manga/d/chapter-9/`, title: 'Chapter 9', seenAt: 4 }],
      progress: { a: { chapterKey: '2', page: 7, variant: null, updatedAt: 8 } }, read: { a: ['1'] }
    })
    const after = withMovedSites(before, [move])
    expect(after.series[0]).toEqual({ ...before.series[0], rootPath: `${NEW}/manga/a/`, web: { ...before.series[0].web!, url: `${NEW}/manga/a/` }, chapters: before.series[0].chapters.map((chapter) => ({ ...chapter, file: chapter.file.replace(OLD, NEW) })) })
    expect(after.series[2].web!.url).toBe(`${NEW}/manga/c/`)
    // The picture is known by its old address, here and on the disk.
    expect(after.series[0].web!.thumbnail).toBe(`${OLD}/covers/a.jpg`)
    expect(after.series[1]).toBe(before.series[1])
    expect(after.followed.map(({ url, seen, checkedAt }) => [url, seen, checkedAt])).toEqual([[`${NEW}/manga/d/`, undefined, undefined], ['https://hazelwood.example/manga/b/', ['y1'], 9]])
    expect(after.news[0]).toMatchObject({ work: `${NEW}/manga/d/`, url: `${NEW}/manga/d/chapter-9/`, seenAt: 4 })
    expect([after.progress, after.read]).toEqual([before.progress, before.read])
    // Once more changes nothing: not even the object.
    expect(withMovedSites(after, [move])).toBe(after)
  })
  it('is the very same one when nothing of it lies at a former address', () => {
    const own = library({ series: [work('a', SITE, `${NEW}/manga/a/`), work('b', 'hazelwood', `${OLD}/manga/b/`)] })
    expect(withMovedSites(own, [move])).toBe(own)
    expect(withMovedSites(own, [])).toBe(own)
    expect(withMovedSites(own, [{ ...move, former: [] }])).toBe(own)
  })
  it('follows a work once that was followed at both addresses, and leaves two works two', () => {
    const at = (base: string, followedAt: number, seen: string[]) => ({ sourceId: SITE, url: `${base}/manga/a/`, title: 'A', thumbnail: null, followedAt, seen })
    for (const followed of [[at(OLD, 1, ['x']), at(NEW, 2, ['y'])], [at(NEW, 2, ['y']), at(OLD, 1, ['x'])]]) {
      expect(withMovedSites(library({ followed }), [move]).followed).toEqual([at(NEW, 2, ['y'])])
    }
    const twice = library({ series: [work('a', SITE, `${OLD}/manga/a/`), work('b', SITE, `${NEW}/manga/a/`)] })
    expect(withMovedSites(twice, [move])).toBe(twice)
  })
})
