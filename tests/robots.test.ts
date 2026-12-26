import { describe, expect, it } from 'vitest'
import { isClosed, readRobots } from '../src/main/sources/robots'

const HOME = 'https://paper-moon.example'
const closed = (text: string, ...paths: string[]) => { const rules = readRobots(text); return paths.map((path) => isClosed(rules, `${HOME}${path}`)) }

describe('robots.txt', () => {
  it('closes what is named there, and what lies below it', () => {
    expect(closed('User-agent: *\nDisallow: /api/\nDisallow: /search', '/api/works?page=1', '/search?q=x', '/searching', '/works/a', '/')).toEqual([true, true, true, false, false])
  })
  it('the longest rule decides, and of two that are as long the one that opens', () => {
    const wordPress = 'User-agent: *\nDisallow: /wp-admin/\nAllow: /wp-admin/admin-ajax.php'
    expect(closed(wordPress, '/wp-admin/options.php', '/wp-admin/admin-ajax.php?action=x')).toEqual([true, false])
    expect(closed('User-agent: *\nAllow: /\nAllow: /api/pictures/\nDisallow: /api/*', '/api/query', '/api/pictures/1.jpg', '/works')).toEqual([true, false, false])
    expect(closed('User-agent: *\nDisallow: /a\nAllow: /a', '/a')).toEqual([false])
  })
  it('knows "*" and "$"', () => {
    expect(closed('User-agent: *\nDisallow: /*?s=\nDisallow: /*.php$\nDisallow: /works/*/pages', '/?s=moon', '/page/2/?s=moon', '/a.php', '/a.php?x', '/works/one/pages', '/works/one')).toEqual([true, true, true, false, true, false])
  })
  it('goes by the group for this app where there is one, else by the one for everybody', () => {
    const text = 'User-agent: SomeBot\nUser-agent: OtherBot\nDisallow: /\n\nUser-agent: *\nDisallow: /private\n'
    expect(closed(text, '/works', '/private')).toEqual([false, true])
    expect(closed(`${text}\nUser-agent: MangaShelf\nDisallow: /works`, '/works', '/private')).toEqual([true, false])
    // Two groups for everybody count together.
    expect(closed('User-agent: *\nContent-Signal: search=yes\nAllow: /\n\nUser-agent: *\nDisallow: /closed/', '/closed/a', '/works')).toEqual([true, false])
  })
  it('closes nothing where it says nothing', () => {
    for (const text of ['', 'User-agent: *\nDisallow:', '<!doctype html><title>Not found</title>', 'Disallow: /', '# User-agent: *\n# Disallow: /']) expect(closed(text, '/works')).toEqual([false])
  })
  it('reads addresses however their letters are written', () => {
    expect(closed('User-agent: *\nDisallow: /بحث', '/%D8%A8%D8%AD%D8%AB?q=x', '/%d8%a8%d8%ad%d8%ab')).toEqual([true, true])
    expect(closed('User-agent: *\r\nDisallow: /closed # for now\r\n', '/closed')).toEqual([true])
  })
  it('is read in no time, whatever stands there', () => {
    const start = performance.now()
    expect(closed(`User-agent: *\nDisallow: /${'*a'.repeat(2000)}b\n${'Disallow: /x*y*z\n'.repeat(5000)}`, `/${'a'.repeat(5000)}`)).toEqual([false])
    expect(performance.now() - start).toBeLessThan(1000)
  })
})
