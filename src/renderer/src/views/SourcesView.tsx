import { useEffect, useRef, useState } from 'react'
import { hasNovels, type SourceId, type SourceInfo } from '../../../shared/sources'
import { AddSiteDialog } from '../components/AddSiteDialog'
import { SiteMenu } from '../components/SiteMenu'
import { FoundWorks } from '../sites/FoundWorks'
import { NewChapters } from '../sites/NewChapters'
import { LANGUAGE_NAME } from '../sites/names'
import { useReading } from '../sites/reading'
import { ReadingRows } from '../sites/ReadingRows'
import { SiteSearch, type Scope } from '../sites/SiteSearch'
import { SiteStrip } from '../sites/SiteStrip'
import { SiteWorks } from '../sites/SiteWorks'
import { forgetSite } from '../sites/site-pages'
import { useAllSitesSearch } from '../state/all-sites'
import { hasBackend, useLibrary } from '../state/library'
import { useNav } from '../state/nav'
import { useSourceList } from '../state/sources'

/** Which sites the strip shows: those in one language, or the ones with novels. A site that has comics too shows its novels alone there. */
type Group = SourceInfo['language'] | 'novels'
const GROUPS: Group[] = ['ar', 'en', 'multi', 'novels']
const GROUP_NAME: Record<Group, string> = { ...LANGUAGE_NAME, novels: 'Novels' }
const isIn = (group: Group | null) => (source: SourceInfo): boolean => !group || (group === 'novels' ? hasNovels(source) : source.language === group)

interface Shown { site: SourceId | null; group: Group | null; query: string; scope: Scope }
/** What was on screen last. Opening a work and coming back lands on the same site and search. */
let last: Shown = { site: null, group: null, query: '', scope: 'all' }

/** Sites: pick one to see what is new on it, or search all of them at once. */
export function SourcesView({ initialSourceId, find }: { initialSourceId?: SourceId; find?: string }) {
  const { sources } = useSourceList()
  const { moveFollowedSite } = useLibrary()
  const { replace } = useNav()
  const reading = useReading()
  const found = useAllSitesSearch(sources)
  const [shown, setShown] = useState<Shown>(() => (initialSourceId && initialSourceId !== last.site ? { ...last, site: initialSourceId, group: null, query: '' } : last))
  const [adding, setAdding] = useState<'new' | 'move' | null>(null)
  /** Where a site that has moved leads: this address is checked at once. */
  const [leads, setLeads] = useState<string | null>(null)
  /** Bumped when a site was moved, so its works are fetched from the new address. */
  const [moves, setMoves] = useState(0)
  const change = (next: Partial<Shown>) => setShown((old) => ({ ...old, ...next }))
  useEffect(() => { last = shown }, [shown])

  // Sites for novels have their place at the end of the strip; among novels they are the first.
  const ofGroup = (group: Group | null) => sources.filter(isIn(group)).sort((a, b) => (Number(!!a.novels) - Number(!!b.novels)) * (group === 'novels' ? -1 : 1))
  const strip = ofGroup(shown.group)
  const active = sources.find((source) => source.id === shown.site) ?? null
  const onlyNovels = shown.group === 'novels' && !!active?.alsoNovels

  // Pick the first site when none was chosen yet, or when the one on screen was removed.
  // A site that was just added is not in the list yet: that is not a removal.
  const listed = useRef(new Set<string>())
  useEffect(() => {
    const before = listed.current
    listed.current = new Set(sources.map((source) => source.id))
    if (sources.length > 0 && (!shown.site || (before.has(shown.site) && !listed.current.has(shown.site)))) change({ site: sources[0].id, group: null, query: '' })
  }, [shown.site, sources])

  const search = (query: string, scope: Scope) => {
    change({ query, scope })
    found.search(scope === 'all' ? query : '')
    window.scrollTo(0, 0)
  }
  // Somebody came here with a name to look for. It is looked for once: coming back from a work, the page is as it was left.
  useEffect(() => {
    if (!find || !sources.length) return
    replace({ name: 'sources' })
    search(find, 'all')
  }, [find, sources]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!hasBackend()) return <p className="boot-status">Sources need the desktop app.</p>

  const choose = (site: SourceId) => change({ site, query: '', scope: sources.find((source) => source.id === site)?.hasSearch ? shown.scope : 'all' })
  const groups = GROUPS.filter((group) => sources.some(isIn(group)))
  const everywhere = shown.scope === 'all' && !!shown.query

  return (
    <>
      <div className="sites-top">
        <h2 className="section-title" id="sources-title">Sites</h2>
        <SiteSearch query={shown.query} scope={shown.scope} site={active} onSearch={search} />
      </div>

      {everywhere ? <FoundWorks found={found} sources={sources} reading={reading} onClear={() => search('', 'all')} /> : (
        <>
          {groups.length > 1 && (
            <div className="switcher sites-languages" role="group" aria-label="Which sites">
              {[null, ...groups].map((group) => (
                <button
                  key={group ?? 'all'} type="button" aria-pressed={shown.group === group}
                  onClick={() => {
                    const next = ofGroup(group)
                    if (next.some((source) => source.id === shown.site)) change({ group })
                    else change({ group, site: next[0].id, query: '' })
                  }}
                >{group ? GROUP_NAME[group] : 'All'}</button>
              ))}
            </div>
          )}
          <SiteStrip sources={sources} shown={strip} novels={shown.group === 'novels'} active={shown.site} onChoose={choose} onAdd={() => setAdding('new')} />
          {!shown.query && <NewChapters sources={sources} />}
          {!shown.query && <ReadingRows reading={reading.onSites} sources={sources} />}
          {active && (
            <SiteWorks
              key={`${active.id} ${moves}`} site={active} query={shown.query} onlyNovels={onlyNovels} reading={reading} onClear={() => search('', shown.scope)}
              onMove={(address) => { setLeads(address); setAdding('move') }}
              options={active.added && <SiteMenu key={active.id} site={active} onMove={() => setAdding('move')} onRemoved={() => { forgetSite(active.id); change({ site: null }) }} />}
            />
          )}
        </>
      )}

      <AddSiteDialog
        open={adding !== null}
        moving={adding === 'move' ? active : null}
        address={leads}
        onClose={() => { setAdding(null); setLeads(null) }}
        onAdded={(site) => {
          forgetSite(site.id as SourceId)
          if (adding === 'move' && active) { forgetSite(active.id); moveFollowedSite(active.id, site.baseUrl); setMoves((old) => old + 1) }
          else change({ site: site.id as SourceId, group: null, query: '' })
        }}
      />
    </>
  )
}
