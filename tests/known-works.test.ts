import { describe, expect, it } from 'vitest'
import { knownWorks } from '../src/main/feed/known-works'

describe('works that are known by their names', () => {
  it('finds a work by any of its names', async () => {
    const table = await knownWorks()
    const solo = table.find('Solo Leveling')!.work
    expect(solo).toMatchObject({ kind: 'manhwa', rating: 'safe', aniList: 105398 })
    expect(solo.readers).toBeGreaterThan(250_000)
    for (const name of ['Na Honjaman Level-Up', 'SOLO LEVELING', 'I Level Up Alone']) expect(table.find(name)?.work.number, name).toBe(solo.number)
    expect(table.find('رفع المستوى منفرداً', ['solo leveling'])?.work.number).toBe(solo.number)
    expect(table.find('Gokushufudou')!.work.number).toBe(table.find('The Way of the Househusband')!.work.number)
  })
  it('leaves out what sites add to a name', async () => {
    const table = await knownWorks()
    for (const name of ['Black haze [Remake]', 'Kingdom (WAN)', 'The Novel’s Extra (Remake)']) expect(table.find(name), name).not.toBeNull()
    expect(table.find('One Piece (Colored)')!.work.number).toBe(table.find('One Piece')!.work.number)
  })
  it('knows a famous work by the ways sites write it, and does not mix it up with a small one named after it', async () => {
    const table = await knownWorks()
    const spy = table.find('SPY×FAMILY')!.work
    expect(spy.readers).toBeGreaterThan(100_000)
    for (const name of ['Spy x Family', 'SPY X FAMILY', 'Spy × Family']) expect(table.find(name)?.work.number, name).toBe(spy.number)
    expect(table.find('Bungo Stray Dogs')?.work.number).toBe(table.find('Bungou Stray Dogs')!.work.number)
  })
  it('is another work where the site names another kind', async () => {
    const table = await knownWorks()
    expect(table.find('Solo Leveling', [], 'manga')).toBeNull()
    expect(table.find('Solo Leveling', [], 'novel')).toBeNull()
    expect(table.find('Solo Leveling', [], 'manhwa')).not.toBeNull()
  })
  it('does not know what it does not know', async () => {
    const table = await knownWorks()
    for (const name of ['', '!!', 'ab', 'A Work Nobody Has Ever Written 12345']) expect(table.find(name)).toBeNull()
  })
})
