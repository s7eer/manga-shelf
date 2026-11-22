import { useEffect, useLayoutEffect, useRef } from 'react'
import { chapterRangeLabel } from '../../../shared/volumes'
import { variantLabel } from '../../../shared/scan-rules'
import { readSet, useLibrary, volumesOf } from '../state/library'
import { useNav } from '../state/nav'
import { DOOR, play, prefersReducedMotion } from '../state/motion'
import { Cover, plural, SeriesTitle } from '../components/common'
import { queueMetadataScan } from '../pdf/metadataScanner'

/** The prototype's book flight: the cover flies out of the spine and swings open. */
function animateBook(source: DOMRect, target: HTMLElement, panel: HTMLElement | null) {
  const end = target.getBoundingClientRect()
  if (!source.width || !end.width || !end.height) return
  const prop = target.cloneNode(true) as HTMLElement
  const shape = target.offsetWidth
  Object.assign(prop.style, {
    position: 'fixed', width: `${shape}px`, height: `${target.offsetHeight}px`,
    left: `${end.left}px`, top: `${end.top}px`, margin: '0',
    zIndex: '5', pointerEvents: 'none', transformOrigin: 'left top'
  })
  prop.setAttribute('aria-hidden', 'true')
  document.getElementById('scene')?.append(prop)
  const x = source.left - end.left
  const y = source.top - end.top
  const scale = source.height / end.height
  const width = source.width / shape
  const start = `translate(${x}px, ${y}px) scale(${width * 2.5},${scale}) rotateY(-68deg)`
  const pull = `translate(${x * 0.7}px, ${y * 0.77 - 22}px) scale(.74) rotateY(-49deg)`
  const timing = { ...DOOR, duration: 525 }
  const flight = play(prop, [
    { transform: start, opacity: 0.68 },
    { transform: pull, offset: 0.3 },
    { transform: 'translate(0,0) scale(1) rotateY(-7deg)' }
  ], timing)
  play(target, [{ opacity: 0 }, { opacity: 0, offset: 0.99 }, { opacity: 1 }], timing)
  if (panel) play(panel, [{ opacity: 0.3, transform: 'translateX(12px)' }, { opacity: 1, transform: 'none' }], timing)
  const remove = () => prop.remove()
  flight.finished.then(remove, remove)
}

