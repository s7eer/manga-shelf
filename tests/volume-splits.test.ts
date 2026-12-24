import { afterEach, describe, expect, it, vi } from 'vitest'
import { mayReplaceVolumeSplit, splitOutgrown } from '../src/shared/auto-lookup'
import { chooseMangaDexVolumeSplit, type MangaDexAggregateVolume } from '../src/shared/mangadex'
import type { Chapter, Series } from '../src/shared/types'
import { numbersTell, seriesVolumes } from '../src/shared/volumes'

type Applied = { volumeMap?: number[]; volumeMapSource?: string; volumesByNumber?: boolean; covers?: Record<string, string> }
interface Looked { volumeMap: number[] | null; reviewCode: string | null }
type Look = (id: string, context: { getSeries(): Series; applyOnlineInfo(id: string, info: Applied): () => void; learnKind(): void }, options?: { volumesOnly: boolean }) => Promise<Looked>
/** They speak to the window, and tests are type-checked without one: the names are not followed. */
const [PIPELINE, CHECKS]: string[] = ['../src/renderer/src/state/online-pipeline', '../src/renderer/src/state/volume-checks']
const { runSeriesOnline } = await import(PIPELINE) as { runSeriesOnline: Look }
const { wasAnswered } = await import(CHECKS) as { wasAnswered(result: Looked): boolean }

const chapter = (number: number, label = `Chapter ${number}`): Chapter => ({ key: String(number), number, label, file: `${number}.cbz`, variants: [] })
const range = (from: number, to: number): Chapter[] => Array.from({ length: to - from + 1 }, (_, index) => chapter(from + index))
const work = (chapters: Chapter[], more: Partial<Series> = {}): Series => ({
  id: 'jojolion', title: 'JoJolion', rootPath: 'F:/Manga/JoJolion', volumeMap: null, spreadOffset: false, readingDirection: 'rtl', chapters, addedAt: 0, ...more
})
const shelf = (series: Series): string[] => seriesVolumes(series).map(({ number, chapters }) => `${number}: ${chapters[0].key}-${chapters.at(-1)!.key}`)

/** JoJolion's first volumes, as MangaDex lists them. */
const SIZES = [5, 4, 4, 5, 4]
let next = 1
const VOLUMES: MangaDexAggregateVolume[] = SIZES.map((size, index) => ({ volume: index + 1, chapters: Array.from({ length: size }, () => next++) }))
const RIGHT = ['1: 1-5', '2: 6-9', '3: 10-13', '4: 14-18', '5: 19-22']
const split = (chapters: Chapter[], numbered: boolean): number[] | null =>
  chooseMangaDexVolumeSplit([VOLUMES], chapters.map(({ number }) => number), numbered)?.volumeMap ?? null

describe('the volumes of a series that is still arriving', () => {
  // The owner's JoJolion was looked up when 2 of its 110 chapters had arrived, and kept [2]: 103 chapters stood in the wrong volume.
  for (const first of [1, 2, 3, 7, 12, 22]) {
    it(`are right when they were looked up with ${first} of 22 chapters`, () => {
      expect(shelf(work(range(1, 22), { volumeMap: split(range(1, first), true), volumesByNumber: true }))).toEqual(RIGHT)
    })
  }

  it('stay right when a chapter is missing, or the folder begins in the middle', () => {
    const volumeMap = split(range(1, 22), true)
    expect(shelf(work(range(1, 22).filter(({ number }) => number !== 3 && number !== 7), { volumeMap, volumesByNumber: true }))).toEqual(RIGHT)
    expect(shelf(work(range(11, 22), { volumeMap, volumesByNumber: true }))).toEqual(['3: 11-13', '4: 14-18', '5: 19-22'])
  })

  it('know the volume of a chapter that is only there in halves', () => {
    const halves = [...range(1, 5), ...range(6, 8), chapter(9.1), chapter(9.2), ...range(10, 13)]
    expect(shelf(work(halves, { volumeMap: split(halves, true), volumesByNumber: true }))).toEqual(['1: 1-5', '2: 6-9.2', '3: 10-13'])
  })

  it('knows a volume that opens with half a chapter, or holds nothing else', () => {
    // Choujin X on MangaDex: 41 came as 41.1 and 41.2, 50 as 50.1 and 50.2.
    const listed = [[37, 38, 39, 40, 40.2], [41.1, 41.2, 42, 43], [44, 45, 46, 47, 48, 49, 49.3], [50.1, 50.2], [51, 52]]
    const volumes = [{ volume: 1, chapters: range(1, 36).map(({ number }) => number) }, ...listed.map((chapters, index) => ({ volume: index + 2, chapters }))]
    expect(chooseMangaDexVolumeSplit([volumes], [1, 52], true)?.volumeMap).toEqual([36, 4, 3, 6, 1, 2])
  })

  it('are counted as before where nothing says that they go by number', () => {
    expect(shelf(work(range(3, 9), { volumeMap: [5, 4] }))).toEqual(['1: 3-7', '2: 8-9'])
  })
})

