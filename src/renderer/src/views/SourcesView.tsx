import { useEffect, useState } from 'react'
import type { SourceId, SourceInfo, SourceListing, SourceMangaSummary } from '../../../shared/sources'
import { hasBackend } from '../state/library'
import { useNav } from '../state/nav'
import { useSourceList, webImageSrc } from '../state/sources'
import { pad, SeriesTitle } from '../components/common'

/** Works per catalog page on every source; the loading skeleton shows the same count. */
const PAGE_SIZE = 20
/** A remembered listing older than this is fetched again instead of being shown as-is. */
const MEMORY_TTL_MS = 10 * 60 * 1000

const LANGUAGE_LABEL: Record<SourceInfo['language'], string> = { ar: 'Arabic', en: 'English', multi: 'Multi-language' }
const LANGUAGE_MARK: Record<SourceInfo['language'], string> = { ar: 'AR', en: 'EN', multi: 'ALL' }

/**
 * What the view showed last. Opening a work and coming back lands on the same
 * source, page and scroll position instead of the first source's first page.
 */
interface BrowseMemory {
  sourceId: SourceId
  query: string
  page: number
  listing: SourceListing | null
  at: number
}
let memory: BrowseMemory | null = null

const remembered = (sourceId: SourceId | null, query: string, page: number): SourceListing | null =>
  memory && memory.sourceId === sourceId && memory.query === query && memory.page === page &&
  Date.now() - memory.at < MEMORY_TTL_MS
    ? memory.listing
    : null

/** "3asq — العاشق" is shown as a Latin name with its Arabic name beside the language. */
function splitName(name: string): { main: string; local: string | null } {
  const [main, local] = name.split(' — ')
  return { main: main.trim(), local: local?.trim() || null }
}

/** One work in the browse grid; opens its page on the site's own source view. */
function SourceCard({ item }: { item: SourceMangaSummary }) {
  const { navigate } = useNav()
  const [broken, setBroken] = useState(false)
  return (
    <button
      type="button"
      className="source-card"
      data-focus-key={`source-${item.sourceId}-${item.url}`}
      onClick={() => navigate({ name: 'source-manga', sourceId: item.sourceId, url: item.url })}
    >
      <span className="source-card-cover" aria-hidden="true">
        {item.thumbnail && !broken
          ? <img src={webImageSrc(item.thumbnail)} alt="" draggable={false} loading="lazy" onError={() => setBroken(true)} />
          : <span className="source-card-blank">{item.title.trim().charAt(0).toUpperCase()}</span>}
      </span>
      <span className="source-card-info">
        <span className="source-card-name" dir="auto"><SeriesTitle title={item.title} /></span>
        {item.latestChapter && <span className="source-card-meta" dir="auto">{item.latestChapter}</span>}
      </span>
    </button>
  )
}

/**
 * Placeholders with the grid's own shape, shown while a page loads. They are not
 * `.source-card`s, so nothing mistakes them for works that can be opened.
 */
function SkeletonGrid() {
  return (
    <div className="source-grid is-loading" role="status" aria-live="polite" aria-label="Loading">
      {Array.from({ length: PAGE_SIZE }, (_, index) => (
        <span className="source-skeleton" key={index} aria-hidden="true">
          <span className="source-skeleton-cover" />
          <span className="source-skeleton-line" />
          <span className="source-skeleton-line is-short" />
        </span>
      ))}
    </div>
  )
}

/**
 * Browse and search the web sources, one site at a time. The catalog of a site
 * is its main listing; a non-empty query switches the same grid to search
 * results (page 1).
 */
