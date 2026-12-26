import type { Chapter, Library, Series } from './types'

/**
 * The folder for downloads was moved, with everything in it, or its drive has another letter. What the library knows of
 * the files in it lies at the new place: chapters saved from sites and those that joined a folder work, works in the folder
 * itself, more folders of a work, and enlarged pages. Without this each of them would be missing here and new there. The folders in
 * `left` were not brought along, and stay where they are with all that lies in them.
 */
export function withMovedFolder(library: Library, from: string, to: string, left: readonly string[] = []): Library {
  const old = `${from.replace(/[\\/]+$/, '')}\\`
  const now = `${to.replace(/[\\/]+$/, '')}\\`
  const plain = (path: string): string => `${path.replace(/\//g, '\\').replace(/\\+$/, '')}\\`.toLowerCase()
  const stay = new Set(left.map(plain))
  /** Is it one of these, or does it lie in one? */
  const stays = (path: string): boolean => {
    for (let at = plain(path); at.length > old.length; at = at.slice(0, at.lastIndexOf('\\', at.length - 2) + 1)) if (stay.has(at)) return true
    return stay.has(plain(path))
  }
  const place = <Path extends string | undefined>(path: Path): Path =>
    (path && plain(path).startsWith(old.toLowerCase()) && !stays(path) ? `${now}${path.slice(old.length)}`.replace(/(?<!:)\\$/, '') : path) as Path
  const moveFile = <File extends { absolutePath?: string }>(file: File): File => (place(file.absolutePath) === file.absolutePath ? file : { ...file, absolutePath: place(file.absolutePath) })
  const moveChapter = (chapter: Chapter): Chapter => {
    const moved = moveFile(chapter)
    const variants = chapter.variants.map(moveFile)
    return variants.some((variant, index) => variant !== chapter.variants[index]) ? { ...moved, variants } : moved
  }
  const all = (chapters: Chapter[]): Chapter[] => {
    const moved = chapters.map(moveChapter)
    return moved.some((chapter, index) => chapter !== chapters[index]) ? moved : chapters
  }
  const series = library.series.map((work): Series => {
    const next: Series = {
      ...work, chapters: all(work.chapters), rootPath: work.web ? work.rootPath : place(work.rootPath),
      ...(work.away ? { away: all(work.away) } : {}),
      ...(work.folders ? { folders: work.folders.map(place) } : {}),
      ...(work.downloadSource && !stay.has(plain(work.rootPath)) ? { downloadSource: { ...work.downloadSource, folder: place(work.downloadSource.folder) } } : {})
    }
    const same = next.chapters === work.chapters && next.rootPath === work.rootPath && next.away === work.away && next.downloadSource?.folder === work.downloadSource?.folder
      && !next.folders?.some((path, index) => path !== work.folders![index])
    return same ? work : next
  })
  return series.some((work, index) => work !== library.series[index]) ? { ...library, series } : library
}
