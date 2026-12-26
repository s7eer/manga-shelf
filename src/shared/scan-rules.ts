import { countersOf } from './chapter-counter'
import { FILE_ENDING, isWholeVolume, PROLOGUE, readChapterName, type ChapterName } from './chapter-name'
import type { ChapterKind, ScannedChapter } from './types'

/** ch12.pdf, ch31.5.pdf, ch37-color.pdf */
export const CHAPTER_FILE = /^ch(\d+(?:\.\d+)?)(?:-(.+))?\.pdf$/i
/** The same rule applied to a name stem (file name without extension, or a folder name). */
export const CHAPTER_STEM = /^ch(\d+(?:\.\d+)?)(?:-(.+))?$/i

/** Image files a folder or archive chapter can contain. ".jfif" and ".jpe" are ordinary JPEGs, as some browsers and programs save them. */
export const IMAGE_FILE = /\.(?:jpe?g|jfif|jpe|png|webp|gif|avif|bmp)$/i
/** Pictures that cannot be shown. A folder with nothing else in it is a chapter somebody would miss. */
export const OTHER_PICTURE = /\.(?:tiff?|heic|heif|jxl|jp2|psd)$/i
/** The ending of a picture as every program knows it. */
export const plainEnding = (ending: string): string => (/^\.(?:jpe?g|jfif|jpe)$/i.test(ending) ? '.jpg' : ending.toLowerCase())
/** Archives of pictures. What is inside is judged by the first bytes, never by the name (main/archive.ts). */
export const ARCHIVE_FILE = /\.(?:cbz|zip|cbr|rar|cb7|7z|cbt|tar)$/i
/** Everything that is opened page by page like an archive: also an EPUB whose pages are pictures. */
export const PAGED_FILE = /\.(?:cbz|zip|cbr|rar|cb7|7z|cbt|tar|epub)$/i
/** Archives that hold a comic for certain; a .zip or .rar can be anything. */
export const COMIC_ARCHIVE = /\.cb[zr7t]$/i
/** Books made of text: novels. */
export const BOOK_FILE = /\.(?:epub|txt)$/i
/** Books and comics that cannot be opened, so that they are named instead of passed over. */
const UNREADABLE_FILE = /\.(?:mobi|azw3?|kfx|fb2|lit|djvu?|cba|ace|lzh|docx?|rtf|odt|xps|tgz|tar\.(?:gz|bz2|xz|zst)|r\d\d|(?:7z|zip|rar)\.\d{3})$/i

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
export const naturalCompare = (a: string, b: string): number => collator.compare(a, b)

export const formatNumber = (n: number): string => (Number.isInteger(n) ? String(n) : String(n))

/** A chapter candidate found in a series folder. */
export interface ChapterEntry {
  /** File or folder name; with the folder before it when it lies one deeper ("Volume 1\\Chapter 2"). */
  name: string
  kind: ChapterKind
  /** Set for a folder that holds the same chapters once more: its name is the edition's. */
  edition?: string
}

/** 'pdf' for .pdf, 'zip' for an archive of pictures, otherwise null (not a chapter file). */
export function chapterKindOfFile(name: string): ChapterKind | null {
  if (/\.pdf$/i.test(name)) return 'pdf'
  return ARCHIVE_FILE.test(name) ? 'zip' : null
}

/** A comic or a book in a format Manga Shelf cannot open. */
export const isUnreadableFile = (name: string): boolean => UNREADABLE_FILE.test(name) && !isIgnoredDownloadName(name)

const leafOf = (path: string): string => path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1)
const withoutEnding = (name: string, kind: ChapterKind): string => (kind === 'images' ? name : name.replace(FILE_ENDING, ''))

/** Process PDFs first so a PDF stays the main file when another format has the same number. */
const KIND_ORDER: Record<ChapterKind, number> = { pdf: 0, zip: 1, images: 2, text: 3 }

/** Variant name for a second copy of a chapter in another format: "cbz", "zip", "folder". */
const formatVariantName = (entry: ChapterEntry): string =>
  entry.kind === 'images' ? 'folder' : (/\.([^.]+)$/.exec(entry.name)?.[1] ?? entry.kind).toLowerCase()

