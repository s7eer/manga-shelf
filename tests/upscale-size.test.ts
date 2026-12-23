import { describe, expect, it } from 'vitest'
import { factorFor, isScreen, screenClass } from '../src/shared/upscale-size'

const page = (height: number) => ({ width: Math.round(height * 0.7), height })

describe('upscaling for a screen', () => {
  it('knows the class of a screen, also a turned one', () => {
    expect(screenClass(1920, 1080)).toBe(1080)
    expect(screenClass(2560, 1440)).toBe(1440)
    expect(screenClass(1440, 2560)).toBe(1440)
    expect(screenClass(3440, 1440)).toBe(1440)
    expect(screenClass(3840, 2160)).toBe(2160)
    expect(isScreen(1440)).toBe(true)
    expect(isScreen(1441)).toBe(false)
  })
  it('goes only as far as the screen can show', () => {
    expect([1087, 1600, 2400].map((height) => factorFor(page(height), 1080))).toEqual([2, 1, 1])
    expect([1087, 1600, 2400].map((height) => factorFor(page(height), 1440))).toEqual([2, 2, 1])
    expect([1087, 1600, 2400].map((height) => factorFor(page(height), 2160))).toEqual([3, 2, 2])
    expect(factorFor(page(200), 1080)).toBe(4)
  })
  it('goes by the width of a scroll comic', () => {
    expect(factorFor({ width: 760, height: 30_000 }, 1440)).toBe(2)
    expect(factorFor({ width: 1600, height: 30_000 }, 1440)).toBe(1)
    expect(factorFor({ width: 760, height: 30_000 }, 2160)).toBe(3)
  })
})
