import type { Chapter, Library } from '../../../shared/types'
import { emptyLibrary } from '../../../shared/types'

/** Placeholder data used only when the page runs without the Electron backend (UI preview). */
function chapters(total: number): Chapter[] {
  return Array.from({ length: total }, (_, i) => ({
    key: String(i + 1),
    number: i + 1,
    label: `Chapter ${i + 1}`,
    file: `ch${i + 1}.pdf`,
    variants: [],
    pageCount: i + 1 === 37 ? 19 : 16 + ((i + 1) * 3) % 5
  }))
}

export function mockLibrary(): Library {
  const library = emptyLibrary()
  const re = chapters(179)
  library.series = [
    {
      id: 'demo-re', title: 'Tokyo Ghoul:re', rootPath: 'C:\\demo\\re', spreadOffset: false, readingDirection: 'rtl',
      volumeMap: [10, 12, 12, 11, 11, 11, 11, 12, 11, 11, 11, 11, 11, 11, 11, 12], chapters: re, addedAt: 1
    },
    {
      id: 'demo-tg', title: 'Tokyo Ghoul', rootPath: 'C:\\demo\\tg', spreadOffset: false, readingDirection: 'rtl',
      volumeMap: [10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 11, 11, 11], chapters: chapters(143), addedAt: 2
    }
  ]
  library.progress['demo-re'] = { chapterKey: '37', page: 6, variant: null, updatedAt: Date.now() }
  library.read['demo-re'] = re.slice(0, 34).map((c) => c.key)
  return library
}
