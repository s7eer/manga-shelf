import { useEffect, useState } from 'react'
import type { SourceChapter, SourceId, SourceMangaDetails } from '../../../shared/sources'
import { hasBackend } from '../state/library'
import { useNav } from '../state/nav'
import { useFollow, useSourceList, webImageSrc } from '../state/sources'
import { useSourceDownloads } from '../state/source-downloads'
import { showNotice } from '../components/Notices'
import { SeriesTitle } from '../components/common'

const STATUS_LABEL: Record<SourceMangaDetails['status'], string> = {
  ongoing: 'Ongoing',
  completed: 'Complete',
  unknown: 'Status unknown'
}

/** One work from a web source: cover, details, follow toggle and its chapter list. */
export function SourceMangaView({ sourceId, url }: { sourceId: SourceId; url: string }) {
  const { navigate } = useNav()
  const { isFollowed, follow, unfollow } = useFollow()
  const { sources } = useSourceList()
  const { busyFor } = useSourceDownloads()
  const [details, setDetails] = useState<SourceMangaDetails | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!hasBackend()) return
    let cancelled = false
    setLoading(true)
    setError(null)
    window.mangaShelf
      .sourceManga(sourceId, url)
      .then((result) => {
        if (cancelled) return
        if (result.ok) setDetails(result.value)
        else {
          setDetails(null)
          setError(result.message)
        }
      })
      .catch((cause) => {
        if (cancelled) return
        setDetails(null)
        setError(cause instanceof Error ? cause.message : 'The source could not be reached.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [sourceId, url])

  if (!hasBackend()) return <p className="boot-status">Sources need the desktop app.</p>

  const followed = isFollowed(url)
  const sourceName = sources.find((source) => source.id === sourceId)?.name ?? sourceId

  const toggleFollow = () => {
    if (!details) return
    if (followed) unfollow(url)
    else follow({ sourceId, url, title: details.title, thumbnail: details.thumbnail })
  }

  /**
   * Queue one chapter download. The download folder is chosen once and then
   * remembered; the finished chapter is imported into the library by the
   * existing download watcher.
   */
  const downloadChapter = async (chapter: SourceChapter) => {
    if (!details) return
    try {
      const settings = await window.mangaShelf.getSettings()
      if (!settings.webDownloadFolder) {
        const picked = await window.mangaShelf.pickWebDownloadFolder()
        if (!picked.webDownloadFolder) return // the user cancelled
      }
      const maxRealNumber = details.chapters.reduce((max, item) => Math.max(max, item.number ?? 0), 0)
      await window.mangaShelf.downloadSourceChapter({
        sourceId,
        seriesTitle: details.title,
        chapterTitle: chapter.title,
        chapterUrl: chapter.url,
        number: chapter.number,
        maxRealNumber
      })
      showNotice(`Downloading “${chapter.title}” — it joins your library when it finishes.`)
    } catch (cause) {
      showNotice(cause instanceof Error ? cause.message : 'The chapter could not be downloaded.')
    }
  }

  return (
    <>
      <h1 className="section-title" id="source-manga-title"><SeriesTitle title={details?.title ?? 'Loading…'} /></h1>
      {loading && <p className="boot-status" role="status" aria-live="polite">Loading…</p>}
      {error && !loading && <p className="fatal-text" role="alert">{error}</p>}

      {details && !loading && (
        <>
          <div className="source-detail">
            <span className="source-detail-cover" aria-hidden="true">
              {details.thumbnail && <img src={webImageSrc(details.thumbnail)} alt="" draggable={false} />}
            </span>
            <div className="source-detail-info">
              <p className="micro">From {sourceName}</p>
              <p className="source-detail-meta">
                <span className="tag">{STATUS_LABEL[details.status]}</span>
                {details.author && <span className="tag">Author: {details.author}</span>}
                {details.artist && <span className="tag">Artist: {details.artist}</span>}
                {details.genres.map((genre) => <span key={genre} className="tag">{genre}</span>)}
              </p>
              {details.description && <p className="source-detail-description">{details.description}</p>}
              <div className="source-detail-actions">
                <button
                  type="button"
                  className={followed ? 'reader-control' : 'button'}
                  aria-pressed={followed}
                  onClick={toggleFollow}
                >
                  {followed ? 'Following ✓' : 'Follow'}
                </button>
                <button type="button" className="read-link" onClick={() => window.mangaShelf.openExternal(url)}>
                  Open on the site &#8599;
                </button>
              </div>
            </div>
          </div>

          <section className="source-chapters" aria-labelledby="source-chapters-title">
            <h2 className="eyebrow" id="source-chapters-title">Chapters</h2>
            {details.chapters.length === 0 && <p className="micro">This site lists no chapters for this work.</p>}
            <div className="source-chapter-list">
              {details.chapters.map((chapter) => {
                const busy = busyFor(chapter.url)
                return (
                  <div className="source-chapter" key={chapter.url}>
                    <button
                      type="button"
                      className="source-chapter-open"
                      onClick={() => navigate({
                        name: 'source-reader',
                        sourceId,
                        mangaUrl: url,
                        chapterUrl: chapter.url,
                        page: 1
                      })}
                    >
                      <span className="source-chapter-name">{chapter.title}</span>
                      {chapter.dateText && <span className="source-chapter-date">{chapter.dateText}</span>}
                    </button>
                    <button
                      type="button"
                      className="reader-control small"
                      data-testid="source-download"
                      disabled={busy}
                      title={busy ? 'Downloading…' : 'Download this chapter'}
                      aria-label={busy ? `Downloading ${chapter.title}` : `Download ${chapter.title}`}
                      onClick={() => void downloadChapter(chapter)}
                    >
                      {busy ? '…' : '⬇'}
                    </button>
                  </div>
                )
              })}
            </div>
          </section>
        </>
      )}
    </>
  )
}