/** What a work is, said on its page, and the place to say it better. */
import { KIND_WORD, kindOf, WORK_KINDS, type KindSource } from '../../../shared/kinds'
import type { Series } from '../../../shared/types'
import { MenuButton } from '../components/MenuButton'
import { useLibrary } from '../state/library'

const SAID_BY: Record<KindSource, string> = {
  you: 'You chose this.', file: 'Its file says so.', site: 'Its site says so.', anilist: 'AniList says so.', mangadex: 'MangaDex says so.', pages: 'Its pages look like it.'
}

export function KindPicker({ series }: { series: Series }) {
  const { learnKind } = useLibrary()
  const { workKind } = series
  // A work made of text is a novel, whatever anybody says.
  if (series.chapters.some((chapter) => chapter.kind === 'text')) return <span className="mark" data-testid="kind">{KIND_WORD.novel}</span>
  const kind = workKind && kindOf(series)
  return (
    <MenuButton
      label="What this work is" testId="kind" focusKey="kind" small says={kind ? `${KIND_WORD[kind]}. Change what this work is` : 'Say what kind of work this is'}
      items={WORK_KINDS.map((entry) => ({ label: KIND_WORD[entry], checked: entry === kind, run: () => learnKind(series.id, { kind: entry, from: 'you' }) }))}
      note={workKind ? SAID_BY[workKind.from] : 'Your library is sorted by it, and it opens the way it is read.'}
    >{kind ? KIND_WORD[kind] : 'What is it?'}</MenuButton>
  )
}
