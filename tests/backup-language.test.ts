/** Restoring a backup keeps the language chosen on this PC; a new app takes the language of the backup, or Arabic when it names none. */
import { describe, expect, it } from 'vitest'
import { joinSettings } from '../src/main/backup/join-settings'
import type { AppSettings } from '../src/shared/types'

const base: AppSettings = { gpuAcceleration: false, autoLookupOnline: true, autoUpdate: true }
const options = { ids: new Map(), here: new Map(), names: [] }

describe('the language of translations in a restored backup', () => {
  it('stays Arabic where Arabic is read here, though the backup reads English', () => {
    expect(joinSettings(base, { ...base, translateInto: 'en' }, { ...options, isFresh: false }).translateInto).toBeUndefined()
  })
  it('stays English where English is chosen here, though the backup names none', () => {
    expect(joinSettings({ ...base, translateInto: 'en' }, base, { ...options, isFresh: false }).translateInto).toBe('en')
  })
  it('comes with the backup when this is a new app, or is Arabic when it names none', () => {
    expect(joinSettings(base, { ...base, translateInto: 'en' }, { ...options, isFresh: true }).translateInto).toBe('en')
    expect(joinSettings({ ...base, translateInto: 'en' }, base, { ...options, isFresh: true }).translateInto).toBeUndefined()
  })
})
