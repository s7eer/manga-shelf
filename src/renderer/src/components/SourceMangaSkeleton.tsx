/**
 * Placeholder of the web-source work page while its details load: the panel's
 * shape and a few chapter rows, so the page does not jump when they arrive.
 */
export function SourceMangaSkeleton() {
  return (
    <div className="source-skeleton" role="status" aria-live="polite">
      <section className="source-hero">
        <span className="source-cover skeleton-block" aria-hidden="true" />
        <div className="source-hero-info">
          <span className="skeleton-line is-eyebrow" aria-hidden="true" />
          <h1 className="section-title" id="source-manga-title">
            <span className="sr-only">Loading…</span>
            <span className="skeleton-line is-title" aria-hidden="true" />
          </h1>
          <span className="skeleton-line is-short" aria-hidden="true" />
          <span className="skeleton-line" aria-hidden="true" />
          <span className="skeleton-line" aria-hidden="true" />
          <span className="skeleton-line is-mid" aria-hidden="true" />
          <span className="skeleton-actions" aria-hidden="true">
            <span className="skeleton-block is-button" />
            <span className="skeleton-block is-button" />
          </span>
        </div>
      </section>
      <div className="source-chapters" aria-hidden="true">
        <div className="chapter-head source-chapter-head"><span className="skeleton-line is-heading" /></div>
        <div className="source-chapter-list">
          {Array.from({ length: 10 }, (_, index) => <span key={index} className="skeleton-row"><span className="skeleton-line" /></span>)}
        </div>
      </div>
    </div>
  )
}
