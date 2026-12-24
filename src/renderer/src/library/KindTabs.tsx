/** All, Manga, Manhwa, Novels...: one press leaves one kind of work on the page. */
import { useState } from 'react'
import { KIND_NAMES, type WorkKind } from '../../../shared/kinds'
import { countKinds } from './arrange-works'

interface Props {
  works: readonly { kind: WorkKind }[]
  chosen: WorkKind | null
  onChoose(kind: WorkKind | null): void
}

/** Only kinds that exist, and nothing at all while there is only one of them. */
export function KindTabs({ works, chosen, onChoose }: Props) {
  const kinds = countKinds(works)
  if (kinds.length < 2) return null
  return (
    <div className="switcher kind-tabs" role="group" aria-label="Kind of work" data-testid="kind-tabs">
      <button type="button" data-kind="all" aria-pressed={chosen === null} onClick={() => onChoose(null)}>All <small>{works.length}</small></button>
      {kinds.map(({ key, count }) => (
        <button key={key} type="button" data-kind={key} aria-pressed={chosen === key} onClick={() => onChoose(key)}>{KIND_NAMES[key]} <small>{count}</small></button>
      ))}
    </div>
  )
}

/** The chosen kind, unless its last work is gone: then everything is shown. */
export const kindThatExists = (works: readonly { kind: WorkKind }[], chosen: WorkKind | null): WorkKind | null =>
  (chosen && works.some((work) => work.kind === chosen) && works.some((work) => work.kind !== chosen) ? chosen : null)

/** Tabs for a list of its own (what is being read on sites, what is followed). `list` tells the lists apart until the app closes. */
const last = new Map<string, WorkKind | null>()
export function useKindTabs<T>(list: string, items: readonly T[], kindOf: (item: T) => WorkKind): { shown: readonly T[]; tabs: React.ReactNode } {
  const [chosen, setChosen] = useState<WorkKind | null>(() => last.get(list) ?? null)
  const works = items.map((item) => ({ item, kind: kindOf(item) }))
  const kind = kindThatExists(works, chosen)
  return {
    shown: kind ? works.flatMap((work) => (work.kind === kind ? [work.item] : [])) : items,
    tabs: <KindTabs works={works} chosen={kind} onChoose={(next) => { last.set(list, next); setChosen(next) }} />
  }
}
