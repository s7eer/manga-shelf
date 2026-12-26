import type { ChapterKind } from './types'
import { variantSourcePath } from './variants'

/** One address for each chapter file, whatever its format (see renderer/pdf/sources.ts). Its translation is kept under it as well. */
export function chapterSourceUrl(rootPath: string, file: string, kind: ChapterKind = 'pdf', absolutePath?: string): string {
  const path = variantSourcePath(rootPath, file, absolutePath)
  if (kind === 'pdf') return `manga://file/${encodeURIComponent(path)}`
  return `manga://${kind === 'zip' ? 'zip' : 'img'}/${encodeURIComponent(path)}`
}
