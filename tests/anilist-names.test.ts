/** Several works of one name on AniList, with what it really answered on 24 December 2026: which of them somebody has, and when nobody can know. */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { AniListClient, AniListService } from '../src/main/anilist'
import { CoverStore } from '../src/main/covers'
import { anilistIdIn, parseAniListMediaNode, rankAniListMedia, scoreAniListCandidate, type AniListMedia, type AniListQuery, type AniListSearchResult } from '../src/shared/anilist'
import { decideAniListInfo, nameMatches } from '../src/shared/auto-lookup'
import { bareTitle, normalizeTitle, yearIn } from '../src/shared/online'
import answers from './fixtures/anilist-names.json'
import { makePng } from './fixtures'

type Row = [id: number, english: string | null, romaji: string, synonyms: string[], chapters: number | null, popularity: number, year: number | null, country: string, by: string]
const node = ([id, english, romaji, synonyms, chapters, popularity, year, country, by]: Row): Record<string, unknown> => ({
  id, title: { english, romaji, native: null }, synonyms, chapters, popularity, format: 'MANGA', status: 'FINISHED', startDate: { year }, countryOfOrigin: country,
  siteUrl: `https://anilist.co/manga/${id}`, coverImage: { large: `https://covers.example/${id}.png` }, staff: { edges: [{ role: 'Story & Art', node: { name: { full: by } } }] }
})
const known = answers as unknown as Record<string, Row[]>
const entries = (name: string): AniListMedia[] => known[name].map((row) => parseAniListMediaNode(node(row))!)
const upTo = (count: number): number[] => Array.from({ length: count }, (_, index) => index + 1)
/** What is taken without asking for a folder of this name with so many chapters; null when the person is asked. */
const taken = (folder: string, chapters: number, name = folder): number | null => {
  const { media, confident } = decideAniListInfo(entries(name), { title: folder, folderName: folder, chapterNumbers: upTo(chapters) })
  return confident ? media!.id : null
}

describe('works that share their name', () => {
  it.each<[string, number, number | null, string]>([
    ['Orange', 22, 65573, 'by Ichigo Takano, though four others are called the same and it has 39 chapters'],
    ['Orange', 5, 65573, 'also with the first five chapters only'],
    ['Ares', 188, 31076, 'and not "Area", which has twelve chapters and that name among its others'],
    ['Ares', 10, 31076, 'also when the number of chapters would fit both'],
    ['Bastard', 94, 86964, 'the webtoon with exactly as many chapters'],
    ['Happiness', 50, 86136, 'one of nine'],
    ['Happiness', 1, 86136, 'one chapter is no sign for a one-shot'],
    ['Monster', 162, 30001, ''],
    ['Nana', 84, 30028, ''],
    ['Zero', 20, null, 'four that are known alike'],
    ['Hero', 20, null, 'nobody reads any of them'],
    ['Eden', 127, null, '"Eden: It’s an Endless World!" was not in the answer, and the others are too short or hardly known']
  ])('%s with %i chapters: %s %s', (name, chapters, id) => {
    expect(taken(name, chapters)).toBe(id)
  })
  it('the one somebody has may be the lesser known: its signs in the name keep it from being taken for the other', () => {
    expect(taken('Bastard!!', 50, 'Bastard')).toBeNull()
    expect(taken('Bastard!!', 130, 'Bastard')).toBe(30611)
  })
  it('a year behind the name settles it', () => {
    expect(taken('Monster (1994)', 3, 'Monster')).toBe(30001)
    expect(taken('Happiness (2006)', 9, 'Happiness')).not.toBe(86136)
    expect(taken('Zero (1990)', 20, 'Zero')).toBe(46325)
  })
  it('that nobody knows the year of a work is no sign for it', () => {
    const two = entries('Hero').filter(({ id }) => id === 34146 || id === 209913)
    expect(two.map(({ startYear }) => startYear)).toContain(null)
    expect(decideAniListInfo(two, { title: 'Hero', chapterNumbers: upTo(20) }).confident).toBe(false)
  })
  it('the likeliest stands first in the list that is offered', () => {
    const first = (name: string, chapters: number): number[] => rankAniListMedia(entries(name), { title: name, chapterNumbers: upTo(chapters) }).slice(0, 2).map(({ media }) => media.id)
    expect(first('Zero', 20)).toEqual([46325, 33885])
    expect(first('Orange', 22)[0]).toBe(65573)
  })
  it('a work that is alone under its name is taken, however few know it, unless it is far too short', () => {
    const [entry] = entries('Hero')
    const alone = (chapters: number | null, here: number): boolean => decideAniListInfo([{ ...entry, chapters }], { title: 'Hero', chapterNumbers: upTo(here) }).confident
    expect([alone(null, 300), alone(40, 44), alone(12, 188)]).toEqual([true, true, false])
  })
})

