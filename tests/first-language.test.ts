import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { joinSettings } from '../src/main/backup/join-settings'
import { firstLanguage } from '../src/main/first-language'
import { SettingsStore } from '../src/main/settings-store'

const folders: string[] = []
afterEach(() => { for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }) })
const store = (): { settings: SettingsStore; saved: () => Record<string, unknown> } => {
  const folder = mkdtempSync(join(tmpdir(), 'first-language-'))
  folders.push(folder)
  const settings = new SettingsStore(folder)
  settings.load()
  return { settings, saved: () => JSON.parse(readFileSync(join(folder, 'settings.json'), 'utf8')) as Record<string, unknown> }
}

describe('the language of translations in a new app', () => {
  it.each([[['ar-SA'], 'ar'], [['en-US', 'ar-SA'], 'ar'], [['en-GB'], 'en'], [['fr-FR', 'en-US'], 'en'], [['ARZ', 'de'], 'en'], [[], 'en']] as [string[], string][])('for somebody who reads %j is %s', (known, language) => {
    expect(firstLanguage(known)).toBe(language)
  })
  it('is kept, and leaves the choices for Arabic alone', () => {
    const english = store()
    english.settings.startWith('en')
    expect(english.settings.translatePrefs()).toMatchObject({ language: 'en', style: 'balanced' })
    expect(english.saved()).toMatchObject({ translateInto: 'en' })
    expect(english.saved()).not.toHaveProperty('translate')
    const arabic = store()
    arabic.settings.startWith('ar')
    expect(arabic.settings.translatePrefs().language).toBe('ar')
  })
  it('gives way to the one of a backup, and a backup without one is Arabic', () => {
    const { settings } = store(), options = { ids: new Map<string, string>(), here: new Map<string, string>(), names: [] }
    settings.startWith('en')
    const own = settings.get(), { translateInto: _none, ...arabic } = own
    expect(joinSettings(own, arabic, { ...options, isFresh: true })).not.toHaveProperty('translateInto')
    expect(joinSettings(arabic, own, { ...options, isFresh: true }).translateInto).toBe('en')
    // Somebody who has a library here has their own language.
    expect(joinSettings(own, arabic, { ...options, isFresh: false }).translateInto).toBe('en')
  })
})
