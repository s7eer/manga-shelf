import { useEffect, useLayoutEffect, useRef, useState, type DragEvent } from 'react'
import { chapterRangeLabel } from '../../../shared/volumes'
import { variantLabel } from '../../../shared/scan-rules'
import { UPSCALED_VARIANT_NAME } from '../../../shared/variants'
import { presentError } from '../../../shared/errors'
import { anilistAuthorLine, anilistFacts } from '../../../shared/anilist'
import { hasBackend, readSet, useLibrary, volumesOf } from '../state/library'
import { useUpscaling } from '../state/upscaling'
import { useNav } from '../state/nav'
import { DOOR, play, prefersReducedMotion } from '../state/motion'
import { Cover, plural, SeriesTitle } from '../components/common'
import { showNotice } from '../components/Notices'
import { friendlyMessage } from '../pdf/sources'
import { MissingFolder } from '../components/MissingFolder'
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
  const { library, removeBookmark, setChapterMeta, setCustomCover, missingSeries } = useLibrary()
  const { startChapter, startMany, busyFor } = useUpscaling()
  const [dropping, setDropping] = useState(false)
  const [coverError, setCoverError] = useState('')
  const [upscaleError, setUpscaleError] = useState('')
  const [synopsisOpen, setSynopsisOpen] = useState(false)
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
  const newChapters = new Set(series.newChapters ?? [])
  const customCover = series.customCovers?.[String(volume.number)]

  const applyCover = async (path: string) => {
    setCoverError('')
    try {
      setCustomCover(series.id, volume.number, await window.mangaShelf.importCover(series.id, volume.number, path))
    } catch (e) {
      setCoverError(presentError(e).message)
    }
  }
  const chooseCover = async () => {
    try {
      const path = await window.mangaShelf.pickCoverImage()
      if (path) await applyCover(path)
    } catch (e) {
      setCoverError(presentError(e).message)
    }
  }
  const onCoverDragOver = (event: DragEvent) => {
    if (!hasBackend() || !event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
    setDropping(true)
  }
  const onCoverDrop = (event: DragEvent) => {
    event.preventDefault()
    setDropping(false)
    const file = event.dataTransfer.files[0]
    if (file) void applyCover(window.mangaShelf.pathForFile(file))
  }
  const progress = library.progress[series.id]
  const bookmark = progress && volume.chapters.some((c) => c.key === progress.chapterKey) ? progress : null
  const readCount = volume.chapters.filter((c) => read.has(c.key)).length

  const chapterOrder = new Map(volume.chapters.map((chapter, index) => [chapter.key, index]))
  const volumeBookmarks = [...(library.bookmarks[series.id] ?? [])]
    .filter((entry) => chapterOrder.has(entry.chapterKey))
    .sort((a, b) => ((chapterOrder.get(a.chapterKey) ?? 0) - (chapterOrder.get(b.chapterKey) ?? 0)) || a.page - b.page)

  const openChapter = (chapterKey: string, page: number, variant: string | null, focusKey: string) =>
    navigate({ name: 'reader', seriesId: series.id, chapterKey, page, variant }, { focusKey })

  const upscaleChapter = async (chapterKey: string) => {
    setUpscaleError('')
    try {
      const job = await startChapter(series.id, chapterKey)
      showNotice(`Upscaling queued: ${job.chapterLabel}`)
    } catch (error) {
      setUpscaleError(friendlyMessage(error))
    }
  }

  const upscaleVolume = async () => {
    setUpscaleError('')
    const todo = volume.chapters
      .filter((chapter) => !chapter.variants.some((variant) => variant.name === UPSCALED_VARIANT_NAME))
      .map((chapter) => chapter.key)
    if (!todo.length) {
      showNotice('Every chapter in this volume already has an upscaled edition.')
      return
    }
    try {
      await startMany(series.id, todo)
    } catch (error) {
      setUpscaleError(friendlyMessage(error))
    }
  }

  return (
    <>
      {missingSeries.has(series.id) && <MissingFolder series={series} />}
      <div className="detail-layout">
      <div
        className={`book-display${dropping ? ' is-dropping' : ''}`}
        id="book-display"
        onDragOver={onCoverDragOver}
        onDragLeave={() => setDropping(false)}
        onDrop={onCoverDrop}
      >
        <Cover ref={coverRef} series={series} volume={volume} kind="detail" lazy={false} />
        {hasBackend() && (
          <div className="cover-tools">
            <button type="button" className="reader-control small" onClick={chooseCover} data-focus-key="choose-cover">Choose cover image&#8230;</button>
            {customCover && <button type="button" className="reader-control small" onClick={() => setCustomCover(series.id, volume.number, null)}>Use page 1</button>}
          </div>
        )}
        {coverError && <p className="dialog-error" role="alert">{coverError}</p>}
      </div>
      <div className="detail-panel" ref={panelRef}>
        <p className="eyebrow" id="detail-series"><SeriesTitle title={series.title} /></p>
        <h1 className="section-title" id="detail-title">Volume {volume.number}</h1>
        <p className="detail-sub" id="detail-sub">{chapterRangeLabel(volume)}</p>
        <div className="detail-actions">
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
          {hasBackend() && (
            <details className="more-menu" id="detail-more">
              <summary className="reader-control" data-focus-key="detail-more">More</summary>
              <div className="more-items">
                <button
                  type="button"
                  className="reader-control"
                  id="upscale-volume"
                  data-focus-key="upscale-volume"
                  onClick={(event) => {
                    event.currentTarget.closest('details')?.removeAttribute('open')
                    void upscaleVolume()
                  }}
                  title="Upscale every chapter in this volume into a separate edition"
                >
                  Upscale whole volume (slow)
                </button>
                <p className="more-note">
                  Makes a separate upscaled copy that takes minutes per chapter. For sharper pages right away, turn on Enhance in the reader.
                </p>
              </div>
            </details>
          )}
        </div>
        {upscaleError && <p className="dialog-error" role="alert" data-testid="upscale-error">{upscaleError}</p>}
        {series.anilist && (() => {
          const info = series.anilist
          const description = info.description ?? ''
          const short = description.length > 300 ? `${description.slice(0, 300).trimEnd()}…` : description
          const facts = anilistFacts(info)
          const author = anilistAuthorLine(info)
          return (
            <section className="anilist-info" aria-labelledby="anilist-info-title" data-testid="anilist-info">
              <div className="anilist-head">
                <h2 id="anilist-info-title">About</h2>
                <span className="micro">AniList</span>
              </div>
              {author && <p className="anilist-author" data-testid="anilist-author">{author}</p>}
              {facts.length > 0 && <p className="micro anilist-facts" data-testid="anilist-facts">{facts.join(' · ')}</p>}
              {description && (
                <p className="anilist-synopsis" data-testid="anilist-synopsis">
                  {synopsisOpen ? description : short}
                </p>
              )}
              {description.length > 300 && (
                <button type="button" className="link-button" data-testid="anilist-more"
                  aria-expanded={synopsisOpen} onClick={() => setSynopsisOpen((open) => !open)}>
                  {synopsisOpen ? 'Less' : 'More'}
                </button>
              )}
              {info.genres.length > 0 && (
                <ul className="anilist-genres" aria-label="Genres" data-testid="anilist-genres">
                  {info.genres.slice(0, 6).map((genre) => <li key={genre} className="anilist-chip">{genre}</li>)}
                </ul>
              )}
              {hasBackend() && (
                <button type="button" className="link-button anilist-link" data-testid="anilist-link"
                  onClick={() => window.mangaShelf.openExternal(info.siteUrl)}>
                  Open on AniList
                </button>
              )}
            </section>
          )
        })()}
        <div className="chapter-head">
          <h2>Chapters</h2>
          <span className="micro">{plural(volume.chapters.length, 'chapter')} &#183; {readCount} read</span>
        </div>
        <ol className="chapters" id="chapters">
          {volume.chapters.map((chapter) => {
            const active = bookmark?.chapterKey === chapter.key
            const isRead = read.has(chapter.key)
            const isNew = newChapters.has(chapter.key)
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
                    {isNew && <b className="chapter-new" data-testid={`chapter-new-${chapter.key}`}>New</b>}
                    {isRead && <b className="chapter-check" aria-hidden="true">&#10003;</b>}
                  </span>
                  <span className="chapter-end" aria-hidden="true">
                    {chapter.pageCount ? <span className="chapter-pages">{chapter.pageCount} pp</span> : null}
                    <span className="chapter-go">{active ? 'Resume →' : '→'}</span>
                  </span>
                </button>
                {hasBackend() && (
                  <button
                    type="button"
                    className="chapter-upscale"
                    data-testid={`upscale-chapter-${chapter.key}`}
                    data-focus-key={`${focusKey}-upscale`}
                    aria-label={`Upscale ${chapter.label}`}
                    disabled={busyFor(series.id, chapter.key)}
                    onClick={() => void upscaleChapter(chapter.key)}
                  >
                    {busyFor(series.id, chapter.key)
                      ? 'Upscaling…'
                      : chapter.variants.some((variant) => variant.name === UPSCALED_VARIANT_NAME) ? 'Upscale again' : 'Upscale'}
                  </button>
                )}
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
    </>
  )
}
