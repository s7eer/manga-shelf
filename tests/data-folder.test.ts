import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { dataFolderProblem } from '../src/main/data-folder'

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
