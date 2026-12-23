import type { ChapterKind, ScannedChapter } from './types'

/** ch12.pdf, ch31.5.pdf, ch37-color.pdf */
export const CHAPTER_FILE = /^ch(\d+(?:\.\d+)?)(?:-(.+))?\.pdf$/i
/** The same rule applied to a name stem (file name without extension, or a folder name). */
export const CHAPTER_STEM = /^ch(\d+(?:\.\d+)?)(?:-(.+))?$/i
/**
 * "Chapter 12", "Vol.03 Ch.025", "c012": a number right after a chapter word.
 * Only used for archives and folders, so PDF keys stay exactly as before.
 */
const CHAPTER_WORD = /(?:^|[^a-z])(?:chapter|chap|ch|c)[\s._#-]*(\d+(?:\.\d+)?)/i

/** Image files a folder or archive chapter can contain. */
export const IMAGE_FILE = /\.(?:jpe?g|png|webp|gif|avif)$/i

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
export const naturalCompare = (a: string, b: string): number => collator.compare(a, b)

export const formatNumber = (n: number): string => (Number.isInteger(n) ? String(n) : String(n))

/** A chapter candidate found in a series folder. */
export interface ChapterEntry {
  /** File or folder name. */
  name: string
  kind: ChapterKind
}

/** 'pdf' for .pdf, 'zip' for .cbz/.zip, otherwise null (not a chapter file). */
export function chapterKindOfFile(name: string): ChapterKind | null {
  if (/\.pdf$/i.test(name)) return 'pdf'
  if (/\.(?:cbz|zip)$/i.test(name)) return 'zip'
  return null
}

const stemOf = (entry: ChapterEntry): string =>
  entry.kind === 'images' ? entry.name : entry.name.replace(/\.(?:pdf|cbz|zip)$/i, '')

/** Process PDFs first so a PDF stays the main file when another format has the same number. */
const KIND_ORDER: Record<ChapterKind, number> = { pdf: 0, zip: 1, images: 2, text: 3 }

/** Variant name for a second copy of a chapter in another format: "cbz", "zip", "folder". */
const formatVariantName = (entry: ChapterEntry): string =>
  entry.kind === 'images' ? 'folder' : (/\.([^.]+)$/.exec(entry.name)?.[1] ?? entry.kind).toLowerCase()

/** Only non-PDF entries record their kind, so PDF chapters look exactly as before. */
const kindField = (kind: ChapterKind): { kind?: ChapterKind } => (kind === 'pdf' ? {} : { kind })

/**
 * Turn a list of file names into ordered chapters. PDF, CBZ and ZIP files count;
 * everything else is ignored.
 */
export function parseChapterFiles(fileNames: string[]): ScannedChapter[] {
  const entries: ChapterEntry[] = []
  for (const name of fileNames) {
    const kind = chapterKindOfFile(name)
    if (kind) entries.push({ name, kind })
  }
  return parseChapterEntries(entries)
}

/**
 * Turn chapter files and folders into ordered chapters.
 * Names whose stem matches CHAPTER_STEM use the number (float) and optional variant suffix.
 * Other names fall back to the number after a chapter word (archives and folders
 * only), then the first number in the name, then natural sort.
 */
export function parseChapterEntries(input: ChapterEntry[]): ScannedChapter[] {
  const entries = [...input].sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind])
  const byKey = new Map<string, ScannedChapter>()
  const pendingVariants: { key: string; number: number; name: string; entry: ChapterEntry }[] = []
  const duplicates: { key: string; entry: ChapterEntry }[] = []
  const fallback: { entry: ChapterEntry; stem: string; number: number }[] = []

  for (const entry of entries) {
    const stem = stemOf(entry)
    const match = CHAPTER_STEM.exec(stem)
    if (!match) {
      const word = entry.kind === 'pdf' ? null : CHAPTER_WORD.exec(stem)
      const first = word ? null : /\d+(?:\.\d+)?/.exec(stem)
      const number = word ? Number(word[1]) : first ? Number(first[0]) : Number.NaN
      fallback.push({ entry, stem, number })
      continue
    }
    const number = Number(match[1])
    const key = formatNumber(number)
    if (match[2]) {
      pendingVariants.push({ key, number, name: match[2], entry })
    } else if (!byKey.has(key)) {
      byKey.set(key, { key, number, label: `Chapter ${key}`, file: entry.name, ...kindField(entry.kind), variants: [] })
    } else if (entry.kind !== 'pdf') {
      // (A second PDF with the same number is ignored, as it always was.)
      duplicates.push({ key, entry })
    }
  }

  const addVariant = (chapter: ScannedChapter, name: string, entry: ChapterEntry) => {
    if (chapter.variants.some((v) => v.name.toLowerCase() === name.toLowerCase())) return
    chapter.variants.push({ name, file: entry.name, ...kindField(entry.kind) })
  }

  for (const variant of pendingVariants) {
    const base = byKey.get(variant.key)
    if (base) {
      addVariant(base, variant.name, variant.entry)
    } else {
      // A variant without a main file becomes the chapter itself.
      byKey.set(variant.key, {
        key: variant.key,
        number: variant.number,
        label: `Chapter ${variant.key}`,
        file: variant.entry.name,
        ...kindField(variant.entry.kind),
        variants: []
      })
    }
  }

  // ch12.pdf and ch12.cbz: the second format becomes a "cbz" edition of chapter 12.
  for (const { key, entry } of duplicates) addVariant(byKey.get(key)!, formatVariantName(entry), entry)

  fallback.sort((a, b) => naturalCompare(a.entry.name, b.entry.name))
  for (const item of fallback) {
    const { stem } = item
    let key = Number.isNaN(item.number) ? stem : formatNumber(item.number)
    if (byKey.has(key)) key = stem
    let unique = key
    for (let i = 2; byKey.has(unique); i++) unique = `${key}~${i}`
    const label = Number.isNaN(item.number) || unique !== formatNumber(item.number) ? stem : `Chapter ${key}`
    byKey.set(unique, { key: unique, number: item.number, label, file: item.entry.name, ...kindField(item.entry.kind), variants: [] })
  }

  for (const chapter of byKey.values()) chapter.variants.sort((a, b) => naturalCompare(a.name, b.name))

  return [...byKey.values()].sort((a, b) => {
    const an = Number.isNaN(a.number) ? Infinity : a.number
    const bn = Number.isNaN(b.number) ? Infinity : b.number
    if (an !== bn) return an - bn
    return naturalCompare(a.file, b.file)
  })
}

