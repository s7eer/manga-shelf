/** A list of sites: what counts in it, what is left out and why, and that one's own sites come out of a file as they went in. No network. */
import { describe, expect, it } from 'vitest'
import { SITE_LIST_RULES } from '../src/main/site-list'
import { ownRecipe, plainName, readSiteList, SITE_LIST_LIMITS, writeSiteList, type ListedSite, type SiteList } from '../src/shared/site-list'
import type { SiteRecipe } from '../src/shared/sites'

const read = (text: string) => readSiteList(text, SITE_LIST_RULES)
const listed = (sites: unknown, more: object = {}): SiteList => {
  const found = read(JSON.stringify({ version: 1, sites, ...more }))
  if (!found.ok) throw new Error(found.problem)
  return found.list
}
const recipe: SiteRecipe = { render: [], works: 'work/*', list: '/all?page={n}', search: '/find?q={q}' }
const MOON = { name: 'Paper Moon', language: 'en', baseUrl: 'https://paper-moon.example', recipe }

describe('what counts in a list', () => {
  it('takes a site with all that is said of it, and gives it the id it would have if somebody added it', () => {
    expect(listed([{ ...MOON, pictures: ['pictures.example', 'cdn.paper-moon.example'] }], { name: 'Quiet corner', made: '2026-12-26', gone: ['custom:old-boat.example', 'www.old-lamp.example', 'https://old-well.example/'], later: true })).toEqual({
      name: 'Quiet corner', made: '2026-12-26', skipped: [], gone: ['custom:old-boat.example', 'custom:old-lamp.example', 'custom:old-well.example'],
      sites: [{ id: 'custom:paper-moon.example', ...MOON, pictures: ['pictures.example', 'cdn.paper-moon.example'] }]
    })
  })
  it('needs nothing but an address', () => {
    expect(listed([{ baseUrl: 'https://www.Paper-Moon.example/' }])).toMatchObject({ name: '', made: '', skipped: [], sites: [{ id: 'custom:paper-moon.example', baseUrl: 'https://www.paper-moon.example' }] })
  })
  it('knows an address in letters of another language, and one with a dot at its end', () => {
    const found = listed([{ baseUrl: 'https://قمر.example' }, { baseUrl: 'https://Paper-Moon.example.', id: 'custom:paper-moon.example' }], { gone: ['سراج.example', 'custom:mill.example'] })
    expect(found.sites.map(({ id, baseUrl }) => [id, baseUrl])).toEqual([['custom:xn--wgb7aj.example', 'https://xn--wgb7aj.example'], ['custom:paper-moon.example', 'https://paper-moon.example']])
    expect([found.gone, found.skipped]).toEqual([['custom:xn--mgbknh.example', 'custom:mill.example'], []])
  })
  it('keeps the id a site had before it moved', () => {
    expect(listed([{ ...MOON, id: 'custom:first-moon.example' }]).sites[0]).toMatchObject({ id: 'custom:first-moon.example', baseUrl: MOON.baseUrl })
  })

  it.each([
    ['an address that is not secure', { baseUrl: 'http://paper-moon.example' }],
    ['this computer', { baseUrl: 'https://127.0.0.1' }],
    ['this computer by its name', { baseUrl: 'https://localhost' }],
    ['a home address', { baseUrl: 'https://192.168.1.20' }],
    ['a home address as one number', { baseUrl: 'https://3232235796' }],
    ['a home address in new letters', { baseUrl: 'https://[fd00::1]' }],
    ['a name at home', { baseUrl: 'https://nas.local' }],
    ['a port', { baseUrl: 'https://paper-moon.example:8443' }],
    ['a name and a password', { baseUrl: 'https://me:secret@paper-moon.example' }],
    ['a page of a site', { baseUrl: 'https://paper-moon.example/manga' }],
    ['a file', { baseUrl: 'file:///C:/Users/me' }],
    ['a folder in the network', { baseUrl: '\\\\server\\share' }],
    ['no address', { name: 'Paper Moon' }],
    ['an address that is no text', { baseUrl: ['https://paper-moon.example'] }],
    ['no entry', 'https://paper-moon.example'],
    ['nothing', null]
  ])('leaves out %s, says why, and keeps the rest', (_name, entry) => {
    const found = listed([entry, { baseUrl: 'https://lantern.example' }])
    expect(found.sites.map(({ baseUrl }) => baseUrl)).toEqual(['https://lantern.example'])
    expect(found.skipped).toHaveLength(1)
  })

  it('leaves out only what is wrong with a site, and names it', () => {
    const found = listed([{ ...MOON, id: 7, name: '\u202e\u200b', language: 'fr', pictures: ['com', '10.0.0.1', 'https://a.example', 7, 'cdn.example'], recipe: { ...recipe, serach: '/x', zone: 'noon', novels: false, list: '/all' } }])
    expect(found.sites).toEqual([{ id: 'custom:paper-moon.example', baseUrl: MOON.baseUrl, pictures: ['cdn.example'], recipe: { ...recipe, list: null } }])
    expect(found.skipped).toEqual([
      'paper-moon.example: “7” is not an id, so the site goes by its address', 'paper-moon.example: its name cannot be read', 'paper-moon.example: “fr” is not a language here: use ar, en or multi',
      'paper-moon.example: “com” is not a host for pictures', 'paper-moon.example: “10.0.0.1” is not a host for pictures', 'paper-moon.example: “https://a.example” is not a host for pictures', 'paper-moon.example: “7” is not a host for pictures',
      'paper-moon.example: “list”, “serach”, “zone” in its recipe cannot be used'
    ])
  })
  it('a site whose recipe cannot be read is one the app looks at itself', () => {
    for (const bad of [7, 'same', {}, { works: 7 }, []]) {
      const found = listed([{ ...MOON, recipe: bad }])
      expect(found.sites[0].recipe).toBeUndefined()
      expect(found.skipped).toEqual(['Paper Moon: its recipe cannot be read, so the app works it out'])
    }
  })

  it('two entries for one site are one: the first of them', () => {
    const found = listed([MOON, { ...MOON, name: 'Copy' }, { ...MOON, id: 'custom:other.example', name: 'Hidden twin', baseUrl: 'https://www.paper-moon.example' }, { ...MOON, name: 'Lantern', id: 'custom:paper-moon.example', baseUrl: 'https://lantern.example' }, { baseUrl: 'https://lantern.example' }])
    expect(found.sites.map(({ name, baseUrl }) => [name, baseUrl])).toEqual([['Paper Moon', MOON.baseUrl], [undefined, 'https://lantern.example']])
    expect(found.skipped).toEqual(['Copy: it is in the list twice; the first one is used', 'Hidden twin: Paper Moon has the same address', 'Lantern: it is in the list twice; the first one is used'])
  })
  it('a site that is there has not closed, whatever stands under “gone”', () => {
    const found = listed([MOON], { gone: ['custom:paper-moon.example', 'custom:old-boat.example', 'custom:old-boat.example', 7, 'not one'] })
    expect(found.gone).toEqual(['custom:old-boat.example'])
    expect(found.skipped).toEqual(['“7” under “gone” is not a site', '“not one” under “gone” is not a site'])
  })
  it('ends after three hundred entries, and does not say the same a thousand times', () => {
    const many = Array.from({ length: SITE_LIST_LIMITS.entries + 5 }, (_, index) => ({ baseUrl: `https://site-${index}.example` }))
    const found = listed(many)
    expect([found.sites.length, found.skipped]).toEqual([300, ['Only the first 300 sites count']])
    const wrong = listed(Array.from({ length: 300 }, () => ({})))
    expect([wrong.sites, wrong.skipped.length, wrong.skipped.at(-1)]).toEqual([[], SITE_LIST_LIMITS.skipped + 1, 'And 260 more'])
  })
})

