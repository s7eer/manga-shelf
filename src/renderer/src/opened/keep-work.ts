/** Puts a work that is only open into the library, as the dialog for adding does: into the work of its name, or as a new one. */
import { sameTitle } from '../../../shared/chapter-list'
import { apart } from '../../../shared/apart'
import { isNovel } from '../../../shared/kinds'
import { fileOfChapter, openedKey, type OpenedWork } from '../../../shared/opened'
import type { ScanResult, Series } from '../../../shared/types'
import { plural } from '../components/common'
import { showNotice } from '../components/Notices'
import { findOnDisk, joinFiles, lostFilesOf, takeAgain, tellMoved, type Doing } from '../state/found-again'
import { sayLastWords } from '../state/last-words'
import type { useLibrary } from '../state/library'
import { requestOpenSeries } from '../state/open-series'

/** The library as it is at that moment. */
type Now = () => Doing & Pick<ReturnType<typeof useLibrary>, 'library' | 'importSeries' | 'setProgress'>

const filesOf = (work: Pick<Series, 'rootPath'> & Pick<ScanResult, 'chapters'>): string[] => [...new Map(work.chapters.map((chapter) => {
  const { path } = fileOfChapter(work, chapter)
  return [openedKey(path), path]
})).values()]

/**
 * Looked at once more, now with the covers of its books, and called as it is in the reader. A folder that holds nothing else is
 * kept as a folder: what comes into it later belongs to the work.
 */
async function lookAgain({ series, alone }: OpenedWork): Promise<ScanResult> {
  const files = filesOf(series)
  const whole = !series.downloadSource
  let seen = false
  for (const paths of whole || alone ? [[series.rootPath], files] : [files]) {
    const found = (await window.mangaShelf.scanChosen(paths)).filter((scan) => scan.chapters.length > 0)
    const [scan] = found
    seen ||= !!scan
    const known = new Set(scan ? filesOf(scan).map(openedKey) : [])
    if (found.length === 1 && files.every((file) => known.has(openedKey(file)))) return { ...scan, folderName: series.title }
  }
  // A folder of pictures is kept as a folder, so it has to hold nothing else.
  if (seen && series.chapters[0].absolutePath === series.rootPath) throw new Error('Other files are in the same folder as these pictures. Move them to their own folder first.')
  throw new Error('These files can’t be found. Check that the drive is connected.')
}

/** An Undo that also gives the work the place it has now. That of what is kept comes a moment later. */
function withPlace(now: Now, id: string, undo: () => void): () => void {
  const place = now().library.progress[id]
  return () => {
    // The reader goes on with the file where it is at this moment.
    sayLastWords()
    undo()
    if (place) now().setProgress(id, place)
  }
}

/** More chapters for a work that is there. A file of it that is gone makes room for the new one. */
async function join(now: Now, series: Series, scan: ScanResult): Promise<void> {
  const lost = (await lostFilesOf([series], true)).get(series.id)
  const joined = joinFiles(now(), series.id, scan, lost)
  if (!joined) return
  const { added, editions, replaced } = joined
  const what = [added ? plural(added, 'chapter') : '', editions ? plural(editions, 'extra version') : ''].filter(Boolean).join(' and ')
  showNotice(what ? `${what} added to ${apart(series.title)}` : `${plural(replaced, 'chapter')} of ${apart(series.title)} read from here now`,
    [{ label: 'Undo', run: withPlace(now, series.id, joined.undo) }, { label: 'Open', run: () => requestOpenSeries(series.id) }])
}

export async function keepWork(work: OpenedWork, now: Now): Promise<void> {
  const scan = await lookAgain(work)
  const { series: all } = now().library
  // A work whose files were moved here is read from here: it does not come a second time.
  const again = (await findOnDisk([scan], all, true)).get(scan)
  if (again) {
    const moved = takeAgain(now(), scan, again)
    tellMoved([{ ...moved, undo: withPlace(now, moved.id, moved.undo) }])
    return
  }
  const novel = scan.suggestedKind === 'novel'
  const twin = all.find((series) => !series.web && isNovel(series) === novel && [series.title, ...(series.aliases ?? [])].some((name) => sameTitle(name, scan.folderName)))
  // Its folder can be a work already that is called something else.
  const made = twin ? null : await now().importSeries(scan)
  const there = twin ?? all.find(({ id }) => id === made?.id)
  if (there) await join(now, there, scan)
}