describe('whether a number tells the volume', () => {
  it('does on a site and in a folder that is numbered through', () => {
    expect(numbersTell(work([chapter(2), chapter(2.5), chapter(3)]))).toBe(true)
    // One chapter that is there twice is no new season.
    expect(numbersTell(work([chapter(1), chapter(2), chapter(2), chapter(3), chapter(Number.NaN, 'Extra')]))).toBe(true)
    expect(numbersTell(work([chapter(1), chapter(1)], { web: { sourceId: '3asq', url: 'https://a.b/c', thumbnail: null, shelved: true, checkedAt: 0 } }))).toBe(true)
  })
  it('does not with seasons, whole volumes or names alone', () => {
    expect(numbersTell(work([...range(1, 3), ...range(1, 3)]))).toBe(false)
    expect(numbersTell(work([chapter(1, 'Volume 1'), chapter(2, 'Volume 2')]))).toBe(false)
    expect(numbersTell(work([chapter(Number.NaN, 'Extra')]))).toBe(false)
  })
})

describe('a split that the chapters have outgrown', () => {
  const found = (volumeMap: number[]) => ({ volumeMap, source: 'mangadex' as const })
  it('gives way to one that reaches further, and to no other', () => {
    const frozen = work(range(1, 110), { volumeMap: [2], volumeMapSource: 'mangadex' })
    expect(splitOutgrown(frozen)).toBe(true)
    expect(mayReplaceVolumeSplit(frozen, found(SIZES))).toBe(true)
    expect(mayReplaceVolumeSplit(frozen, found([1]))).toBe(false)
  })
  it('is only one that was found online', () => {
    for (const volumeMapSource of ['manual', 'known', undefined] as const) {
      const own = work(range(1, 110), { volumeMap: [2], ...(volumeMapSource ? { volumeMapSource } : {}) })
      expect([splitOutgrown(own), mayReplaceVolumeSplit(own, found(SIZES))]).toEqual([false, false])
    }
  })
  it('is not one that covers every chapter', () => {
    const complete = work(range(1, 22), { volumeMap: SIZES, volumeMapSource: 'wikipedia' })
    expect(splitOutgrown(complete)).toBe(false)
    expect(mayReplaceVolumeSplit(complete, found([...SIZES, 9]))).toBe(false)
  })
  it('is measured by the last chapter where it goes by number', () => {
    const middle = work(range(18, 23), { volumeMap: SIZES, volumeMapSource: 'mangadex' })
    expect([splitOutgrown(middle), splitOutgrown({ ...middle, volumesByNumber: true })]).toEqual([false, true])
  })
})