/** Only non-PDF entries record their kind, so PDF chapters look exactly as before. */
const kindField = (kind: ChapterKind): { kind?: ChapterKind } => (kind === 'pdf' ? {} : { kind })

/** Names that were read before: a download folder is looked at every ten seconds, with the same names in it. */
const known = new Map<string, ChapterName>()
const KNOWN_MAX = 20_000

/** A name together with the season and volume that the folders around it say. For `counter` see readChapterName. */
function readPath(path: string, kind: ChapterKind | undefined, series: string, counter?: number): ChapterName {
  const id = `${kind === 'images'}\n${counter ?? ''}\n${series}\n${path}`
  const before = known.get(id)
  if (before) return before
  const parts = path.split(/[\\/]/)
  const read = readChapterName(withoutEnding(parts.pop()!, kind ?? 'pdf'), series, counter)
  for (const folder of parts.reverse()) {
    const around = readChapterName(folder, series)
    read.season ??= around.season
    // "Volume 1\\The Brand.cbz" is a chapter with a name, not volume 1.
    if (read.number !== null || read.special) read.volume ??= around.volume
  }
  if (known.size >= KNOWN_MAX) known.clear()
  known.set(id, read)
  return read
}

interface Placed {
  read: ChapterName
  /** The number it is sorted by; NaN when it has none. */
  number: number
  name: string
}

/**
 * The order chapters are read in: a prologue, then season by season and number
 * by number, then what has no number, by name. Volumes only count when each of
 * them starts again at chapter 1.
 */
function readingOrder(all: Placed[]): (a: Placed, b: Placed) => number {
  const seasons = new Set(all.map(({ read }) => read.season ?? 1)).size > 1
  const volumes = volumesRestart(all)
  const rank = ({ read, number, name }: Placed): number[] => [
    Number.isNaN(number) && PROLOGUE.test(leafOf(name).replace(/[[(][^\])]*[\])]/g, '')) ? 0 : 1,
    seasons ? read.season ?? (Number.isNaN(number) ? Infinity : 1) : 0,
    volumes ? read.volume ?? Infinity : 0,
    Number.isNaN(number) ? Infinity : number,
    isWholeVolume(read) ? -1 : read.part ?? 0
  ]
  const ranks = new Map(all.map((entry) => [entry, rank(entry)]))
  return (a, b) => {
    const x = ranks.get(a)!, y = ranks.get(b)!
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1
    return naturalCompare(a.name, b.name)
  }
}

/** True when two volumes both have a chapter 3: the chapters are counted anew in each. */
function volumesRestart(all: Placed[]): boolean {
  const seen = new Map<string, number>()
  return all.some(({ read, number }) => {
    if (read.volume === null || read.number === null || Number.isNaN(number)) return false
    const id = `${read.season}|${number}|${read.part}`
    const volume = seen.get(id)
    seen.set(id, volume ?? read.volume)
    return volume !== undefined && volume !== read.volume
  })
}

/** Chapters of a library in reading order. The numbers they have stay as they are; only season and volume are read from their names. */
export function inReadingOrder<T extends { file: string; number: number; kind?: ChapterKind }>(chapters: T[], series = ''): T[] {
  const placed = chapters.map((chapter) => ({
    chapter, name: chapter.file, number: chapter.number,
    // A novel's chapters are numbered through the whole work; their names are the names of books.
    read: readPath(chapter.kind === 'text' ? '' : chapter.file, chapter.kind, series)
  }))
  return placed.sort(readingOrder(placed)).map((entry) => entry.chapter)
}

/**
 * Which chapter a file's name speaks of: two files with the same `chapter` hold the
 * same one, unless both name a volume and it is not the same. Null when the name
 * has no number ("Extra").
 */
