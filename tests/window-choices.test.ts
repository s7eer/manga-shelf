/** What the window keeps by itself goes into a backup, and comes back where nothing was chosen here. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readNovelPrefs } from '../src/renderer/src/novel/prefs'
import { takeChoices, windowChoices } from '../src/renderer/src/state/window-choices'

let kept: Record<string, string>
beforeEach(() => {
  kept = {}
  // Object.keys(localStorage) are the names in it, and its methods are not among them.
  const storage = Object.create({ getItem: (key: string) => kept[key] ?? null, setItem: (key: string, value: string) => { kept[key] = value } }) as Storage
  vi.stubGlobal('localStorage', new Proxy(storage, { ownKeys: () => Object.keys(kept), getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) }))
})
afterEach(() => { vi.unstubAllGlobals() })

const novel = (change: object): string => JSON.stringify({ ...readNovelPrefs(null), ...change })
const PAPERS = readNovelPrefs({ paper: 'sepia' }).paper

describe('what the window keeps', () => {
  it('is saved when a person chose it, and not when it is only noted in passing', () => {
    kept = { 'manga-shelf.novel': '{"size":26}', 'manga-shelf.web-work.https://a.com/x': '{"direction":"ltr"}', 'manga-shelf:translate-next': 'on', 'manga-shelf:site-art': '{}', 'manga-shelf.work-pages': '[]', other: 'x' }
    expect(windowChoices()).toEqual({ 'manga-shelf:translate-next': 'on', 'manga-shelf.novel': '{"size":26}', 'manga-shelf.web-work.https://a.com/x': '{"direction":"ltr"}' })
  })

  it('comes back into a window where nothing was chosen, and nothing else is written', () => {
    takeChoices({ 'manga-shelf.novel': '{"size":26}', 'manga-shelf.web-work.https://a.com/x': '{"direction":"ltr"}', 'manga-shelf:site-art': '{"a":1}', evil: 'x' })
    expect(kept).toEqual({ 'manga-shelf.novel': '{"size":26}', 'manga-shelf.web-work.https://a.com/x': '{"direction":"ltr"}' })
  })

  it('gives way to what was chosen here, choice by choice', () => {
    kept = { 'manga-shelf.novel': novel({ size: 30 }), 'manga-shelf:library': '{"kind":null,"sort":"title"}', 'manga-shelf.web-work.https://a.com/x': '{"direction":"rtl","offset":true}' }
    takeChoices({ 'manga-shelf.novel': novel({ size: 18, paper: 'sepia', voices: { ar: 'Hoda' } }), 'manga-shelf:library': '{"kind":"manhwa","sort":"added"}', 'manga-shelf.web-work.https://a.com/x': '{"direction":"ltr","offset":false}' })
    expect(readNovelPrefs(JSON.parse(kept['manga-shelf.novel']))).toMatchObject({ size: 30, paper: PAPERS, voices: { ar: 'Hoda' } })
    expect(JSON.parse(kept['manga-shelf:library'])).toEqual({ kind: 'manhwa', sort: 'title' })
    // One work, looked at here: how it is read here is how the person left it.
    expect(JSON.parse(kept['manga-shelf.web-work.https://a.com/x'])).toEqual({ direction: 'rtl', offset: true })
  })

  it('takes what Sites shows as a whole: the kind of one and the sites of the other could be an empty page', () => {
    const novels = '{"order":"new","kind":"novel","language":null,"sites":null}', one = '{"order":"popular","kind":null,"language":"en","sites":["hazelwood"]}'
    takeChoices({ 'manga-shelf:sites-choice': one })
    expect(kept['manga-shelf:sites-choice']).toBe(one)
    kept = { 'manga-shelf:sites-choice': novels }
    takeChoices({ 'manga-shelf:sites-choice': one })
    expect(kept['manga-shelf:sites-choice']).toBe(novels)
  })

  it('puts the notes about volumes of both together', () => {
    kept = { 'manga-shelf:volume-checks': '{"a":1,"b":2}' }
    takeChoices({ 'manga-shelf:volume-checks': '{"b":9,"c":3}' })
    expect(JSON.parse(kept['manga-shelf:volume-checks'])).toEqual({ a: 1, b: 2, c: 3 })
  })

  it('puts lists of both together, each name once', () => {
    kept = { 'manga-shelf:translate-anyway': '["Silver Road","Gin"]', 'manga-shelf:lookups-waiting': '{"a":"all"}' }
    expect(windowChoices()).toEqual({ 'manga-shelf:translate-anyway': '["Silver Road","Gin"]' })
    takeChoices({ 'manga-shelf:translate-anyway': '["Gin","Copper Gate"]' })
    expect(JSON.parse(kept['manga-shelf:translate-anyway'])).toEqual(['Silver Road', 'Gin', 'Copper Gate'])
    kept = {}
    takeChoices({ 'manga-shelf:translate-anyway': '["Gin"]' })
    expect(JSON.parse(kept['manga-shelf:translate-anyway'])).toEqual(['Gin'])
  })

  it('stays as it is when the backup is damaged there', () => {
    kept = { 'manga-shelf.novel': novel({ size: 30 }), 'manga-shelf:volume-checks': '{"a":1}' }
    takeChoices({ 'manga-shelf.novel': '{"size":', 'manga-shelf:volume-checks': 'null' })
    expect(readNovelPrefs(JSON.parse(kept['manga-shelf.novel'])).size).toBe(30)
    expect(JSON.parse(kept['manga-shelf:volume-checks'])).toEqual({ a: 1 })
  })
})