/* ---------- names written by manga downloaders (HakuNeko, Mihon, Suwayomi, …) ---------- */

const PARTIAL_EXTENSION = /\.(?:part|partial|tmp|temp|crdownload|download|opdownload|aria2|bc!|!qb)$/i
const SKIPPED_DOWNLOAD_FILE = /^(?:\$recycle\.bin|system volume information|__macosx|thumbs\.db|desktop\.ini|\.ds_store)$/i

/**
 * Files and folders that must never be treated as a chapter: hidden/system
 * entries, macOS resource forks, and anything a downloader or browser writes
 * while the file is still incomplete (.part, .tmp, .crdownload, .!qB, …).
 */
export function isIgnoredDownloadName(name: string): boolean {
  if (!name || name.startsWith('.')) return true
  if (SKIPPED_DOWNLOAD_FILE.test(name)) return true
  if (PARTIAL_EXTENSION.test(name)) return true
  // "Chapter 12.part.cbz" too: look at the stem as well as the whole name.
  const stem = name.replace(/\.(?:pdf|cbz|zip)$/i, '')
  if (PARTIAL_EXTENSION.test(stem)) return true
  return /(?:^|[\s._-])(?:incomplete|unconfirmed)$/i.test(stem)
}

/** Bracket tags such as [Group], [English], (Digital) or (v2). */
const BRACKET_TAGS = /[[(][^\])]*[\])]/g
const withoutTags = (text: string): string => text.replace(BRACKET_TAGS, ' ').replace(/\s+/g, ' ').trim()

