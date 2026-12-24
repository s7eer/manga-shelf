import { FILE_ENDING } from './chapter-name'
import { inReadingOrder } from './scan-rules'
import type { Chapter, ScannedChapter, ScanResult, Series } from './types'
import { variantSourcePath } from './variants'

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

/**
 * More files for a series that is there: its own chapters together with the new
 * ones, as a scan the series can be brought up to date with. A novel goes on
 * counting behind its last chapter and gets a volume for each new book.
 */
export function withMoreChapters(series: Pick<Series, 'title' | 'rootPath' | 'chapters' | 'volumeMap'>, more: ScanResult): { scan: ScanResult; added: number; volumeMap: number[] | null } {
  const place = (root: string, chapter: { file: string; absolutePath?: string }): string => `${variantSourcePath(root, chapter.file, chapter.absolutePath)}|${chapter.file}`.toLowerCase()
  const there = new Set(series.chapters.map((chapter) => place(series.rootPath, chapter)))
  const fresh = more.chapters.filter((chapter) => !there.has(place(more.rootPath, chapter))).map((chapter): ScannedChapter => ({
    ...chapter,
    // Files that lie outside the series' own folder say where they are.
    absolutePath: chapter.absolutePath ?? variantSourcePath(more.rootPath, chapter.file),
    variants: chapter.variants.map((variant) => ({ ...variant, absolutePath: variant.absolutePath ?? variantSourcePath(more.rootPath, variant.file) }))
  }))
  const scan = (chapters: ScannedChapter[]): ScanResult => ({ rootPath: series.rootPath, folderName: series.title, chapters, suggestedVolumeMap: null })
  if (more.suggestedKind !== 'novel') {
    return { scan: scan(inReadingOrder([...series.chapters, ...fresh], series.title)), added: fresh.length, volumeMap: series.volumeMap }
  }
  const whole = (chapters: { number: number }[]): number => chapters.filter((chapter) => Number.isInteger(chapter.number)).length
  const last = Math.max(0, ...series.chapters.map((chapter) => chapter.number).filter(Number.isFinite))
  // Books that count through (a second volume that begins at chapter 13) keep their numbers.
  const goesOn = fresh.length > 0 && fresh[0].number > last
  const counted = fresh.map((chapter, index) => (goesOn ? chapter : { ...chapter, number: Math.floor(last) + index + 1 }))
  const before = series.volumeMap?.length ? series.volumeMap : [Math.max(1, whole(series.chapters))]
  const after = more.suggestedVolumeMap ?? [Math.max(1, whole(counted))]
  return { scan: scan([...series.chapters, ...counted]), added: fresh.length, volumeMap: fresh.length ? [...before, ...after] : series.volumeMap }
}

/** Two names of one work: only letters and digits count, of any alphabet. */
export function sameTitle(a: string, b: string): boolean {
  const plain = (title: string): string => title.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
  return plain(a) !== '' && plain(a) === plain(b)
}
