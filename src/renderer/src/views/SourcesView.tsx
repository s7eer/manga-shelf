import { useEffect, useRef, useState } from 'react'
import type { SourceId, SourceInfo } from '../../../shared/sources'
import { AddSiteDialog } from '../components/AddSiteDialog'
import { SiteMenu } from '../components/SiteMenu'
import { FoundWorks } from '../sites/FoundWorks'
import { LANGUAGE_NAME } from '../sites/names'
import { useReading } from '../sites/reading'
import { ReadingRows } from '../sites/ReadingRows'
import { SiteSearch, type Scope } from '../sites/SiteSearch'
import { SiteStrip } from '../sites/SiteStrip'
import { SiteWorks } from '../sites/SiteWorks'
import { forgetSite } from '../sites/site-pages'
import { useAllSitesSearch } from '../state/all-sites'
import { hasBackend, useLibrary } from '../state/library'
import { useSourceList } from '../state/sources'

type Language = SourceInfo['language']
const LANGUAGES: Language[] = ['ar', 'en', 'multi']

interface Shown { site: SourceId | null; language: Language | null; query: string; scope: Scope }
/** What was on screen last. Opening a work and coming back lands on the same site and search. */
let last: Shown = { site: null, language: null, query: '', scope: 'all' }

/** Sites: pick one to see what is new on it, or search all of them at once. */
export function SourcesView({ initialSourceId }: { initialSourceId?: SourceId }) {
  const { sources } = useSourceList()
  const { moveFollowedSite } = useLibrary()
  const reading = useReading()
  const found = useAllSitesSearch(sources)
  const [shown, setShown] = useState<Shown>(() => (initialSourceId && initialSourceId !== last.site ? { ...last, site: initialSourceId, language: null, query: '' } : last))
  const [adding, setAdding] = useState<'new' | 'move' | null>(null)
  /** Bumped when a site was moved, so its works are fetched from the new address. */
  const [moves, setMoves] = useState(0)
  const change = (next: Partial<Shown>) => setShown((old) => ({ ...old, ...next }))
  useEffect(() => { last = shown }, [shown])

  const ofLanguage = (language: Language | null) => sources.filter((source) => !language || source.language === language)
  const strip = ofLanguage(shown.language)
  const active = sources.find((source) => source.id === shown.site) ?? null

  // Pick the first site when none was chosen yet, or when the one on screen was removed.
  // A site that was just added is not in the list yet: that is not a removal.
  const listed = useRef(new Set<string>())
  useEffect(() => {
    const before = listed.current
    listed.current = new Set(sources.map((source) => source.id))
    if (sources.length > 0 && (!shown.site || (before.has(shown.site) && !listed.current.has(shown.site)))) change({ site: sources[0].id, language: null, query: '' })
  }, [shown.site, sources])

  if (!hasBackend()) return <p className="boot-status">Sources need the desktop app.</p>

  const search = (query: string, scope: Scope) => {
    change({ query, scope })
    found.search(scope === 'all' ? query : '')
    window.scrollTo(0, 0)
  }
  const choose = (site: SourceId) => change({ site, query: '', scope: sources.find((source) => source.id === site)?.hasSearch ? shown.scope : 'all' })
  const languages = LANGUAGES.filter((language) => sources.some((source) => source.language === language))
  const everywhere = shown.scope === 'all' && !!shown.query

  return (
    <>
      <div className="sites-top">
        <h2 className="section-title" id="sources-title">Sites</h2>
        <SiteSearch query={shown.query} scope={shown.scope} site={active} onSearch={search} />
      </div>

      {everywhere ? <FoundWorks found={found} sources={sources} reading={reading} onClear={() => search('', 'all')} /> : (
        <>
          {languages.length > 1 && (
            <div className="switcher sites-languages" role="group" aria-label="Language">
              {[null, ...languages].map((language) => (
                <button
                  key={language ?? 'all'} type="button" aria-pressed={shown.language === language}
                  onClick={() => {
                    const next = ofLanguage(language)
                    if (next.some((source) => source.id === shown.site)) change({ language })
                    else change({ language, site: next[0].id, query: '' })
                  }}
                >{language ? LANGUAGE_NAME[language] : 'All'}</button>
              ))}
            </div>
          )}
          <SiteStrip sources={sources} shown={strip} active={shown.site} onChoose={choose} onAdd={() => setAdding('new')} />
          {!shown.query && <ReadingRows reading={reading.onSites} sources={sources} />}
          {active && (
            <SiteWorks
              key={`${active.id} ${moves}`} site={active} query={shown.query} reading={reading} onClear={() => search('', shown.scope)}
              options={active.added && <SiteMenu key={active.id} site={active} onMove={() => setAdding('move')} onRemoved={() => { forgetSite(active.id); change({ site: null }) }} />}
            />
          )}
        </>
      )}

      <AddSiteDialog
        open={adding !== null}
        moving={adding === 'move' ? active : null}
        onClose={() => setAdding(null)}
        onAdded={(site) => {
          forgetSite(site.id as SourceId)
          if (adding === 'move' && active) { forgetSite(active.id); moveFollowedSite(active.id, site.baseUrl); setMoves((old) => old + 1) }
          else change({ site: site.id as SourceId, language: null, query: '' })
        }}
      />
    </>
  )
}