describe('looking the volumes up again', () => {
  afterEach(() => vi.unstubAllGlobals())

  /** `called`: the name of Wikipedia's list; the work's own when nothing else is said. */
  function look(series: Series, options?: { volumesOnly: boolean }, wiki: number[] | null = null, called = series.title) {
    const applied: Applied[] = []
    const lookupAniList = vi.fn(async () => ({ ok: true, value: { match: null, candidates: [] } }))
    const listOnlineVolumes = vi.fn(async () => ({ ok: true, value: [1, 2] }))
    const findVolumeSplit = vi.fn(async (input: { chapterNumbers: number[]; numbered?: boolean }) => {
      const chosen = chooseMangaDexVolumeSplit([VOLUMES], input.chapterNumbers, input.numbered)
      return { ok: true, value: chosen && { ...chosen, mangaId: 'm', mangaTitle: 'JoJolion' } }
    })
    const findMissingCovers = vi.fn(async ({ volumes }: { volumes: number[] }) => ({ ok: true, value: { mangaId: 'm', mangaTitle: 'JoJolion', covers: Object.fromEntries(volumes.map((volume) => [volume, `v${volume}.jpg`])), failed: 0 } }))
    vi.stubGlobal('window', { mangaShelf: {
      searchOnline: async () => ({ hasKey: true, candidates: { ok: true, value: [{ id: 1, name: 'JoJolion', issueCount: 5, startYear: 2011, publisher: null, thumbnail: null }] }, split: { ok: true, value: wiki && { volumeMap: wiki, source: 'List', names: [called] } } }),
      lookupAniList, listOnlineVolumes, findVolumeSplit, findMissingCovers
    } })
    return runSeriesOnline(series.id, { getSeries: () => series, applyOnlineInfo: (_, info) => { applied.push(info); return () => undefined }, learnKind: () => undefined }, options).then((result) => ({ result, applied, lookupAniList, listOnlineVolumes, findVolumeSplit, findMissingCovers }))
  }
  const frozen = (more: Partial<Series> = {}) => work(range(1, 22), { volumeMap: [2], volumeMapSource: 'mangadex', customCovers: { 1: 'mine.jpg', 2: 'two.jpg' }, ...more })

  it('repairs a split that was frozen, and adds covers only where there are none', async () => {
    const { applied, lookupAniList, listOnlineVolumes } = await look(frozen(), { volumesOnly: true })
    expect(applied).toEqual([{ volumeMap: SIZES, volumeMapSource: 'mangadex', volumesByNumber: true, covers: { 3: 'v3.jpg', 4: 'v4.jpg', 5: 'v5.jpg' } }])
    expect([lookupAniList.mock.calls.length, listOnlineVolumes.mock.calls.length]).toEqual([0, 0])
  })
  it('changes nothing at all when nothing better is known', async () => {
    const settled = await look(frozen({ volumeMap: SIZES, volumesByNumber: true, chapters: range(1, 24) }), { volumesOnly: true })
    expect([settled.applied, settled.result.volumeMap, settled.findMissingCovers.mock.calls.length]).toEqual([[], null, 0])
    const typed = await look(frozen({ volumeMapSource: 'manual' }), { volumesOnly: true })
    expect([typed.applied, typed.findVolumeSplit.mock.calls.length]).toEqual([[], 0])
  })
  it('takes the list of Wikipedia for a folder that holds only the beginning', async () => {
    const list = [7, 9, 9, 9, 9, 9, 9, 9, 9]
    const { applied } = await look(work(range(1, 30), { title: 'Unlisted', volumeMap: [3], volumeMapSource: 'mangadex' }), { volumesOnly: true }, list)
    // MangaDex reaches chapter 22 of 30 here and is asked first; without it, Wikipedia's list is taken.
    expect(applied[0].volumeMapSource).toBe('mangadex')
    VOLUMES.push({ volume: 9, chapters: [70] })
    try {
      const alone = await look(work(range(1, 30), { title: 'Unlisted', volumeMap: [3], volumeMapSource: 'mangadex' }), { volumesOnly: true }, list)
      expect(alone.applied[0]).toMatchObject({ volumeMap: list, volumeMapSource: 'wikipedia', volumesByNumber: true })
    } finally { VOLUMES.pop() }
  })
  it('counts as looked up only when somebody answered: a start without a network is asked again at the next one', async () => {
    const offline = { ok: false, error: 'offline', message: '' }
    const start = (split: unknown, found: unknown) => {
      vi.stubGlobal('window', { mangaShelf: { searchOnline: async () => ({ hasKey: false, candidates: null, split }), findVolumeSplit: async () => found } })
      return runSeriesOnline('jojolion', { getSeries: () => frozen(), applyOnlineInfo: () => () => undefined, learnKind: () => undefined }, { volumesOnly: true })
    }
    const nothing = { ok: true, value: null }
    expect(wasAnswered(await start(offline, offline))).toBe(false)
    expect(wasAnswered(await start(nothing, offline))).toBe(false)
    expect(wasAnswered(await start(nothing, nothing))).toBe(true)
    // A site that has a fault of its own is not asked at every start.
    expect(wasAnswered(await start({ ok: false, error: 'server', message: '' }, nothing))).toBe(true)
  })
  it('leaves a spin-off without volumes when only the list of its parent is there', async () => {
    // Attack on Titan: 34 volumes, 139 chapters. Before the Fall: 63 chapters of its own.
    const parent = [4, 5, 4, 5, 3, ...Array.from({ length: 28 }, () => 4), 6]
    const spinOff = work(range(1, 63), { title: 'Attack on Titan: Before the Fall' })
    const taken = await look(spinOff, { volumesOnly: true }, parent, 'Attack on Titan')
    expect([taken.applied, taken.result.volumeMap]).toEqual([[], null])
    // A list that counts exactly these chapters is this work's, whatever it is called.
    const exact = await look(work(range(1, 63), { title: 'Kimetsu' }), { volumesOnly: true }, [30, 33], 'Demon Slayer')
    expect(exact.applied[0]).toMatchObject({ volumeMap: [30, 33], volumeMapSource: 'wikipedia' })
    // Any name the work goes by will do, such as the one AniList gives it.
    const named = work(range(1, 63), { title: 'Shingeki no Kyojin', anilist: { title: 'Attack on Titan', synonyms: [] } as unknown as Series['anilist'] })
    expect((await look(named, { volumesOnly: true }, parent, 'Attack on Titan')).applied[0]).toMatchObject({ volumeMap: parent })
  })
  it('settles a new series for good with its first chapters', async () => {
    const { applied } = await look(work(range(1, 2)))
    expect(applied[0]).toMatchObject({ volumeMap: SIZES, volumesByNumber: true })
    // Only the volume that is there gets a cover.
    expect(applied[0].covers).toEqual({ 1: 'v1.jpg' })
  })
})
