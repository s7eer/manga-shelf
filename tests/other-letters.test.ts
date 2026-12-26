// Works whose names are written in other letters than Latin ones: "هجوم العمالقة", "進撃の巨人", "ون بيس".
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { AniListClient, AniListService } from '../src/main/anilist'
import { CoverStore } from '../src/main/covers'
import { parseAniListSearchBody, scoreAniListCandidate } from '../src/shared/anilist'
import { latinPart, searchWords } from '../src/shared/names-online'
import { normalizeTitle } from '../src/shared/online'
import { lookupTitle } from '../src/shared/web-series'

const PNG = readFileSync(resolve(import.meta.dirname, 'fixtures/lookup/images/re-01.png'))
const temps: string[] = []
const tempDir = (): string => { const dir = mkdtempSync(join(tmpdir(), 'manga-letters-')); temps.push(dir); return dir }
afterEach(() => { for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true }) })
const json = (body: unknown): Response => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })

const titan = { id: 53390, title: { romaji: 'Shingeki no Kyojin', english: 'Attack on Titan', native: '進撃の巨人' }, synonyms: ['AoT'], format: 'MANGA', status: 'FINISHED', chapters: 141, volumes: 34, siteUrl: 'https://anilist.co/manga/53390' }
const piece = { id: 30013, title: { romaji: 'ONE PIECE', english: 'One Piece', native: 'ONE PIECE' }, synonyms: [], format: 'MANGA', status: 'RELEASING', siteUrl: 'https://anilist.co/manga/30013' }
/** AniList knows no Arabic names, as in real life; `asked` is what it was asked for. */
function aniList(directory: string, asked: string[], latinName?: (title: string) => Promise<{ title: string; anilistId: number | null } | null>): AniListService {
  const entries = [titan, piece]
  return new AniListService({
    directory, debounceMs: 999_999, latinName,
    client: new AniListClient({
      minIntervalMs: 0,
      fetch: async (_url, init) => {
        const { query, variables } = JSON.parse(String(init.body)) as { query: string; variables: { search?: string; id?: number } }
        asked.push(String(variables.search ?? variables.id))
        if (!query.includes('Page(')) return json({ data: { Media: entries.find((entry) => entry.id === variables.id) ?? null } })
        const words = variables.search?.toLowerCase() ?? ''
        return json({ data: { Page: { media: entries.filter((entry) => [entry.title.english, entry.title.romaji, entry.title.native].some((name) => name.toLowerCase().includes(words))) } } })
      }
    })
  })
}

const dex = {
  result: 'ok',
  data: [
    { id: 'bbbbbbbb-1111-2222-3333-444444444444', type: 'manga', attributes: { title: { en: 'Before the Fall' }, altTitles: [{ ar: 'هجوم العمالقة: قبل السقوط' }], links: { al: '77777' }, year: 2013, originalLanguage: 'ja' } },
    { id: 'aaaaaaaa-1111-2222-3333-444444444444', type: 'manga', attributes: { title: { 'ja-ro': 'Shingeki no Kyojin' }, altTitles: [{ ja: '進撃の巨人' }, ...Array.from({ length: 24 }, (_, n) => ({ xx: `Name ${n}` })), { en: 'Attack on Titan' }, { ar: 'هجوم العمالقة' }, { ar: 'العملاق المهاجم' }], links: { al: '53390' }, year: 2009, originalLanguage: 'ja' } }
  ]
}
    directory, covers: new CoverStore(join(directory, 'covers')),
      minIntervalMs: 0, sleep: async () => {},
      fetch: async (url) => {
        const target = new URL(url)
        asked.push(target.pathname === '/manga' ? `search ${target.searchParams.get('title')}` : target.pathname)
        if (target.pathname === '/manga') return json(/عمالق/.test(target.searchParams.get('title') ?? '') ? dex : { result: 'ok', data: [] })
        if (target.pathname === '/cover') return json({ result: 'ok', total: 1, data: [{ attributes: { volume: '1', locale: 'ja', fileName: 'v1.png' } }] })
        return target.pathname.startsWith('/covers/') ? new Response(PNG) : json({ result: 'ok', volumes: {} })
      }
    })
  })
}

describe('a name in other letters', () => {
  it('is one name, however its letters are written', () => {
    expect(normalizeTitle('هجوم العمالقة')).toBe(normalizeTitle('هُجوم  العمالقه'))
    expect(normalizeTitle('أوشي نو كو')).toBe(normalizeTitle('اوشي نو كو'))
    expect(normalizeTitle('هجوم العمالقة')).not.toBe(normalizeTitle('ون بيس'))
    expect(normalizeTitle('ワンピース One Piece')).toBe('onepiece')
  })
  it.each([
    // What people really write around a name: teams, sites, the kind, the chapter.
    ['هنتر x هنتر', null, 'هنتر x هنتر'], ['جوجو الجزء 7', null, 'جوجو الجزء 7'], ['الفصل', null, 'الفصل'],
    ['One Piece مترجم', 'One Piece', 'One Piece'], ['هجوم العمالقة (Attack on Titan) (2009)', 'Attack on Titan', 'هجوم العمالقة Attack on Titan'],
    ['برسيرك | Berserk', 'Berserk', 'برسيرك | Berserk'], ['أوشي نو كو [Oshi no Ko]', 'Oshi no Ko', 'أوشي نو كو Oshi no Ko'], ['Dr. Stone', 'Dr. Stone', 'Dr. Stone'], ['86', null, '86']
  ])('%s: in Latin letters it is %s', (name, latin, words) => {
    expect(latinPart(name)).toBe(latin)
    expect(searchWords(name)).toBe(words)
  })
  it('that an entry of AniList carries is certain', () => {
    const [entry] = parseAniListSearchBody({ data: { Page: { media: [{ ...titan, synonyms: ['هجوم العمالقة'] }] } } })
    expect(scoreAniListCandidate(entry, { title: 'هجوم العمالقة' })).toBe(100)
    expect(scoreAniListCandidate(entry, { title: '進撃の巨人' })).toBe(100)
    expect(scoreAniListCandidate(entry, { title: 'ون بيس' })).toBe(0)
  })
})

