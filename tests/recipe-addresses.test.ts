import { describe, expect, it } from 'vitest'
import { address, formOf, hasPages, isAddress, ownForm } from '../src/main/sources/addresses'

const HOME = 'https://www.paper-moon.example'
const WORK = `${HOME}/series/01J76XYEV8D84PT66XXN4NVKCW/a-quiet-road/`

describe('an address in a recipe', () => {
  it('is a place on the site, or below its name', () => {
    expect(address('/works?page={n}', HOME, { page: 3 })).toBe(`${HOME}/works?page=3`)
    expect(address('https://api.{host}/works', HOME)).toBe('https://api.paper-moon.example/works')
    // The site has another address one day: what lies beside it moves along.
    expect(address('https://api.{host}/works', 'https://new-moon.example')).toBe('https://api.new-moon.example/works')
  })
  it('counts its pages from one, or by what came before', () => {
    expect([1, 2, 5].map((page) => address('/search?offset={0+32}&limit=32', HOME, { page }))).toEqual([0, 32, 128].map((from) => `${HOME}/search?offset=${from}&limit=32`))
    expect(address('/list/{0+1}', HOME, { page: 1 })).toBe(`${HOME}/list/0`)
    expect(['/a?page={n}', '/a?from={0+20}', '/a?q={q}'].map(hasPages)).toEqual([true, true, false])
  })
  it('writes the words of a search so that they stay words', () => {
    expect(address('/search?q={q}', HOME, { words: 'a & b=c {n}' })).toBe(`${HOME}/search?q=a%20%26%20b%3Dc%20%7Bn%7D`)
  })
  it('is made of the address of a work or a chapter, or of its parts', () => {
    expect(address('{url}/ajax/chapters/?t={n}', HOME, { url: WORK, page: 2 })).toBe(`${WORK}ajax/chapters/?t=2`)
    expect(address('/series/{2}/all-chapters', HOME, { url: WORK })).toBe(`${HOME}/series/01J76XYEV8D84PT66XXN4NVKCW/all-chapters`)
    expect(address('https://api.{host}/{1}/{3}', HOME, { url: `${HOME}/novel/%D8%A3/12?x=1` })).toBe('https://api.paper-moon.example/novel/12')
    expect(address('/covers/{slug}.jpg', HOME, { url: WORK })).toBe(`${HOME}/covers/a-quiet-road.jpg`)
  })
  it('takes what stands in the page under a name, and is none when that is not there', () => {
    const said = (name: string) => ({ 'data-key': 'n0nce/1', 'data-work': '77' })[name] ?? null
    expect(address('/ajax?key={@data-key}&work={@data-work}&page={n}', HOME, { said, page: 1 })).toBe(`${HOME}/ajax?key=n0nce%2F1&work=77&page=1`)
    expect(address('/ajax?key={@data-other}', HOME, { said })).toBeNull()
    expect(address('/ajax?key={@data-key}', HOME)).toBeNull()
    expect(address('/x/{4}', HOME, { url: WORK })).toBeNull()
  })
  it('is written without the name of the site', () => {
    expect(['https://paper-moon.example/a?q={q}', 'https://www.paper-moon.example?q={q}', 'https://api.paper-moon.example/a', '/a', 'a', '{url}/a', 'https://api.{host}/a', 'https://elsewhere.example/a'].map((text) => ownForm(text, HOME)))
      .toEqual(['/a?q={q}', '/?q={q}', 'https://api.{host}/a', '/a', '/a', '{url}/a', 'https://api.{host}/a', 'https://elsewhere.example/a'])
  })
  it('can have something sent along, filled in the same way', () => {
    const said = (name: string) => (name === 'data-id' ? '7 & 8' : null)
    expect(formOf('action=chapters&work={@data-id}&page={n}&x=', HOME, { said, page: 2 })).toEqual({ action: 'chapters', work: '7 & 8', page: '2', x: '' })
    expect(formOf('', HOME, {})).toEqual({})
    expect(formOf('work={@other}', HOME, { said })).toBeNull()
  })
  it('names several works at once: in a list, or each for itself', () => {
    expect(address('/works?ids={ids}', HOME, { ids: ['a', 'b c'] })).toBe(`${HOME}/works?ids=a,b%20c`)
    expect(address('/works?limit=9&ids[]={ids}&more=1', HOME, { ids: ['a', 'b'] })).toBe(`${HOME}/works?limit=9&ids%5B%5D=a&ids%5B%5D=b&more=1`)
    expect(address('/works?ids={ids}', HOME, { ids: [] })).toBeNull()
  })
  it('never leads anywhere else, whatever a page says', () => {
    for (const bad of ['http://paper-moon.example/a', 'https://elsewhere.example/a', '//elsewhere.example/a', 'https://{host}.elsewhere.example/', 'https://elsewhere.example/{host}/', 'https://{host}@elsewhere.example/', 'https://a:b@{host}/', 'https://api.{host}:81/', 'javascript:x', 'file:///c:/x', 'works', '', 'https://api.{host}', '/a\nb', '\\\\elsewhere.example', '/\\elsewhere.example'])
      expect(isAddress(bad), bad).toBe(false)
    for (const good of ['/', '/works?a={n}', 'https://api.{host}/a', 'https://{host}/a', '{url}/pages', 'https://data.api.{host}/a?b[]=c']) expect(isAddress(good), good).toBe(true)
    // Part of a page can hold anything.
    expect(address('{url}/pages', HOME, { url: 'https://elsewhere.example/works/a' })).toBeNull()
    expect(address('/{@x}', HOME, { said: () => '/elsewhere.example/a' })).toBe(`${HOME}/%2Felsewhere.example%2Fa`)
    expect(address('/{@x}/b', HOME, { said: () => '../../a' })).toBe(`${HOME}/..%2F..%2Fa/b`)
  })
})
