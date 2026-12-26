/** Who reads the work whose page is open, and where they are: here, or on another site that has it. */
import { useMemo } from 'react'
import { planMove, type MovePlan } from '../../../shared/move-work'
import { nextUp, type NextUp } from '../../../shared/next-up'
import type { SourceMangaDetails } from '../../../shared/sources'
import type { Chapter, Library, Progress, Series } from '../../../shared/types'
import { readElsewhere } from '../sites/find-elsewhere'
import { readSet, useLibrary } from '../state/library'
import type { Reader } from './chapter-line'

export interface Reading {
  /** The library's work of this very page. */
  series: Series | null
  progress: Progress | undefined
  /** It is read here. */
  own: boolean
  /** It is read on another site: how it would be if it were read here. Null also where nobody can say which chapter is which. */
  elsewhere: MovePlan | null
  /** Where they stand there: the chapter they read last, and what comes next. */
  there: { next: NextUp; at: Chapter } | null
  /** Whoever reads it, with the chapters of this page. */
  reader: Reader | null
  /** Addresses of the chapters that were read to the end. */
  read: ReadonlySet<string>
  /** The page of the site it is read on. */
  readOn: string
}

/** The number of the chapter somebody is at in a work; -1 = they are nowhere, or it has none. */
function numberAt({ progress }: Pick<Library, 'progress'>, { id, chapters }: Series): number {
  const number = chapters.find(({ key }) => key === progress[id]?.chapterKey)?.number
  return number === undefined || Number.isNaN(number) ? -1 : number
}

export function useReading(url: string, details: SourceMangaDetails | null): Reading {
  const { library } = useLibrary(), { progress: places, read: marks } = library
  const series = library.series.find((entry) => entry.web?.url === url) ?? null, progress = series ? places[series.id] : undefined
  const mine = useMemo(() => (details ? readElsewhere(library, details) : null), [library, details])
  const plan = useMemo(() => (mine && details ? planMove(library, { from: mine.web!.url, to: details }) : null), [library, mine, details])
  // Read here, and not further on another site: a look at one chapter here does not make it so.
  const own = series !== null && (progress !== undefined || !!marks[series.id]?.length) && !(mine && plan && numberAt(library, mine) > numberAt(library, series))
  const elsewhere = !own && plan && !plan.match.unsure ? plan : null
  const reader = useMemo((): Reader | null => {
    if (elsewhere) return { series: elsewhere.series, progress: places[elsewhere.old.id], read: readSet(library, elsewhere.old.id) }
    return series ? { series, progress, read: readSet(library, series.id) } : null
  }, [series, progress, elsewhere, places, marks]) // eslint-disable-line react-hooks/exhaustive-deps
  const there = useMemo(() => {
    if (!elsewhere) return null
    const { old } = elsewhere, place = places[old.id], done = readSet(library, old.id), next = nextUp(old, place, done)
    const at = old.chapters.find(({ key }) => key === place?.chapterKey) ?? old.chapters.findLast(({ key }) => done.has(key))
    return next && at ? { next, at } : null
  }, [elsewhere, places, marks]) // eslint-disable-line react-hooks/exhaustive-deps
  const read = useMemo(() => new Set(reader?.series.chapters.flatMap((chapter) => (reader.read.has(chapter.key) ? [chapter.file] : []))), [reader])
  return { series, progress, own, elsewhere, there, reader, read, readOn: mine && !own ? mine.web!.url : url }
}
