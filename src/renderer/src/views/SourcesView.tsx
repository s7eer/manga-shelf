import { useEffect, useState } from 'react'
import type { SourceId, SourceListing, SourceMangaSummary } from '../../../shared/sources'
import { hasBackend } from '../state/library'
import { useNav } from '../state/nav'
import { useSourceList, webImageSrc } from '../state/sources'
import { pad, SeriesTitle } from '../components/common'

/** One work in the browse grid; opens its page on the site's own source view. */
function SourceCard({ item }: { item: SourceMangaSummary }) {
  const { navigate } = useNav()
  return (
    <button
      type="button"
      className="source-card"
      data-focus-key={`source-${item.sourceId}-${item.url}`}
      onClick={() => navigate({ name: 'source-manga', sourceId: item.sourceId, url: item.url })}
    >
      <span className="source-card-cover" aria-hidden="true">
        {item.thumbnail && <img src={webImageSrc(item.thumbnail)} alt="" draggable={false} loading="lazy" />}
      </span>
      <span className="source-card-info">
        <span className="source-card-name"><SeriesTitle title={item.title} /></span>
        {item.latestChapter && <span className="source-card-meta">{item.latestChapter}</span>}
      </span>
    </button>
  )
}

/**
 * Browse and search the web sources, one site at a time. The catalog of a site
 * is its main listing; a non-empty query switches the same grid to search
 * results (page 1).
 */
export function SourcesView({ initialSourceId }: { initialSourceId?: SourceId }) {
  const { sources } = useSourceList()
  const [activeId, setActiveId] = useState<SourceId | null>(initialSourceId ?? null)
  const [queryInput, setQueryInput] = useState('')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [listing, setListing] = useState<SourceListing | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Pick the first source once the list arrives when none was requested.
  useEffect(() => {
    if (!activeId && sources.length > 0) setActiveId(sources[0].id)
  }, [activeId, sources])

  useEffect(() => {
    if (!hasBackend() || !activeId) return
    let cancelled = false
    setLoading(true)
    setError(null)
    const request = query
      ? window.mangaShelf.searchSource(activeId, query)
      : window.mangaShelf.browseSource(activeId, page)
    request
      .then((result) => {
        if (cancelled) return
        if (result.ok) setListing(result.value)
        else {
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
  }, [activeId, query, page])

  if (!hasBackend()) return <p className="boot-status">Sources need the desktop app.</p>

  const switchSource = (id: SourceId) => {
    setActiveId(id)
    setQueryInput('')
    setQuery('')
    setPage(1)
  }

  return (
    <>
      <h2 className="section-title" id="sources-title">Browse sources</h2>
      <div className="source-tabs">
        <div className="seg" role="group" aria-label="Sources">
          {sources.map((source) => (
            <button
              key={source.id}
              type="button"
              className="reader-control small"
              aria-pressed={source.id === activeId}
              onClick={() => switchSource(source.id)}
            >
              {source.name}
            </button>
          ))}
        </div>
        <form
          className="source-search"
          role="search"
          onSubmit={(event) => {
            event.preventDefault()
            setQuery(queryInput.trim())
            setPage(1)
          }}
        >
          <input
            className="source-search-input"
            type="search"
            value={queryInput}
            placeholder={activeId ? `Search ${sources.find((s) => s.id === activeId)?.name ?? 'the source'}…` : 'Search…'}
            aria-label="Search this source"
            onChange={(event) => setQueryInput(event.target.value)}
          />
        </form>
      </div>

      {query && (
        <div className="source-query-note">
          <span className="micro">Searching for “{query}”</span>
          <button
            type="button"
            className="reader-control small"
            onClick={() => {
              setQueryInput('')
              setQuery('')
              setPage(1)
            }}
          >
            Clear
          </button>
        </div>
      )}

      {loading && <p className="boot-status" role="status" aria-live="polite">Loading…</p>}
      {error && !loading && <p className="fatal-text" role="alert">{error}</p>}

      {listing && !loading && (
        <>
          <div className="source-grid">
            {listing.items.map((item) => (
              <SourceCard key={`${item.sourceId}:${item.url}`} item={item} />
            ))}
            {listing.items.length === 0 && <p className="micro">Nothing found on this page.</p>}
          </div>
          {!query && (
            <div className="source-pager">
              <button
                type="button"
                className="reader-control small"
                disabled={page <= 1}
                onClick={() => setPage((old) => Math.max(1, old - 1))}
              >
                &#8592; Previous
              </button>
              <span className="micro">Page {pad(page)}</span>
              <button
                type="button"
                className="reader-control small"
                disabled={!listing.hasMore}
                onClick={() => setPage((old) => old + 1)}
              >
                Next &#8594;
              </button>
            </div>
          )}
        </>
      )}
    </>
  )
}