describe('names as programs and people write them', () => {
  it.each([
    ['Monster (1994)', 'Monster'], ['Berserk (1989)', 'Berserk'], ['Vagabond [EN]', 'Vagabond'], ['[Lamp Scans] One Piece', 'One Piece'], ['One Piece (Digital Colored Comics)', 'One Piece'],
    ['Naruto v01-v72 (2003-2015) (Digital)', 'Naruto'], ['Bleach Vol. 1-74', 'Bleach'], ['Gantz (2000-2013) (Complete)', 'Gantz'], ['【漢化】Dorohedoro', 'Dorohedoro'], ['Kingdom c001-120', 'Kingdom'], ['ون بيس (مكتمل)', 'ون بيس'],
    // These belong to the name.
    ['[Oshi no Ko]', '[Oshi no Ko]'], ['20th Century Boys', '20th Century Boys'], ['Mob Psycho 100', 'Mob Psycho 100'], ['Steins;Gate (Boukan no Rebellion)', 'Steins;Gate (Boukan no Rebellion)'], ['86', '86'], ['(1994)', '(1994)'], ['K-On! (College)', 'K-On! (College)'], ['Zom 100', 'Zom 100']
  ])('%s is looked up as %s', (folder, title) => {
    expect(bareTitle(folder)).toBe(title)
  })
  it('a year is one only in brackets', () => {
    expect([yearIn('Monster (1994)'), yearIn('Naruto (2003-2015) (Digital)'), yearIn('Blade Runner 2049'), yearIn('Vagabond')]).toEqual([1994, 2003, null, null])
  })
  it('titles in other alphabets are compared by their own letters', () => {
    expect(normalizeTitle('ون بيس')).not.toBe(normalizeTitle('ناروتو'))
    expect(nameMatches('هجوم العمالقة 2', 'قاتل الشياطين 2')).toBe(false)
    expect(nameMatches('進撃の巨人', '進撃の巨人')).toBe(true)
    // What stands in other letters beside a Latin title does not count, as before.
    expect([normalizeTitle('One Piece (ワンピース)'), normalizeTitle('Tōkyō Ghoul :re'), normalizeTitle('The Moon'), normalizeTitle('Kærlighed 2')]).toEqual(['onepiece', 'tokyoghoulre', 'moon', 'krlighed2'])
    const entry = parseAniListMediaNode({ ...node(known.Hero[0]), title: { romaji: 'Kimetsu no Yaiba 2', english: null, native: '鬼滅の刃 2' } })!
    expect([scoreAniListCandidate(entry, { title: 'قاتل الشياطين 2' }), scoreAniListCandidate(entry, { title: '鬼滅の刃2' })]).toEqual([0, 100])
  })
  it('an address of AniList names its entry', () => {
    expect(['https://anilist.co/manga/65573/orange/', 'anilist.co/manga/65573', 'https://anilist.co/anime/65573', 'orange', 'https://evil.example/anilist.co/manga/1'].map(anilistIdIn)).toEqual([65573, 65573, null, null, null])
  })
})

