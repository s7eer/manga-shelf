/** Which chapters "Download" offers on a work's page. Pure, so the counts can be tested. */
import type { SourceChapter } from '../../../shared/sources'

const NEXT = 10

export interface DownloadChoice {
  id: 'next' | 'here' | 'all'
  label: string
  chapters: SourceChapter[]
}

const named = (chapter: SourceChapter): string => (chapter.number !== null ? `chapter ${chapter.number}` : 'here')

/**
 * @param ascending every chapter, oldest first
 * @param start address of the first chapter that is still to be read; null = nothing was read
 * @param has true for a chapter that is saved, or on its way
 */
export function downloadChoices(ascending: SourceChapter[], start: string | null, has: (url: string) => boolean): DownloadChoice[] {
  const at = Math.max(0, start ? ascending.findIndex((chapter) => chapter.url === start) : 0)
  const missing = (chapters: SourceChapter[]): SourceChapter[] => chapters.filter((chapter) => !has(chapter.url))
  const all = missing(ascending)
  const here = missing(ascending.slice(at))
  const choices: DownloadChoice[] = []
  if (here.length > NEXT) choices.push({ id: 'next', label: `${at === 0 && here.length === ascending.length ? 'First' : 'Next'} ${NEXT} chapters`, chapters: here.slice(0, NEXT) })
  if (at > 0 && here.length > 0 && here.length < all.length) {
    choices.push({ id: 'here', label: here.length === 1 ? 'Only the last chapter' : `From ${named(here[0])} on (${here.length})`, chapters: here })
  }
  if (all.length > 0) {
    choices.push({ id: 'all', label: all.length === ascending.length ? `All ${all.length} chapters` : `All that are missing (${all.length})`, chapters: all })
  }
  return choices
}