export function chapterOfName({ file, kind }: { file: string; kind?: ChapterKind }, series = ''): { chapter: string; volume: number | null } | null {
  const read = readPath(file, kind, series)
  const season = read.season ?? 1
  if (isWholeVolume(read)) return { chapter: `${season}|volume ${read.volume}`, volume: read.volume }
  return read.number === null ? null : { chapter: `${season}|${read.number}|${read.part}|${read.special}`, volume: read.volume }
}

/** The second piece of chapter 12 stands between 12 and 13: 12.2; from the tenth on 12.91, 12.92. */
const pieceNumber = (number: number, part: number): number =>
  Number((number + (part < 10 ? part / 10 : 0.9 + (part - 9) / 100)).toFixed(3))

/**
 * Turn a list of file names into ordered chapters. PDF files and archives count;
 * everything else is ignored.
 */
export function parseChapterFiles(fileNames: string[], series = ''): ScannedChapter[] {
  const entries: ChapterEntry[] = []
  for (const name of fileNames) {
    const kind = chapterKindOfFile(name)
    if (kind) entries.push({ name, kind })
  }
  return parseChapterEntries(entries, series)
}

/**
 * Turn chapter files and folders into ordered chapters. Names such as ch12 and
 * ch12-color follow the app's own rule: the second is an edition of the first.
 * All others are read by readChapterName. Nothing is left out: a number that is
 * taken, or none at all, makes a chapter under its own name.
 */
export function parseChapterEntries(input: ChapterEntry[], series = ''): ScannedChapter[] {
  const entries = [...input].sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind])
  const byKey = new Map<string, ScannedChapter>()
  const pendingVariants: { key: string; number: number; name: string; entry: ChapterEntry }[] = []
  const duplicates: { key: string; entry: ChapterEntry }[] = []
  const others: ChapterEntry[] = []

  for (const entry of entries) {
    const match = /[\\/]/.test(entry.name) ? null : CHAPTER_STEM.exec(withoutEnding(entry.name, entry.kind))
    if (!match) { others.push(entry); continue }
    const number = Number(match[1])
    const key = formatNumber(number)
    if (match[2]) {
      pendingVariants.push({ key, number, name: match[2], entry })
    } else if (!byKey.has(key)) {
      byKey.set(key, { key, number, label: `Chapter ${key}`, file: entry.name, ...kindField(entry.kind), variants: [] })
    } else if (entry.kind !== 'pdf') {
      duplicates.push({ key, entry })
    } else {
      others.push(entry) // ch05.pdf beside ch5.pdf
    }
  }

  const addVariant = (chapter: ScannedChapter, wanted: string, entry: ChapterEntry) => {
    let name = wanted
    const taken = (label: string) => chapter.variants.some((v) => v.name.toLowerCase() === label.toLowerCase())
    if (taken(name)) name = `${wanted} ${formatVariantName(entry)}`
    for (let i = 2; taken(name); i++) name = `${wanted} ${i}`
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

  readNamed(others, series, byKey, addVariant)
  for (const chapter of byKey.values()) chapter.variants.sort((a, b) => naturalCompare(a.name, b.name))
  return inReadingOrder([...byKey.values()], series)
}

interface Named extends Placed {
  entry: ChapterEntry
}

/** The files as their names are read beside the other names in the same folder. */
function readTogether(entries: ChapterEntry[], series: string): Named[] {
  const folders = new Map<string, Named[]>()
  const all = entries.map((entry): Named => {
    const read = readPath(entry.name, entry.kind, series)
    const item = { entry, read, name: entry.name, number: Number.NaN }
    const folder = entry.name.slice(0, -leafOf(entry.name).length)
    const beside = folders.get(folder)
    if (beside) beside.push(item)
    else folders.set(folder, [item])
    return item
  })
  for (const beside of folders.values()) {
    const counters = countersOf(beside.map(({ entry, read }) => ({ name: withoutEnding(entry.name, entry.kind), read })))
    beside.forEach((item, index) => { if (counters[index] !== undefined) item.read = readPath(item.name, item.entry.kind, series, counters[index]) })
    for (const item of beside) {
      const { number, half } = item.read
      // Alone "chapter-1-5" is a range. Beside "chapter-1" it is what came between that one and the next.
      if (half && beside.some(({ read }) => read.number === number && !read.half && !read.special)) item.read = { ...item.read, number: Number(`${number}.${half}`) }
    }
    keepOrderOfNames(beside)
  }
  for (const item of all) item.number = item.read.number ?? (isWholeVolume(item.read) ? item.read.volume! : Number.NaN)
  return all
}

