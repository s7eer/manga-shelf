import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KnownWorks, LearnedWorks, tableIn, tableOf, type LearnedWork } from '../src/main/feed/known-works'
import { nameKey } from '../src/shared/title-key'
import { packed, TABLE } from './known-table'

describe('works that are known by their names', () => {
  it('are found by any of them', () => {
    const solo = TABLE.find('Solo Leveling')!.work
    expect(solo).toMatchObject({ kind: 'manhwa', rating: 'safe', aniList: 105398 })
    expect(solo.readers).toBeGreaterThan(250_000)
    for (const name of ['Na Honjaman Level-Up', 'SOLO LEVELING', 'I Level Up Alone']) expect(TABLE.find(name)?.work.number, name).toBe(solo.number)
    expect(TABLE.find('رفع المستوى منفرداً', ['solo leveling'])?.work.number).toBe(solo.number)
    expect(TABLE.find('Gokushufudou')!.work.number).toBe(TABLE.find('The Way of the Househusband')!.work.number)
  })
  it('are found without what sites add to a name', () => {
    for (const name of ['Black haze [Remake]', 'Kingdom (WAN)', 'The Novel’s Extra (Remake)']) expect(TABLE.find(name), name).not.toBeNull()
    expect(TABLE.find('One Piece (Colored)')!.work.number).toBe(TABLE.find('One Piece')!.work.number)
  })
  it('are found by the ways sites write a famous one', () => {
    const spy = TABLE.find('SPY×FAMILY')!.work
    for (const name of ['Spy x Family', 'SPY X FAMILY', 'Spy × Family']) expect(TABLE.find(name)?.work.number, name).toBe(spy.number)
    expect(TABLE.find('Bungo Stray Dogs')?.work.number).toBe(TABLE.find('Bungou Stray Dogs')!.work.number)
  })
  it('are other works where the site names another kind', () => {
    expect(TABLE.find('Solo Leveling', [], 'manga')).toBeNull()
    expect(TABLE.find('Solo Leveling', [], 'novel')).toBeNull()
    expect(TABLE.find('Solo Leveling', [], 'manhwa')).not.toBeNull()
  })
  it('stand first by their readers where several have one name', () => {
    expect(TABLE.find('Kill My Love')!.all.map((work) => work.rating)).toEqual(['erotica', 'safe'])
  })
  it('are not made up', () => {
    for (const name of ['', '!!', 'ab', 'A Work Nobody Has Ever Written 12345']) expect(TABLE.find(name)).toBeNull()
  })
})

describe('works that were learned', () => {
  const learned = (number: number, name: string, more: Partial<LearnedWork> = {}): LearnedWork => ({ number, kind: 'manga', names: [nameKey(name)], mark: 8, readers: 1000, adult: false, ecchi: false, love: false, harem: false, ...more })
  it('are known from then on, by all their names', () => {
    const table = new LearnedWorks()
    expect([table.find('The Quiet Lamp'), table.version]).toEqual([null, 1])
    table.learn([learned(7, 'The Quiet Lamp', { names: ['thequietlamp', 'shizukanalamp'], kind: 'manhwa', readers: 9000 })])
    expect(table.version).toBe(2)
    // Its readers count as they are: nobody has lost any.
    expect(table.find('Shizuka na Lamp')?.work).toMatchObject({ number: 7, aniList: 7, kind: 'manhwa', rating: 'safe', readers: 9000, weight: 9000 })
    expect(table.find('Another Name', ['The Quiet Lamp [Remake]'])?.work.number).toBe(7)
    expect(new LearnedWorks([learned(8, 'Lamp', { adult: true })]).find('Lamp')?.work.rating).toBe('suggestive')
  })
  it('stand first by their readers where several have one name, and each once', () => {
    const table = new LearnedWorks([learned(1, 'Orange'), learned(2, 'Orange', { readers: 5000 })])
    table.learn([learned(1, 'Orange', { names: ['orange', 'orenji'] })])
    expect(table.find('Orange')!.all.map(({ number }) => number)).toEqual([2, 1])
    expect(table.find('Orenji')!.work.number).toBe(1)
    // A name alone never condemns a work.
    table.learn([learned(3, 'Orange', { adult: true, readers: 90_000 })])
    expect(table.find('Orange')!.all.map(({ number }) => number)).toEqual([2, 1, 3])
  })
})

describe('a table in the data folder', () => {
  const folder = mkdtempSync(join(tmpdir(), 'known-works-'))
  afterEach(() => { vi.restoreAllMocks() })
  it('counts when it is one, and is no trouble when it is not', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined), file = join(folder, 'known-works.json')
    expect(await tableIn(folder)).toBeNull()
    expect(quiet).not.toHaveBeenCalled()
    writeFileSync(file, JSON.stringify({ made: '2026-12-25', ...packed([['The Quiet Lamp', 'manga', 'safe', 9, 5000, 7]]) }))
    expect((await tableIn(folder))?.find('The Quiet Lamp')?.work.aniList).toBe(7)
    for (const broken of ['', '{', '[]', '{"works":7}', 'null']) { writeFileSync(file, broken); expect(await tableIn(folder), broken).toBeNull() }
    expect(quiet).toHaveBeenCalledTimes(5)
    rmSync(folder, { recursive: true, force: true })
  })
  it('that was cut off or changed never stops the page', () => {
    const { works, names } = packed()
    for (const odd of [{ works: '', names }, { works: works.slice(0, 40), names }, { works, names: names.slice(0, 41) }, { works: '***', names: '???' }]) {
      const table = new KnownWorks(odd)
      for (const name of ['One Piece', 'Berserk', 'Kill My Love', 'Solo Leveling']) expect(() => table.find(name)).not.toThrow()
    }
  })
})

it('a table is read once, and one that comes later, with a backup, counts at once', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'known-'))
  try {
    const table = tableOf(folder)
    expect(await table()).toBeNull()
    writeFileSync(join(folder, 'known-works.json'), JSON.stringify(packed()))
    const [one, other] = await Promise.all([table(), table()])
    expect(one?.find('Solo Leveling')?.work.aniList).toBe(105398)
    expect(other).toBe(one)
    rmSync(join(folder, 'known-works.json'))
    expect(await table()).toBe(one)
  } finally { rmSync(folder, { recursive: true, force: true }) }
})
