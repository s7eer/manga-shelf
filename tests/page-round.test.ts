/** A page that does not come: is it that page, or its server, or the own line? The chapter is only at fault in the first case. */
import { describe, expect, it } from 'vitest'
import { fetchPages, type PageRound } from '../src/main/page-round'

const silent = new Error('silent')
/** Twelve pages. `dead` never come; from the moment `goneAfter` pages have come, nothing does. */
async function round({ dead = [], goneAfter = Infinity, fatal, ...more }: { dead?: number[]; goneAfter?: number; fatal?: number } & Partial<PageRound>) {
  const came: number[] = [], asked: number[] = [], probed: number[] = []
  const answer = async (index: number): Promise<void> => {
    await new Promise((done) => setTimeout(done, 1))
    if (index === fatal) throw new Error('gone for good')
    if (dead.includes(index) || came.length >= goneAfter) throw silent
  }
  const options: PageRound = {
    missing: Array.from({ length: 12 }, (_, index) => index), lanes: 4, careful: false,
    save: async (index) => { asked.push(index); await answer(index); came.push(index) },
    probe: async (index) => { probed.push(index); await answer(index) },
    isUnclear: (error) => error === silent, ...more
  }
  const trouble = await fetchPages(options).catch((error: Error) => error.message)
  return { came: [...came].sort((a, b) => a - b), asked, probed, blame: trouble && typeof trouble === 'object' ? trouble.blame : trouble }
}
const ALL = Array.from({ length: 12 }, (_, index) => index)

describe('the pages of a chapter', () => {
  it('come all, a few at a time', async () => expect(await round({})).toMatchObject({ came: ALL, probed: [], blame: null }))
  it('but one: the others are fetched all the same, and it alone is to blame', async () => {
    expect(await round({ dead: [2] })).toMatchObject({ came: ALL.filter((index) => index !== 2), blame: 'page' })
    // The last one, after which nothing can come: one that came before is asked for once more.
    const last = await round({ dead: [11] })
    expect(last).toMatchObject({ came: ALL.slice(0, 11), blame: 'page' })
    expect(last.probed).toHaveLength(1)
    // All the others are here from an earlier time.
    expect(await round({ dead: [5], missing: [5], here: 3 })).toMatchObject({ came: [], probed: [3], blame: 'page' })
  })
  it('stop coming: it is the server or the line, and no more than a few are asked for', async () => {
    const stopped = await round({ goneAfter: 5 })
    expect(stopped.blame).toBe('site')
    expect(stopped.asked.length).toBeLessThanOrEqual(5 + 4 + 4)
    const never = await round({ goneAfter: 0 })
    expect([never.blame, never.asked.length]).toEqual(['site', 4])
  })
  it('are asked for one at first after a rest, and all once it has come', async () => {
    expect(await round({ goneAfter: 0, careful: true })).toMatchObject({ asked: [0], blame: 'site' })
    expect(await round({ goneAfter: 0, careful: true, here: 7, missing: [8, 9] })).toMatchObject({ asked: [], probed: [7], blame: 'site' })
    expect(await round({ careful: true })).toMatchObject({ came: ALL, blame: null })
    expect(await round({ careful: true, here: 0, dead: [1], missing: [1, 2, 3] })).toMatchObject({ came: [2, 3], blame: 'page' })
  })
  it('end at once with what is wrong beyond doubt', async () => {
    const gone = await round({ fatal: 1 })
    expect(gone.blame).toBe('gone for good')
    expect(gone.asked.length).toBeLessThan(9)
  })
})
