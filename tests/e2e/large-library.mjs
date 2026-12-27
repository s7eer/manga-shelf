// A large made-up library for tests: works of every kind with hundreds of chapters, some read, some new. Nothing of it is on a disk
// but an empty folder for each work, so its covers are given as files of their own.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { drawPng } from './fixtures.mjs'

const FIRST = ['Silver', 'Crimson', 'Hollow', 'Paper', 'Iron', 'Winter', 'Quiet', 'Burning', 'Glass', 'Midnight', 'Golden', 'Broken']
const SECOND = ['Harbor', 'Swordsman', 'Garden', 'Detective', 'Kingdom']
export const KINDS = [['manga', 'JP'], ['manhwa', 'KR'], ['manhua', 'CN'], ['comic', 'FR']]
const DAY = 24 * 60 * 60_000

/** Writes library.json, covers and folders into `userData`; answers with the library. */
export function writeLargeLibrary(userData, { works = 60, chapters = 500, kinds = true, covers = works } = {}) {
  rmSync(userData, { recursive: true, force: true })
  mkdirSync(join(userData, 'covers'), { recursive: true })
  const now = Date.now()
  const library = { version: 1, series: [], progress: {}, read: {}, bookmarks: {}, readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 }, followed: [] }
  for (let index = 0; index < works; index++) {
    const id = `work-${String(index).padStart(3, '0')}`
    const title = `${FIRST[index % FIRST.length]} ${SECOND[Math.floor(index / FIRST.length) % SECOND.length]}${index >= FIRST.length * SECOND.length ? ` ${index}` : ''}`
    const rootPath = join(userData, 'manga', id)
    mkdirSync(rootPath, { recursive: true })
    const cover = `${id}_v1_${(0xabcdef0000 + index).toString(16)}.png`
    if (index < covers) {
      const hue = [(index * 67) % 200 + 40, (index * 131) % 200 + 40, (index * 29) % 200 + 40]
      writeFileSync(join(userData, 'covers', cover), drawPng(240, 360, (x, y) => (((x >> 5) + (y >> 5)) % 2 ? hue : hue.map((part) => part >> 1))))
    }
    const [kind] = KINDS[index % 7 < 4 ? 0 : index % 7 - 3]
    const at = index % 5 === 0 ? null : (index * 37) % chapters
    library.series.push({
      id, title, rootPath, volumeMap: kind === 'manga' ? Array.from({ length: Math.ceil(chapters / 9) }, () => 9) : null, spreadOffset: false, readingDirection: 'rtl',
      chapters: Array.from({ length: chapters }, (_, i) => ({ key: String(i + 1), number: i + 1, label: `Chapter ${i + 1}`, file: `ch${i + 1}.cbz`, kind: 'zip', variants: [], pageCount: 20 })),
      addedAt: now - (index + 2) * DAY, ...(index < covers ? { customCovers: { 1: cover } } : {}),
      ...(kinds ? { workKind: { kind, from: 'anilist' } } : {}),
      ...(index % 9 === 4 ? { newChapters: [String(chapters - 1), String(chapters)], chaptersAt: now - index * 60_000 } : {})
    })
    if (at !== null) {
      library.progress[id] = { chapterKey: String(at + 1), page: 7, variant: null, updatedAt: now - index * DAY }
      library.read[id] = Array.from({ length: at }, (_, i) => String(i + 1))
    }
  }
  writeFileSync(join(userData, 'library.json'), JSON.stringify(library))
  return library
}