describe('the person puts it right', () => {
  const dirs: string[] = []
  afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })
  const pictures = new Map<string, Buffer>()
  const pictureOf = (id: number): Buffer => { const key = String(id); if (!pictures.has(key)) pictures.set(key, makePng(20 + (id % 50), 30)); return pictures.get(key)! }
  /** AniList with these answers; `asked` is everything it was asked for. */
  function start(lists: Record<string, Row[]>) {
    const directory = mkdtempSync(join(tmpdir(), 'manga-anilist-'))
    dirs.push(directory)
    const asked: string[] = []
    const all = new Map(Object.values(lists).flat().map((row) => [row[0], row]))
    const fetch = async (url: string, init: { body?: string }): Promise<Response> => {
      const picture = /\/(\d+)\.png$/.exec(url)
      if (picture) { asked.push(`cover ${picture[1]}`); return new Response(new Uint8Array(pictureOf(Number(picture[1])))) }
      const { variables } = JSON.parse(init.body!) as { variables: { search?: string; id?: number } }
      asked.push(String(variables.search ?? variables.id))
      const data = variables.search !== undefined ? { Page: { media: (lists[variables.search] ?? []).map(node) } } : { Media: all.has(variables.id!) ? node(all.get(variables.id!)!) : null }
      return new Response(JSON.stringify({ data }))
    }
    const covers = new CoverStore(join(directory, 'covers'))
    const service = new AniListService({ directory, covers, client: new AniListClient({ fetch, minIntervalMs: 0 }), getAccountId: () => 7, getToken: () => null, debounceMs: 60_000 })
    return { service, asked, covers }
  }
  const got = async (answer: ReturnType<AniListService['lookup']>): Promise<AniListSearchResult> => { const result = await answer; if (!result.ok) throw new Error(result.error); return result.value }
  const orange: AniListQuery = { title: 'Orange', folderName: 'Orange', seriesId: 'orange-1', chapterNumbers: upTo(22), hasCustomCovers: true }

  it('the others are offered beside the one that was taken, and beside the one that was chosen', async () => {
    const { service } = start({ Orange: known.Orange })
    const found = await got(service.lookup(orange))
    expect([found.match?.id, found.candidates.length, found.candidates[0].id]).toEqual([65573, 9, 65573])
    expect((await got(service.lookup(orange))).candidates).toHaveLength(9)
    await got(service.choose(orange, 174080))
    expect((await got(service.lookup(orange))).candidates.map(({ id }) => id).slice(0, 2)).toEqual([174080, 65573])
  })
  it('the cover of the wrong entry goes with it, and one the person chose stays', async () => {
    const { service, covers } = start({ Orange: known.Orange })
    const wrong = await covers.importBytes('orange-1', 1, pictureOf(174080))
    const now = { id: 174080, cover: wrong }
    const chosen = await got(service.choose({ ...orange, now }, 65573))
    expect(chosen.match?.cover).toEqual({ volume: 1, name: await covers.importBytes('orange-1', 1, pictureOf(65573)), instead: wrong })
    const own = await covers.importBytes('orange-1', 1, makePng(99, 99))
    expect((await got(service.choose({ ...orange, now: { ...now, cover: own } }, 65573))).match?.cover).toBeNull()
  })
  it('what was chosen is asked for by its number when it is refreshed', async () => {
    const { service, asked } = start({ Orange: known.Orange })
    await got(service.choose(orange, 65573))
    await got(service.choose(orange, 65573))
    expect(asked).toEqual(['65573'])
    expect((await got(service.choose({ ...orange, force: true }, 65573))).match).toMatchObject({ id: 65573, manual: true })
    expect(asked).toEqual(['65573', '65573'])
  })
  it('chapters that wait to be sent for the wrong entry are not sent', async () => {
    const { service } = start({ Orange: known.Orange })
    service.queueProgress({ seriesId: 'orange-1', mediaId: 174080, chapterNumbers: upTo(10), readKeys: upTo(10).map(String), totalChapters: 16 })
    expect(service.getSyncState().pending).toBe(1)
    await got(service.choose(orange, 65573))
    expect(service.getSyncState().pending).toBe(0)
    service.quit()
  })
  it('two Arabic titles are two works: the entry chosen for one is not given to the other', async () => {
    const { service, asked } = start({ 'ون بيس': [known.Hero[0]] })
    await got(service.lookup({ title: 'ون بيس' }))
    await got(service.choose({ title: 'ون بيس' }, known.Hero[0][0]))
    const other = await got(service.lookup({ title: 'ناروتو' }))
    expect([other.match, other.candidates]).toEqual([null, []])
    expect(asked).toEqual(['ون بيس', 'ناروتو'])
  })
  it('a name with a year or a group is asked for without them, then as it is', async () => {
    const { service, asked } = start({ Monster: known.Monster })
    expect((await got(service.lookup({ title: 'Monster (1994)', chapterNumbers: upTo(162) }))).match?.id).toBe(30001)
    await got(service.lookup({ title: 'Nothing (here) [EN]' }))
    expect(asked).toEqual(['Monster', 'Nothing (here)', 'Nothing (here) [EN]', 'Nothing'])
  })
  it('a pasted address is the entry it leads to', async () => {
    const { service } = start({ Orange: known.Orange })
    const found = await got(service.lookup({ title: 'https://anilist.co/manga/65573/orange/', force: true }))
    expect([found.match, found.candidates.map(({ id }) => id)]).toEqual([null, [65573]])
  })
})
