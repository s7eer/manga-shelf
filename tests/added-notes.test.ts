/** Works come into the library, one or forty: how often somebody who reads meanwhile is told. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isAnswered, isNobodyThere, notesOfAdded, notesOfLate, notesOfLookedUp, notesOfWaiting, type Found, type LookedUp } from '../src/renderer/src/state/added-notes'
import { Gather } from '../src/renderer/src/state/gather'
import { shortPath } from '../src/shared/apart'

const pressed: string[] = []
const leads = { open: (id: string) => pressed.push(`open ${id}`), review: (id: string) => pressed.push(`review ${id}`), chooseEntry: (id: string) => pressed.push(`choose ${id}`), remove: (ids: string[]) => pressed.push(`remove ${ids.join()}`) }
const result = (more: Partial<Found> = {}): Found => ({ applied: true, covers: 3, volumeMap: [9, 9], anilist: true, anilistLowConfidence: false, undo: () => undefined, reviewCode: null, silent: null, ...more })
const work = (id: string, more: Partial<LookedUp> = {}): LookedUp => ({ id, title: `Work ${id}`, result: result(), ...more })
const nothing = result({ applied: false, covers: 0, volumeMap: null, anilist: false, undo: null, reviewCode: 'not-confident' })
const said = (notes: { text: string; actions: { label: string }[] }[]): string[] => notes.map(({ text, actions }) => `${text}${actions.length ? ` [${actions.map(({ label }) => label).join('|')}]` : ''}`)

describe('works that were added', () => {
  it('one or two say so by name, or with what was found of them', () => {
    expect(said(notesOfAdded([{ id: 'a', title: 'Naruto', lookup: false }], leads))).toEqual(['Added: Naruto [Undo|Open]'])
    expect(said(notesOfAdded([{ id: 'a', title: 'Naruto', lookup: true }], leads))).toEqual([])
    expect(said(notesOfLookedUp([work('1'), work('2', { result: nothing })], leads))).toEqual(['Added Work 1 · 3 covers, 2 volumes, AniList info [Undo|Without online info]', 'Added Work 2 · Review online info [Undo|Review]'])
    expect(said(notesOfLookedUp([work('1', { result: result({ anilistLowConfidence: true, anilist: false }) })], leads))).toEqual(['Added Work 1 · 3 covers, 2 volumes [Undo|Without online info|Choose AniList entry]'])
  })
  it('forty say so once, and once more when all were looked up', () => {
    const forty = Array.from({ length: 40 }, (_, n) => String(n + 1))
    expect(said(notesOfAdded(forty.map((id) => ({ id, title: id, lookup: true })), leads))).toEqual(['40 works are in your library. Covers and information follow. [Undo]'])
    expect(said(notesOfAdded(forty.map((id) => ({ id, title: id, lookup: false })), leads))).toEqual(['40 works are in your library. [Undo]'])
    expect(said(notesOfLookedUp(forty.map((id) => work(id)), leads))).toEqual(['Covers or information found for all 40 works.'])
    const some = forty.map((id) => work(id, Number(id) % 8 ? {} : { result: nothing }))
    expect(said(notesOfLookedUp(some, leads))).toEqual(['Covers or information found for 35 of 40 works. 5 need a look: Work 8, Work 16, Work 24 and 2 more. [Review]'])
  })
  it('the button leads to the first that needs somebody', () => {
    const [note] = notesOfLookedUp([work('1'), work('2', { result: result({ anilistLowConfidence: true }) }), work('3', { result: nothing })], leads)
    note.actions[0].run()
    expect([said([note]), pressed]).toEqual([['Covers or information found for 2 of 3 works. 2 need a look: Work 2, Work 3. [Choose AniList entry]'], ['choose 2']])
  })
})

describe('a folder in a sentence', () => {
  it.each([
    ['D:\\Manga\\Naruto', 'D:\\Manga\\Naruto'],
    ['D:\\Files\\Comics\\New\\Manga\\Naruto\\', 'D:\\…\\Manga\\Naruto'],
    ['\\\\nas\\Manga\\Naruto', '\\\\nas\\Manga\\Naruto'],
    ['\\\\nas\\Media\\Comics\\Manga\\Naruto', '\\\\nas\\…\\Manga\\Naruto'],
    ['E:\\', 'E:\\'],
    ['D:\\مانجا\\ون بيس', 'D:\\\u2068مانجا\u2069\\\u2068ون بيس\u2069']
  ])('%s is written %s', (path, short) => { expect(shortPath(path)).toBe(short) })
})

describe('Undo beside "Added"', () => {
  it('takes back the works, and not what was found of them', () => {
    pressed.length = 0
    for (const note of [...notesOfAdded([{ id: 'a', title: 'Naruto', lookup: false }], leads), ...notesOfLookedUp([work('b')], leads), ...notesOfAdded(['1', '2', '3'].map((id) => ({ id, title: id, lookup: true })), leads)]) note.actions.find(({ label }) => label === 'Undo')!.run()
    expect(pressed).toEqual(['remove a', 'remove b', 'remove 1,2,3'])
  })
})

describe('works nobody could be asked about', () => {
  it('say that it comes later, and once what came', () => {
    const works = ['1', '2', '3'].map((id) => ({ id, title: `Work ${id}` }))
    expect(said(notesOfWaiting(works.slice(0, 1), 'offline', leads))).toEqual(['Added: Work 1. Its covers and information come when there is a connection. [Undo|Open]'])
    expect(said(notesOfAdded(works.map((work) => ({ ...work, lookup: true })), leads, 'offline'))).toEqual(['3 works are in your library. Covers and information come when there is a connection. [Undo]'])
    expect(said(notesOfWaiting(works, 'offline', leads))).toEqual(['The covers and information of 3 works come when there is a connection.'])
    expect(said(notesOfWaiting(works, 'no answer', leads))).toEqual(['The covers and information of 3 works come later, for nobody answers at the moment.'])
    expect(said(notesOfLate([work('1'), work('2', { result: nothing })], leads))).toEqual(['The covers and information of Work 1 are here now. [Open]'])
    expect(said(notesOfLate(['1', '2', '3'].map((id) => work(id)), leads))).toEqual(['The covers and information of 3 works are here now.'])
    expect(notesOfLate([work('1', { result: nothing })], leads)).toEqual([])
  })
})

describe('a work that was looked up', () => {
  it.each([
    ['nobody knows it', {}, true, false],
    ['there is no connection', { silent: 'offline', reviewCode: 'offline' }, false, true],
    ['there is none, and the app knows its volumes itself', { silent: 'offline', reviewCode: 'offline', applied: true, volumeMap: [9] }, false, true],
    ['AniList alone does not answer', { silent: 'timeout' }, false, false],
    ['AniList is out of order', { silent: 'server' }, false, true],
    ['AniList is out of order, and Inkwell had its covers', { silent: 'server', applied: true, covers: 3 }, false, false],
    ['Wikipedia alone does not answer', { reviewCode: 'timeout', applied: true, anilist: true }, true, false],
    ['ComicVine asks for a pause', { reviewCode: 'rate-limited' }, false, true],
    ['ComicVine asks for a pause, and the others had something', { reviewCode: 'rate-limited', applied: true, anilist: true }, false, false]
  ])('%s', (_what, more, answered, nobody) => {
    const found = { ...nothing, ...more }
    expect([isAnswered(found), isNobodyThere(found)]).toEqual([answered, nobody])
  })
})

it('a number behind an Arabic name stays behind it', () => {
  const [{ text }] = notesOfLookedUp([work('1', { title: 'هجوم العمالقة' })], leads)
  expect(text).toBe('Added \u2068هجوم العمالقة\u2069 · 3 covers, 2 volumes, AniList info')
})

describe('what comes in a row', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })
  it('is told of once it is quiet, and now and then while it goes on', () => {
    const told: number[][] = []
    const gather = new Gather<number>((items) => told.push(items), 1000, 5000)
    gather.add(1); gather.add(2)
    vi.advanceTimersByTime(900)
    gather.add(3)
    vi.advanceTimersByTime(900)
    expect(told).toEqual([])
    vi.advanceTimersByTime(200)
    expect(told).toEqual([[1, 2, 3]])
    for (let n = 4; n < 20; n++) { gather.add(n); vi.advanceTimersByTime(500) }
    expect(told).toHaveLength(2)
    gather.now()
    expect(told.flat()).toEqual(Array.from({ length: 19 }, (_, index) => index + 1))
    gather.now()
    vi.advanceTimersByTime(9000)
    expect(told).toHaveLength(3)
  })
})
