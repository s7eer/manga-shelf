import type { ScannedChapter } from './types'

/** ch12.pdf, ch31.5.pdf, ch37-color.pdf */
export const CHAPTER_FILE = /^ch(\d+(?:\.\d+)?)(?:-(.+))?\.pdf$/i

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
export const naturalCompare = (a: string, b: string): number => collator.compare(a, b)

const formatNumber = (n: number): string => (Number.isInteger(n) ? String(n) : String(n))

/**
 * Turn a list of PDF file names into ordered chapters.
 * Files matching CHAPTER_FILE use the number (float) and optional variant suffix.
 * Other files fall back to the first number in their name, then natural sort.
 */
export function parseChapterFiles(fileNames: string[]): ScannedChapter[] {
  const pdfs = fileNames.filter((name) => /\.pdf$/i.test(name))
  const byKey = new Map<string, ScannedChapter>()
  const pendingVariants: { key: string; number: number; name: string; file: string }[] = []
  const fallback: { file: string; number: number }[] = []

  for (const file of pdfs) {
    const match = CHAPTER_FILE.exec(file)
    if (!match) {
      const first = /\d+(?:\.\d+)?/.exec(file)
      fallback.push({ file, number: first ? Number(first[0]) : Number.NaN })
      continue
    }
    const number = Number(match[1])
    const key = formatNumber(number)
    if (match[2]) {
      pendingVariants.push({ key, number, name: match[2], file })
    } else if (!byKey.has(key)) {
      byKey.set(key, { key, number, label: `Chapter ${key}`, file, variants: [] })
    }
  }

  for (const variant of pendingVariants) {
    const base = byKey.get(variant.key)
    if (base) {
      base.variants.push({ name: variant.name, file: variant.file })
    } else {
      // A variant without a main file becomes the chapter itself.
      byKey.set(variant.key, {
        key: variant.key,
        number: variant.number,
        label: `Chapter ${variant.key}`,
        file: variant.file,
        variants: []
      })
    }
  }

  fallback.sort((a, b) => naturalCompare(a.file, b.file))
  for (const item of fallback) {
    const stem = item.file.replace(/\.pdf$/i, '')
    let key = Number.isNaN(item.number) ? stem : formatNumber(item.number)
    if (byKey.has(key)) key = stem
    let unique = key
    for (let i = 2; byKey.has(unique); i++) unique = `${key}~${i}`
    const label = Number.isNaN(item.number) || unique !== formatNumber(item.number) ? stem : `Chapter ${key}`
    byKey.set(unique, { key: unique, number: item.number, label, file: item.file, variants: [] })
  }

  for (const chapter of byKey.values()) chapter.variants.sort((a, b) => naturalCompare(a.name, b.name))

  return [...byKey.values()].sort((a, b) => {
    const an = Number.isNaN(a.number) ? Infinity : a.number
    const bn = Number.isNaN(b.number) ? Infinity : b.number
    if (an !== bn) return an - bn
    return naturalCompare(a.file, b.file)
  })
}

/** Human label for a variant name: "color" → "Color". */
export const variantLabel = (name: string): string => {
  if (/^colou?r$/i.test(name)) return 'Color'
  return name.charAt(0).toUpperCase() + name.slice(1)
}