/** What the names of these files say, each read beside the others in its folder. A book is a file like any other here. */
export const readNames = (entries: ChapterEntry[], series = ''): ChapterName[] => readTogether(entries, series).map(({ read }) => read)

/**
 * People number files so that they stand in order on the disk. When the numbers
 * that were read would mix them up and the first number of each name would not
 * ("1-1", "1-2", "2-1"), the first one counts.
 */
function keepOrderOfNames(files: Named[]): void {
  const counted = files.filter(({ read }) => read.plain.length && read.number !== null && !read.special)
    .map((item) => ({ item, stem: withoutEnding(item.name, item.entry.kind) })).sort((a, b) => naturalCompare(a.stem, b.stem)).map(({ item }) => item)
  const rises = (numbers: number[]): boolean => numbers.every((number, index) => index === 0 || number >= numbers[index - 1])
  if (rises(counted.map(({ read }) => read.number!)) || !rises(counted.map(({ read }) => read.plain[0].value))) return
  for (const item of counted) item.read = { ...item.read, number: item.read.plain[0].value, part: null, piece: null }
}

/** The chapters that do not follow the app's own naming, added to `byKey`. */
function readNamed(
  entries: ChapterEntry[],
  series: string,
  byKey: Map<string, ScannedChapter>,
  addVariant: (chapter: ScannedChapter, name: string, entry: ChapterEntry) => void
): void {
  const all = readTogether(entries, series)
  // "Special 3" is no chapter 3, unless there are only specials.
  if (byKey.size || all.some(({ read }) => !read.special && (read.number !== null || isWholeVolume(read)))) {
    for (const item of all) if (item.read.special) item.number = Number.NaN
  }
  const seasons = new Set(all.map(({ read }) => read.season ?? 1)).size > 1
  const volumes = volumesRestart(all)
  const place = ({ read, number }: Placed): string => `${read.season ?? 1}|${volumes ? read.volume : ''}|${isWholeVolume(read)}|${number}`
  const labels = new Set([...byKey.values()].map((chapter) => chapter.label))
  const first = new Map<string, ScannedChapter>()
  const editions = all.filter(({ entry }) => entry.edition)

  all.sort(readingOrder(all))
  // Chapters first, so that "Volume 1" never takes the plain key of chapter 1.
  for (const item of [...all.filter(({ read }) => !isWholeVolume(read)), ...all.filter(({ read }) => isWholeVolume(read))]) {
    if (editions.includes(item)) continue
    const { entry, read } = item
    const stem = withoutEnding(leafOf(entry.name), entry.kind)
    const numbered = !Number.isNaN(item.number)
    const before = numbered ? first.get(place(item)) : undefined
    const number = before && read.part !== null ? pieceNumber(item.number, read.part) : item.number

    let key = numbered ? formatNumber(number) : stem
    if (byKey.has(key)) key = withoutEnding(entry.name, entry.kind).replace(/\\/g, '/')
    let unique = key
    for (let i = 2; byKey.has(unique); i++) unique = `${key}~${i}`

    const spoken = isWholeVolume(read) ? `Volume ${formatNumber(item.number)}`
      : `Chapter ${formatNumber(item.number)}${read.piece ? (read.piece.length > 1 ? ` ${read.piece}` : read.piece) : ''}`
    const around = seasons && read.season ? `Season ${read.season} ` : volumes && read.volume ? `Volume ${read.volume} ` : ''
    const label = numbered && !labels.has(around + spoken) ? around + spoken : stem
    labels.add(label)
    const chapter: ScannedChapter = { key: unique, number, label, file: entry.name, ...kindField(entry.kind), variants: [] }
    byKey.set(unique, chapter)
    if (numbered && !before) first.set(place(item), chapter)
  }

  // A folder with the same chapters again: each is another edition of the one it repeats.
  for (const item of editions) {
    const base = first.get(place(item)) ?? byKey.get(formatNumber(item.number))
    if (base) addVariant(base, item.entry.edition!, item.entry)
    else {
      const stem = withoutEnding(item.entry.name, item.entry.kind).replace(/\\/g, '/')
      byKey.set(stem, { key: stem, number: item.number, label: withoutEnding(leafOf(item.entry.name), item.entry.kind), file: item.entry.name, ...kindField(item.entry.kind), variants: [] })
    }
  }
}

