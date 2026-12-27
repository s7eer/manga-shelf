/** Knowing when the page stands still. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

let scroll = (): void => {}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  vi.resetModules()
  vi.stubGlobal('window', { setTimeout: (tell: () => void, ms: number) => setTimeout(tell, ms), addEventListener: (_name: string, hears: () => void) => { scroll = hears } })
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
// By a name the type checker does not follow: the window's code is checked with the window's own settings.
const file = '../src/renderer/src/state/page-moves'
const load = async () => await import(file) as { movesFor(): number; whenStill(tell: () => void): () => void }

it('what waits for the page to stand still begins at once when it does', async () => {
  const { whenStill, movesFor } = await load(), told = vi.fn()
  expect(movesFor()).toBe(0)
  whenStill(told)
  expect(told).toHaveBeenCalledTimes(1)
})
it('and else once nothing has scrolled for a moment, however long that goes on', async () => {
  const { whenStill, movesFor } = await load(), told = vi.fn(), left = vi.fn()
  expect(movesFor()).toBe(0)
  scroll()
  whenStill(told)
  const stop = whenStill(left)
  for (let i = 0; i < 20; i++) { vi.advanceTimersByTime(50); scroll() }
  expect(movesFor()).toBeGreaterThan(0)
  expect(told).not.toHaveBeenCalled()
  stop()
  vi.advanceTimersByTime(200)
  expect(told).toHaveBeenCalledTimes(1)
  expect(left).not.toHaveBeenCalled()
  // The next scroll begins anew.
  scroll()
  whenStill(told)
  vi.advanceTimersByTime(60)
  expect(told).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(200)
  expect(told).toHaveBeenCalledTimes(2)
})
