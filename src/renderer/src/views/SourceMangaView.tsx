import { useCallback, useEffect, useMemo, useState } from 'react'
import type { SourceChapter, SourceId, SourceMangaDetails } from '../../../shared/sources'
import { hasBackend } from '../state/library'
import { useNav } from '../state/nav'
import { useFollow, useSourceList } from '../state/sources'
import { SourceMangaHeader } from '../components/SourceMangaHeader'
import { SourceMangaChapters } from '../components/SourceMangaChapters'
import { SourceMangaDownloadAll } from '../components/SourceMangaDownloadAll'
import { SourceMangaSkeleton } from '../components/SourceMangaSkeleton'
import { useQueueChapters } from '../components/SourceMangaDownloads'
import { oldestFirst } from '../components/SourceMangaOrder'
import { OtherSites } from '../components/OtherSites'

/** One work from a web source: details panel, follow toggle and its chapter list. */
export function SourceMangaView({ sourceId, url }: { sourceId: SourceId; url: string }) {
  const { navigate } = useNav()
  const { isFollowed, follow, unfollow } = useFollow()
  const { sources } = useSourceList()
  const [details, setDetails] = useState<SourceMangaDetails | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const { downloadOne, downloadMany } = useQueueChapters(sourceId, details)
  const ascending = useMemo(() => (details ? oldestFirst(details.chapters) : []), [details])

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
  }, [sourceId, url, attempt])

  const openChapter = useCallback((chapter: SourceChapter) => {
    navigate({ name: 'source-reader', sourceId, mangaUrl: url, chapterUrl: chapter.url, page: 1 })
  }, [navigate, sourceId, url])

  if (!hasBackend()) return <p className="boot-status">Sources need the desktop app.</p>
  if (loading) return <SourceMangaSkeleton />

  if (error || !details) {
    return (
      <>
        <h1 className="sr-only" id="source-manga-title">This work could not be opened</h1>
        <div className="source-state" role="alert">
          <p className="source-state-title">This work could not be opened</p>
          <p className="source-state-text">{error ?? 'The site sent nothing back.'}</p>
          <button type="button" className="reader-control" onClick={() => setAttempt((value) => value + 1)}>Try again</button>
        </div>
      </>
    )
  }

  const followed = isFollowed(url)
  const source = sources.find((item) => item.id === sourceId) ?? null
  const first = ascending[0] ?? null

  const toggleFollow = () => {
    if (followed) unfollow(url)
    else follow({ sourceId, url, title: details.title, thumbnail: details.thumbnail })
  }

  return (
    <div className="source-work" key={url}>
      <SourceMangaHeader
        details={details}
        source={source}
        sourceName={source?.name ?? sourceId}
        actions={(
          <>
            <button
              type="button"
              className={`reader-control source-follow${followed ? ' is-following' : ''}`}
              aria-pressed={followed}
              title={followed ? 'Stop following this work' : 'Show this work under “Currently following” in the library'}
              onClick={toggleFollow}
            >
              <span className="source-follow-icon" aria-hidden="true">{followed ? '✓' : '+'}</span>
              {followed ? 'Following' : 'Follow'}
            </button>
            {first && (
              <button type="button" className="button" onClick={() => openChapter(first)}>
                {first.number !== null ? `Read chapter ${first.number}` : 'Start reading'} <span aria-hidden="true">&#8594;</span>
              </button>
            )}
            <SourceMangaDownloadAll ascending={ascending} downloadMany={downloadMany} />
            <a className="reader-control" href={url} target="_blank" rel="noreferrer">
              Open on the site <span aria-hidden="true">&#8599;</span>
            </a>
            <OtherSites sourceId={sourceId} title={details.title} chapter={null} />
          </>
        )}
      />
      <SourceMangaChapters ascending={ascending} onOpen={openChapter} onDownload={downloadOne} />
    </div>
  )
}
