import { describe, expect, it } from 'vitest'
import { clampZoom, swipeDelta } from '../src/shared/gestures'

describe('swipeDelta', () => {
  it('ignores short or mostly vertical movements', () => {
    expect(swipeDelta(31, 0, true)).toBeNull()
    expect(swipeDelta(-31, 0, false)).toBeNull()
    expect(swipeDelta(60, 50, true)).toBeNull() // 60 < 1.3 * 50
    expect(swipeDelta(66, 50, true)).toBe(1)
  })
  it('right-to-left: swiping right is next, left is previous', () => {
    expect(swipeDelta(80, 5, true)).toBe(1)
    expect(swipeDelta(-80, 5, true)).toBe(-1)
  })
  it('left-to-right mirrors the direction', () => {
    expect(swipeDelta(80, 5, false)).toBe(-1)
    expect(swipeDelta(-80, 5, false)).toBe(1)
  })
})

describe('clampZoom', () => {
  it('clamps to 0.25..5 with two decimals', () => {
    expect(clampZoom(0.1)).toBe(0.25)
    expect(clampZoom(9)).toBe(5)
    expect(clampZoom(1.1 * 1.1)).toBe(1.21)
  })
})
