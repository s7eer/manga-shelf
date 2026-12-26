/** On the page of a work that the library has from another site: where it is read now, and "Read here from now on". */
import { useMemo, useState } from 'react'
import { apart } from '../../../shared/apart'
import { inSentence, nextUp } from '../../../shared/next-up'
import type { SourceInfo, SourceMangaDetails } from '../../../shared/sources'
import { readElsewhere } from '../sites/find-elsewhere'
import { shortName } from '../sites/names'
import { readSet, useLibrary } from '../state/library'
import { sourceName, useSourceList } from '../state/sources'
import { MoveDialog } from './MoveDialog'

export function ReadElsewhere({ work, source }: { work: SourceMangaDetails; source: SourceInfo }) {
  const { library } = useLibrary()
  const { sources } = useSourceList()
  const [asked, setAsked] = useState(false)
  const target = useMemo(() => ({ source, work }), [source, work])
  const mine = useMemo(() => readElsewhere(library, work), [library, work])
  if (!mine) return null
  const next = nextUp(mine, library.progress[mine.id], readSet(library, mine.id))
  const site = <bdi>{shortName(sourceName(sources, mine.web!.sourceId))}</bdi>
  return (
    <p className="read-elsewhere" data-testid="read-elsewhere">
      <span>{next && next.step !== 'start' ? <>You read it on {site}, up to {apart(inSentence(next.chapter.label))}.</> : <>It is in your library from {site}.</>}</span>
      <button type="button" className="link-button" data-testid="read-here" onClick={() => setAsked(true)}>Read here from now on…</button>
      <MoveDialog from={mine.web!.url} target={asked ? target : null} onClose={() => setAsked(false)} />
    </p>
  )
}