describe('AniList and two works with Arabic names', () => {
  it('what was chosen for one is never the answer for the other', async () => {
    const directory = tempDir(), asked: string[] = [], service = aniList(directory, asked)
    expect((await service.choose({ title: 'هجوم العمالقة' }, titan.id)).ok).toBe(true)
    const other = await service.lookup({ title: 'ون بيس' })
    expect(other.ok && other.value).toEqual({ match: null, candidates: [] })
    expect(asked).toContain('ون بيس')
    const same = await service.lookup({ title: 'هجوم العمالقة' })
    expect(same.ok && same.value.match?.id).toBe(titan.id)
  })
})

describe('a work that nobody at AniList calls by its Arabic name', () => {
    expect(await service.latinName('هجوم العمالقة')).toEqual({ title: 'Attack on Titan', anilistId: 53390 })
    expect(await service.latinName('هجوم العمالقه')).toEqual({ title: 'Attack on Titan', anilistId: 53390 })
    expect(await service.latinName('ون بيس')).toBeNull()
    expect(asked).toEqual(['search هجوم العمالقة', 'search ون بيس'])
  })
  it('gets its covers there without another question for its name', async () => {
    await service.latinName('هجوم العمالقة')
    const filled = await service.fillMissingCovers({ seriesId: 'one', title: 'هجوم العمالقة', volumes: [1] })
    expect(filled.ok && [filled.value.mangaTitle, Object.keys(filled.value.covers)]).toEqual(['Shingeki no Kyojin', ['1']])
    expect(asked.filter((line) => line.startsWith('search'))).toHaveLength(1)
  })
    const asked: string[] = []
    const byId = aniList(tempDir(), asked, async () => ({ title: 'Attack on Titan', anilistId: 53390 }))
    const found = await byId.lookup({ title: 'هجوم العمالقة' })
    expect(found.ok && [found.value.match?.id, found.value.match?.confidence, found.value.match?.manual]).toEqual([53390, 100, undefined])
    const again = await byId.lookup({ title: 'هجوم العمالقة' })
    expect(again.ok && again.value.match?.id).toBe(53390)
    expect(asked).toEqual(['هجوم العمالقة', '53390'])
    const byName = await aniList(tempDir(), [], async () => ({ title: 'Attack on Titan', anilistId: null })).lookup({ title: 'هجوم العمالقة' })
    expect(byName.ok && byName.value.match?.id).toBe(53390)
    // One with a Latin name is nobody else's business.
    const latin = await aniList(tempDir(), [], async () => { throw new Error('asked') }).lookup({ title: 'Unknown Work' })
    expect(latin).toEqual({ ok: true, value: { match: null, candidates: [] } })
  })
})

describe('what a work is looked up by', () => {
  const anilist = { english: 'Attack on Titan', romaji: 'Shingeki no Kyojin' }
  it.each([
    ['its own name', { title: 'Attack on Titan', aliases: ['AoT'] }, 'Attack on Titan'],
    ['the Latin part of a name in two scripts', { title: 'هجوم العمالقة - Attack on Titan' }, 'Attack on Titan'],
    ['a name it is also known by', { title: 'هجوم العمالقة', aliases: ['مهاجمة العمالقة', 'Attack on Titan'] }, 'Attack on Titan'],
    ['what AniList calls it', { title: 'هجوم العمالقة', anilist }, 'Attack on Titan'],
    ['the name in its address', { title: 'ون بيس', web: { url: 'https://site.test/manga/one-piece/' } }, 'one piece'],
    ['the name of its folder', { title: 'هجوم العمالقة', rootPath: 'F:\\Manga\\Attack on Titan' }, 'Attack on Titan'],
    ['its Arabic name, in a folder for all manga', { title: 'هجوم العمالقة', rootPath: 'F:\\Manga' }, 'هجوم العمالقة'],
    ['its Arabic name in a new folder', { title: 'هجوم العمالقة', rootPath: 'F:\\New folder (2)' }, 'هجوم العمالقة'],
    ['its Arabic name without the words around it when there is no other', { title: 'هجوم العمالقة مانجا', aliases: ['مهاجمة العمالقة'] }, 'هجوم العمالقة'],
    ['its Arabic name, not a word for what it is', { title: 'هجوم العمالقة manga vol 2' }, 'هجوم العمالقة'],
    ['a short name', { title: 'Q' }, 'Q'], ['a name of numbers', { title: '20 السنة' }, '20 السنة']
  ])('%s', (_what, series, expected) => expect(lookupTitle(series as Parameters<typeof lookupTitle>[0])).toBe(expected))
})