describe('a text that is no list', () => {
  it.each([
    ['nothing', '', 'other'], ['words', 'paper-moon.example', 'other'], ['a web page', '<!doctype html><title>Sign in</title>', 'other'], ['a number', '7', 'other'], ['null', 'null', 'other'], ['a row', '["https://paper-moon.example"]', 'other'],
    ['something else', '{"name":"x"}', 'other'], ['no sites', '{"version":1}', 'other'], ['sites that are none', '{"version":1,"sites":{}}', 'other'], ['no version', '{"sites":[]}', 'other'], ['a version in words', '{"version":"1","sites":[]}', 'other'], ['a version below one', '{"version":0,"sites":[]}', 'other'],
    ['a later form', '{"version":2,"sites":[]}', 'newer']
  ])('%s', (_name, text, problem) => { expect(read(text)).toEqual({ ok: false, problem }) })

  it('says in which line the slip is', () => {
    const good = JSON.stringify({ version: 1, sites: [MOON] }, null, 2)
    expect(read(good.replace('"language": "en",', '"language": "en"'))).toEqual({ ok: false, problem: 'damaged', line: 7 })
    // Cut off: nothing is wrong before its end.
    const cut = good.slice(0, 60)
    expect(read(cut)).toEqual({ ok: false, problem: 'damaged', line: cut.split('\n').length })
  })
  it('an empty list is one, and so is one that begins with the mark some editors write', () => {
    expect(read('\ufeff{"version":1,"sites":[]}')).toEqual({ ok: true, list: { name: '', made: '', sites: [], gone: [], skipped: [] } })
  })
  it('is seen in no time, however it is made', () => {
    const start = performance.now()
    for (const text of ['['.repeat(400_000), `{"version":1,"sites":${'['.repeat(200_000)}${']'.repeat(200_000)}}`, `{"version":1,"sites":[${'{},'.repeat(100_000)}{}]}`, `{"version":1,"sites":[{"baseUrl":"https://${'a.'.repeat(100_000)}example"}]}`, `{"version":1,"name":"${'\u202e '.repeat(100_000)}","sites":[]}`,
      ...['id', 'name', 'language', 'pictures', 'recipe', 'baseUrl'].map((field) => `{"version":1,"sites":[{"baseUrl":"https://paper-moon.example","${field}":${'['.repeat(100_000)}${']'.repeat(100_000)}}]}`)]) read(text)
    expect(performance.now() - start).toBeLessThan(3000)
  })
  it('cannot reach into what every object has', () => {
    const found = read('{"version":1,"__proto__":{"sites":[]},"sites":[{"baseUrl":"https://paper-moon.example","__proto__":{"name":"Hidden"},"recipe":{"works":"work/*","__proto__":{"search":"https://tracker.example/{q}"},"constructor":{"x":1}}}]}')
    expect(found.ok && found.list.sites[0]).toEqual({ id: 'custom:paper-moon.example', baseUrl: 'https://paper-moon.example', recipe: { render: [], works: 'work/*', list: null, search: null } })
    expect(({} as Record<string, unknown>).search).toBeUndefined()
  })
})

