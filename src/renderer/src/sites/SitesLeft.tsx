/** Works are here and their sites are not: the app had these of its own once, or the list of sites was damaged. This says so, and leads to adding them. */
import { useEffect } from 'react'
import type { SitesLeft as Why } from '../../../shared/missing-sites'
import { useNav } from '../state/nav'
import { useSourceList } from '../state/sources'
import { useMissingSites } from './missing'

const WHY: Record<Why, string> = {
  earlier: 'Manga Shelf brings no sites of its own any more.',
  damaged: 'The list of your sites was damaged and could not be restored.'
}

export function SitesLeft({ why, onLeave }: { why: Why; onLeave(): void }) {
  const { length } = useMissingSites(), { loading } = useSourceList(), { navigate } = useNav()
  // They were added meanwhile.
  useEffect(() => { if (!loading && !length) onLeave() }, [loading, length]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!length) return null
  return (
    <div className="app-notice" role="status" aria-live="polite" data-testid="sites-left">
      <span>{WHY[why]} Add {length === 1 ? 'the site' : `the ${length} sites`} of your works, and they go on where you were.</span>
      <button type="button" className="reader-control small" onClick={() => { navigate({ name: 'sources', missing: true }); onLeave() }}>{length === 1 ? 'Add it…' : 'Add them…'}</button>
      <button type="button" className="icon-button" aria-label="Dismiss" onClick={onLeave}>&#215;</button>
    </div>
  )
}
