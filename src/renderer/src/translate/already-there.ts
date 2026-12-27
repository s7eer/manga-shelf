/**
 * Is a chapter in the reader's language as it is? Nobody looks at its pages for that: its site says so, the list it
 * stands in, or the name of its file. None of them is certain, so the reader is asked, once for each work.
 */
import { languageOf, type LanguageId } from '../../../shared/languages/index'
import type { SourceChapter, SourceInfo } from '../../../shared/sources'
import type { Chapter, Series } from '../../../shared/types'
import { folderNameOf } from '../../../shared/variants'

/** On a site with many languages each chapter has one of its own. */
export const isThereAlready = (site: Pick<SourceInfo, 'language'> | undefined, chapter: Pick<SourceChapter, 'language'> | undefined, language: LanguageId = 'ar'): boolean =>
  (chapter?.language ?? site?.language) === languageOf(language).already.siteCode

/**
 * "الفصل 12.cbz" was made by people who translate into Arabic, and "Berserk (Arabic)" says so itself. An Arabic name of
 * the work alone says nothing: anybody may call the folder of an English one so. In English only a word of the table says
 * it: Latin letters alone say nothing.
 */
export function isFileAlready({ rootPath }: Pick<Series, 'rootPath'>, chapter: Pick<Chapter, 'file' | 'absolutePath'>, variant: string | null, language: LanguageId = 'ar'): boolean {
  const already = languageOf(language).already
  if (variant && already.says.test(variant)) return true
  const path = chapter.absolutePath ?? chapter.file
  return !!(already.script && already.script.test(folderNameOf(path))) || already.says.test(`${folderNameOf(rootPath)} ${chapter.file}`)
}

/** Is a novel's chapter in this language already: its book or site says so, or its name does. */
export function isNovelAlready(
  series: Pick<Series, 'rootPath'>, chapter: Pick<Chapter, 'file' | 'absolutePath'>, text: { lang: string | null } | null, language: LanguageId = 'ar'
): boolean {
  const claimed = text?.lang?.toLowerCase().split(/[-_]/)[0] ?? ''
  return claimed === languageOf(language).already.siteCode || isFileAlready(series, chapter, null, language)
}

/** Works somebody wanted translated all the same, kept for each language. */
const KEY = 'manga-shelf:translate-anyway'
const keyOf = (language: LanguageId): string => (language === 'ar' ? KEY : `${KEY}:${language}`)
const wanted = (language: LanguageId): string[] => {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(keyOf(language)) ?? '[]')
    return Array.isArray(raw) ? raw.filter((name): name is string => typeof name === 'string') : []
  } catch {
    return []
  }
}
export const isWantedAnyway = (work: string, language: LanguageId = 'ar'): boolean => wanted(language).includes(work)
export function wantAnyway(work: string, language: LanguageId = 'ar'): void {
  try {
    const key = keyOf(language)
    localStorage.setItem(key, JSON.stringify([work, ...wanted(language).filter((name) => name !== work)].slice(0, 200)))
  } catch { /* it is asked again */ }
}
