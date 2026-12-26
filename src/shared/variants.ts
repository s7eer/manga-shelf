import { pairFacts } from './page-facts'
import type { Chapter, Variant } from './types'

/**
 * Editions outside the series root (upscaled chapters) carry an absolutePath;
 * every other variant keeps the historical `rootPath + file` layout.
 */

export const UPSCALED_VARIANT_NAME = 'upscaled'

/** The absolute path a chapter or variant is read from. */
export function variantSourcePath(rootPath: string, file: string, absolutePath?: string): string {
  if (absolutePath) return absolutePath
  const root = rootPath.replace(/[\\/]+$/, '')
  return `${root}\\${file}`
}

/** Pages of a chapter in this edition (null = the main file), when they were counted. */
export const chapterPageCount = (chapter: Chapter, variant: string | null): number | undefined =>
  variant ? chapter.variants.find(({ name }) => name === variant)?.pageCount : chapter.pageCount

/** Last path segment, for display and for Variant.file. */
export function folderNameOf(path: string): string {
  return path.split(/[\\/]+/).filter(Boolean).pop() ?? UPSCALED_VARIANT_NAME
}

/** A variant that points at an upscaled image folder. */
export function upscaledVariant(outputDir: string, pageCount?: number, widePages?: number[]): Variant {
  return {
    name: UPSCALED_VARIANT_NAME,
    file: folderNameOf(outputDir),
    kind: 'images',
    absolutePath: outputDir,
    ...(typeof pageCount === 'number' && pageCount > 0 ? { pageCount } : {}),
    ...(widePages && widePages.length ? { widePages: [...widePages] } : {})
  }
}

/** Add (or replace) the "Upscaled" edition of a chapter. */
export function withUpscaledVariant(chapter: Chapter, outputDir: string, pageCount?: number, widePages?: number[]): Chapter {
  const pages = pageCount ?? chapter.pageCount
  // The same pages, only larger: they lie as in the chapter.
  const variant = { ...upscaledVariant(outputDir, pages, widePages ?? chapter.widePages), ...(pages === chapter.pageCount ? pairFacts(chapter) : {}) }
  return { ...chapter, variants: [...chapter.variants.filter((item) => item.name !== UPSCALED_VARIANT_NAME), variant] }
}

/**
 * Merge a fresh folder scan with old variants: the scan wins, but editions kept
 * outside the series root (upscaled chapters) survive because a scan cannot see them.
 */
export function mergeVariantLists(scanned: Variant[], old: Variant[] | undefined): Variant[] {
  const external = (old ?? []).filter(
    (variant) => !!variant.absolutePath && !scanned.some((item) => item.name === variant.name)
  )
  return [...scanned, ...external.map((variant) => ({ ...variant }))]
}
