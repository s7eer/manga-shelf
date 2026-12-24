/** One quiet line on Home for the work in front: when its next chapter comes, where that is known. */
import { useEffect } from 'react'
import { whenOf } from '../../../shared/calendar/when'
import type { Series } from '../../../shared/types'
import { isNovel } from '../../../shared/kinds'
import { lookAtCalendar, readCalendar, useCalendarSnapshot } from '../state/calendar'
import { nextChapterWords } from './next-chapter-words'

/** What is on the disk is read once Home stands. The network is asked much later, and only for what is due. */
const READ_MS = 1_500
const LOOK_MS = 20_000

/** The line, and the whole sentence behind it. */
export function useNextChapter(series: Series, now: number): { line: string; whole: string } | null {
  const snapshot = useCalendarSnapshot()
  const { anilist } = series
  const id = anilist && !isNovel(series) && anilist.status !== 'FINISHED' && anilist.status !== 'CANCELLED' ? anilist.id : null
  useEffect(() => {
    if (id === null) return
    const timers = [window.setTimeout(() => void readCalendar([id]), READ_MS), window.setTimeout(() => void lookAtCalendar({ works: [id], famous: false }), LOOK_MS)]
    return () => { for (const timer of timers) window.clearTimeout(timer) }
  }, [id])
  const work = id === null ? undefined : snapshot?.works.find((one) => one.id === id)
  const when = work && snapshot ? whenOf(work, snapshot.pages, now) : null
  const line = nextChapterWords(when, now)
  return line ? { line, whole: when!.text } : null
}
