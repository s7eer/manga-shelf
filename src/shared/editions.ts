import { FILE_ENDING, readChapterName } from './chapter-name'
import { CHAPTER_STEM, formatNumber, naturalCompare, readNames } from './scan-rules'
import { variantSourcePath } from './variants'
import type { ChapterKind, EditionFolder, ScannedChapter, Variant } from './types'

/**
 * Edition folders: separate, user-chosen folders that hold another version of
 * the same chapters (for example a colour edition produced by another tool).
 * They are only read. A chapter matches when the folder contains a subfolder of
 * images or a file with its number: `ch12`, `ch12.cbr`, `Chapter 12.pdf`.
 */

export const DEFAULT_EDITION_NAME = 'Color'
/** More than this is almost certainly a mistake (and slows every scan). */
export const MAX_EDITION_FOLDERS = 20

/** One matching entry found in an edition folder. */
export interface EditionEntry {
  /** File or folder name, e.g. "ch31.5" or "ch12.pdf". */
  name: string
  kind: ChapterKind
}

/** The readable contents of one configured edition folder. */
export interface EditionScan {
  name: string
  path: string
  entries: EditionEntry[]
}

const KIND_ORDER: Record<ChapterKind, number> = { pdf: 0, zip: 1, images: 2, text: 3 }

const only = (...names: string[]): RegExp => new RegExp(`^(?:${names.join('|')})$`, 'iu')
/** "Novel", "Manga": the form a work has. */
const FORM_NAME = only('(?:light |web )?novels?|books?|[lw]n|manga|manhwa|manhua|webtoons?|comics?|(?:ال)?رواي(?:[ةه]|ات)|(?:ال)?كتب|(?:ال)?مانج[اةه]|(?:ال)?مانهوا')
/** A language, colours, the way it was made. */
const VERSION_NAME = only(
  'english|eng?|arabic|ara?|japanese|jpn?|ja|korean|kor?|kr|chinese|cn|zh|french|fr|spanish|es|german|de|italian|portuguese|pt(?:-br)?|br|turkish|tr|russian|ru|indonesian',
  '(?:ال)?عربي(?:[ةه])?|(?:ال)?[إا]نجليزي(?:[ةه])?|(?:ال)?ياباني(?:[ةه])?|(?:ال)?كوري(?:[ةه])?|مترجم(?:[ةه])?|(?:ال)?ملون(?:[ةه])?|خام',
  '(?:full |digital |digitally |official )?colou?r(?:ed|s)?(?: (?:edition|version|comics?|manga))?|b&?w|black (?:and|&) white|h[dq]|digital|raws?|scans?|official|fan(?:made)?|translat(?:ed|ions?)|original|clean(?:ed)?|upscaled|enhanced|compressed',
  'cb[zr7]|zip|rar|pdf|epub|images?|pictures?|(?:ال)?صور'
)
const plainFolder = (name: string): string => name.replace(/[\s_]+/g, ' ').trim()
export const isFormName = (name: string): boolean => FORM_NAME.test(plainFolder(name))
/** Is a folder called like a version of the work around it, and not like a work: "Arabic", "Color", "Raw", "Novel"? */
export const isEditionName = (name: string): boolean => VERSION_NAME.test(plainFolder(name)) || isFormName(name)

/** Drop malformed edition records instead of losing the series that holds them. */
export function normalizeEditionFolders(raw: unknown): EditionFolder[] {
  if (!Array.isArray(raw)) return []
  const editions: EditionFolder[] = []
  const seenPaths = new Set<string>()
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const record = item as Record<string, unknown>
    const name = typeof record.name === 'string' ? record.name.trim().slice(0, 60) : ''
    const path = typeof record.path === 'string' ? record.path.trim() : ''
    if (!name || !path) continue
    const key = path.toLowerCase()
    if (seenPaths.has(key)) continue
    seenPaths.add(key)
    editions.push({ name, path })
    if (editions.length >= MAX_EDITION_FOLDERS) break
  }
  return editions
}

