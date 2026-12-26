/** What the app does not ask for again for a while when it gets chapters by itself. */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LeftAlone } from '../src/main/left-alone'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const NOW = Date.parse('2026-12-24T19:00:00Z')
let directory: string
let file: string
beforeEach(() => { vi.useFakeTimers({ now: NOW }); directory = mkdtempSync(join(tmpdir(), 'left-alone-')); file = join(directory, 'inside', 'keep-ahead.json') })
afterEach(() => { vi.useRealTimers(); rmSync(directory, { recursive: true, force: true }) })
const later = (ms: number): void => { vi.setSystemTime(Date.now() + ms) }

describe('what is left alone', () => {
  it('may be asked for again after ten minutes, and after longer each time it did not come', () => {
    const left = new LeftAlone(file)
    expect(left.has('a')).toBe(false)
    for (const wait of [10 * MINUTE, HOUR, 6 * HOUR, 24 * HOUR, 24 * HOUR]) {
      left.leave('a', 'server')
      expect(left.wait(['b', 'a'])).toBe(wait)
      later(wait - 1)
      expect(left.has('b', 'a')).toBe(true)
      later(1)
      expect(left.has('b', 'a')).toBe(false)
      expect(left.wait(['a'])).toBeNull()
    }
    // It came after all: the next time counts as the first.
    left.forget('a')
    left.leave('a', 'not-found')
    expect(left.wait(['a'])).toBe(10 * MINUTE)
  })

  it.each(['locked', 'human-check', 'refused', 'moved', 'closed'] as const)('stays so for a day when its site says: %s', (why) => {
    const left = new LeftAlone(file)
    left.leave('chapter', why)
    expect(left.wait(['chapter'])).toBe(24 * HOUR)
  })

  it('is known after a start, and so is since when chapters are fetched ahead', () => {
    const first = new LeftAlone(file)
    first.leave('a', 'locked')
    later(3 * HOUR)
    const second = new LeftAlone(file)
    expect(second.since).toBe(NOW)
    expect(second.wait(['a'])).toBe(21 * HOUR)
  })

  it.each([
    ['damaged', '{"version":1,"since":17'], ['not an object', '[1,2]'], ['of a clock that was wrong', JSON.stringify({ since: NOW + 400 * 24 * HOUR, left: { a: { until: NOW + 400 * 24 * HOUR, times: 1 } } })],
    ['full of oddities', JSON.stringify({ since: 'today', left: { a: { until: 'x', times: 1 }, b: 5, c: null } })]
  ])('begins anew with a file that is %s', (_name, text) => {
    new LeftAlone(file)
    writeFileSync(file, text)
    const left = new LeftAlone(file)
    expect(left.since).toBe(NOW)
    expect(left.has('a', 'b', 'c')).toBe(false)
    expect(JSON.parse(readFileSync(file, 'utf8')).since).toBe(NOW)
  })

  it('does without a file where none can be written', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    writeFileSync(join(directory, 'inside'), 'a file where the folder should be')
    const left = new LeftAlone(file)
    left.leave('a', 'server')
    expect(left.has('a')).toBe(true)
    expect(existsSync(file)).toBe(false)
    expect(error).toHaveBeenCalled()
    error.mockRestore()
  })
})
