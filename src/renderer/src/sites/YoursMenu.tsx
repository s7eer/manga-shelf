/** Behind "···": looking for new chapters of one's own works now, and taking what is new as seen. */
import { agoText, currentNews, newsDay, watchedWorks } from '../../../shared/new-chapters'
import type { SourceInfo } from '../../../shared/sources'
import { MenuButton } from '../components/MenuButton'
import { useFollowChecks } from '../state/follow-checks'
import { useLibrary } from '../state/library'
import { sourceName } from '../state/sources'
import { shortName } from './names'

export function YoursMenu({ sources, onCheck, onSeen }: { sources: SourceInfo[]; onCheck(): void; onSeen(): void }) {
  const { library, openNews } = useLibrary()
  const { running, done, total, silent, refused, checkNow } = useFollowChecks()
  const watched = watchedWorks(library), now = Date.now(), waiting = currentNews(library).filter((entry) => !entry.opened && newsDay(entry, now))
  if (!watched.length && !waiting.length) return null
  // A work that was taken down says nothing about the others.
  const looked = Math.min(...watched.filter((work) => !refused.has(work.url)).map((work) => work.checkedAt))
  const state = running ? `Looking, ${done} of ${total}`
    : silent.length ? `No answer from ${silent.map((id) => shortName(sourceName(sources, id))).join(', ')}`
    : looked > 0 && Number.isFinite(looked) ? `Looked ${agoText(looked, now)}` : ''
  return (
    <span className="sites-more">
      <MenuButton
        small label="New chapters" says="New chapters" testId="yours-menu" note={state && <span data-testid="news-status">{state}</span>}
        items={[
          ...(watched.length && !running ? [{ label: 'Check now', testId: 'check-now', run: () => { onCheck(); checkNow() } }] : []),
          ...(waiting.length ? [{ label: 'Mark all as seen', testId: 'all-seen', run: () => { openNews(waiting.map((entry) => entry.url)); onSeen() } }] : [])
        ]}
      ><span aria-hidden="true">&#8226;&#8226;&#8226;</span></MenuButton>
      {(running || silent.length > 0) && <small role="status">{state}</small>}
    </span>
  )
}
