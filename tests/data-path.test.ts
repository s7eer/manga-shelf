import { describe, expect, it } from 'vitest'
import { isPath, take, wordsAt } from '../src/main/sources/data-path'

const work = {
  id: 7, details: { title: { 'ja-ro': 'Shizuka na Michi', en: 'A Quiet Road' }, otherNames: [{ ja: '静かな道' }, { en: 'The Quiet Road' }], badges: [{ details: { family: 'genre', label: { en: 'Action' } } }, { details: { family: 'theme', label: { en: 'Sea' } } }], state: '' },
  links: [{ kind: 'author', details: { name: 'Somebody' } }, { kind: 'cover', details: { file: 'c.png' } }], genre: [{ arabic: 'أكشن', english: 'Action' }, { arabic: '', english: 'Drama' }]
}

describe('where things stand in data', () => {
  it('goes into objects, and through every entry of a list', () => {
    expect(take(work, 'id')).toEqual([7])
    expect(take(work, 'links.details.name')).toEqual(['Somebody'])
    expect(take(work, 'details.badges.details.label.en')).toEqual(['Action', 'Sea'])
    expect(take(work, 'nothing.there')).toEqual([])
  })
  it('chooses among them by what they say', () => {
    expect(take(work, 'links[kind=cover].details.file')).toEqual(['c.png'])
    expect(take(work, 'details.badges[details.family=genre].details.label.en')).toEqual(['Action'])
  })
  it('takes the first that is there, for each entry by itself, or one after the other', () => {
    expect(take(work, 'details.state|details.title.en')).toEqual(['A Quiet Road'])
    expect(take(work, 'genre.(arabic|english)')).toEqual(['أكشن', 'Drama'])
    expect(take(work, 'links[kind=author].kind,links[kind=cover].kind')).toEqual(['author', 'cover'])
  })
  it('reads a text that is there in several languages in the one that is known best', () => {
    expect(wordsAt(work, 'details.title')).toEqual(['A Quiet Road'])
    expect(wordsAt({ title: { fr: 'Une route', ko: '길' } }, 'title')).toEqual(['Une route'])
    expect(wordsAt(work, 'details.badges.details.label')).toEqual(['Action', 'Sea'])
    expect(wordsAt({ number: 12.5, done: true, none: null }, 'number,done,none')).toEqual(['12.5'])
  })
  it('is plain words and nothing else', () => {
    for (const good of ['id', 'a.b', 'a|b', 'a,b', 'a[b=c].d', 'a.(b|c)', 'a[b.c=d e].f', '$id', 'data-x']) expect(isPath(good), good).toBe(true)
    for (const bad of ['', 'a..b', 'a[', 'a[b]', '__proto__', 'a.constructor', 'a()', 'a b', 'a.(b', `a${'.b'.repeat(200)}`]) expect(isPath(bad), bad).toBe(false)
    expect(take(work, '__proto__')).toEqual([])
    expect(take({}, 'toString')).toEqual([])
  })
})
