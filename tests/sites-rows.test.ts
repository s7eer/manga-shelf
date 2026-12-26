import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FeedWork } from '../src/shared/feed'
import type { SourceInfo } from '../src/shared/sources'
import { firstRow, weightsOf } from '../src/renderer/src/sites/first-row'
import type { OwnWork } from '../src/renderer/src/sites/own-works'
import { planSheet } from '../src/renderer/src/sites/sheet-plan'
import { EVERYTHING, keepChoice, readChoice } from '../src/renderer/src/sites/site-choice'
import { ownStrip, wallStrip, type StripFacts } from '../src/renderer/src/sites/strip-of'
import type { NextUp } from '../src/shared/next-up'

const ROOM = { wide: 1450, high: 1000 }
const urls = (name: string, count: number): string[] => Array.from({ length: count }, (_, i) => `${name}${i}`)

describe('the first row', () => {
  it('shows what is new, then what is being read, and fills up with the best known works', () => {
    expect(firstRow(urls('n', 2), urls('r', 1), ROOM)).toEqual({ fresh: ['n0', 'n1'], more: [], going: ['r0'], best: 4 })
    expect(firstRow([], [], ROOM)).toEqual({ fresh: [], more: [], going: [], best: 8 })
  })
  it('is full with enough works of the reader', () => {
    expect(firstRow(urls('n', 3), urls('r', 8), ROOM)).toMatchObject({ best: 0, going: ['r0', 'r1', 'r2', 'r3'] })
    expect(firstRow([], urls('r', 4), ROOM, { quiet: true })).toMatchObject({ best: 0, going: urls('r', 4) })
  })
  it('keeps many new ones behind a plate, and a place for what is being read', () => {
    const row = firstRow(urls('n', 12), urls('r', 5), ROOM)
    expect(row).toMatchObject({ fresh: urls('n', 3), going: urls('r', 3), best: 0 })
    expect(row.more).toHaveLength(9)
  })
  it('has nobody else beside them without a connection', () => expect(firstRow([], urls('r', 2), ROOM, { quiet: true, best: false })).toMatchObject({ best: 0, going: ['r0', 'r1'] }))
  it('has others before the red line where nothing that is chosen is new', () => {
    expect(firstRow([], urls('r', 8), ROOM)).toEqual({ fresh: [], more: [], going: urls('r', 4), best: 3 })
    expect(firstRow([], urls('r', 8), { wide: 600, high: 560 })).toMatchObject({ going: ['r0'], best: 2 })
  })
  it('has one that leads, and never two', () => {
    for (const wide of [600, 950, 1450, 2400]) for (const quiet of [true, false]) for (const others of [true, false]) for (let news = 0; news < 12; news++) for (let going = 0; going < 9; going++) {
      if ((quiet && news) || (!quiet && !news && !others) || news + going + Number(others) === 0) continue
      const row = firstRow(urls('n', news), urls('r', going), { wide, high: 1000 }, { quiet, best: others }), weights = weightsOf({ fresh: row.fresh.length, best: row.best, going: row.going.length }, quiet)
      const all = [...weights.fresh, ...weights.best, ...weights.going], most = Math.max(...all)
      expect([news, going, quiet, others, all.filter((one) => one === most).length, most >= 1.8]).toEqual([news, going, quiet, others, 1, true])
      expect(row.fresh.length + row.more.length).toBe(news)
      expect(all.length + Number(row.more.length > 0) + Number(!quiet && row.going.length > 0)).toBeLessThanOrEqual(8)
      // Something always stands before the red line.
      if (!quiet && row.going.length) expect(row.fresh.length + row.best).toBeGreaterThan(0)
    }
  })
})

