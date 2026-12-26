/** The command for whoever looks after a site (scripts/try-site.mjs), on the made-up site. It runs the code of the app, so a change there can break it. */
import { execFile } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SLOW } from './slow'

const trySite = (...words: string[]): Promise<{ code: unknown; lines: string[] }> => new Promise((done) => {
  execFile(process.execPath, [resolve('scripts/try-site.mjs'), ...words], (error, said) => done({ code: error ? error.code : 0, lines: said.split('\n') }))
})

describe.concurrent('npm run try-site', () => {
  it('works out how to read a site, and reads it the way a reader does', async () => {
    const { code, lines } = await trySite('fake-site.com')
    expect(lines.join('\n')).toContain('"works": "comic/*"')
    // Its list, its search, a work, a chapter and a picture.
    expect(lines.filter((line) => line.startsWith('PASS'))).toHaveLength(5)
    expect(lines.filter((line) => /^(?:FAIL|NO ANSWER|MOVED)/.test(line))).toEqual([])
    expect(code).toBe(0)
  }, 60_000 * SLOW)

  it('reads a site as a list of sites says', async () => {
    const list = join(mkdtempSync(join(tmpdir(), 'manga-try-')), 'sites.json')
    writeFileSync(list, JSON.stringify({ version: 1, sites: [{ name: 'Mine', baseUrl: 'https://fake-site.com', recipe: { works: 'comic/*', list: '/comic?page={n}' } }] }))
    const { code, lines } = await trySite('fake-site.com', `--list=${list}`)
    expect(lines[0]).toBe('Mine (custom:fake-site.com), https://fake-site.com')
    // It has no search: a list, a work, a chapter and a picture.
    expect([lines.filter((line) => line.startsWith('PASS')).length, code]).toEqual([4, 0])
    expect((await trySite('elsewhere.example', `--list=${list}`)).code).toBe(1)
    rmSync(dirname(list), { recursive: true, force: true })
  }, 60_000 * SLOW)

  it('takes a work and the number of a chapter from a report', async () => {
    const { code, lines } = await trySite('fake-site.com', 'https://fake-site.com/comic/silver-road-d/', '12')
    expect(lines).toContain('PASS  pages of "Chapter 12": 8 pages')
    expect(lines.some((line) => line.includes('search for'))).toBe(false)
    expect(code).toBe(0)
  }, 60_000 * SLOW)

  it('says what was asked when something is not there', async () => {
    const { code, lines } = await trySite('fake-site.com', 'https://fake-site.com/comic/gone/')
    expect(lines.slice(-3, -1)).toEqual(['FAIL  work https://fake-site.com/comic/gone/: not-found', '      404  https://fake-site.com/comic/gone/'])
    expect(code).toBe(1)
  }, 60_000 * SLOW)
})
