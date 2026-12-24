import { FILE_ENDING } from './chapter-name'
import type { Chapter, ScannedChapter } from './types'

/** One spelling for a place on disk. The chapters of a book lie in one file, and `file` tells them apart. */
const fileOf = (chapter: { file: string; absolutePath?: string }): string => `${chapter.absolutePath ?? ''}|${chapter.file}`.replace(/\//g, '\\').toLowerCase()

/**
 * A fresh scan of a folder, under the keys the library already uses. Reading
 * places, read marks and bookmarks hang on a chapter's key, so a file keeps the
 * key it has, also when its name is understood better than before. A new file
 * whose key is taken goes by its own name, so it is never dropped.
 */
export function keepChapterKeys(old: readonly Pick<Chapter, 'key' | 'file' | 'absolutePath'>[], fresh: ScannedChapter[]): ScannedChapter[] {
  const before = new Map(old.map((chapter) => [fileOf(chapter), chapter.key]))
  const taken = new Set(fresh.flatMap((chapter) => before.get(fileOf(chapter)) ?? []))
  return fresh.map((chapter) => {
    let key = before.get(fileOf(chapter))
    if (key === undefined) {
      const name = chapter.file.replace(FILE_ENDING, '').replace(/\\/g, '/')
      key = taken.has(chapter.key) ? name : chapter.key
      for (let i = 2; taken.has(key); i++) key = `${name}~${i}`
      taken.add(key)
    }
    return key === chapter.key ? chapter : { ...chapter, key }
  })
}