/* ---------- names written by manga downloaders (HakuNeko, Mihon, Suwayomi, …) ---------- */

const PARTIAL_EXTENSION = /\.(?:part|partial|tmp|temp|crdownload|download|opdownload|aria2|bc!|!qb)$/i
const SKIPPED_DOWNLOAD_FILE = /^(?:\$recycle\.bin|system volume information|__macosx|thumbs\.db|desktop\.ini|\.ds_store)$/i

/**
 * Files and folders in a download folder that must never be treated as a chapter:
 * hidden/system entries, macOS resource forks, and anything a downloader or browser
 * writes while the file is still incomplete (.part, .tmp, .crdownload, .!qB, …).
 */
export function isIgnoredDownloadName(name: string): boolean {
  if (!name || name.startsWith('.')) return true
  if (SKIPPED_DOWNLOAD_FILE.test(name)) return true
  if (PARTIAL_EXTENSION.test(name)) return true
  // "Chapter 12.part.cbz" too: look at the stem as well as the whole name.
  const stem = name.replace(FILE_ENDING, '')
  if (PARTIAL_EXTENSION.test(stem)) return true
  return /(?:^|[\s._-])(?:incomplete|unconfirmed)$/i.test(stem)
}

/**
 * Files that are never chapters, wherever they lie: what Windows and macOS leave behind, and what a program is still
 * writing. In a folder of the reader's own everything else counts, also "Chapter 2 - Incomplete.cbz".
 */
export const isNeverChapter = (name: string): boolean => name.startsWith('._') || SKIPPED_DOWNLOAD_FILE.test(name) || PARTIAL_EXTENSION.test(name)

/** The highest number that is taken for a chapter's: beyond it a number is an id or a date. */
const MAX_DOWNLOAD_CHAPTER = 20_000

/**
 * The chapter number in a downloader file or folder name: "Ch. 12", "#12",
 * "الفصل ١٢", "[Group] Chapter 7 [English]", a plain "012" folder. Null for
 * everything without a number of its own ("Extra", "Vol.03", "Artbook 2020").
 */
export function parseDownloadChapterName(name: string): { number: number; key: string } | null {
  if (isIgnoredDownloadName(name)) return null
  const { number, special } = readChapterName(name)
  if (number === null || special || number > MAX_DOWNLOAD_CHAPTER) return null
  return { number, key: formatNumber(number) }
}

/**
 * The series name inside a flat downloader file name:
 * "Tokyo Ghoul - Ch 12.cbz" → "Tokyo Ghoul",
 * "[Group] Tokyo Ghoul - Chapter 012 (v2) [English].cbz" → "Tokyo Ghoul".
 * Empty when the name has only the chapter ("Chapter 12.cbz").
 */
export const seriesTitleFromDownloadFile = (name: string): string => readChapterName(name).title

/** True when the name is a chapter file (PDF or archive) with a usable number. */
export function isDownloadChapterFile(name: string): boolean {
  return !!chapterKindOfFile(name) && parseDownloadChapterName(name) !== null
}

/** Human label for a variant name: "color" → "Color", "cbz" → "CBZ". */
export const variantLabel = (name: string): string => {
  if (/^colou?r$/i.test(name)) return 'Color'
  if (/^(?:pdf|cbz|zip|cbr|rar|cb7|7z|cbt|tar)$/i.test(name)) return name.toUpperCase()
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
