/** A cover whose file is gone, as after a power cut: whoever looks for what is missing counts it, and it is not said to be there. */
import { describe, expect, it, vi } from 'vitest'
import type { AniListQuery } from '../src/shared/anilist'
import type { Series } from '../src/shared/types'

vi.stubGlobal('window', globalThis)
// By names the type checker does not follow: the window's code is checked with the window's own settings.
const thumbnails = '../src/renderer/src/pdf/thumbnails', query = '../src/renderer/src/state/anilist-query'
const { pictureFailed, withCoversHere } = await import(thumbnails) as { pictureFailed(address: string): void; withCoversHere(series: Pick<Series, 'customCovers'>): Pick<Series, 'customCovers'> }
const { aniListQuery } = await import(query) as { aniListQuery(series: Series): AniListQuery }

const chapter = (number: number) => ({ key: String(number), label: `Chapter ${number}`, file: `Chapter ${number}.cbz`, number, order: number, variants: [], kind: 'zip' as const })
const series = (customCovers: Record<string, string>): Series => ({
  id: 'silver-road', title: 'Silver Road', rootPath: 'D:\\Manga\\Silver Road', chapters: [1, 2, 3].map(chapter), addedAt: 1, volumeMap: [2, 1], volumeMapSource: 'manual', customCovers,
  anilist: { id: 77, siteUrl: 'https://anilist.co/manga/77' }
} as unknown as Series)

describe('a cover whose file is gone', () => {
  it('is one that is missing', () => {
    const work = series({ 1: 'silver-road_v1_aaaaaaaaaa.jpg', 2: 'silver-road_v2_bbbbbbbbbb.jpg' })
    expect(aniListQuery(work)).toMatchObject({ hasCustomCovers: true, now: { id: 77, cover: 'silver-road_v1_aaaaaaaaaa.jpg' } })
    pictureFailed('manga://cover/silver-road_v1_aaaaaaaaaa.jpg')
    expect(withCoversHere(work).customCovers).toEqual({ 2: 'silver-road_v2_bbbbbbbbbb.jpg' })
    // AniList is not told of a cover that nobody can compare with.
    expect(aniListQuery(work)).toMatchObject({ hasCustomCovers: true })
    expect(aniListQuery(work).now).toBeUndefined()
    pictureFailed('manga://cover/silver-road_v2_bbbbbbbbbb.jpg')
    expect(aniListQuery(work).hasCustomCovers).toBe(false)
  })
})
