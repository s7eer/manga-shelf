/** One field for every search: over all sites, or only the one on screen. */
import { useEffect, useState } from 'react'
import type { SourceInfo } from '../../../shared/sources'
import { shortName } from './names'

export type Scope = 'all' | 'only'

interface Props {
  query: string
  scope: Scope
  site: SourceInfo | null
  onSearch(query: string, scope: Scope): void
}

export function SiteSearch({ query, scope, site, onSearch }: Props) {
  const [text, setText] = useState(query)
  useEffect(() => setText(query), [query])
  const name = site ? shortName(site.name) : ''
  const label = scope === 'all' ? 'Find a work on every site' : `Find a work on ${name}`
  // Changing where to look repeats the search that is on screen; words still being typed wait for Enter.
  const look = (next: Scope) => onSearch(query ? text.trim() : '', next)
  return (
    <form className="field site-search" role="search" onSubmit={(event) => { event.preventDefault(); onSearch(text.trim(), scope) }}>
      <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" /><path d="m13 13 4.5 4.5" /></svg>
      <input id="site-search" type="search" dir="auto" value={text} placeholder={label} aria-label={label} onChange={(event) => setText(event.target.value)} />
      {(text || query) && <button type="button" className="field-clear" onClick={() => { setText(''); onSearch('', scope) }}>Clear</button>}
      <span className="switcher" role="group" aria-label="Where to look">
        <button type="button" data-testid="all-sites" aria-pressed={scope === 'all'} onClick={() => look('all')}>All sites</button>
        <button type="button" data-testid="one-site" aria-pressed={scope === 'only'} disabled={!site?.hasSearch} title={site && !site.hasSearch ? `${name} has no search` : undefined} onClick={() => look('only')}>Only <bdi>{name}</bdi></button>
      </span>
    </form>
  )
}
