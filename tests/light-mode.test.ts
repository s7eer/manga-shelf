/** When light mode turns itself on, and what it says about it. */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SettingsStore } from '../src/main/settings-store'
import { lightMode, needsLight, type Machine } from '../src/shared/light-mode'

const pc = (processors: number, memoryGB: number, card: boolean | null = true): Machine => ({ processors, memoryGB, card })

describe('light mode', () => {
  it.each([
    [pc(4, 16), true], [pc(2, 4), true], [pc(8, 7.9), true], [pc(8, 16, false), true], [pc(16, 3.9), true],
    [pc(8, 15.8), false], [pc(20, 31.8), false], [pc(16, 7.7), false], [pc(12, 16, false), false], [pc(8, 16, null), false]
  ])('%j: %s', (machine, light) => expect(needsLight(machine)).toBe(light))

  it('says in one sentence what it decided and why', () => {
    expect(lightMode('auto', pc(4, 7.9))).toEqual({ choice: 'auto', on: true, why: 'It is on, because this PC has 4 processors, 8 GB of memory and a graphics card.' })
    expect(lightMode('auto', pc(20, 31.8, null)).why).toBe('It is off, because this PC has enough: 20 processors and 32 GB of memory.')
  })

  it('does not turn itself on against somebody who asked for smooth animations', () => {
    expect(lightMode('auto', pc(8, 7.9), true)).toEqual({ choice: 'auto', on: false, why: 'It is off, because you turned on Smooth animations.' })
    expect(lightMode('auto', pc(20, 31.8), true).why).toMatch(/^It is off, because this PC has enough/)
    expect(lightMode('on', pc(8, 7.9), true)).toEqual({ choice: 'on', on: true, why: 'You turned it on. By itself it would be off here.' })
  })

  it('is kept with the settings, and an unknown value is dropped', () => {
    const folder = mkdtempSync(join(tmpdir(), 'light-mode-'))
    try {
      const again = (): SettingsStore => { const store = new SettingsStore(folder); store.load(); return store }
      again().setLightMode('on')
      expect(again().get().lightMode).toBe('on')
      again().setLightMode(undefined)
      expect(again().get().lightMode).toBeUndefined()
      const file = join(folder, 'settings.json')
      writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), lightMode: 'dim' }))
      expect(again().get().lightMode).toBeUndefined()
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  })

  it('does as it is told, and says what it would do by itself', () => {
    expect(lightMode('off', pc(2, 4))).toEqual({ choice: 'off', on: false, why: 'You turned it off. By itself it would be on here.' })
    expect(lightMode('on', pc(20, 32)).on).toBe(true)
  })
})
