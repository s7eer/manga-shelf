import { describe, expect, it } from 'vitest'
import { AddedSiteConnector } from '../src/main/sources/added-site'
import { wordings } from '../src/main/sources/search-words'
import { madeUpSite, THEME } from './made-up-site'

describe('how a name is written for a search', () => {
  it.each([
    ['one piece', ['one piece']],
    ['  ون   بيس ', ['ون بيس']],
    // As a keyboard types it, without its signs, and the longest piece between them.
    ['Omniscient Reader’s Viewpoint', ["Omniscient Reader's Viewpoint", 'Omniscient Reader Viewpoint', 'Omniscient Reader']],
    ['Kusuriya no Hitorigoto – Maomao no Koukyuu Nazotoki Techou', ['Kusuriya no Hitorigoto - Maomao no Koukyuu Nazotoki Techou', 'Kusuriya no Hitorigoto Maomao no Koukyuu Nazotoki Techou', 'Maomao no Koukyuu Nazotoki Techou']],
    ['Kaguya-sama', ['Kaguya-sama', 'Kaguya sama', 'Kaguya']],
    ['Don’t Toy With Me, Miss Nagatoro', ["Don't Toy With Me, Miss Nagatoro", 'Don Toy With Me Miss Nagatoro', 'Miss Nagatoro']],
    ['“رفع المستوى”', ['"رفع المستوى"', 'رفع المستوى']],
    ['Re:0', ['Re:0', 'Re 0']],
    ['!!!', ['!!!']], ['', []]
  ])('%s', (query, words) => expect(wordings(query)).toEqual(words))
})

describe('a site that compares letters', () => {
  const FULL = 'Omniscient Reader’s Viewpoint'
  /** Shows the name with the sign its theme makes of it, and only finds it as it was typed in there. */
  const site = (stored: string, shown: string, card: (title: string) => string, asked: string[], wordOf: (url: URL) => string | null) => async (url: string): Promise<Response> => {
    const words = wordOf(new URL(url)) ?? ''
    asked.push(words)
    // As WordPress does: every word has to be there.
    const hit = words.toLowerCase().split(/\s+/).every((word) => stored.toLowerCase().includes(word))
    return new Response(card(hit ? shown : 'Bad Born Blood'))
  }

  it('finds a work by the name it shows', async () => {
    const asked: string[] = []
    const card = (title: string): string => `<div class="post-title"><h3><a href="https://hazelwood.example/manga/x/">${title}</a></h3></div>`
    const connector = madeUpSite('hazelwood.example', THEME, site("Omniscient Reader's Viewpoint", 'Omniscient Reader&#8217;s Viewpoint', card, asked, (url) => url.searchParams.get('s')))
    expect((await connector.search(FULL)).items.map((item) => item.title)).toEqual([FULL])
    expect(asked).toEqual(["Omniscient Reader's Viewpoint"])
  })
  it('finds one that was typed in there with the other sign', async () => {
    const asked: string[] = []
    const card = (title: string): string => `<a href="https://b.com/manga/x/"><img src="/c.jpg" alt="${title}"></a><h3><a href="https://b.com/manga/x/">${title}</a></h3>`
    const connector = new AddedSiteConnector({ id: 'custom:b.com', name: 'B', baseUrl: 'https://b.com', language: 'en', recipe: { render: [], works: 'manga/*', list: null, search: '/?s={q}' } },
      { fetch: site('Omniscient Reader’s Viewpoint', 'Omniscient Reader’s Viewpoint', card, asked, (url) => url.searchParams.get('s')), minIntervalMs: 0 })
    expect((await connector.search("omniscient reader's viewpoint")).items.map((item) => item.title)).toEqual([FULL])
    expect(asked).toEqual(["omniscient reader's viewpoint", 'omniscient reader viewpoint'])
    // A name that is nowhere is asked for three times and no more, and what the site offers instead stays.
    asked.length = 0
    expect((await connector.search('Nobody’s Name: Here')).items.map((item) => item.title)).toEqual(['Bad Born Blood'])
    expect(asked).toEqual(["Nobody's Name: Here", 'Nobody Name Here', 'Nobody'])
  })
  it('looks through a whole catalog without minding signs', async () => {
    const card = (title: string, index: number): string => `<a href="/series/${index}/x-${index}"><img src="/c${index}.jpg" alt="${title}"></a>`
    const connector = new AddedSiteConnector({ id: 'custom:c.com', name: 'C', baseUrl: 'https://c.com', language: 'en', recipe: { render: [], works: 'series/#/*', list: null, search: null, index: '/browse' } },
      { fetch: async () => new Response(["Omniscient Reader's Viewpoint", 'Solo Leveling', 'Player Who Can’t Level Up'].map(card).join('')), minIntervalMs: 0 })
    const find = async (query: string): Promise<string[]> => (await connector.search(query)).items.map((item) => item.title)
    expect(await find('Omniscient Reader’s Viewpoint')).toEqual(["Omniscient Reader's Viewpoint"])
    expect(await find("player who can't")).toEqual(['Player Who Can’t Level Up'])
    expect(await find('solo – leveling')).toEqual(['Solo Leveling'])
    expect(await find('…')).toEqual([])
  })
  it('one that answers with data does the same', async () => {
    const asked: string[] = []
    const club = madeUpSite('maple-club.example', { works: 'novel/*', search: '/find?words={q}' }, site('طريق الفضة', 'طريق «الفضة»', (title) => JSON.stringify({ results: [{ slug: 'x', title }] }), asked, (url) => url.searchParams.get('words')), { language: 'ar' })
    expect((await club.search('طريق «الفضة»')).items[0].title).toBe('طريق «الفضة»')
    expect(asked).toEqual(['طريق "الفضة"', 'طريق الفضة'])
  })
})
