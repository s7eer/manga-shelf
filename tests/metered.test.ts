/** A connection that is paid by volume: Windows is asked seldom, and believed when it says so. */
import { describe, expect, it } from 'vitest'
import { askWindows, isCounted, Metered } from '../src/main/metered'

describe('what Windows says about the connection', () => {
  it.each([
    ['1 False False', false], ['0 False False', false], ['2 False False', true], ['3 False False', true],
    ['1 True False', true], ['1 False True', true], ['none', false], ['', false], ['Zugriff verweigert', false]
  ])('"%s" is metered: %s', (answer, metered) => expect(isCounted(answer)).toBe(metered))

  it.runIf(process.platform === 'win32')('comes from the Windows of this PC', async () => {
    expect(await askWindows()).toMatch(/^(?:none|[0-3] (?:True|False) (?:True|False))$/)
  }, 20_000)
})

describe('asking', () => {
  const setUp = (answers: (string | Error)[]) => {
    const world = { asked: 0, looked: 0, now: 1_000_000, place: 'home' }
    const metered = new Metered({
      ask: async () => { const answer = answers[Math.min(world.asked++, answers.length - 1)]; if (answer instanceof Error) throw answer; return answer },
      place: () => { world.looked++; return world.place }, now: () => world.now
    })
    return { world, metered }
  }

  it('happens once for everybody, and not again for a quarter of an hour', async () => {
    const { world, metered } = setUp(['2 False False', '1 False False'])
    expect(await Promise.all([metered.isMetered(), metered.isMetered()])).toEqual([true, true])
    world.now += 14 * 60_000
    expect(await metered.isMetered()).toBe(true)
    expect(world.asked).toBe(1)
    world.now += 2 * 60_000
    expect(await metered.isMetered()).toBe(false)
    expect(world.asked).toBe(2)
  })

  it('happens again soon after the PC came into another network, which is not looked at all the time', async () => {
    const { world, metered } = setUp(['1 False False', '2 False False'])
    expect(await metered.isMetered()).toBe(false)
    world.place = 'phone'
    for (let second = 0; second < 9; second++) { world.now += 1000; expect(await metered.isMetered()).toBe(false) }
    expect(world.looked).toBe(1)
    world.now += 1000
    expect(await metered.isMetered()).toBe(true)
    expect(world.asked).toBe(2)
  })

  it('without an answer means that nothing is counted', async () => {
    const { world, metered } = setUp([new Error('not found')])
    expect(await metered.isMetered()).toBe(false)
    expect(await metered.isMetered()).toBe(false)
    expect(world.asked).toBe(1)
  })
})
