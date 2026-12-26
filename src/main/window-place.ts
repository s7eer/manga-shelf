/**
 * Where the window opens, and how small it may be. The larger the scale of Windows, the less room there is: of Full HD at
 * 200 % it leaves 960 x 492 points. At the lower edge of the window stands the bar of the reader, so it never lies below the
 * screen, neither when it opens at a place that was right for another scale, nor because it may not be any smaller.
 */
import type { WindowSettings } from '../shared/types'
import { mostlyVisible } from './settings-store'

type Area = Pick<WindowSettings, 'x' | 'y' | 'width' | 'height'>

/** Below this the pages of the app no longer have room. */
const LEAST = { width: 720, height: 560 }
/** Windows counts an edge nobody sees to a window: one that fills half the screen begins 7 points beside it. */
const EDGE = 8
/** A window that only touches another screen with less than this share of it does not lie on that one. */
const TOUCH = 0.1

export const leastSize = ({ width, height }: Area): { width: number; height: number } =>
  ({ width: Math.min(LEAST.width, width), height: Math.min(LEAST.height, height) })

const shared = (a: Area, b: Area): number =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
const between = (value: number, least: number, most: number): number => Math.max(least, Math.min(value, most))

/** The place the window had, drawn into the screens it lies on. Null when they are gone. */
export function placeAgain(saved: Area, workAreas: Area[]): Area | null {
  if (!mostlyVisible(saved, workAreas)) return null
  const under = workAreas.filter((area) => shared(saved, area) >= saved.width * saved.height * TOUCH)
  const left = Math.min(...under.map(({ x }) => x)) - EDGE, right = Math.max(...under.map(({ x, width }) => x + width)) + EDGE
  const top = Math.min(...under.map(({ y }) => y)), bottom = Math.max(...under.map(({ y, height }) => y + height)) + EDGE
  const width = Math.min(saved.width, right - left), height = Math.min(saved.height, bottom - top)
  return { x: between(saved.x, left, right - width), y: between(saved.y, top, bottom - height), width, height }
}
