import { describe, expect, it } from 'vitest'
import { preparePage } from '../src/renderer/src/translate/bubbles'
import { pageUnit } from '../src/renderer/src/translate/fit'
import { BLACK, DrawnPage, WHITE } from './drawn-page'
import { SLOW, took } from './slow'

describe('a box about as large as the page', () => {
  it('that says nothing is left alone in under 300 ms', async () => {
    const width = 1600, height = 1000
    const page = new DrawnPage(width, height).paint([0, 0, width, height], (x, y) => { const cx = x % 12, cy = y % 12; return cx === cy && cx < 11 ? BLACK : WHITE }), before = page.copy()
    const line = page.line('مرحبا', [10, 20, 1590, 980])
    const ms = await took(() => preparePage(page, [line], pageUnit(width, height)))
    expect(page.unlike(before)).toBe(0)
    expect(ms).toBeLessThan(300 * SLOW)
  })
})