export function SourcesView({ initialSourceId }: { initialSourceId?: SourceId }) {
  const { sources } = useSourceList()
  const resume = memory && (!initialSourceId || initialSourceId === memory.sourceId) ? memory : null
  const [activeId, setActiveId] = useState<SourceId | null>(initialSourceId ?? resume?.sourceId ?? null)
  const [queryInput, setQueryInput] = useState(resume?.query ?? '')
  const [query, setQuery] = useState(resume?.query ?? '')
  const [page, setPage] = useState(resume?.page ?? 1)
  const [listing, setListing] = useState<SourceListing | null>(() => (resume ? remembered(resume.sourceId, resume.query, resume.page) : null))
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** Bumped by "Try again" to repeat the last request. */
  const [attempt, setAttempt] = useState(0)

  // Pick the first source once the list arrives when none was requested.
  useEffect(() => {
    if (!activeId && sources.length > 0) setActiveId(sources[0].id)
  }, [activeId, sources])

  useEffect(() => {
    if (!hasBackend() || !activeId) return
    const known = attempt === 0 ? remembered(activeId, query, page) : null
    if (known) {
      setListing(known)
      setLoading(false)
      setError(null)
      return
    }
    let cancelled = false
    setLoading(true)
    setError(null)
    const request = query
      ? window.mangaShelf.searchSource(activeId, query)
      : window.mangaShelf.browseSource(activeId, page)
    request
      .then((result) => {
        if (cancelled) return
        if (result.ok) {
          setListing(result.value)
          memory = { sourceId: activeId, query, page, listing: result.value, at: Date.now() }
        } else {
          setListing(null)
          setError(result.message)
        }
      })
      .catch((cause) => {
        if (cancelled) return
        setListing(null)
        setError(cause instanceof Error ? cause.message : 'The source could not be reached.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [activeId, query, page, attempt])

  if (!hasBackend()) return <p className="boot-status">Sources need the desktop app.</p>

  const active = sources.find((source) => source.id === activeId) ?? null
  const activeName = active ? splitName(active.name).main : 'the source'

  const show = (next: { sourceId?: SourceId; query?: string; page?: number }) => {
    if (next.sourceId) setActiveId(next.sourceId)
    if (next.query !== undefined) {
      setQuery(next.query)
      setQueryInput(next.query)
    }
    setPage(next.page ?? 1)
    setAttempt(0)
    window.scrollTo(0, 0)
  }

  return (
    <>
      <div className="browse-head">
        <p className="eyebrow">Web sources</p>
        <h2 className="section-title" id="sources-title">Browse</h2>
      </div>

      <div className="source-tabs" role="group" aria-label="Sources">
        {sources.map((source) => {
          const name = splitName(source.name)
          return (
            <button
              key={source.id}
              type="button"
              className="source-tab"
              data-testid="source-tab"
              aria-pressed={source.id === activeId}
              onClick={() => { if (source.id !== activeId) show({ sourceId: source.id, query: '' }) }}
            >
              <span className="source-tab-mark" aria-hidden="true">{LANGUAGE_MARK[source.language]}</span>
              <span className="source-tab-text">
                <span className="source-tab-name">{name.main}</span>
                <span className="source-tab-sub">
                  {LANGUAGE_LABEL[source.language]}
                  {name.local && <> &#183; <bdi className="script-rtl">{name.local}</bdi></>}
                </span>
              </span>
            </button>
          )
        })}
      </div>

      <div className="source-toolbar">
        <form
          className="source-search"
          role="search"
          onSubmit={(event) => {
            event.preventDefault()
            show({ query: queryInput.trim() })
          }}
        >
          <svg className="source-search-icon" viewBox="0 0 20 20" aria-hidden="true">
            <circle cx="8.5" cy="8.5" r="5.5" />
            <path d="m13 13 4.5 4.5" />
          </svg>
          <input
            className="source-search-input"
            type="search"
            dir="auto"
            value={queryInput}
            disabled={active ? !active.hasSearch : false}
            placeholder={active && !active.hasSearch ? `${activeName} has no search` : `Search ${activeName}…`}
            aria-label={`Search ${activeName}`}
            onChange={(event) => setQueryInput(event.target.value)}
          />
          {queryInput && (
            <button type="button" className="source-search-clear" aria-label="Clear search" onClick={() => show({ query: '' })}>
              &#215;
            </button>
          )}
        </form>
        <p className="micro source-toolbar-note" data-testid="source-toolbar-note">
          {query
            ? <>Results for <span className="source-toolbar-query" dir="auto">“{query}”</span></>
            : <>Latest updates &#183; Page {pad(page)}</>}
        </p>
      </div>

      {loading && <SkeletonGrid />}

      {error && !loading && (
        <div className="source-state" role="alert">
          <p className="source-state-title">{activeName} didn’t answer</p>
          <p className="source-state-text">{error}</p>
          <button type="button" className="reader-control" onClick={() => setAttempt((old) => old + 1)}>Try again</button>
        </div>
      )}

      {listing && !loading && !error && listing.items.length === 0 && (
        <div className="source-state">
          <p className="source-state-title">{query ? 'Nothing matched' : 'Nothing on this page'}</p>
          <p className="source-state-text">
            {query ? `${activeName} has no work titled like “${query}”. Try another spelling.` : 'This page of the catalog is empty.'}
          </p>
          {query && <button type="button" className="reader-control" onClick={() => show({ query: '' })}>Back to latest updates</button>}
        </div>
      )}

      {listing && !loading && !error && listing.items.length > 0 && (
        <>
          <div className="source-grid">
            {listing.items.map((item) => (
              <SourceCard key={`${item.sourceId}:${item.url}`} item={item} />
            ))}
          </div>
          {!query && (page > 1 || listing.hasMore) && (
            <div className="source-pager">
              <button type="button" className="reader-control" disabled={page <= 1} onClick={() => show({ page: Math.max(1, page - 1) })}>
                <span aria-hidden="true">&#8592;</span> Previous
              </button>
              <span className="micro">Page {pad(page)}</span>
              <button type="button" className="reader-control" disabled={!listing.hasMore} onClick={() => show({ page: page + 1 })}>
                Next <span aria-hidden="true">&#8594;</span>
              </button>
            </div>
          )}
        </>
      )}
    </>
  )
}
