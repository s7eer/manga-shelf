/** What a work is, said on its page, and the place to say it better. */
import { useState } from 'react'
import { KIND_WORD, kindOf, WORK_KINDS, type KindSource } from '../../../shared/kinds'
import type { Series } from '../../../shared/types'
import { PopMenu, type MenuPlace } from '../components/PopMenu'
import { useLibrary } from '../state/library'

const SAID_BY: Record<KindSource, string> = {
  you: 'You chose this.', file: 'Its file says so.', site: 'Its site says so.', anilist: 'AniList says so.', mangadex: 'MangaDex says so.', pages: 'Its pages look like it.'
}

export function KindPicker({ series }: { series: Series }) {
  const { learnKind } = useLibrary()
  const [menu, setMenu] = useState<MenuPlace | null>(null)
  const { workKind } = series
  // A work made of text is a novel, whatever anybody says.
  if (series.chapters.some((chapter) => chapter.kind === 'text')) return <span className="mark" data-testid="kind">{KIND_WORD.novel}</span>
  const kind = workKind && kindOf(series)
  return (
    <>
      <button
        type="button" className="reader-control small has-menu" data-testid="kind" data-focus-key="kind" aria-haspopup="menu" aria-expanded={menu !== null}
        aria-label={kind ? `${KIND_WORD[kind]}. Change what this work is` : 'Say what kind of work this is'}
        onClick={(event) => { const at = { below: event.currentTarget.getBoundingClientRect() }; setMenu((open) => (open ? null : at)) }}
      >{kind ? KIND_WORD[kind] : 'What is it?'}</button>
      {menu && (
        <PopMenu label="What this work is" at={menu} onClose={() => setMenu(null)}
          items={WORK_KINDS.map((entry) => ({ label: KIND_WORD[entry], checked: entry === kind, run: () => learnKind(series.id, { kind: entry, from: 'you' }) }))}
          note={workKind ? SAID_BY[workKind.from] : 'Your library is sorted by it, and it opens the way it is read.'} />
      )}
    </>
  )
}
