/**
 * Is a chapter in Arabic as it is? Nobody looks at its pages for that: its site says so, the list it stands in, or the
 * name of its file. None of them is certain, so the reader is asked, once for each work.
 */
import type { SourceChapter, SourceInfo } from '../../../shared/sources'
import type { Chapter, Series } from '../../../shared/types'
import { folderNameOf } from '../../../shared/variants'

/** On a site with many languages each chapter has one of its own. */
export const isArabicThere = (site: Pick<SourceInfo, 'language'> | undefined, chapter: Pick<SourceChapter, 'language'> | undefined): boolean =>
  (chapter?.language ?? site?.language) === 'ar'

const SAYS_ARABIC = /(?<!\p{L})(?:arabic|عربي[ةه]?|بالعربي[ةه]?|مترجم[ةه]?)(?!\p{L})|[([]\s*ar\s*[)\]]/iu

/**
 * "الفصل 12.cbz" was made by people who translate into Arabic, and "Berserk (Arabic)" says so itself. An Arabic name of
 * the work alone says nothing: anybody may call the folder of an English one so.
 */
export function isArabicFile({ rootPath }: Pick<Series, 'rootPath'>, chapter: Pick<Chapter, 'file' | 'absolutePath'>, variant: string | null): boolean {
  if (variant && SAYS_ARABIC.test(variant)) return true
  const path = chapter.absolutePath ?? chapter.file
  return /\p{Script=Arabic}/u.test(folderNameOf(path)) || SAYS_ARABIC.test(`${folderNameOf(rootPath)} ${chapter.file}`)
}

/** Works somebody wanted translated all the same. */
const KEY = 'manga-shelf:translate-anyway'
const wanted = (): string[] => {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(raw) ? raw.filter((name): name is string => typeof name === 'string') : []
  } catch {
    return []
  }
}
export const isWantedAnyway = (work: string): boolean => wanted().includes(work)
export function wantAnyway(work: string): void {
  try { localStorage.setItem(KEY, JSON.stringify([work, ...wanted().filter((name) => name !== work)].slice(0, 200))) } catch { /* it is asked again */ }
}
