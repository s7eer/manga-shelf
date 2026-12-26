// The window on a screen that has become smaller: Windows was set to a larger scale, or another screen is there now.
import { describe, expect, it } from 'vitest'
import { leastSize, placeAgain } from '../src/main/window-place'

const area = (x: number, y: number, width: number, height: number) => ({ x, y, width, height })
/** Full HD at 100 %, 150 % and 200 %, without the task bar. */
const [FULL_HD, AT_150, AT_200] = [area(0, 0, 1920, 1032), area(0, 0, 1280, 672), area(0, 0, 960, 492)]

describe('the window opens where it was', () => {
  it('and stays as it is where there is room', () => {
    for (const place of [area(300, 56, 1320, 920), area(0, 0, 1920, 1032), area(960, 80, 900, 700)]) expect(placeAgain(place, [FULL_HD])).toEqual(place)
  })
  it('beside its unseen edge of 7 points, as Windows counts a window that fills one half', () => {
    const half = area(-7, 0, 974, 1039)
    expect(placeAgain(half, [FULL_HD])).toEqual(half)
  })
  it('never below the screen or beside it: there lie the bar of the reader and the button that closes', () => {
    for (const saved of [area(220, 60, 1220, 660), area(60, 30, 1250, 672), area(120, -40, 1100, 600)]) {
      const { x, y, width, height } = placeAgain(saved, [AT_150])!
      expect([x + width <= 1288, y + height <= 680, y >= 0, width <= saved.width, height <= saved.height], JSON.stringify(saved)).toEqual([true, true, true, true, true])
    }
  })
  it('across two screens it stays across them', () => {
    const wide = area(1200, 40, 1500, 900)
    expect(placeAgain(wide, [FULL_HD, area(1920, 0, 1920, 1032)])).toEqual(wide)
    // One that only touches the other screen belongs to its own.
    expect(placeAgain(area(1000, 200, 940, 1000), [FULL_HD, area(1920, 0, 1080, 1872)])).toMatchObject({ y: 40, height: 1000 })
  })
  it('but not when its screen is gone', () => {
    expect(placeAgain(area(2500, 100, 1000, 700), [FULL_HD])).toBeNull()
  })
})

it('the window can always be as small as the room it has', () => {
  expect([leastSize(FULL_HD), leastSize(AT_200), leastSize(area(0, 0, 640, 400))]).toEqual([{ width: 720, height: 560 }, { width: 720, height: 492 }, { width: 640, height: 400 }])
})