export function DetailView({ seriesId, volumeNumber }: { seriesId: string; volumeNumber: number }) {
  const { library, removeBookmark, setChapterMeta } = useLibrary()
  const { navigate, transition } = useNav()
  const coverRef = useRef<HTMLElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const series = library.series.find((s) => s.id === seriesId)
  const volume = series ? volumesOf(series).find((v) => v.number === volumeNumber) : undefined

  // Fill in page counts and wide pages for this volume in the background (deduped, pauses while pages render).
  useEffect(() => {
    if (!series || !volume) return
    queueMetadataScan(series, volume.chapters, (chapterKey, variant, meta) => setChapterMeta(series.id, chapterKey, variant, meta))
  }, [series, volume?.number, setChapterMeta]) // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    if (!transition || transition.back || !transition.source || prefersReducedMotion() || !coverRef.current) return
    animateBook(transition.source, coverRef.current, panelRef.current)
    // Run once per arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!series || !volume) return <p className="micro">This volume is no longer available.</p>

  const read = readSet(library, series.id)
  const progress = library.progress[series.id]
  const bookmark = progress && volume.chapters.some((c) => c.key === progress.chapterKey) ? progress : null
  const readCount = volume.chapters.filter((c) => read.has(c.key)).length

  const chapterOrder = new Map(volume.chapters.map((chapter, index) => [chapter.key, index]))
  const volumeBookmarks = [...(library.bookmarks[series.id] ?? [])]
    .filter((entry) => chapterOrder.has(entry.chapterKey))
    .sort((a, b) => ((chapterOrder.get(a.chapterKey) ?? 0) - (chapterOrder.get(b.chapterKey) ?? 0)) || a.page - b.page)

  const openChapter = (chapterKey: string, page: number, variant: string | null, focusKey: string) =>
    navigate({ name: 'reader', seriesId: series.id, chapterKey, page, variant }, { focusKey })

  return (
    <div className="detail-layout">
      <div className="book-display" id="book-display">
        <Cover ref={coverRef} series={series} volume={volume} kind="detail" lazy={false} />
      </div>
      <div className="detail-panel" ref={panelRef}>
        <p className="eyebrow" id="detail-series"><SeriesTitle title={series.title} /></p>
        <h1 className="section-title" id="detail-title">Volume {volume.number}</h1>
        <p className="detail-sub" id="detail-sub">{chapterRangeLabel(volume)}</p>
        <button
          type="button"
          className="button"
          id="read"
          data-focus-key="read"
          onClick={() => bookmark
            ? openChapter(bookmark.chapterKey, bookmark.page, bookmark.variant, 'read')
            : openChapter(volume.chapters[0].key, 1, null, 'read')}
        >
          {bookmark ? 'Read · Resume' : 'Read'} <span aria-hidden="true">&#8594;</span>
        </button>
        <div className="chapter-head">
          <h2>Chapters</h2>
          <span className="micro">{plural(volume.chapters.length, 'chapter')} &#183; {readCount} read</span>
        </div>
        <ol className="chapters" id="chapters">
          {volume.chapters.map((chapter) => {
            const active = bookmark?.chapterKey === chapter.key
            const isRead = read.has(chapter.key)
            const focusKey = `chapter-${chapter.key}`
            return (
              <li key={chapter.key} className="chapter-row">
                <button
                  type="button"
                  className="chapter-button"
                  data-chapter={chapter.key}
                  data-focus-key={focusKey}
                  aria-label={`${chapter.label}${chapter.pageCount ? `, ${chapter.pageCount} pages` : ''}${isRead ? ', read' : ''}${active ? ', resume here' : ''}`}
                  onClick={() => openChapter(chapter.key, active ? bookmark!.page : 1, active ? bookmark!.variant : (series.preferredVariants?.[chapter.key] ?? null), focusKey)}
                >
                  <span className="chapter-label">
                    {chapter.label}
                    {isRead && <b className="chapter-check" aria-hidden="true">&#10003;</b>}
                  </span>
                  <span className="chapter-end" aria-hidden="true">
                    {chapter.pageCount ? <span className="chapter-pages">{chapter.pageCount} pp</span> : null}
                    <span className="chapter-go">{active ? 'Resume →' : '→'}</span>
                  </span>
                </button>
                {chapter.variants.map((variant) => (
                  <button
                    key={variant.name}
                    type="button"
                    className="chapter-variant"
                    data-focus-key={`${focusKey}-${variant.name}`}
                    aria-label={`${chapter.label}, ${variantLabel(variant.name)} version`}
                    onClick={() => openChapter(chapter.key, active && bookmark!.variant === variant.name ? bookmark!.page : 1, variant.name, `${focusKey}-${variant.name}`)}
                  >
                    {variantLabel(variant.name)}
                  </button>
                ))}
              </li>
            )
          })}
        </ol>
        {volumeBookmarks.length > 0 && (
          <section aria-labelledby="bookmarks-heading">
            <div className="chapter-head">
              <h2 id="bookmarks-heading">Bookmarks</h2>
              <span className="micro">{plural(volumeBookmarks.length, 'bookmark')}</span>
            </div>
            <ol className="chapters bookmarks" id="bookmarks">
              {volumeBookmarks.map((entry) => {
                const index = chapterOrder.get(entry.chapterKey)
                if (index === undefined) return null
                const chapter = volume.chapters[index]
                const variantName = entry.variant ? variantLabel(entry.variant) : null
                const focusKey = `bookmark-${entry.id}`
                return (
                  <li key={entry.id} className="chapter-row">
                    <button
                      type="button"
                      className="chapter-button"
                      data-focus-key={focusKey}
                      aria-label={`${chapter.label}, page ${entry.page}${variantName ? `, ${variantName} edition` : ''}`}
                      onClick={() => openChapter(entry.chapterKey, entry.page, entry.variant, focusKey)}
                    >
                      <span className="chapter-label">
                        {chapter.label} &#183; Page {entry.page}{variantName ? ` · ${variantName}` : ''}
                      </span>
                      <span className="chapter-end" aria-hidden="true"><span className="chapter-go">&#8594;</span></span>
                    </button>
                    <button
                      type="button"
                      className="bookmark-remove"
                      aria-label={`Remove bookmark for ${chapter.label}, page ${entry.page}`}
                      data-focus-key={`bookmark-remove-${entry.id}`}
                      onClick={() => removeBookmark(series.id, entry.id)}
                    >
                      &#215;
                    </button>
                  </li>
                )
              })}
            </ol>
          </section>
        )}
      </div>
    </div>
  )
}
