import { describe, expect, it } from 'vitest'
import { isPath, take, wordsAt } from '../src/main/sources/data-path'

const work = {
  id: 7, attributes: { title: { 'ja-ro': 'Shizuka na Michi', en: 'A Quiet Road' }, altTitles: [{ ja: '静かな道' }, { en: 'The Quiet Road' }], tags: [{ attributes: { group: 'genre', name: { en: 'Action' } } }, { attributes: { group: 'theme', name: { en: 'Sea' } } }], state: '' },
  relations: [{ type: 'author', attributes: { name: 'Somebody' } }, { type: 'cover', attributes: { file: 'c.png' } }], genre: [{ arabic: 'أكشن', english: 'Action' }, { arabic: '', english: 'Drama' }]
}

describe('where things stand in data', () => {
  it('goes into objects, and through every entry of a list', () => {
    expect(take(work, 'id')).toEqual([7])
    expect(take(work, 'relations.attributes.name')).toEqual(['Somebody'])
    expect(take(work, 'attributes.tags.attributes.name.en')).toEqual(['Action', 'Sea'])
    expect(take(work, 'nothing.there')).toEqual([])
  })
  it('chooses among them by what they say', () => {
    expect(take(work, 'relations[type=cover].attributes.file')).toEqual(['c.png'])
    expect(take(work, 'attributes.tags[attributes.group=genre].attributes.name.en')).toEqual(['Action'])
  })
  it('takes the first that is there, for each entry by itself, or one after the other', () => {
    expect(take(work, 'attributes.state|attributes.title.en')).toEqual(['A Quiet Road'])
    expect(take(work, 'genre.(arabic|english)')).toEqual(['أكشن', 'Drama'])
    expect(take(work, 'relations[type=author].type,relations[type=cover].type')).toEqual(['author', 'cover'])
  })
  it('reads a text that is there in several languages in the one that is known best', () => {
    expect(wordsAt(work, 'attributes.title')).toEqual(['A Quiet Road'])
    expect(wordsAt({ title: { fr: 'Une route', ko: '길' } }, 'title')).toEqual(['Une route'])
    expect(wordsAt(work, 'attributes.tags.attributes.name')).toEqual(['Action', 'Sea'])
    expect(wordsAt({ number: 12.5, done: true, none: null }, 'number,done,none')).toEqual(['12.5'])
  })
  it('is plain words and nothing else', () => {
    for (const good of ['id', 'a.b', 'a|b', 'a,b', 'a[b=c].d', 'a.(b|c)', 'a[b.c=d e].f', '$id', 'data-x']) expect(isPath(good), good).toBe(true)
    for (const bad of ['', 'a..b', 'a[', 'a[b]', '__proto__', 'a.constructor', 'a()', 'a b', 'a.(b', `a${'.b'.repeat(200)}`]) expect(isPath(bad), bad).toBe(false)
    expect(take(work, '__proto__')).toEqual([])
    expect(take({}, 'toString')).toEqual([])
  })
})