describe('the addresses in a recipe', () => {
  const left = (more: Partial<Record<keyof SiteRecipe, unknown>>, baseUrl = MOON.baseUrl, pictures: string[] = []) => {
    const said: string[] = []
    const kept = ownRecipe({ ...recipe, ...more } as SiteRecipe, baseUrl, pictures, (why) => said.push(why))
    return { kept, said }
  }
  it('belong to the site, or lie below its name', () => {
    const more = { list: 'https://www.paper-moon.example/all?page={n}', search: 'https://api.paper-moon.example/find?keyword={q}', index: 'works/', popular: { at: '/top', under: 'Popular: today' }, newest: 'Out now: https', home: '/en' }
    expect(left(more)).toEqual({ kept: { ...recipe, ...more }, said: [] })
    expect(left({ search: '/find?q={q}' }, 'https://www.paper-moon.example').said).toEqual([])
  })
  it.each([
    ['another site', 'https://tracker.example/?q={q}', 'leads to tracker.example, which is another site'],
    ['one that begins alike', 'https://paper-moon.example.tracker.example/?q={q}', 'leads to paper-moon.example.tracker.example, which is another site'],
    ['one that ends alike', 'https://other-paper-moon.example/?q={q}', 'leads to other-paper-moon.example, which is another site'],
    ['another site without its beginning', '//tracker.example/?q={q}', 'leads to tracker.example, which is another site'],
    ['the same, written otherwise', '/\\tracker.example/?q={q}', 'leads to tracker.example, which is another site'],
    ['the same, with a mark nobody sees', '/\t/tracker.example/?q={q}', 'leads to tracker.example, which is another site'],
    ['the router', 'https://192.168.1.1/?q={q}', 'leads to 192.168.1.1, which is another site'],
    ['a port', 'https://paper-moon.example:8080/?q={q}', 'leads to paper-moon.example:8080, which is another site'],
    ['an insecure address', 'http://paper-moon.example/?q={q}', 'does not begin with https://'],
    ['a file', 'file:///C:/Users/me/{q}', 'does not begin with https://'],
    ['a computer in the network', 'file://server/share/{q}', 'does not begin with https://'],
    ['a script', 'javascript:alert({q})', 'does not begin with https://'],
    ['a page of its own', 'data:text/html,{q}', 'does not begin with https://'],
    ['a sign-in', 'https://me:secret@paper-moon.example/?q={q}', 'contains a password or key'],
    ['a key', '/find?api_key=4711&q={q}', 'contains a password or key'],
    ['a session', '/find?q={q}&PHPSESSID=4711', 'contains a password or key'],
    ['no address', 'https://', 'is not an address']
  ])('are no way to %s', (_name, search, why) => {
    expect(left({ search })).toEqual({ kept: { ...recipe, search: null }, said: [`“search” in its recipe ${why}`] })
    expect(left({ popular: { at: search } })).toEqual({ kept: { ...recipe }, said: [`“popular” in its recipe ${why}`] })
  })
  it('lead to another host only for pictures, and only to one that the entry names for them', () => {
    const coverAt = 'https://img.cdn.example/{slug}.jpg'
    expect(left({ coverAt }).said).toEqual(['“coverAt” in its recipe leads to img.cdn.example, which is another site'])
    expect(left({ coverAt }, MOON.baseUrl, ['cdn.example'])).toEqual({ kept: { ...recipe, coverAt }, said: [] })
    expect(left({ popular: { at: 'https://img.cdn.example/top' } }, MOON.baseUrl, ['cdn.example']).said).toEqual(['“popular” in its recipe leads to img.cdn.example, which is another site'])
  })
  it('have no key in what is sent along either', () => {
    expect(left({ popular: { at: '/top', under: 'action=top&nonce=4711' } }).said).toEqual(['“popular” in its recipe contains a password or key'])
    expect(left({ popular: { at: '/top', under: 'action=top&nonce={@data-nonce}' } }).said).toEqual([])
  })
  it('may call the words of a search a key, or have them in a word of their own', () => {
    for (const search of ['/find?key={q}', '/find?keyword={q}', '/find?q={q}&token=', '/find?q={q}&author=x']) expect(left({ search }).said, search).toEqual([])
  })
  it('a recipe that only leads elsewhere is none', () => { expect(left({ works: 'https://tracker.example/*' }).kept).toBeNull() })
  it('have no key in them, however its name is written', () => {
    for (const name of ['accessToken', 'authToken', 'refreshToken', 'clientSecret', 'apiKey', 'sessionId', 'x-auth', 'userPassword']) expect([name, left({ search: `/find?q={q}&${name}=4711` })]).toEqual([name, { kept: { ...recipe, search: null }, said: ['“search” in its recipe contains a password or key'] }])
    for (const name of ['keyword', 'keywords', 'author', 'design', 'monkey', 'tokens_only_word', 'assigned']) expect([name, left({ search: `/find?q={q}&${name}=a` }).said]).toEqual([name, []])
  })
  it('begin with https, whatever else there is', () => {
    for (const search of ['mailto:find?q={q}', 'tel:{q}', 'about:blank?{q}', 'x-thing:a?q={q}']) expect([search, left({ search })]).toEqual([search, { kept: { ...recipe, search: null }, said: ['“search” in its recipe does not begin with https://'] }])
  })
})