describe('the sheet of sites', () => {
  const sites = (ar: number, en: number, multi: number) => (['ar', 'en', 'multi'] as SourceInfo['language'][]).flatMap((language, i) => Array.from({ length: [ar, en, multi][i] }, (_, at) => ({ name: `${language}${at}`, language })))
  const said = (plan: ReturnType<typeof planSheet<{ name: string; language: SourceInfo['language'] }>>): string[] => plan.rows.map((row) => row.map(({ site, starts }) => (starts ? `[${site.name}` : site.name)).join())
  it('begins a line for a language, unless the last one has room for all of it', () => {
    const plan = planSheet(sites(8, 5, 1), { wide: 1450, high: 850 })
    expect(plan).toMatchObject({ columns: 8, tall: 104, low: false })
    expect(said(plan)).toEqual(['[ar0,ar1,ar2,ar3,ar4,ar5,ar6,ar7', '[en0,en1,en2,en3,en4,[multi0'])
  })
  it('always has a place left for the plate that adds a site', () => {
    for (let count = 1; count < 60; count++) for (const wide of [320, 528, 900, 1450]) {
      const plan = planSheet(sites(count, count >> 1, count % 3), { wide, high: 700 })
      expect(plan.rows.at(-1)!.length).toBeLessThan(plan.columns)
      expect(plan.rows.flat()).toHaveLength(count + (count >> 1) + (count % 3))
      expect(plan.rows.every((row) => row.length <= plan.columns)).toBe(true)
    }
  })
  it('has large slices for a few, and is only as wide as they need', () => {
    for (const count of [1, 2, 4]) expect(planSheet(sites(0, count, 0), { wide: 1450, high: 850 })).toMatchObject({ columns: count + 1, slice: 138, tall: 190, low: false })
    expect(said(planSheet(sites(1, 2, 0), { wide: 1450, high: 850 }))).toEqual(['[ar0,[en0,en1'])
    expect(planSheet(sites(0, 6, 0), { wide: 1450, high: 850 })).toMatchObject({ columns: 7, slice: 72, tall: 104 })
    // Where they have no room they are like the others.
    expect(planSheet(sites(0, 4, 0), { wide: 600, high: 850 })).toMatchObject({ columns: 5, slice: 72 })
    expect(planSheet(sites(0, 2, 0), { wide: 1450, high: 160 }).slice).toBe(72)
  })
  it('gets lower slices with more sites and in a low window, and wider lines before that', () => {
    expect(planSheet(sites(20, 14, 2), { wide: 1450, high: 850 })).toMatchObject({ columns: 14, tall: 88 })
    expect(planSheet(sites(8, 5, 1), { wide: 560, high: 420 })).toMatchObject({ columns: 6, low: true })
  })
})

