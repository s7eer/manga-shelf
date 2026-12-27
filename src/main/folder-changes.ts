import type { Stats } from 'node:fs'
import { BOOK_FILE, chapterKindOfFile, isNeverChapter, isPageName } from '../shared/scan-rules'
import { SKIPPED_FOLDER } from './chapter-folder'

export type FolderEvent = 'rename' | 'change'

/** The ending of a file no chapter has. "Chapter 10.5" and "Vol. 2" are names of folders. */
const OTHER_FILE = /\.[a-z][a-z0-9]{0,7}$/i

/**
 * The file or chapter folder an event speaks of, as seen from the folder of the work: of a page the folder it lies in, and
 * '' when it can be any. Null for what changes no chapter: a page that is only read, a download that is not ready, and
 * what other programs keep there. A folder itself is called changed when somebody only looked into it or another program
 * put a file of its own there; of pages that come or go Windows tells by their names.
 */
export function changedPart(event: FolderEvent, name: string | null): string | null {
  if (name === null) return ''
  const parts = name.split('\\')
  const leaf = parts.pop()!
  if (isNeverChapter(leaf) || parts.some((folder) => SKIPPED_FOLDER.test(folder)) || SKIPPED_FOLDER.test(leaf)) return null
  if (isPageName(leaf)) return event === 'change' ? null : parts.join('\\')
  if (chapterKindOfFile(leaf) || BOOK_FILE.test(leaf)) return name
  return event === 'change' || OTHER_FILE.test(leaf) ? null : name
}

export interface ChangesOptions {
  /** Told once nothing has changed for so long. */
  quietMs?: number
  /** While it goes on changing it is told every so often: a long copy shows its chapters as they come. */
  mostMs?: number
  /** How long the last look through the folder took. It is looked through again only after many times that. */
  lookTook?: () => number
}

/** Gathers what a watch tells of a folder: a chapter is written in many pieces, and three hundred of them take minutes. */
export class Changes {
  private readonly parts = new Map<string, FolderEvent>()
  private timer: NodeJS.Timeout | undefined
  private first = 0

  /** `touched`: those of the parts that nobody added, renamed or took away. Windows says no more of them, also when they were only read. */
  constructor(private readonly tell: (parts: string[], touched: string[]) => void, private readonly options: ChangesOptions = {}) {}

  add(event: FolderEvent, name: string | null): void {
    const part = changedPart(event, name)
    if (part === null) return
    if (event === 'rename' || !this.parts.has(part)) this.parts.set(part, event)
    const { quietMs = 1500, mostMs = 8000, lookTook } = this.options
    const took = lookTook?.() ?? 0
    if (this.timer) clearTimeout(this.timer)
    else this.first = Date.now()
    const latest = this.first + Math.max(mostMs, took * 20) - Date.now()
    this.timer = setTimeout(() => {
      const parts = [...this.parts]
      this.stop()
      this.tell(parts.map(([part]) => part), parts.flatMap(([part, event]) => (event === 'change' ? part || [] : [])))
    }, Math.max(0, Math.min(Math.max(quietMs, took * 10), latest)))
  }

  stop(): void {
    clearTimeout(this.timer)
    this.timer = undefined
    this.parts.clear()
  }
}

/** A file that was written so shortly before it was read counts as changed. */
const READ_AFTER_MS = 60_000
/**
 * Windows notes when a file was read last, and tells of that as of any change. Nothing in it is another one then. On a drive that
 * does not say when a file itself was changed, this cannot be told.
 */
export const isOnlyRead = ({ atimeMs, mtimeMs, ctimeMs }: Pick<Stats, 'atimeMs' | 'mtimeMs' | 'ctimeMs'>, readAfterMs = READ_AFTER_MS): boolean =>
  ctimeMs > 0 && atimeMs - Math.max(mtimeMs, ctimeMs) > readAfterMs
