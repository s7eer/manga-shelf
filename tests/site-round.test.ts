/** Looking for new chapters at one site: two dead works at the front must not keep the news of all others back. */
import { describe, expect, it } from 'vitest'
import { AddedSiteConnector } from '../src/main/sources/added-site'
import { unheardLast, goThrough, meaningOf, type NoPage } from '../src/renderer/src/state/site-round'

const NAMES = ['kilo', 'juliett', 'alpha', 'bravo', 'charlie', 'delta']
const works = NAMES.map((name) => ({ url: `https://site.test/${name}/` }))
const nameOf = ({ url }: { url: string }): string => url.split('/').at(-2)!
/** A round in which these works do not give their page, and what came of it. */
async function round(answers: Record<string, NoPage>, listed = true, order = works) {
  const read: string[] = []
  let done = 0, rests = 0
  const end = await goThrough(order, {
    listed,
    look: async (work) => { const answer = answers[nameOf(work)] ?? null; if (!answer) read.push(nameOf(work)); return answer },
    rest: async () => { rests++ },
    done: (count) => { done += count }
  })
  return { read, done, rests, refused: end.refused.map(nameOf), unheard: end.unheard.map(nameOf), silent: end.silent }
}
const OTHERS = ['alpha', 'bravo', 'charlie', 'delta']

describe('a round through the works of one site', () => {
  it('goes on past works that were taken down, wherever they stand', async () => {
    // The list of the site came through a moment ago: it is there, and only these two refuse.
    expect(await round({ kilo: 'closed', juliett: 'closed' })).toEqual({ read: OTHERS, done: 6, rests: 5, refused: ['kilo', 'juliett'], unheard: [], silent: false })
    expect(await round({ kilo: 'gone', juliett: 'gone' })).toMatchObject({ read: OTHERS, refused: [], silent: false })
    // Another work came through: that says the same as the list.
    expect(await round({ juliett: 'closed', alpha: 'closed', bravo: 'closed' }, false)).toMatchObject({ read: ['kilo', 'charlie', 'delta'], refused: ['juliett', 'alpha', 'bravo'], silent: false })
  })
  it('leaves a site alone that does not answer, or that is closed altogether', async () => {
    const all = (answer: NoPage) => Object.fromEntries(NAMES.map((name) => [name, answer]))
    // Two are enough to know it. The others count as done for this time.
    expect(await round(all('silent'))).toEqual({ read: [], done: 6, rests: 1, refused: [], unheard: ['kilo', 'juliett'], silent: true })
    expect(await round(all('closed'), false)).toEqual({ read: [], done: 6, rests: 1, refused: [], unheard: ['kilo', 'juliett'], silent: true })
  })
  it('asks those that did not answer last the next time, so the same two never stop it twice', async () => {
    const first = await round({ kilo: 'silent', juliett: 'silent' }, false)
    expect(first).toMatchObject({ read: [], silent: true })
    const times = new Map(first.unheard.map((name) => [`https://site.test/${name}/`, 1]))
    const next = unheardLast(works, times)
    expect(next.map(nameOf)).toEqual([...OTHERS, 'kilo', 'juliett'])
    expect(await round({ kilo: 'silent', juliett: 'silent' }, false, next)).toMatchObject({ read: OTHERS, silent: true })
  })
  it('does not call a site silent because one page hangs, also when that is the last', async () => {
    expect(await round({ delta: 'silent' })).toMatchObject({ read: ['kilo', 'juliett', 'alpha', 'bravo', 'charlie'], unheard: ['delta'], silent: false })
    // Of one work that is all there is to know.
    expect(await round({ kilo: 'silent' }, false, works.slice(0, 1))).toMatchObject({ silent: true })
  })
})

describe('what it says when a page does not come', () => {
  it.each([['not-found', 'gone'], ['no-site', 'gone'], ['explicit', 'gone'], ['server', 'closed'], ['offline', 'silent'], ['timeout', 'silent'], ['rate-limited', 'silent'], ['human-check', 'silent'],
    // The site has closed for good. That is not a page that refuses.
    ['closed', 'gone']] as const)('%s: %s', (code, means) => {
    expect(meaningOf(code)).toBe(means)
  })
  it.each([[404, 'not-found'], [410, 'not-found'], [451, 'not-found'], [403, 'refused'], [429, 'rate-limited'], [503, 'down']])('a site that answers %i', async (status, code) => {
    const recipe = { render: [], works: 'series/*', list: null, search: null }
    const site = new AddedSiteConnector({ id: 'custom:some-site.com', name: 'S', baseUrl: 'https://some-site.com', language: 'en', recipe }, { fetch: async () => new Response('', { status }), minIntervalMs: 0, maxRetries: 0, backoffMs: 0 })
    await expect(site.details('https://some-site.com/series/a')).rejects.toMatchObject({ code })
  })
})
