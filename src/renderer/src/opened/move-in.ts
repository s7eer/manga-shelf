/** An opened work came into the library while somebody reads it: it goes on there, with its place, its marks and its look. */
import { bookmarkAt } from '../../../shared/bookmarks'
import type { KnownKind } from '../../../shared/kinds'
import { fileOfChapter, openedKey, type OpenedWork } from '../../../shared/opened'
import { withKnownFacts } from '../../../shared/page-facts'
import type { Bookmark, Chapter, Library, Progress, Series, Spot, Variant } from '../../../shared/types'
import { spotOf } from '../../../shared/whereabouts'

export interface ChapterThere {
  key: string
  /** The file is another edition of that chapter. */
  variant: string | null
}

const nameOf = (series: Pick<Series, 'rootPath'>, chapter: Parameters<typeof fileOfChapter>[1]): string => {
  const { path, chapter: inside } = fileOfChapter(series, chapter)
  return `${openedKey(path)}#${inside}`
}

/** What each chapter of `from` is called in `to`: by its file, and the chapter inside a book. Those that `to` does not have are missing. */
export function sameChapters(from: Pick<Series, 'rootPath' | 'chapters'>, to: Pick<Series, 'rootPath' | 'chapters' | 'web'>): Map<string, ChapterThere> {
  const there = new Map<string, ChapterThere>()
  for (const chapter of to.chapters) {
    for (const edition of chapter.variants) there.set(nameOf(to, edition), { key: chapter.key, variant: edition.name })
  }
  // The chapter itself goes before an edition. On a site only what was saved lies in a file.
  for (const chapter of to.chapters) if (!to.web || chapter.absolutePath) there.set(nameOf(to, chapter), { key: chapter.key, variant: null })
  return new Map(from.chapters.flatMap((chapter) => { const at = there.get(nameOf(from, chapter)); return at ? [[chapter.key, at]] : [] }))
}

/** What the library can do, as far as it is needed here. */
interface Doing {
  setProgress(seriesId: string, progress: Omit<Progress, 'updatedAt'>): void
  markRead(seriesId: string, chapterKey: string): void
  toggleBookmark(seriesId: string, chapterKey: string, page: number, variant: string | null, at?: { share: number; reach: number }): void
  updateSeries(id: string, patch: Partial<Omit<Series, 'id'>>): void
  learnKind(id: string, fresh: KnownKind): void
}

/** The chapters there, with what was learned of the pages of the opened files. The same list when nothing is new. */
function withOpenedFacts(chapters: Chapter[], opened: Series, names: ReadonlyMap<string, ChapterThere>): Chapter[] {
  let now = chapters
  for (const [key, there] of names) {
    const from = opened.chapters.find((chapter) => chapter.key === key), at = now.findIndex((chapter) => chapter.key === there.key)
    if (!from || at < 0) continue
    const to = now[at], edition = there.variant && to.variants.find(({ name }) => name === there.variant)
    const facts = edition ? withKnownFacts(edition, from.variants.find(({ name }) => name === there.variant)) : withKnownFacts(to, there.variant ? undefined : from)
    if (facts === (edition || to)) continue
    now = now.with(at, edition ? { ...to, variants: to.variants.map((variant) => (variant === edition ? facts as Variant : variant)) } : facts as Chapter)
  }
  return now
}

/** `names`: what its chapters are called there (sameChapters). */
export function moveIn({ series, progress, read, bookmarks }: OpenedWork, to: Series, names: ReadonlyMap<string, ChapterThere>, library: Library, actions: Doing): void {
  const known = library.progress[to.id]
  const at = progress && names.get(progress.chapterKey)
  // It was read there as well, and later: that place stands.
  if (progress && at && (known?.updatedAt ?? 0) <= progress.updatedAt) {
    const { updatedAt: _when, other, ...place } = progress
    const spotThere = (spot: Spot): Spot | null => { const chapter = names.get(spot.chapterKey); return chapter ? { ...spot, chapterKey: chapter.key, variant: chapter.variant ?? spot.variant } : null }
    // Where somebody had read there before is the way back from here (see whereabouts.ts).
    const before = known && !known.glance ? spotOf(known) : other ? spotThere(other) : null
    actions.setProgress(to.id, { ...place, ...spotThere(place)!, ...(before ? { other: before } : {}) })
  }
  for (const key of read) if (names.has(key)) actions.markRead(to.id, names.get(key)!.key)
  const marks: Bookmark[] = library.bookmarks[to.id] ?? []
  for (const { chapterKey, page, share } of bookmarks) {
    const chapter = names.get(chapterKey)
    if (!chapter || bookmarkAt(marks, { chapterKey: chapter.key, page, share }, 0)) continue
    actions.toggleBookmark(to.id, chapter.key, page, chapter.variant, share ? { share, reach: 0 } : undefined)
  }
  const chapters = withOpenedFacts(to.chapters, series, names)
  if (chapters !== to.chapters) actions.updateSeries(to.id, { chapters })
  // A work that was read before is shown as it was.
  if (known || library.read[to.id]?.length) return
  const { view, readingDirection, spreadOffset, workKind } = series
  actions.updateSeries(to.id, { ...(view ? { view } : {}), readingDirection, spreadOffset })
  if (workKind) actions.learnKind(to.id, workKind)
}
