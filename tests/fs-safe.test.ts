import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  cleanupStorage,
  FileVerificationError,
  StaleGenerationError,
  writeTextDurablySync
} from '../src/main/fs-safe'

const temporaryDirectory = () => mkdtempSync(join(tmpdir(), 'manga-fs-safe-'))
const valid = (text: string): boolean => {
  try {
    JSON.parse(text)
    return true
  } catch {
    return false
  }
}
const generation = (text: string): number | undefined => {
  try {
    const raw = JSON.parse(text) as { generation?: unknown }
    return typeof raw.generation === 'number' ? raw.generation : undefined
  } catch {
    return undefined
  }
}
const json = (value: unknown) => JSON.stringify(value)

describe('durable writes', () => {
  it('verifies the new file and seeds a backup on the first write', () => {
    const directory = temporaryDirectory()
    try {
      const file = join(directory, 'library.json')
      const result = writeTextDurablySync(file, json({ generation: 1, title: 'First' }), {
        generation: 1,
        readGeneration: generation,
        validate: valid
      })
      expect(result.wrote).toBe(true)
      expect(result.verified).toBe(true)
      expect(existsSync(`${file}.bak`)).toBe(true)
      expect(JSON.parse(readFileSync(file, 'utf8')).title).toBe('First')
      expect(JSON.parse(readFileSync(`${file}.bak`, 'utf8')).title).toBe('First')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('does not rotate a damaged current file over a good backup', () => {
    const directory = temporaryDirectory()
    try {
      const file = join(directory, 'library.json')
      writeTextDurablySync(file, json({ title: 'First' }), { validate: valid })
      writeTextDurablySync(file, json({ title: 'Second' }), { validate: valid })
      expect(JSON.parse(readFileSync(`${file}.bak`, 'utf8')).title).toBe('First')

      writeFileSync(file, '{"title": not json')
      writeTextDurablySync(file, json({ title: 'Third' }), { validate: valid })

      expect(JSON.parse(readFileSync(file, 'utf8')).title).toBe('Third')
      expect(JSON.parse(readFileSync(`${file}.bak`, 'utf8')).title).toBe('First')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('does not copy a zero-length current file over a good backup', () => {
    const directory = temporaryDirectory()
    try {
      const file = join(directory, 'library.json')
      writeTextDurablySync(file, json({ title: 'First' }), { validate: valid })
      writeTextDurablySync(file, json({ title: 'Second' }), { validate: valid })
      writeFileSync(file, '')
      writeTextDurablySync(file, json({ title: 'Third' }), { validate: valid })

      expect(JSON.parse(readFileSync(file, 'utf8')).title).toBe('Third')
      expect(JSON.parse(readFileSync(`${file}.bak`, 'utf8')).title).toBe('First')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('surfaces a verification failure instead of silently accepting the write', () => {
    const directory = temporaryDirectory()
    try {
      const file = join(directory, 'library.json')
      expect(() => writeTextDurablySync(file, json({ title: 'Second' }), {
        validate: valid,
        afterRename: () => writeFileSync(file, '{"title": truncated')
      })).toThrow(FileVerificationError)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('refuses to write an older generation over a newer one', () => {
    const directory = temporaryDirectory()
    try {
      const file = join(directory, 'library.json')
      writeTextDurablySync(file, json({ generation: 5, title: 'Newer' }), {
        generation: 5,
        readGeneration: generation,
        validate: valid
      })
      expect(() => writeTextDurablySync(file, json({ generation: 4, title: 'Older' }), {
        generation: 4,
        readGeneration: generation,
        validate: valid
      })).toThrow(StaleGenerationError)
      expect(JSON.parse(readFileSync(file, 'utf8')).title).toBe('Newer')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
})

describe('storage cleanup', () => {
  it('keeps the newest five quarantine files and removes temp files older than a day', () => {
    const directory = temporaryDirectory()
    const sibling = `${directory}-sibling`
    try {
      mkdirSync(sibling, { recursive: true })
      const now = Date.now()
      for (let index = 1; index <= 7; index++) {
        const path = join(directory, `library.json.corrupt-${1000 + index}`)
        writeFileSync(path, 'damaged')
        const seconds = Math.round((now + index * 1000) / 1000)
        utimesSync(path, seconds, seconds)
      }
      const oldTemp = join(directory, 'library.json.1.old.tmp')
      const freshTemp = join(directory, 'library.json.1.new.tmp')
      writeFileSync(oldTemp, 'old')
      writeFileSync(freshTemp, 'new')
      const twoDaysAgo = Math.round((now - 2 * 24 * 60 * 60 * 1000) / 1000)
      utimesSync(oldTemp, twoDaysAgo, twoDaysAgo)
      // A file outside the folder passed to cleanup must never be touched.
      writeFileSync(join(sibling, 'library.json.corrupt-1'), 'keep')

      const result = cleanupStorage(directory)
      expect(result.removedQuarantine).toHaveLength(2)
      expect(result.removedTemps).toEqual([oldTemp])
      expect(readdirSync(directory).filter((name) => name.includes('.corrupt-'))).toHaveLength(5)
      expect(existsSync(freshTemp)).toBe(true)
      expect(existsSync(join(sibling, 'library.json.corrupt-1'))).toBe(true)
    } finally {
      rmSync(directory, { recursive: true, force: true })
      rmSync(sibling, { recursive: true, force: true })
    }
  })
})
