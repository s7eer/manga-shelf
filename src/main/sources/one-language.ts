/**
 * Sites with many languages, where several teams put up the same chapter. A work is read in one language: in Arabic when it
 * has at least half of what English has, else in English, else in the one that has the most. Of each chapter the upload
 * counts that comes from the team that did most of them.
 */
import type { SourceChapter } from '../../shared/sources'

export interface Upload {
  chapter: SourceChapter
  language: string | null
  team: string | null
}

const keyOf = ({ chapter }: Upload): string => String(chapter.number ?? chapter.url)

function chooseLanguage(uploads: readonly Upload[]): string | null {
  const chapters = new Map<string, Set<string>>()
  for (const upload of uploads) if (upload.language) chapters.set(upload.language, (chapters.get(upload.language) ?? new Set()).add(keyOf(upload)))
  const size = (language: string): number => chapters.get(language)?.size ?? 0
  if (size('ar') > 0 && size('ar') * 2 >= size('en')) return 'ar'
  return size('en') > 0 ? 'en' : [...chapters.keys()].sort((a, b) => size(b) - size(a))[0] ?? null
}

export function inOneLanguage(all: readonly Upload[]): SourceChapter[] {
  const language = chooseLanguage(all)
  const uploads = language === null ? all : all.filter((upload) => upload.language === language)
  // Where nothing is said of who did it and in which language, a number that is there twice can be two chapters.
  if (uploads.every(({ team, language: said }) => !team && !said)) return uploads.map(({ chapter }) => chapter)
  const done = new Map<string | null, number>()
  for (const { team } of uploads) done.set(team, (done.get(team) ?? 0) + 1)
  const best = new Map<string, Upload>()
  for (const upload of uploads) {
    const other = best.get(keyOf(upload))
    if (!other || done.get(upload.team)! > done.get(other.team)!) best.set(keyOf(upload), upload)
  }
  const kept = new Set(best.values())
  return uploads.filter((upload) => kept.has(upload)).map(({ chapter }) => chapter)
}
