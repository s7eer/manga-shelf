import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'

const read = (path: string): string => readFileSync(resolve(import.meta.dirname, '..', path), 'utf8')
/** Every strip as `x y width height rx`; the dark plate of the icon is none. */
const strips = (text: string): string[] => [...text.matchAll(/<rect\b[^>]*>/g)].map(([rect]) => ['x', 'y', 'width', 'height', 'rx'].map((name) => new RegExp(` ${name}="([^"]+)"`).exec(rect)?.[1] ?? '0').join(' ')).filter((one) => !one.startsWith('0 8.5'))

it('is the same in the app and on its icon', () => {
  const [app, icon] = [read('src/renderer/src/components/AppMark.tsx'), read('build/icon.svg')]
  expect(strips(app)).toHaveLength(5)
  expect(strips(app)).toEqual(strips(icon))
  const lean = /transform="[^"]+"/
  expect(lean.exec(app)?.[0]).toBe(lean.exec(icon)?.[0])
})

it('has a picture for every size Windows shows', () => {
  const icon = readFileSync(resolve(import.meta.dirname, '../build/icon.ico')), count = icon.readUInt16LE(4)
  expect(Array.from({ length: count }, (_, i) => icon.readUInt8(6 + 16 * i) || 256)).toEqual([16, 20, 24, 32, 40, 48, 64, 128, 256])
})
