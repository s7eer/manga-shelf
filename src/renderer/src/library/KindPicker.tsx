/** What a work is, said on its page, and the place to say it better. */
import { KIND_WORD, kindOf, WORK_KINDS } from '../../../shared/kinds'
import type { Series } from '../../../shared/types'
import { MenuButton } from '../components/MenuButton'
import { useLibrary } from '../state/library'

export function KindPicker({ series }: { series: Series }) {
  const { learnKind } = useLibrary()
  const { workKind } = series
  // A work made of text is a novel, whatever anybody says.
  if (series.chapters.some((chapter) => chapter.kind === 'text')) return <span className="mark" data-testid="kind">{KIND_WORD.novel}</span>
  const kind = workKind && kindOf(series)
  return (
    <MenuButton
      label="What this series is" testId="kind" focusKey="kind" small says={kind ? `${KIND_WORD[kind]}. Change what this series is` : 'Choose what kind of series this is'}
      items={WORK_KINDS.map((entry) => ({ label: KIND_WORD[entry], checked: entry === kind, run: () => learnKind(series.id, { kind: entry, from: 'you' }) }))}
    >{kind ? KIND_WORD[kind] : 'What is it?'}</MenuButton>
  )
}
