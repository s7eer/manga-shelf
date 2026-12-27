/** One spelling for each name in English: an answer and a correction carry the other names and the words of a name. */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { WorkNames } from '../src/main/work-names'
import { difference } from '../src/shared/name-spelling'

const withFolder = async (run: (names: WorkNames) => Promise<void>): Promise<void> => {
  const folder = mkdtempSync(join(tmpdir(), 'manga-en-names-'))
  try { await run(new WorkNames(folder)) } finally { rmSync(folder, { recursive: true, force: true }) }
}

describe('English names', () => {
  it('tells another spelling of a name, as a whole word', () => {
    expect(difference('Tokio', 'Tokio', 'Tokyo', true, 'en')).toEqual({ everywhere: true, words: [['Tokio', 'Tokio', 'Tokyo']] })
  })

  it('corrects an answer that writes a known name otherwise', () => withFolder(async (names) => {
    await names.add('Road', 'c1', [{ name: 'Tokio', written: 'Tokyo', gender: 'm' }], { language: 'en' })
    const wrong = await names.add('Road', 'c2', [{ name: 'Tokio', written: 'Tokio', gender: 'm' }], { language: 'en' })
    expect(wrong).toEqual([{ name: 'Tokio', written: 'Tokyo', gender: 'm', ways: ['Tokio'] }])
    const spell = await names.speller('Road', wrong, 'en')
    expect(spell('I saw Tokio today.')).toBe('I saw Tokyo today.')
    expect(await names.of('Road', 'en')).toEqual([{ name: 'Tokio', written: 'Tokyo', gender: 'm' }])
  }))

  it('takes another name with the same word along', () => withFolder(async (names) => {
    await names.add('Road', 'c1', [{ name: 'Tokio', written: 'Tokio' }, { name: 'Tokio Smith', written: 'Tokio Smith' }], { language: 'en' })
    await names.set('Road', 'Tokio', 'Tokyo', 'en')
    expect(await names.of('Road', 'en')).toEqual([{ name: 'Tokio', written: 'Tokyo' }, { name: 'Tokio Smith', written: 'Tokyo Smith' }])
  }))
})
