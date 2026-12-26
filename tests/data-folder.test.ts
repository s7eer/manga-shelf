import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, it, vi } from 'vitest'
import { dataFolderProblem, ownDataFolder } from '../src/main/data-folder'

it('knows whether the app can save anything, and says where it cannot', () => {
  const base = mkdtempSync(join(tmpdir(), 'manga-data-'))
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    const folder = join(base, 'manga-shelf')
    expect(dataFolderProblem(folder)).toBeNull()
    expect(existsSync(folder)).toBe(true)
    expect(readdirSync(folder)).toEqual([])
    writeFileSync(join(base, 'file'), 'x')
    expect(dataFolderProblem(join(base, 'file', 'manga-shelf'))).toContain(join(base, 'file', 'manga-shelf'))
  } finally {
    quiet.mockRestore()
    rmSync(base, { recursive: true, force: true })
  }
})

it('keeps the library of an app from the source apart from that of the installed one', () => {
  const root = resolve('/code/manga-shelf')
  expect(ownDataFolder({ isPackaged: true, root })).toBeNull()
  expect(ownDataFolder({ isPackaged: false, root })).toBe(join(root, '.tmp', 'library'))
  for (const isPackaged of [true, false]) expect(ownDataFolder({ isPackaged, root, asked: '/elsewhere' })).toBe(resolve('/elsewhere'))
})
