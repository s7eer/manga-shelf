import { existsSync, fsyncSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  cleanupStorage,
  FileVerificationError,
  MAX_GENERATION,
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
const fsError = (code: string): NodeJS.ErrnoException => Object.assign(new Error(code), { code })
const titleOf = (path: string): unknown => (JSON.parse(readFileSync(path, 'utf8')) as { title?: unknown }).title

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

  it('skips a corrupt backup generation instead of promoting it', () => {
    const directory = temporaryDirectory()
    try {
      const file = join(directory, 'library.json')
      for (const title of ['First', 'Second', 'Third', 'Fourth']) {
        writeTextDurablySync(file, json({ title }), { validate: valid })
      }
      expect(titleOf(`${file}.bak`)).toBe('Third')
      expect(titleOf(`${file}.bak2`)).toBe('Second')
      expect(titleOf(`${file}.bak3`)).toBe('First')

      writeFileSync(`${file}.bak2`, '{"title": not json')
      writeTextDurablySync(file, json({ title: 'Fifth' }), { validate: valid })

      // The damaged generation is replaced by the newer valid copy; the older
      // valid generation is still promoted instead of being deleted.
      for (const path of [`${file}.bak`, `${file}.bak2`, `${file}.bak3`]) {
        expect(valid(readFileSync(path, 'utf8'))).toBe(true)
      }
      expect(titleOf(`${file}.bak`)).toBe('Fourth')
      expect(titleOf(`${file}.bak2`)).toBe('Third')
      expect(titleOf(`${file}.bak3`)).toBe('First')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('keeps the previous backup set when a rotation rename fails', () => {
    const directory = temporaryDirectory()
    try {
      const file = join(directory, 'library.json')
      writeTextDurablySync(file, json({ title: 'First' }), { validate: valid })
      writeTextDurablySync(file, json({ title: 'Second' }), { validate: valid })
      writeTextDurablySync(file, json({ title: 'Third' }), { validate: valid })
      expect(titleOf(`${file}.bak`)).toBe('Second')
      expect(titleOf(`${file}.bak2`)).toBe('First')

      let denyNewestBackup = true
      expect(() => writeTextDurablySync(file, json({ title: 'Fourth' }), {
        validate: valid,
        io: {
          rename: (from, to) => {
            if (denyNewestBackup && to === `${file}.bak`) throw fsError('EACCES')
            renameSync(from, to)
          }
        }
      })).toThrow(/EACCES/)
      denyNewestBackup = false

      // The main file was never replaced, and no generation was deleted before
      // the renames: every surviving backup is still a valid, complete copy.
      expect(titleOf(file)).toBe('Third')
      expect(titleOf(`${file}.bak`)).toBe('Second')
      for (const path of [`${file}.bak`, `${file}.bak2`, `${file}.bak3`]) {
        if (existsSync(path)) expect(valid(readFileSync(path, 'utf8'))).toBe(true)
      }
      expect(existsSync(`${file}.bak2`) || existsSync(`${file}.bak3`)).toBe(true)
      expect(readdirSync(directory).some((name) => name.endsWith('.tmp'))).toBe(false)

      // Saving continues normally after the failed rotation.
      writeTextDurablySync(file, json({ title: 'Fifth' }), { validate: valid })
      expect(titleOf(file)).toBe('Fifth')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('leaves the previous files untouched when fsync fails during the backup', () => {
    const directory = temporaryDirectory()
    try {
      const file = join(directory, 'library.json')
      writeTextDurablySync(file, json({ title: 'First' }), { validate: valid })
      writeTextDurablySync(file, json({ title: 'Second' }), { validate: valid })
      const beforeMain = readFileSync(file, 'utf8')
      const beforeBackup = readFileSync(`${file}.bak`, 'utf8')

      let syncs = 0
      expect(() => writeTextDurablySync(file, json({ title: 'Third' }), {
        validate: valid,
        io: {
          fsync: (fd) => {
            syncs++
            // First fsync is the new main temp; the second is the backup temp.
            if (syncs === 2) throw fsError('EIO')
            fsyncSync(fd)
          }
        }
      })).toThrow(/EIO/)

      expect(readFileSync(file, 'utf8')).toBe(beforeMain)
      expect(readFileSync(`${file}.bak`, 'utf8')).toBe(beforeBackup)
      expect(readdirSync(directory).some((name) => name.endsWith('.tmp'))).toBe(false)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('rejects an unsafe generation before the file is renamed', () => {
    const directory = temporaryDirectory()
    try {
      const file = join(directory, 'library.json')
      writeTextDurablySync(file, json({ generation: 1, title: 'First' }), {
        generation: 1,
        readGeneration: generation,
        validate: valid
      })
      const beforeMain = readFileSync(file, 'utf8')
      const beforeBackup = readFileSync(`${file}.bak`, 'utf8')
      let reachedRename = false
      expect(() => writeTextDurablySync(file, json({ generation: MAX_GENERATION, title: 'Unsafe' }), {
        generation: MAX_GENERATION,
        readGeneration: generation,
        validate: valid,
        beforeRename: () => { reachedRename = true }
      })).toThrow('This change was not saved. The file was left as it was.')
      expect(reachedRename).toBe(false)
      expect(readFileSync(file, 'utf8')).toBe(beforeMain)
      expect(readFileSync(`${file}.bak`, 'utf8')).toBe(beforeBackup)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
})

describe('storage cleanup', () => {
  const touch = (path: string, timestamp: number) => {
    const seconds = Math.round(timestamp / 1000)
    utimesSync(path, seconds, seconds)
  }

  it('keeps the newest five quarantine files per base name and removes temp files older than a day', () => {
    const directory = temporaryDirectory()
    const sibling = `${directory}-sibling`
    try {
      mkdirSync(sibling, { recursive: true })
      // A valid library and settings file exist, so bounded retention applies.
      writeFileSync(join(directory, 'library.json'), json({ version: 1, series: [] }))
      writeFileSync(join(directory, 'settings.json'), json({ gpuAcceleration: false }))
      const now = Date.now()
      for (let index = 1; index <= 7; index++) {
        const path = join(directory, `library.json.corrupt-${1000 + index}`)
        writeFileSync(path, json({ series: [index] }))
        touch(path, now + index * 1000)
      }
      for (let index = 1; index <= 6; index++) {
        const path = join(directory, `settings.json.corrupt-${1000 + index}`)
        writeFileSync(path, json({ index }))
        touch(path, now + index * 1000)
      }
      const oldTemp = join(directory, 'library.json.1.old.tmp')
      const freshTemp = join(directory, 'library.json.1.new.tmp')
      writeFileSync(oldTemp, 'old')
      writeFileSync(freshTemp, 'new')
      touch(oldTemp, now - 2 * 24 * 60 * 60 * 1000)
      // A file outside the folder passed to cleanup must never be touched.
      writeFileSync(join(sibling, 'library.json.corrupt-1'), 'keep')

      const result = cleanupStorage(directory)
      expect(result.removedQuarantine).toHaveLength(3)
      expect(result.removedTemps).toEqual([oldTemp])
      expect(readdirSync(directory).filter((name) => name.startsWith('library.json.corrupt-'))).toHaveLength(5)
      expect(readdirSync(directory).filter((name) => name.startsWith('settings.json.corrupt-'))).toHaveLength(5)
      expect(existsSync(freshTemp)).toBe(true)
      expect(existsSync(join(sibling, 'library.json.corrupt-1'))).toBe(true)
    } finally {
      rmSync(directory, { recursive: true, force: true })
      rmSync(sibling, { recursive: true, force: true })
    }
  })

  it('never deletes a library quarantine file when no valid main or backup exists', () => {
    const directory = temporaryDirectory()
    try {
      const now = Date.now()
      for (let index = 1; index <= 7; index++) {
        const path = join(directory, `library.json.corrupt-${1000 + index}`)
        writeFileSync(path, index % 2 ? 'damaged' : json({ series: [index] }))
        touch(path, now + index * 1000)
      }
      // The only backup is damaged too: nothing may be deleted.
      writeFileSync(join(directory, 'library.json.bak'), '{"version":1,"series":')

      const result = cleanupStorage(directory, { keepQuarantine: 1 })
      expect(result.removedQuarantine).toHaveLength(0)
      expect(readdirSync(directory).filter((name) => name.includes('.corrupt-'))).toHaveLength(7)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('keeps the newest library quarantine file even with a zero retention budget', () => {
    const directory = temporaryDirectory()
    try {
      writeFileSync(join(directory, 'library.json'), json({ version: 1, series: [] }))
      const now = Date.now()
      const names: string[] = []
      for (let index = 1; index <= 3; index++) {
        const name = `library.json.corrupt-${1000 + index}`
        names.push(name)
        writeFileSync(join(directory, name), index === 3 ? 'damaged' : json({ series: [index] }))
        touch(join(directory, name), now + index * 1000)
      }
      const result = cleanupStorage(directory, { keepQuarantine: 0 })
      expect(result.removedQuarantine).toHaveLength(2)
      expect(existsSync(join(directory, names[2]))).toBe(true)
      expect(existsSync(join(directory, names[1]))).toBe(false)
      expect(existsSync(join(directory, names[0]))).toBe(false)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('prefers a valid quarantine survivor over a newer damaged one', () => {
    const directory = temporaryDirectory()
    try {
      writeFileSync(join(directory, 'library.json'), json({ version: 1, series: [] }))
      const now = Date.now()
      const newest = join(directory, 'library.json.corrupt-1')
      const damaged = join(directory, 'library.json.corrupt-2')
      const validOlder = join(directory, 'library.json.corrupt-3')
      writeFileSync(newest, 'damaged-newest')
      writeFileSync(damaged, 'damaged')
      writeFileSync(validOlder, json({ series: [1] }))
      touch(newest, now + 3000)
      touch(damaged, now + 2000)
      touch(validOlder, now + 1000)

      const result = cleanupStorage(directory, { keepQuarantine: 2 })
      expect(result.removedQuarantine).toEqual([damaged])
      expect(existsSync(newest)).toBe(true)
      expect(existsSync(validOlder)).toBe(true)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
})
