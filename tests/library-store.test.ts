import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { LibraryStore, LibraryUnreadableError } from '../src/main/library-store'
import { emptyLibrary, type Library } from '../src/shared/types'

const libraryWith = (title: string, page = 1): Library => {
  const library = emptyLibrary()
  library.series.push({
    id: 's1',
    title,
    rootPath: 'C:\\books\\manga',
    volumeMap: null,
    spreadOffset: false,
    readingDirection: 'rtl',
    chapters: [{ key: '1', number: 1, label: 'Chapter 1', file: 'ch1.pdf', variants: [] }],
    addedAt: 1
  })
  library.progress.s1 = { chapterKey: '1', page, variant: null, updatedAt: 1 }
  return library
}

const temporaryDirectory = () => mkdtempSync(join(tmpdir(), 'manga-library-'))
const readLibrary = (path: string): Library => JSON.parse(readFileSync(path, 'utf8')) as Library

describe('library store durability', () => {
  it('writes atomically and keeps the previous copy as .bak', async () => {
    const directory = temporaryDirectory()
    try {
      const store = new LibraryStore(directory)
      await store.save(libraryWith('First', 3))
      await store.save(libraryWith('Second', 7))

      expect(readLibrary(store.file).series[0].title).toBe('Second')
      expect(readLibrary(store.file).progress.s1.page).toBe(7)
      expect(readLibrary(`${store.file}.bak`).series[0].title).toBe('First')
      expect(readdirSync(directory).some((name) => name.endsWith('.tmp'))).toBe(false)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('recovers from .bak when library.json is corrupt', async () => {
    const directory = temporaryDirectory()
    try {
      const store = new LibraryStore(directory)
      await store.save(libraryWith('Good', 12))
      await store.save(libraryWith('Newer', 13))
      writeFileSync(store.file, '{"series": [ this is not json')

      const loaded = store.load()
      expect(loaded.recovered).toBe(true)
      expect(loaded.library.series[0].title).toBe('Good')
      expect(loaded.library.progress.s1.page).toBe(12)
      expect(loaded.notice).toMatch(/backup/i)
      expect(readdirSync(directory).some((name) => name.includes('.corrupt-'))).toBe(true)
      // The good copy is restored to library.json, so the next save has a clean base.
      expect(readLibrary(store.file).series[0].title).toBe('Good')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('recovers from .bak when library.json is empty (power-cut artefact)', async () => {
    const directory = temporaryDirectory()
    try {
      const store = new LibraryStore(directory)
      await store.save(libraryWith('Good', 4))
      await store.save(libraryWith('Newer', 5))
      writeFileSync(store.file, '')

      const loaded = store.load()
      expect(loaded.recovered).toBe(true)
      expect(loaded.library.series[0].title).toBe('Good')
      expect(readdirSync(directory).some((name) => name.includes('.corrupt-'))).toBe(true)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('keeps a damaged file aside and starts empty when there is no backup', () => {
    const directory = temporaryDirectory()
    try {
      const store = new LibraryStore(directory)
      writeFileSync(store.file, 'not json at all')
      const loaded = store.load()
      expect(loaded.recovered).toBe(false)
      expect(loaded.library.series).toHaveLength(0)
      expect(loaded.notice).toMatch(/damaged/i)
      expect(existsSync(store.file)).toBe(false)
      expect(readdirSync(directory).some((name) => name.includes('.corrupt-'))).toBe(true)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('retries a transient lock instead of treating it as corruption', () => {
    const directory = temporaryDirectory()
    try {
      const store = new LibraryStore(directory)
      writeFileSync(store.file, JSON.stringify(libraryWith('Locked')))
      let failures = 2
      let reads = 0
      const locked = new LibraryStore(directory, {
        readText: (path) => {
          reads++
          if (failures > 0) {
            failures--
            const error = new Error('resource busy') as NodeJS.ErrnoException
            error.code = 'EBUSY'
            throw error
          }
          return readFileSync(path, 'utf8')
        },
        wait: () => {}
      })
      const loaded = locked.load()
      expect(reads).toBe(3)
      expect(loaded.library.series[0].title).toBe('Locked')
      expect(readdirSync(directory).some((name) => name.includes('.corrupt-'))).toBe(false)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('refuses to replace a library it could not read', () => {
    const directory = temporaryDirectory()
    try {
      const store = new LibraryStore(directory)
      writeFileSync(store.file, JSON.stringify(libraryWith('Real')))
      const locked = new LibraryStore(directory, {
        readText: () => {
          const error = new Error('permission denied') as NodeJS.ErrnoException
          error.code = 'EPERM'
          throw error
        },
        wait: () => {}
      })
      expect(() => locked.load()).toThrow(LibraryUnreadableError)
      expect(existsSync(store.file)).toBe(true)
      expect(readLibrary(store.file).series[0].title).toBe('Real')
      expect(readdirSync(directory).some((name) => name.includes('.corrupt-'))).toBe(false)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('does not let an older async save win over the final sync save', async () => {
    const directory = temporaryDirectory()
    try {
      const store = new LibraryStore(directory)
      await store.save(libraryWith('Old', 2))
      const pending = store.save(libraryWith('Older', 3))
      store.saveSync(libraryWith('Final', 9))
      await pending
      expect(readLibrary(store.file).series[0].title).toBe('Final')
      expect(readLibrary(store.file).progress.s1.page).toBe(9)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
})
