/** The short sentences about lists of sites. */
import { describe, expect, it } from 'vitest'
import { offersIn } from '../src/renderer/src/sites/list-offers'
import { actWords, doneWords, endWords, isWell, listProblem, newsWords, offerWords, placeWords } from '../src/renderer/src/sites/list-words'
import type { KeptSiteList, ListedRow, ListOffer, TakingState } from '../src/shared/list-look'

const row = (id: string, state: ListedRow['state'] = 'new', more: Partial<ListedRow> = {}): ListedRow => ({ id, name: id, host: `${id}.example`, state, ...more })
const states = (...all: TakingState[]) => Object.fromEntries(all.map((state, index) => [`site-${index}`, state]))
const rows = (...all: ListedRow['state'][]) => all.map((state, index) => row(`site-${index}`, state))

describe('what stands in a row', () => {
  it('is where the site is, and where it was', () => {
    expect(placeWords(row('moon'))).toBe('moon.example')
    expect(placeWords(row('moon', 'address', { from: 'old-moon.example' }))).toBe('old-moon.example → moon.example')
    expect(placeWords(row('moon', 'new', { from: 'old-moon.example' }))).toBe('moon.example, before old-moon.example')
    expect(placeWords(row('moon'), 'full-moon.example')).toBe('moon.example → full-moon.example')
    // Its name says it already.
    expect(placeWords(row('moon', 'new', { name: 'moon.example' }))).toBe('')
  })
  it('is what it has, what a list says otherwise, or how it went', () => {
    expect([endWords(row('a', 'new', { language: 'en' }), undefined), endWords(row('a', 'new', { language: 'ar', novels: true }), undefined), endWords(row('a', 'new', { novels: true }), undefined), endWords(row('a'), undefined)]).toEqual(['English', 'Arabic, novels', 'Novels', ''])
    expect((['here', 'address', 'reading', 'closed'] as const).map((state) => endWords(row('a', state), undefined))).toEqual(['Already yours', 'New address', 'Read in another way', 'Has closed'])
    expect([endWords(row('a'), 'taken'), endWords(row('a', 'address'), 'taken'), endWords(row('a'), 'running'), endWords(row('a'), 'human-check')]).toEqual(['Added', 'Changed', 'Looking', 'Asks for proof that you are human'])
  })
})

describe('what a press does, and what came of it', () => {
  it('counts new sites and changed ones', () => {
    expect([rows(), rows('new'), rows('new', 'new'), rows('address'), rows('reading', 'closed'), rows('new', 'new', 'address')].map(actWords)).toEqual(['Choose sites', 'Add 1 site', 'Add 2 sites', 'Change 1 site', 'Change 2 sites', 'Add 2, change 1'])
  })
  it('says how it went in one line', () => {
    const say = (of: ListedRow[], ...all: TakingState[]) => doneWords(of, states(...all))
    expect(say(rows('new'), 'taken')).toBe('1 site is added.')
    expect(say(rows('new', 'new', 'new'), 'taken', 'taken', 'refused')).toBe('2 sites are added, and 1 is not.')
    expect(say(rows('new', 'address', 'reading', 'new', 'new'), 'taken', 'taken', 'taken', 'refused', 'no-works')).toBe('1 site is added, 2 sites are changed, and 2 are not.')
    expect([say(rows('new', 'new'), 'refused', 'running'), say(rows('new'))]).toEqual(['Nothing was added.', 'Nothing was added.'])
  })
  it('leaves nothing to read when all went as the list says', () => {
    expect([isWell({ states: states('taken', 'taken'), places: {} }), isWell({ states: states('taken', 'refused'), places: {} }), isWell({ states: states('taken'), places: { 'site-0': 'elsewhere.example' } })]).toEqual([true, false, false])
  })
})

describe('a list that is kept', () => {
  const kept = (name: string, ...offers: ListOffer[]): KeptSiteList => ({ address: `https://${name}.example/sites.json`, name, place: '', fresh: 0, others: 0, offers })
  it('says what waits in it', () => {
    expect([{ fresh: 0, others: 0 }, { fresh: 2, others: 0 }, { fresh: 0, others: 1 }, { fresh: 1, others: 2 }, { fresh: 0, others: 0, silent: true as const }].map(newsWords)).toEqual(['', '2 new', '1 change', '2 changes, 1 new', 'No site list there now'])
  })
  it('has an answer where a site gives nothing, and where the site is counts before how it is read', () => {
    const offers = offersIn([kept('first', { id: 'moon', row: 'moon', other: 'reading' }, { id: 'mill', row: 'mill', other: 'closed' }), kept('second', { id: 'moon', row: 'new-moon', other: 'address', to: 'new-moon.example' }), kept('third', { id: 'moon', row: 'moon', other: 'address', to: 'other-moon.example' })])
    expect([...offers].map(([id, offer]) => [id, offer.list.name, offer.row])).toEqual([['moon', 'second', 'new-moon'], ['mill', 'first', 'mill']])
    expect([...offers.values()].map(offerWords)).toEqual(['“second” lists it at new-moon.example.', '“first” says that it has closed.'])
  })
  it('names the line of a slip', () => {
    expect([listProblem('damaged', 4), listProblem('damaged')]).toEqual(['That site list is incomplete or has an error: check line 4.', 'That site list is incomplete or has an error.'])
  })
})
