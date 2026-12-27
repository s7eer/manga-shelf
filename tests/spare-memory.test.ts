/** When the main process clears away what it no longer needs. */
import { expect, it } from 'vitest'
import { SpareMemory } from '../src/main/spare-memory'

const MB = 1024 * 1024
/** `needed`: what is still in use after clearing. `look` answers with how often it was cleared so far. */
function play(needed: number) {
  let used = needed, cleared = 0
  const spare = new SpareMemory({ used: () => used * MB, clear: () => { cleared++; used = needed } })
  return (now: number): number => { used = now; spare.look(); return cleared }
}

it('what the start has left behind is cleared once nothing more comes', () => {
  const look = play(40)
  expect([60, 61, 41].map(look)).toEqual([0, 1, 1])
})
it('while something is done, only when much has gathered', () => {
  const look = play(40)
  expect([41, 41].map(look)).toEqual([0, 1])
  expect([60, 75, 90, 103, 110, 60].map(look)).toEqual([1, 1, 1, 1, 2, 2])
})
it('and with less than that at rest, but not for next to nothing', () => {
  const look = play(40)
  expect([41, 41].map(look)).toEqual([0, 1])
  expect([50, 50, 50].map(look)).toEqual([1, 1, 1])
  expect([70, 70].map(look)).toEqual([1, 2])
  expect([45, 45, 45, 45].map(look)).toEqual([2, 2, 2, 2])
})
it('what V8 has cleared by itself is not cleared again', () => {
  const look = play(40)
  expect([41, 41].map(look)).toEqual([0, 1])
  // It gathers, and falls by itself.
  expect([80, 30, 40, 40].map(look)).toEqual([1, 1, 1, 1])
})
