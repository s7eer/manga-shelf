import { describe, expect, it } from 'vitest'
import { fameOf } from '../src/main/feed/arrange'
import { keptOut, type OutFacts } from '../src/main/feed/kept-out'
import type { Work } from '../src/main/feed/works'
import { TABLE } from './known-table'

const why = (name: string | null, more: Partial<OutFacts> = {}) => keptOut({ work: name ? TABLE.find(name)!.work : null, sites: [], mostRead: 0, ...more })
const says = (...genres: string[]) => ({ sites: [{ genres }] })

describe('what never stands on the page', () => {
  it('keeps what is violent, dark and great, whatever its site calls it', () => {
    for (const name of ['Berserk', 'Vagabond', 'Goblin Slayer', 'Gantz', 'Tokyo Ghoul', 'Dorohedoro', 'Chainsaw Man', 'Monster', 'Homunculus', 'Ichi the Killer', 'Elfen Lied', 'Made in Abyss', 'Mushoku Tensei', 'Overlord', 'Nana']) expect(why(name), name).toBeNull()
    expect(why('Berserk', says('Adult', 'Ecchi', 'Smut'))).toBeNull()
    expect(why('Vagabond', { sites: [{ adult: true }] })).toBeNull()
  })
  it('leaves out what is made to arouse', () => {
    for (const word of ['Hentai', 'smut', 'هنتاي', 'سمت', 'إباحي']) expect(why(null, says('Drama', word)), word).toBe('explicit')
    expect(why('Solo Leveling', { blocked: true })).toBe('explicit')
    expect(why('Interspecies Reviewers')).toBe('erotic')
    for (const rating of ['pornographic', 'erotica']) expect(why(null, { sites: [{ rating }] })).toBe('erotic')
    expect(why(null, { aniList: { adult: true, ecchi: false, readers: 90_000 } })).toBe('adult')
    expect(why(null, { updatesAdult: true })).toBe('adult')
  })
  it('believes a site that says "adult", except where the work is known to be safe', () => {
    for (const word of ['Adult', 'بالغ', 'للكبار']) expect(why(null, says(word)), word).toBe('adult')
    expect(why('Oyasumi Punpun', { sites: [{ genres: ['Adult', 'Drama'], adult: true }] })).toBeNull()
  })
  it('never goes by an age mark, by blood or by a love story', () => {
    expect(why(null, says('Mature', '18+', '+18', 'Seinen', 'Josei', 'Gore', 'عنف', 'رعب', 'Romance', 'رومانسي', "Boys' Love", 'Yuri', 'Psychological'))).toBeNull()
  })
  it('leaves out cheap works that live from it, unless everybody reads them', () => {
    for (const word of ['Ecchi', 'إيتشي', 'ايتشى']) expect(why(null, says(word)), word).toBe('ecchi')
    expect(why('Freezing')).toBe('harem')
    // A site that rates its works lists some that few follow: nobody has praised those.
    for (const word of ['Harem', 'Shota', 'Loli']) expect(why(null, { sites: [{ rating: 'suggestive', genres: ['Drama', word] }] }), word).toBe('harem')
    expect(why(null, { sites: [{ rating: 'safe', genres: ['Harem'] }] })).toBeNull()
    expect(why('Mushoku Tensei', { sites: [{ rating: 'suggestive', genres: ['Harem'] }] })).toBeNull()
    expect(why('Martial Peak')).toBe('harem')
    expect(why('Martial Peak', { mostRead: 2, ...says('Ecchi') })).toBeNull()
    expect(why(null, { aniList: { adult: false, ecchi: true, readers: 5000 } })).toBe('ecchi')
    expect(why(null, { aniList: { adult: false, ecchi: true, readers: 60_000 } })).toBeNull()
    // Many readers save nothing that is erotic.
    expect(why('Interspecies Reviewers', { mostRead: 5 })).toBe('erotic')
  })
  it('does not believe the word of one site against a work that very many read, when AniList does not say it', () => {
    const aniList = { adult: false, ecchi: false, readers: 120_000 }
    expect(why('Dandadan', says('Ecchi'))).toBe('ecchi')
    expect(why('Dandadan', { ...says('Ecchi'), aniList })).toBeNull()
    expect(why('Dandadan', { ...says('Ecchi'), aniList: { ...aniList, readers: 9000 } })).toBe('ecchi')
    expect(why('Dandadan', { ...says('Ecchi'), aniList: { ...aniList, ecchi: true } })).toBe('ecchi')
    expect(why('Dandadan', { ...says('Ecchi', 'Smut'), aniList })).toBe('explicit')
  })
  it('does not condemn a work for the name it shares, when its site tells its genres', () => {
    expect(TABLE.find('Kill My Love')!.all.map((work) => work.rating)).toEqual(['erotica', 'safe'])
    expect(why('Kill My Love', { doubtful: true, ...says('Drama', 'Mystery') })).toBeNull()
    expect(why('Kill My Love', { doubtful: true })).toBe('erotic')
    expect(why('Kill My Love', { doubtful: true, ...says('Drama', 'Smut') })).toBe('explicit')
  })
})

describe('how well known a work is', () => {
  const fame = (name: string | null, more: Partial<Work> = {}) => fameOf({ id: 'x', novel: false, known: name ? TABLE.find(name)!.work : null, entries: [], mostRead: 0, bestPlace: Infinity, ...more })
  it('goes by readers and marks', () => {
    expect(fame('One Piece')).toBeCloseTo(Math.log10(143_000) + 1.05, 1)
    expect(fame('One Piece')).toBeGreaterThan(fame('Hunter x Hunter'))
    // Works from Korea and China count four times.
    expect(fame('Solo Leveling')).toBeCloseTo(Math.log10(4 * 320_000) + 0.82, 1)
    expect(fame(null)).toBeCloseTo(1.5)
  })
  it('grows with the lists of the most read', () => {
    expect(fame('Kingdom', { mostRead: 1, bestPlace: 0 }) - fame('Kingdom')).toBeCloseTo(0.6, 1)
    expect(fame('Kingdom', { mostRead: 2, bestPlace: 39 }) - fame('Kingdom')).toBeCloseTo(0.6, 1)
  })
  it('lets the lists of their sites decide about novels', () => {
    const novel = (mostRead: number, bestPlace = Infinity) => fame(null, { novel: true, mostRead, bestPlace })
    expect(novel(1, 0)).toBeGreaterThan(novel(1, 20))
    expect(novel(1, 39)).toBeGreaterThan(novel(0))
    expect(novel(2, 5)).toBeGreaterThan(novel(1, 5))
  })
})