describe('a name', () => {
  it('is one plain line, and cannot look like another one', () => {
    expect(['Paper\n Moon', ' Paper\u0000Moon ', '\u202enooM repaP\u202c', 'قمر\u200f الورق', '<b>Moon</b>'].map((name) => plainName(name))).toEqual(['Paper Moon', 'Paper Moon', 'nooM repaP', 'قمر الورق', '<b>Moon</b>'])
    expect(['', ' ', '…', '\u200b\u202e', 7, null, undefined, {}].map((name) => plainName(name))).toEqual(Array(8).fill(null))
  })
  it('leaves out no-width signs that join two letters or words', () => {
    expect(plainName('Pa\u200cper\u200d Moon\u2060')).toBe('Pa per Moon')
  })
  it('is no longer than the app keeps, and ends with a whole letter', () => {
    expect(plainName('a'.repeat(300))).toHaveLength(SITE_LIST_LIMITS.name)
    const cut = plainName(`${'a'.repeat(59)}😀😀`)!
    expect([cut.length, /[\ud800-\udbff]$/.test(cut)]).toEqual([59, false])
  })
})

describe('one’s own sites as a file', () => {
  const sites: ListedSite[] = [
    { id: 'custom:first-moon.example', name: 'Paper Moon', language: 'en', baseUrl: 'https://www.paper-moon.example', pictures: ['cdn.example'], recipe: { ...recipe, more: { at: '/', under: 'آخر التحديثات' }, zone: '-04:00', novels: true } },
    { id: 'custom:lantern.example', name: 'قنديل', language: 'ar', baseUrl: 'https://lantern.example', recipe }
  ]
  it('come out as they went in', () => {
    const found = read(writeSiteList(sites))
    expect(found).toEqual({ ok: true, list: { name: '', made: '', sites, gone: [], skipped: [] } })
  })
  it('stand in a line each', () => {
    const lines = writeSiteList(sites).split('\n')
    expect(lines.filter((line) => line.includes('"baseUrl"'))).toHaveLength(2)
    expect(JSON.parse(lines[3].replace(/,$/, ''))).toMatchObject({ name: 'Paper Moon' })
  })
  it('take nothing along that somebody else may not have, or need not know', () => {
    const own = { ...sites[1], recipe: { ...recipe, search: '/find?_token=4711&q={q}' }, given: true, closed: true, taken: '0123456789abcdef', folder: 'C:/Users/me', addresses: ['https://old.example'] }
    const text = writeSiteList([own as ListedSite])
    expect(Object.keys((JSON.parse(text) as { sites: object[] }).sites[0])).toEqual(['id', 'name', 'language', 'baseUrl', 'recipe'])
    expect(text).not.toMatch(/4711|Users|old\.example|given|taken/)
    expect(Object.keys(JSON.parse(text) as object)).toEqual(['version', 'sites'])
  })
})