const DOWNLOAD_NUMBER = String.raw`(\d{1,4}(?:\.\d+)?)`
const VOL_CHAPTER = new RegExp(
  String.raw`(?:^|[\s._-])vol(?:ume)?[.\s_-]*\d+[\s._-]*(?:chapter|chap|ch|c)[.\s_#:-]*${DOWNLOAD_NUMBER}`,
  'i'
)
const DOWNLOAD_CHAPTER = new RegExp(String.raw`(?:^|[\s._\-[(])(?:chapter|chap|ch|c)[.\s_#:-]*${DOWNLOAD_NUMBER}`, 'i')
const HASH_NUMBER = new RegExp(String.raw`(?:^|[\s._\-[(])#\s*${DOWNLOAD_NUMBER}(?=$|[\s._\-)\]])`, 'i')
const PURE_NUMBER = new RegExp(String.raw`^\s*${DOWNLOAD_NUMBER}\s*$`)
/** "Series - 012" (the form many flat downloaders use). */
const DASH_NUMBER = new RegExp(String.raw`(?:^|\s)[-\u2013\u2014]\s*${DOWNLOAD_NUMBER}(?=$|[\s._\-[(])`)

const MAX_DOWNLOAD_CHAPTER = 5000

/**
 * The chapter number in a downloader file or folder name:
 * "Ch. 12" / "Chapter 12.5" / "Vol.03 Ch.012" / "#12" / "[Group] Chapter 7 [English]" /
 * a plain "012" folder. Returns null for anything else (including a bare "Vol.03").
 */
export function parseDownloadChapterName(name: string): { number: number; key: string } | null {
  if (isIgnoredDownloadName(name)) return null
  const stem = name.replace(/\.(?:pdf|cbz|zip)$/i, '')
  const text = withoutTags(stem)
  if (!text) return null
  for (const pattern of [VOL_CHAPTER, DOWNLOAD_CHAPTER, HASH_NUMBER, PURE_NUMBER, DASH_NUMBER]) {
    const match = pattern.exec(text)
    if (!match) continue
    const number = Number(match[1])
    if (!Number.isFinite(number) || number <= 0 || number > MAX_DOWNLOAD_CHAPTER) return null
    return { number, key: formatNumber(number) }
  }
  return null
}

/** Where the chapter marker starts in a flat file name (prose before it is the series name). */
const CHAPTER_MARKER = new RegExp(
  String.raw`(?:^|[\s._\-])(?:[-\u2013\u2014]\s*)?(?:(?:vol(?:ume)?[.\s_-]*\d+[\s._-]*)?(?:chapter|chap|ch|c)[.\s_#:-]*\d+(?:\.\d+)?|#\s*\d+(?:\.\d+)?|\d+(?:\.\d+)?(?=\s*$))`,
  'i'
)

/**
 * The series name inside a flat downloader file name:
 * "Tokyo Ghoul - Ch 12.cbz" → "Tokyo Ghoul",
 * "[Group] Tokyo Ghoul - Chapter 012 (v2) [English].cbz" → "Tokyo Ghoul".
 * Falls back to the cleaned stem when no chapter marker is found.
 */
export function seriesTitleFromDownloadFile(name: string): string {
  const stem = name.replace(/\.(?:pdf|cbz|zip)$/i, '')
  const text = stem.replace(BRACKET_TAGS, ' ').replace(/\s+/g, ' ').trim()
  const match = CHAPTER_MARKER.exec(text)
  const cut = match ? text.slice(0, match.index) : text
  const cleaned = cut.replace(/[\s._\-\u2013\u2014]+$/g, '').trim()
  return (cleaned || text).replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim()
}

/** True when the name is a chapter file (PDF/CBZ/ZIP) with a usable number. */
export function isDownloadChapterFile(name: string): boolean {
  return !!chapterKindOfFile(name) && parseDownloadChapterName(name) !== null
}

/** Human label for a variant name: "color" → "Color", "cbz" → "CBZ". */
export const variantLabel = (name: string): string => {
  if (/^colou?r$/i.test(name)) return 'Color'
  if (/^(?:cbz|zip|pdf)$/i.test(name)) return name.toUpperCase()
  return name.charAt(0).toUpperCase() + name.slice(1)
}

/**
 * Entry names inside an archive (or a folder listing) that are pages:
 * images only, skipping macOS resource forks (__MACOSX/, ._name) and hidden files.
 */
export function isPageName(name: string): boolean {
  if (!IMAGE_FILE.test(name)) return false
  const parts = name.split(/[\\/]/)
  return !parts.some((part) => part === '__MACOSX' || part.startsWith('.'))
}

/** Page names in reading order (natural sort of the full path inside the archive). */
export const sortPageNames = <T>(items: T[], name: (item: T) => string): T[] =>
  [...items].sort((a, b) => naturalCompare(name(a), name(b)))