/** A free label for a newly added folder: "Color", then "Color 2", … */
export function defaultEditionName(existing: { name: string }[]): string {
  const names = new Set(existing.map((edition) => edition.name.trim().toLowerCase()))
  if (!names.has(DEFAULT_EDITION_NAME.toLowerCase())) return DEFAULT_EDITION_NAME
  for (let n = 2; n < 100; n++) {
    const name = `${DEFAULT_EDITION_NAME} ${n}`
    if (!names.has(name.toLowerCase())) return name
  }
  return 'Edition'
}

/**
 * The chapter key an edition entry provides, or null when its name is not a
 * chapter name. `ch12.pdf`, `ch31.5.cbz` and `ch7` (folder) all match; an
 * optional suffix (`ch12-color.pdf`) matches the same chapter too. Names of
 * other programs count when they say "chapter" and leave no doubt which one.
 */
export function editionEntryKey(name: string): string | null {
  const stem = name.replace(FILE_ENDING, '')
  const match = CHAPTER_STEM.exec(stem)
  if (match) return formatNumber(Number(match[1]))
  const { said, number, season, part, piece, special } = readChapterName(stem)
  return said && number !== null && season === null && part === null && piece === null && !special ? formatNumber(number) : null
}

/**
 * The same for all entries of an edition folder. What a name does not say by itself is seen beside the others: "001.cbz"
 * to "020.cbz" are chapters, and the library itself reads them so. A person has named this folder as another version of
 * the same chapters, so nothing else is expected in it.
 */
export function editionKeys(entries: EditionEntry[]): (string | null)[] {
  const read = readNames(entries)
  return entries.map(({ name }, index) => {
    const { number, season, part, piece, special } = read[index]
    return editionEntryKey(name) ?? (number !== null && season === null && part === null && piece === null && !special ? formatNumber(number) : null)
  })
}

const isExactName = (name: string): boolean => {
  const match = CHAPTER_STEM.exec(name.replace(FILE_ENDING, ''))
  return !!match && !match[2]
}

/** The best entry for a chapter key: an exact name first, then PDF, ZIP, images. */
export function findEditionEntry(chapterKey: string, entries: EditionEntry[]): EditionEntry | null {
  const keys = editionKeys(entries)
  const candidates = entries.filter((_, index) => keys[index] === chapterKey)
  if (!candidates.length) return null
  candidates.sort((a, b) => {
    const exact = Number(isExactName(b.name)) - Number(isExactName(a.name))
    if (exact) return exact
    const kind = KIND_ORDER[a.kind] - KIND_ORDER[b.kind]
    if (kind) return kind
    return naturalCompare(a.name, b.name)
  })
  return candidates[0]
}

/**
 * Add an external edition variant for every chapter that has a matching entry.
 * Chapters with no match keep their existing editions (a partially produced
 * edition is normal). A variant with the same label is replaced, so the
 * explicitly configured edition wins over a same-named file in the series.
 */
export function applyEditionVariants(chapters: ScannedChapter[], editions: EditionScan[]): ScannedChapter[] {
  if (!editions.length || !chapters.length) return chapters
  let anythingAdded = false
  const next = chapters.map((chapter) => {
    let variants = chapter.variants
    let changed = false
    for (const edition of editions) {
      const name = edition.name.trim()
      if (!name) continue
      const entry = findEditionEntry(chapter.key, edition.entries)
      if (!entry) continue
      const variant: Variant = {
        name,
        file: entry.name,
        kind: entry.kind,
        absolutePath: variantSourcePath(edition.path, entry.name)
      }
      variants = [...variants.filter((item) => item.name.toLowerCase() !== name.toLowerCase()), variant]
      changed = true
    }
    if (!changed) return chapter
    anythingAdded = true
    return { ...chapter, variants }
  })
  return anythingAdded ? next : chapters
}
