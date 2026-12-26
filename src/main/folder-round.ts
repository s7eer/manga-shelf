/**
 * Looks into the folders of the library by itself: once after the start, and when a work is opened. A watch only tells of
 * what happens from then on, so chapters that were put into a folder while the app was closed were never noticed.
 *
 * Only names are compared, one folder after the other, and a chapter folder that is known is not opened. The shelf reads
 * a folder again when something in it is not what the library knows. Of novels, and of the works that were read last, it
 * is also seen when a file became another one of the same name: a book grows, a bad scan is replaced.
 */
import { promises as fsp } from 'node:fs'
import { join, resolve } from 'node:path'
import { isOfText, splitNovelFile } from '../shared/novel'
import type { ChapterKind, Series } from '../shared/types'
import { variantSourcePath } from '../shared/variants'
import { readChapterFolder } from './chapter-folder'
import { drives } from './drives'
import { booksAmong, isLeftOut } from './novel/files'
import { isGone } from './watched-folders'

type Known = Pick<Series, 'rootPath' | 'chapters' | 'editions'>

/** So many files that seem to be gone are asked for at most. */
const MOST_ASKED = 50
/** So many files of a work are compared with what they were, and those of so many works. */
const MOST_COMPARED = 2000
const CLOSELY = 12
const PAUSE_MS = 40

const clean = (path: string): string => path.replace(/\//g, '\\').toLowerCase()
/** A path as seen from `root`: '' for the folder itself, null when it lies elsewhere. */
function inside(root: string, path: string): string | null {
  const [folder, full] = [clean(root).replace(/\\+$/, ''), clean(path).replace(/\\+$/, '')]
  return full === folder ? '' : full.startsWith(`${folder}\\`) ? full.slice(folder.length + 1) : null
}

/** What the library has of a work in its folder: files, folders of pictures and books, with all editions. */
function filesInside({ rootPath, chapters }: Known): Map<string, ChapterKind> {
  const files = new Map<string, ChapterKind>()
  for (const chapter of chapters) for (const { file, kind = 'pdf', absolutePath } of [chapter, ...chapter.variants]) {
    const name = inside(rootPath, variantSourcePath(rootPath, kind === 'text' ? splitNovelFile(file)?.name ?? file : file, absolutePath))
    if (name !== null) files.set(name, kind)
  }
  return files
}

/** Does the folder of a work hold a chapter the library does not know, or has one of those it knows gone? */
export async function holdsOthers(series: Known): Promise<boolean> {
  const root = resolve(series.rootPath)
  const known = filesInside(series)
  const found = await readChapterFolder(root, { known: (path) => known.get(clean(path)) === 'images' }).catch(() => null)
  if (!found) return false
  // An edition folder that the person named is read under their name for it (scanner.ts).
  const named = (series.editions ?? []).flatMap(({ path }) => inside(root, resolve(path)) || [])
  const isNamed = (name: string): boolean => named.some((folder) => name.startsWith(`${folder}\\`))
  // Beside comics nobody sees from outside which book is one of them.
  const there = new Set((isOfText(series)
    ? (await booksAmong(root, found.books, false)).books
    : [...found.entries.map(({ name }) => name), ...found.books.filter((name) => known.has(clean(name))), ...(found.pictures ? [''] : [])]).map(clean))
  // One that holds a book which is read already was seen by the last look at the folder.
  for (const name of there) if (!known.has(name) && !isNamed(name) && !(await isLeftOut(join(root, name)))) return true
  // Folders were sorted in other ways by older versions: what is still on the disk is not gone.
  const missing = [...known.keys()].filter((name) => !there.has(name) && !isNamed(name))
  for (const name of missing.slice(0, MOST_ASKED)) if (!(await fsp.stat(join(root, name)).then(() => true, () => false))) return true
  return false
}

export interface FolderRoundOptions {
  /** The works of the library that begin in this folder. */
  worksIn(rootPath: string): Known[]
  /** The folder has to be read again; `changed`: files in it that became others under their names. */
  tell(rootPath: string, changed?: string[]): void
  /** It is not there, though its drive is. */
  gone?(rootPath: string): void
  /** Between two folders: pages somebody opens meanwhile come first. */
  pauseMs?: number
}

export class FolderRound {
  private turn = 0
  private readonly looking = new Set<string>()
  /** Size and time of files as they were at the last look. What was not looked at before is only noted. */
  private readonly signs = new Map<string, string>()

  constructor(private readonly options: FolderRoundOptions) {}

  /** Into all of these, one after the other. A new round ends the one before it. */
  async go(rootPaths: readonly string[]): Promise<void> {
    const turn = ++this.turn
    for (const [index, rootPath] of rootPaths.entries()) {
      await this.look(rootPath, index < CLOSELY)
      await new Promise((done) => { setTimeout(done, this.options.pauseMs ?? PAUSE_MS) })
      if (turn !== this.turn) return
    }
  }

  /** Only at the names in these, without ending a round that is on its way. */
  async glance(rootPaths: readonly string[]): Promise<void> {
    for (const rootPath of rootPaths) await this.look(rootPath, false)
  }

  /** `closely`: also at what its files are like. */
  async look(rootPath: string, closely = true): Promise<void> {
    const key = clean(rootPath)
    if (this.looking.has(key)) return
    this.looking.add(key)
    try {
      if (!(await drives.isThere(rootPath))) return
      if (await isGone(rootPath)) { this.options.gone?.(rootPath); return }
      for (const work of this.options.worksIn(rootPath)) {
        const changed = closely || isOfText(work) ? await this.changedIn(work) : []
        if (changed.length || await holdsOthers(work)) { this.options.tell(rootPath, changed); return }
      }
    } catch (error) {
      console.error('Looking into a folder of the library failed', rootPath, error)
    } finally {
      this.looking.delete(key)
    }
  }

  /** The files that are other ones than at the last look, under the same names. */
  private async changedIn(work: Known): Promise<string[]> {
    const changed: string[] = []
    for (const name of [...filesInside(work).keys()].slice(0, MOST_COMPARED)) {
      const path = join(work.rootPath, name)
      const sign = await fsp.stat(path).then(({ size, mtimeMs }) => `${size} ${mtimeMs}`, () => null)
      const before = this.signs.get(clean(path))
      if (sign) this.signs.set(clean(path), sign)
      if (sign && before && before !== sign) changed.push(name)
    }
    return changed
  }

  stop(): void {
    this.turn++
  }
}
