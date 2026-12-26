/** The page addresses of opened chapters on disk: the oldest leave, except those of chapters that are about to be read. */
import { mkdtempSync, readdirSync, rmSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PageLists } from '../src/main/page-lists'

let directory: string
beforeEach(() => { directory = mkdtempSync(join(tmpdir(), 'web-chapters-')) })
afterEach(() => { rmSync(directory, { recursive: true, force: true }) })

const chapter = (n: number): string => `https://a.test/c/${n}`
const write = (lists: PageLists, n: number): Promise<void> => lists.write({ chapterUrl: chapter(n), images: [`https://a.test/${n}/1.jpg`] })
/** Chapters 1 to 4, a day apart, the first the oldest. */
async function fill(): Promise<void> {
  for (const n of [1, 2, 3, 4]) {
    const known = new Set(readdirSync(directory))
    await write(new PageLists(directory), n)
    const [file] = readdirSync(directory).filter((name) => !known.has(name))
    utimesSync(join(directory, file), 1_700_000_000 + n * 86_400, 1_700_000_000 + n * 86_400)
  }
}
const here = async (): Promise<string> => {
  const lists = new PageLists(directory)
  return (await Promise.all([1, 2, 3, 4, 5].map(async (n) => ((await lists.read(chapter(n))) ? n : '')))).join('')
}

describe('page lists of chapters', () => {
  it('leave when there are too many, the ones opened longest ago first', async () => {
    await fill()
    await write(new PageLists(directory, { most: 3 }), 5)
    expect(await here()).toBe('345')
  })

  it('stay while their chapter is held, and do not count among the others', async () => {
    await fill()
    const lists = new PageLists(directory, { most: 3 })
    lists.hold([chapter(1)])
    await write(lists, 5)
    expect(await here()).toBe('1345')
  })

  it('are found again when their site has another address, until its pages were asked for there', async () => {
    const [OLD, NOW] = ['https://site.test/c/1', 'https://new-site.test/c/1']
    await new PageLists(directory).write({ chapterUrl: OLD, images: ['https://site.test/1.jpg'] })
    const lists = new PageLists(directory, { earlier: (url) => (url === NOW ? ['https://between.test/c/1', OLD] : []) })
    expect((await lists.read(NOW))?.value).toEqual({ chapterUrl: NOW, images: ['https://site.test/1.jpg'] })
    expect(await lists.read('https://new-site.test/c/2')).toBeNull()
    await lists.write({ chapterUrl: NOW, images: ['https://new-site.test/1.jpg'] })
    expect((await lists.read(NOW))?.value.images).toEqual(['https://new-site.test/1.jpg'])
  })
  it('all stay after a start until it is known which are held', async () => {
    await fill()
    await write(new PageLists(directory, { most: 3, holds: true }), 5)
    expect(await here()).toBe('12345')
  })
})
