import { describe, expect, it } from 'vitest'
import { ENHANCE_MAX_PAGES, canEnhance, needsEnhance, planPaged, planVertical, requestPages } from '../src/shared/enhance'
import { buildSteps } from '../src/shared/spreads'

describe('needsEnhance', () => {
  it('enhances only pages shown larger than their own pixels', () => {
    expect(needsEnhance(1000, 1400)).toBe(true)
    expect(needsEnhance(1000, 1000)).toBe(false)
    expect(needsEnhance(1000, 1040)).toBe(false) // within 5 %: no visible gain
    expect(needsEnhance(1000, 600)).toBe(false)
  })

  it('never enhances with unknown or broken sizes', () => {
    expect(needsEnhance(0, 1000)).toBe(false)
    expect(needsEnhance(Number.NaN, 1000)).toBe(false)
    expect(needsEnhance(1000, Number.POSITIVE_INFINITY)).toBe(false)
  })
})

describe('canEnhance', () => {
  it('leaves endless pieces of a strip as they are', () => {
    expect(canEnhance({ width: 800, height: 1280 })).toBe(true)
    expect(canEnhance({ width: 3400, height: 2400 })).toBe(true) // a double page
    expect(canEnhance({ width: 800, height: 14_000 })).toBe(true)
    expect(canEnhance({ width: 1080, height: 51_998 })).toBe(false)
    expect(canEnhance({ width: 100, height: 40_000 })).toBe(false) // twice that is taller than a JPEG can be
  })
})

describe('look-ahead planning', () => {
  it('spread mode: the spread on screen, then the next spread', () => {
    const steps = buildSteps(20, [], { mode: 'spread', offset: false })
    const index = steps.findIndex((step) => step.pages.includes(4))
    const plan = planPaged(steps, index, 'spread')
    expect(plan.visible).toEqual(steps[index].pages)
    expect(plan.ahead).toEqual(steps[index + 1].pages)
    expect(plan.ahead).toHaveLength(2)
  })

  it('spread mode: a lone wide page pulls in the spread after it', () => {
    const steps = buildSteps(12, [5], { mode: 'spread', offset: false })
    const index = steps.findIndex((step) => step.pages.includes(3))
    const plan = planPaged(steps, index, 'spread')
    expect(steps[index + 1].pages).toEqual([5])
    expect(plan.ahead[0]).toBe(5)
    expect(plan.ahead.length).toBeGreaterThanOrEqual(2)
    expect(plan.ahead.length).toBeLessThanOrEqual(3)
  })

  it('single page mode: the page, then the next three', () => {
    const steps = buildSteps(10, [], { mode: 'single', offset: false })
    expect(planPaged(steps, 3, 'single')).toEqual({ visible: [4], ahead: [5, 6, 7] })
  })

  it('stops at the end of the chapter (the end card has no pages)', () => {
    const steps = buildSteps(5, [], { mode: 'single', offset: false })
    expect(planPaged(steps, 3, 'single')).toEqual({ visible: [4], ahead: [5] })
    expect(planPaged(steps, steps.length - 1, 'single')).toEqual({ visible: [], ahead: [] })
  })

  it('vertical mode: the page at the reading line and the next one, then three more', () => {
    expect(planVertical(4, 20)).toEqual({ visible: [4, 5], ahead: [6, 7, 8] })
    expect(planVertical(19, 20)).toEqual({ visible: [19, 20], ahead: [] })
    expect(planVertical(21, 20)).toEqual({ visible: [], ahead: [] })
  })

  it('requests visible pages first and drops pages that need nothing', () => {
    const request = requestPages({ visible: [5, 4], ahead: [3, 2] }, (page) => page !== 4 && page !== 2)
    expect(request).toEqual({ pages: [5, 3], visibleCount: 1 })
  })

  it('never asks for more than the request limit', () => {
    const ahead = Array.from({ length: 20 }, (_, index) => index + 3)
    const request = requestPages({ visible: [1, 2], ahead }, () => true)
    expect(request.pages).toHaveLength(ENHANCE_MAX_PAGES)
    expect(request.pages.slice(0, 2)).toEqual([1, 2])
    expect(request.visibleCount).toBe(2)
  })
})
