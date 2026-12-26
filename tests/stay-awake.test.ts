/** A night of downloads, on a PC that falls asleep after some idle minutes. */
import { describe, expect, it } from 'vitest'
import { bringsSomething, StayAwake } from '../src/main/stay-awake'
import type { SourceDownloadJobState } from '../src/shared/sources'

const job = (id: string, status: SourceDownloadJobState['status'], pagesDone = 0): SourceDownloadJobState => ({
  id, sourceId: 'hazelwood', chapterUrl: `https://site.test/${id}`, seriesTitle: 'S', chapterTitle: id, status, pagesTotal: null, pagesDone, folder: null, error: null, createdAt: 1, updatedAt: 1
})

describe('keeping the PC awake', () => {
  function pc(battery = false) {
    const state = { battery, held: new Set<number>(), next: 0 }
    const awake = new StayAwake({ start: () => { state.held.add(state.next); return state.next++ }, stop: (id) => { state.held.delete(id) } }, () => state.battery)
    return { state, awake, held: () => state.held.size }
  }
  it('lasts as long as there is any work, and is asked for once', () => {
    const at = pc()
    at.awake.want('downloads', true)
    at.awake.want('downloads', true)
    at.awake.want('upscaling', true)
    expect(at.held()).toBe(1)
    at.awake.want('downloads', false)
    expect(at.held()).toBe(1)
    at.awake.want('upscaling', false)
    expect([at.held(), at.state.next]).toEqual([0, 1])
  })
  it('is only for a PC that is plugged in: nobody wants an empty laptop in the morning', () => {
    const at = pc(true)
    at.awake.want('downloads', true)
    expect(at.held()).toBe(0)
    at.state.battery = false
    at.awake.powerChanged()
    expect(at.held()).toBe(1)
    at.state.battery = true
    at.awake.powerChanged()
    expect(at.held()).toBe(0)
  })
  it('ends when a site has brought nothing for half an hour, and begins again with the next page', () => {
    let now = 0
    const goesOn = bringsSomething(() => now)
    const waiting = [job('a', 'done'), job('b', 'queued')]
    expect(goesOn([])).toBe(false)
    expect(goesOn(waiting)).toBe(true)
    now += 29 * 60_000
    expect(goesOn(waiting)).toBe(true)
    now += 2 * 60_000
    expect(goesOn(waiting)).toBe(false)
    expect(goesOn([job('a', 'done'), job('b', 'running', 1)])).toBe(true)
    expect(goesOn([job('a', 'done'), job('b', 'done')])).toBe(false)
    expect(goesOn([job('a', 'done'), job('b', 'error')])).toBe(false)
  })
})
