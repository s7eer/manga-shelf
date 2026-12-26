/** Marking chapters by hand, with a way back, and the question to somebody who starts in the middle. */
import { useCallback, useEffect, useRef } from 'react'
import { calledInSentence } from '../../../shared/next-up'
import { showNotice } from '../components/Notices'
import { useLibrary } from '../state/library'
import type { Mark } from './mark-entries'

/** Marks chapters of one work. Many at once can be taken back. */
export function useMarking(seriesId: string): Mark {
  const { setRead } = useLibrary()
  return useCallback((keys, read) => {
    const undo = setRead(seriesId, keys, read)
    if (keys.length > 1) showNotice(`${keys.length} chapters marked as ${read ? 'read' : 'not read'}.`, [{ label: 'Undo', run: undo }])
  }, [seriesId, setRead])
}

/** This many chapters before the one that is opened are worth a question. */
const LATE = 5

/** Somebody who opens chapter 307 with nothing read has usually read the rest elsewhere: asked once for each work, when the chapter opens. */
export function useEarlierQuestion(): void {
  const { library, setRead, updateSeries } = useLibrary()
  const since = useRef(Date.now())
  const { series: works, progress, read } = library
  useEffect(() => {
    for (const work of works) {
      if (work.askedEarlier || !(progress[work.id]?.updatedAt > since.current)) continue
      const at = work.chapters.findIndex((chapter) => chapter.key === progress[work.id].chapterKey)
      const earlier = work.chapters.slice(0, Math.max(0, at)).map(({ key }) => key)
      if (earlier.length < LATE || read[work.id]?.some((key) => earlier.includes(key))) continue
      updateSeries(work.id, { askedEarlier: true })
      // The work is named: the note may still be there when the next book is open.
      showNotice(`${work.title}: did you read the ${earlier.length} chapters before ${calledInSentence(work.chapters[at])} already?`, [{
        label: 'Mark them as read',
        run: () => showNotice(`${earlier.length} chapters marked as read.`, [{ label: 'Undo', run: setRead(work.id, earlier, true) }])
      }])
    }
  }, [works, progress, read, setRead, updateSeries])
}
