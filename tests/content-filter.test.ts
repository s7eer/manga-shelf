import { describe, expect, it } from 'vitest'
import { isExplicitGenre, isExplicitSite, isExplicitTitle, isExplicitWork } from '../src/main/content-filter'
import { SourceService } from '../src/main/sources/service'
import type { SourceConnector } from '../src/main/sources/base'

/** Violent, dark or mature works people love: the filter must never touch them. */
const KEEP = ['Berserk', 'Monster', 'Vagabond', 'Vinland Saga', 'Goblin Slayer', 'Gantz', 'Oyasumi Punpun', 'Goodnight Punpun', 'Homunculus', 'Ichi the Killer',
  'Tokyo Ghoul', 'Tokyo Ghoul:re', 'Dorohedoro', 'Claymore', 'Devilman', 'Parasyte', '20th Century Boys', 'Pluto', 'Uzumaki', 'Tomie', 'Battle Royale', 'Shigurui',
  'Blade of the Immortal', 'Hellsing', 'Elfen Lied', 'Akira', 'Kingdom', 'Real', 'Chainsaw Man', 'Fire Punch', 'Made in Abyss', 'Prison School', 'Blood on the Tracks',
  'Killing Stalking', 'Bastard', 'Sweet Home', 'Nana', 'Lookism', 'Solo Leveling', 'One Piece', 'Skip Beat!', 'Jujutsu Kaisen', 'Choujin X', 'JoJolion']

describe('content filter', () => {
  it('keeps mature classics', () => expect(KEEP.filter(isExplicitTitle)).toEqual([]))
  it('never judges by an age mark', () => {
    for (const genre of ['Adult', 'Mature', '18+', '+18', 'Ecchi', 'Seinen', 'Gore', 'Sexual Violence', 'Psychological', 'للكبار', 'Josei', 'Romance']) expect(isExplicitGenre(genre), genre).toBe(false)
    expect(isExplicitWork({ title: 'Berserk', genres: ['Adult', 'Mature', 'Gore'] })).toBe(false)
  })
  it('refuses fan-made erotica on a site that rates its works, and no published work with that rating', () => {
    const rated = (rating: string, genres: string[]): boolean => isExplicitWork({ title: 'A Quiet Road', rating, genres })
    expect([rated('erotica', ['Drama', 'Doujinshi']), rated('erotica', ['Drama', 'Gore']), rated('safe', ['Doujinshi']), isExplicitWork({ title: 'A Quiet Road', genres: ['Doujinshi'] })]).toEqual([true, false, false, false])
  })
  it('refuses explicit works', () => {
    for (const genre of ['Hentai', 'smut', 'Pornographic', 'هنتاي', 'إباحي']) expect(isExplicitGenre(genre), genre).toBe(true)
    expect(isExplicitTitle('Secret Class')).toBe(true)
    expect(isExplicitTitle('Secret Class (Uncensored) [Raw]')).toBe(true)
  })
  it('reads what a site says about itself', () => {
    expect(isExplicitSite('<title>Read Hentai Free</title>')).toBe(true)
    expect(isExplicitSite('<meta name="rating" content="RTA-5042-1996-1400-1577-RTA">')).toBe(true)
    expect(isExplicitSite('<title>Read manga online</title><a href="/genre/adult">Adult</a>')).toBe(false)
  })
  it('cleans listings, refuses the work itself, and remembers it', async () => {
    const item = (title: string) => ({ sourceId: 'hazelwood' as const, url: `https://x.com/${title}`, title, thumbnail: null, latestChapter: null })
    const listing = { items: ['Berserk', 'Secret Class', 'Quiet Name'].map(item), hasMore: false, page: 1 }
    const connector: SourceConnector = {
      info: { id: 'hazelwood', name: 'X', baseUrl: 'https://x.com', language: 'en', hasSearch: true }, imageHostSuffixes: [],
      browse: async () => listing, search: async () => listing, chapterPages: async (chapterUrl) => ({ chapterUrl, images: [] }),
      details: async (url) => ({ ...item(url.split('/').pop()!), description: null, author: null, artist: null, status: 'unknown', chapters: [], genres: url.endsWith('Quiet Name') ? ['Smut'] : ['Mature'] })
    }
    const service = new SourceService({ connectors: [connector] })
    const titles = async () => { const result = await service.browse('hazelwood', 1); return result.ok ? result.value.items.map((entry) => entry.title) : [] }
    expect(await titles()).toEqual(['Berserk', 'Quiet Name'])
    expect(await service.details('hazelwood', 'https://x.com/Berserk')).toMatchObject({ ok: true })
    expect(await service.details('hazelwood', 'https://x.com/Quiet Name')).toMatchObject({ ok: false, error: 'explicit' })
    expect(await titles()).toEqual(['Berserk'])
    // A list that prints the genres says it at once, and "Adult" alone says nothing.
    listing.items.push({ ...item('Silent Name'), genres: ['Drama', 'Smut'] } as ReturnType<typeof item>, { ...item('Loud Name'), genres: ['Adult'] } as ReturnType<typeof item>)
    expect(await titles()).toEqual(['Berserk', 'Loud Name'])
  })
  it('reads a name of any length in no time', () => {
    const start = process.cpuUsage()
    for (const sign of ['(', '[(', '{', '([{', '() ']) expect(isExplicitTitle(sign.repeat(100_000))).toBe(false)
    const { user, system } = process.cpuUsage(start)
    expect((user + system) / 1000).toBeLessThan(1500)
  })
})
