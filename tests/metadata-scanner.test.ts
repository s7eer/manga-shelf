/** Page counts of chapters on the disk are read in the background: each once, and one that cannot be read not over and over. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Chapter, Series } from '../src/shared/types'

const { asked } = vi.hoisted(() => ({ asked: [] as string[] }))
vi.mock('../src/renderer/src/pdf/documents', () => ({ openDocument: vi.fn() }))
vi.mock('../src/renderer/src/pdf/renderer', () => ({ pageRenderer: { isBusy: () => false } }))
vi.mock('../src/renderer/src/pdf/sources', () => ({
  chapterSourceUrl: (_root: string, file: string) => file,
  isImageSource: () => true,
  imagePageSize: async () => ({ width: 800, height: 1200 }),
  fetchPageList: async (file: string) => {
    asked.push(file)
    if (file.startsWith('locked')) throw new Error('This archive is locked with a password.')
    return { pages: [{ width: 800, height: 1200 }], packed: false }
  }
}))

// By a name the type checker does not follow: the window's code is checked with the window's own settings.
const scanner = '../src/renderer/src/pdf/metadataScanner'
const { queueMetadataScan } = await import(scanner) as { queueMetadataScan(series: Series, chapters: Chapter[], save: () => void): void }

beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('window', globalThis); vi.spyOn(console, 'warn').mockImplementation(() => {}) })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

it('a chapter that cannot be read is tried again after a minute, not with every change of the library', async () => {
  const chapter = (file: string): Chapter => ({ key: file, number: 1, label: file, file, kind: 'zip', variants: [] })
  const chapters = [chapter('good.cbz'), chapter('locked.cbr')]
  // A view asks each time the series changes, and it changes with every page count that is saved.
  const change = async (): Promise<void> => {
    queueMetadataScan({ id: 'a', title: 'A', rootPath: 'C:\\a', chapters } as unknown as Series, chapters, () => {})
    await vi.advanceTimersByTimeAsync(10)
  }
  for (let times = 0; times < 20; times++) await change()
  expect(asked).toEqual(['good.cbz', 'locked.cbr'])
  await vi.advanceTimersByTimeAsync(60_000)
  await change()
  expect(asked).toEqual(['good.cbz', 'locked.cbr', 'locked.cbr'])
})
