/**
 * Going to another site from the page of a work. What is read or followed goes along when somebody says so in the question
 * (components/MoveDialog.tsx); anything else is only opened there.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { planMove } from '../../../shared/move-work'
import type { NextUp } from '../../../shared/next-up'
import type { SourceChapter, SourceInfo } from '../../../shared/sources'
import { MoveDialog, type MoveTarget } from '../components/MoveDialog'
import { useLibrary } from '../state/library'
import { useNav } from '../state/nav'
import { useOpenWebChapter } from '../state/web-library'
import { askPage, pageKept } from '../state/work-pages'
import type { KnownPlace } from './places'
import type { Reading } from './useReading'

export interface OtherSite {
  /** The page that is being opened. */
  busy: string | null
  /** To this place, at this chapter. `goOn`: once it is read there, the reader opens. */
  open(place: Pick<KnownPlace, 'sourceId' | 'url'>, number?: number | null, goOn?: boolean): Promise<void>
  /** To a page that is here already. */
  choose(to: MoveTarget, number?: number | null, goOn?: boolean): void
  dialog: ReactNode
}

/** `next`: what comes next on this page, while something does. */
export function useOtherSite(url: string, { readOn, elsewhere, series }: Reading, sources: readonly SourceInfo[], next: NextUp | null): OtherSite {
  const { library } = useLibrary()
  const { navigate } = useNav()
  const openWebChapter = useOpenWebChapter()
  const [target, setTarget] = useState<{ to: MoveTarget; number: number | null; goOn: boolean } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  /** The page somebody is on. A slow site can answer after they have left it, and takes nobody along then. */
  const here = useRef<string | null>(null)
  useEffect(() => { here.current = url; return () => { here.current = null } }, [url])

  const sameIn = ({ work }: MoveTarget, number: number | null): SourceChapter | undefined => (number === null ? undefined : work.chapters.find((chapter) => chapter.number === number && !chapter.locked))
  /** Its page there, or one chapter of it: everything here stays as it is. */
  const look = (to: MoveTarget, number: number | null): void => {
    const same = sameIn(to, number)
    if (!same || !openWebChapter(to.work, same.url, 1)) navigate({ name: 'source-manga', sourceId: to.source.id, url: to.work.url })
  }
  const choose = (to: MoveTarget, number: number | null = null, goOn = false): void => {
    const isKept = library.series.some((entry) => entry.web?.url === readOn)
    // What cannot be read on there is only looked at.
    const goesAlong = to.work.url !== readOn && (isKept ? planMove(library, { from: readOn, to: to.work }) !== null : library.followed.some((entry) => entry.url === readOn))
    if (goesAlong) setTarget({ to, number, goOn }); else look(to, number)
  }
  const open = async ({ sourceId, url: page }: Pick<KnownPlace, 'sourceId' | 'url'>, number: number | null = null, goOn = false): Promise<void> => {
    const source = sources.find((entry) => entry.id === sourceId)
    if (!source || busy) return
    setBusy(page)
    const work = pageKept(page) ?? await askPage(sourceId, page).then((reply) => (reply.ok ? reply.value : null), () => null)
    setBusy(null)
    if (here.current !== url) return
    if (work?.chapters.length) choose({ source, work }, number, goOn)
    // Its page says why it does not open.
    else navigate({ name: 'source-manga', sourceId, url: page })
  }

  // The question knows chapters by their address on the site it is read on.
  const file = next && (elsewhere?.old.chapters ?? series?.chapters ?? []).find(({ key }) => key === next.chapter.key)?.file
  const dialog = (
    <MoveDialog
      from={readOn} target={target?.to ?? null} onClose={() => setTarget(null)}
      wanted={target?.goOn ? { chapterUrl: file ?? '', page: next?.page ?? 1, over: true } : undefined}
      look={target && target.to.work.url !== url ? { label: sameIn(target.to, target.number) ? 'Only this chapter' : 'Look at its page', run: () => look(target.to, target.number) } : undefined}
    />
  )
  return { busy, open, choose, dialog }
}
