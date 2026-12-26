import { useSyncExternalStore } from 'react'
import { mending } from './mending'
import type { Patch } from './overlay'
import { pageTurns } from '../state/page-turns'
import { turnBox } from '../../../shared/turned-pages'
import { isLineAt } from './turned-lines'

const share = (part: number): string => `${part * 100}%`

/** A red stroke beside a bubble, where its Arabic begins: the menu speaks of this one, or it is being mended. Nothing here takes a press. */
export function MendMarks({ sourceUrl, page, patches }: { sourceUrl: string; page: number; patches: Patch[] }) {
  useSyncExternalStore(mending.subscribe, mending.changes)
  return mending.marks(sourceUrl, page).map(({ line, state }) => {
    const [, top, right, bottom] = patches.find((patch) => isLineAt(patch.line, line.box))?.words ?? turnBox(line.box, pageTurns.at(sourceUrl, page))
    return <span key={line.box.join()} className="mend-mark" data-state={state} aria-hidden="true" style={{ left: share(right), top: share(top), height: share(bottom - top) }} />
  })
}
