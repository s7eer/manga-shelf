/** Covers that were replaced stay as long as a copy of the library names them: going back must not lose a picture. */
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { CoverStore } from '../src/main/covers'
import { LibraryStore } from '../src/main/library-store'
import { emptyLibrary, type Library, type Series } from '../src/shared/types'

const dirs: string[] = []
const fresh = (): string => { const dir = mkdtempSync(join(tmpdir(), 'manga-covers-')); dirs.push(dir); return dir }
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })

const DAY = 24 * 60 * 60_000
const picture = (tint: number): Uint8Array => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, tint])
const withCovers = (customCovers: Record<string, string>): Library => {
  const series: Series = {
    id: 'road', title: 'Silver Road', rootPath: 'C:\\books\\road', volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, customCovers,
    chapters: [{ key: '1', number: 1, label: 'Chapter 1', file: 'ch1.cbz', kind: 'zip', variants: [] }]
  }
  return { ...emptyLibrary(), series: [series] }
}
const pictures = (covers: CoverStore): string[] => readdirSync(covers.directory).filter((name) => name.endsWith('.jpg')).sort()

describe('covers that were replaced', () => {
  it('stay while a copy of the library has them, and go when it does not any more', async () => {
    const dir = fresh()
    let now = Date.parse('2026-12-24T12:00:00')
    const covers = new CoverStore(join(dir, 'covers'))
    const store = (): LibraryStore => { const made = new LibraryStore(dir, { now: () => now }); made.load(); return made }
    const [old, better, best] = await Promise.all([1, 2, 3].map((tint) => covers.importBytes('road', 1, picture(tint))))
    writeFileSync(join(dir, 'library.json'), JSON.stringify({ ...withCovers({ 1: old }), generation: 1, seriesCount: 1, savedAt: now }))
    // The first change of the day keeps the library as it was, with the old cover.
    await store().save(withCovers({ 1: better }))
    await covers.letGo(old)
    await covers.clear((names) => store().namesInUse(names))
    expect(pictures(covers)).toEqual([old, better].sort().concat(best).sort())
    // Somebody goes back to that copy.
    const [copy] = store().listCopies().filter((entry) => entry.why === 'day')
    const back = store()
    expect(readdirSync(covers.directory)).toContain(back.goBackTo(copy.id).series[0].customCovers!['1'])
    // Weeks later, and changed every day, no copy knows it any more.
    for (let day = 1; day <= 18; day++) {
      now += DAY
      const today = store()
      await today.save({ ...withCovers({ 1: best }), read: { road: [String(day)] } })
    }
    await covers.letGo(better)
    await covers.clear((names) => store().namesInUse(names))
    // What was replaced by going back is kept for good (its last three), so its cover is as well.
    const kept = readdirSync(dir).filter((name) => name.startsWith('library.')).map((name) => readFileSync(join(dir, name), 'utf8')).join()
    expect(kept.includes(old)).toBe(false)
    expect(pictures(covers)).toEqual([better, best].filter((name) => kept.includes(name)).sort())
  }, 20_000)

  it('go soon when nobody ever kept them', async () => {
    const dir = fresh()
    const covers = new CoverStore(join(dir, 'covers'))
    const [small, large] = await Promise.all([1, 2].map((tint) => covers.importBytes('road', 1, picture(tint))))
    writeFileSync(join(dir, 'library.json'), JSON.stringify({ ...withCovers({ 1: large }), generation: 1, seriesCount: 1 }))
    await covers.letGo(small)
    // Also after a restart in between.
    const again = new CoverStore(join(dir, 'covers'))
    await again.clear((names) => new LibraryStore(dir).namesInUse(names))
    expect(pictures(covers)).toEqual([large])
  })

  it('never lets go of anything while a library or a copy cannot be read, nor of what is no cover', async () => {
    const dir = fresh()
    const covers = new CoverStore(join(dir, 'covers'))
    const name = await covers.importBytes('road', 1, picture(1))
    await covers.letGo(name)
    await covers.letGo('..\\library.json')
    await covers.clear(async (names) => new Set(names))
    expect(pictures(covers)).toEqual([name])
    await covers.clear(async () => { throw new Error('locked') })
    expect(pictures(covers)).toEqual([name])
    // A file that was damaged and put aside may be all there is.
    writeFileSync(join(dir, 'library.json.corrupt-1798082414711'), `{"series":[{"customCovers":{"1":"${name}"`)
    await covers.clear((names) => new LibraryStore(dir).namesInUse(names))
    expect(pictures(covers)).toEqual([name])
  })

  it('knows which covers of a library are not there', async () => {
    const dir = fresh()
    const covers = new CoverStore(join(dir, 'covers'))
    const name = await covers.importBytes('road', 1, picture(1))
    expect(covers.missingOf(withCovers({ 1: name, 2: 'road_v2_bbbbbbbbbb.jpg' }))).toEqual(['road_v2_bbbbbbbbbb.jpg'])
    rmSync(covers.directory, { recursive: true, force: true })
    expect(covers.missingOf(withCovers({ 1: name }))).toEqual([])
  })

  it('knows a cover of a book that is away is not there', async () => {
    const dir = fresh()
    const covers = new CoverStore(join(dir, 'covers'))
    const library = withCovers({})
    library.series[0].awayCovers = { 'v2-c1': 'road_v2_bbbbbbbbbb.jpg' }
    expect(covers.missingOf(library)).toEqual(['road_v2_bbbbbbbbbb.jpg'])
  })
})