describe('what a strip says', () => {
  const NOW = Date.UTC(2026, 11, 24, 20), HOUR = 3_600_000
  const facts: StripFacts = { now: NOW, alone: false, offline: false, nameOf: (id) => id.toUpperCase(), isMixed: (id) => id === 'lotus', saved: new Set(['https://site/w/c12']), opening: null }
  const work = (more: Partial<FeedWork> = {}): FeedWork => ({ id: 'a', title: 'A work', thumbnail: null, places: [{ sourceId: 'hazelwood', url: 'https://site/a', language: 'ar', latestChapter: 'الفصل 31.5' }], latestChapter: 'الفصل 31.5', latestAt: NOW - 2 * HOUR, fame: 3, known: true, ...more })
  const lines = (strip: { lines?: readonly { text: string; mark?: string }[] }): string => (strip.lines ?? []).map(({ text, mark }) => (mark ? `${mark}: ${text}` : text)).join(' / ')
  it('names the site of a work, the time where only one site is shown, and both in the first row', () => {
    expect(wallStrip(work(), facts)).toMatchObject({ name: 'A work', number: '31.5', cover: null, lines: [{ text: 'HAZELWOOD' }] })
    expect(lines(wallStrip(work(), { ...facts, alone: true }))).toBe('2 h')
    expect(lines(wallStrip(work(), facts, { when: true }))).toBe('2 h, HAZELWOOD')
    // A site that names no time: nothing is made up.
    expect(lines(wallStrip(work({ latestAt: undefined }), { ...facts, alone: true }))).toBe('')
  })
  it('calls a novel one where comics stand beside it, and says where the reader is', () => {
    const places: FeedWork['places'] = [{ sourceId: 'lotus', url: 'https://site/n', language: 'ar', latestChapter: null }]
    expect(lines(wallStrip(work({ kind: 'novel', places }), facts))).toBe('Novel, LOTUS')
    expect(lines(wallStrip(work({ kind: 'novel' }), facts))).toBe('HAZELWOOD')
    expect(lines(wallStrip(work(), facts, { at: '12' }))).toBe('here: You are at 12')
    expect(lines(wallStrip(work(), facts, { at: '12', when: true }))).toBe('here: You are at 12 / 2 h, HAZELWOOD')
  })
  it('has no number where none is known', () => {
    expect(wallStrip(work({ latestChapter: null }), facts).number).toBeNull()
    expect(wallStrip(work({ latestChapter: 'Oneshot' }), facts).number).toBeNull()
  })
  const next = { step: 'resume', page: 4, pageCount: 16, chapter: { key: 'c', number: 12, label: 'Chapter 12', file: 'https://site/w/c12', pageCount: 16 } } as unknown as NextUp
  const own = (more: Partial<OwnWork> = {}): OwnWork => ({ url: 'https://site/w', sourceId: 'hazelwood', title: 'Mine', thumbnail: null, kind: 'manga', series: null, next, at: '12', news: null, ...more })
  it('counts what is new to the reader, with their own place beside it', () => {
    const news = { chapters: [{}, {}] as never, number: '14', time: NOW - 26 * HOUR }
    expect(ownStrip(own({ news }), facts, null)).toMatchObject({ number: '14', lines: [{ text: '2 new, you are at 12', mark: 'new' }, { text: '1 day, HAZELWOOD' }] })
    expect(ownStrip(own(), facts, null)).toMatchObject({ number: '12', lines: [{ text: 'Page 4 of 16', mark: 'here' }, { text: 'HAZELWOOD' }] })
    expect(lines(ownStrip(own(), { ...facts, opening: 'https://site/w' }, null))).toBe('Opening')
  })
  it('keeps its colour without a connection only where the chapter is on this computer', () => {
    const offline = { ...facts, offline: true }
    expect(ownStrip(own(), offline, null)).toMatchObject({ lines: [{ text: 'Page 4 of 16' }, { text: 'Saved' }] })
    expect(ownStrip(own(), offline, null)).not.toHaveProperty('away')
    expect(ownStrip(own(), { ...offline, saved: new Set() }, null)).toMatchObject({ away: true })
    expect(wallStrip(work(), offline)).toMatchObject({ away: true })
  })
})

describe('what is kept', () => {
  const kept = new Map<string, string>()
  beforeEach(() => {
    kept.clear()
    vi.stubGlobal('localStorage', { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value) })
    vi.resetModules()
  })
  it('is the choice, and a broken one begins anew', () => {
    expect(readChoice()).toEqual(EVERYTHING)
    keepChoice({ order: 'popular', kind: 'manhwa', language: 'ar', sites: ['hazelwood'] })
    expect(readChoice()).toEqual({ order: 'popular', kind: 'manhwa', language: 'ar', sites: ['hazelwood'] })
    for (const broken of ['{', 'null', '7', '{"kind":"song","language":"fr","sites":"all"}']) { kept.set('manga-shelf:sites-choice', broken); expect(readChoice()).toEqual(EVERYTHING) }
  })
  it('is when the last visit ended: a short way out does not end it', async () => {
    const visit = async () => { vi.resetModules(); return import('../src/renderer/src/sites/visit') }
    const MINUTE = 60_000, NOW = Date.UTC(2026, 11, 24, 20)
    const first = await visit()
    expect(first.beginVisit(NOW)).toBeNull()
    first.noteVisit(NOW + 5 * MINUTE)
    expect(first.beginVisit(NOW + 20 * MINUTE)).toBeNull()
    first.noteVisit(NOW + 25 * MINUTE)
    const second = await visit()
    expect(second.beginVisit(NOW + 300 * MINUTE)).toBe(NOW + 25 * MINUTE)
    second.noteVisit(NOW + 310 * MINUTE)
    expect(second.beginVisit(NOW + 320 * MINUTE)).toBe(NOW + 25 * MINUTE)
    // The clock was set back: nothing can be said of a visit that lies ahead.
    expect((await visit()).beginVisit(NOW)).toBeNull()
  })
})
