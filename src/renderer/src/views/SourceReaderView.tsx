import { useCallback, useEffect, useState } from 'react'
import type { SourceChapter, SourceId } from '../../../shared/sources'
import { hasBackend } from '../state/library'
import { useNav } from '../state/nav'
import { webImageSrc } from '../state/sources'

interface SourceReaderProps {
  sourceId: SourceId
  mangaUrl: string
  chapterUrl: string
  page: number
}

/** The next chapter after this one, preferring numeric order over list order. */
function nextChapter(chapters: SourceChapter[], currentUrl: string): SourceChapter | null {
  const index = chapters.findIndex((chapter) => chapter.url === currentUrl)
  if (index < 0) return null
  const current = chapters[index]
  if (current.number != null) {
    const candidates = chapters
      .filter((chapter) => chapter.number != null && chapter.number > current.number!)
      .sort((a, b) => a.number! - b.number!)
    if (candidates.length > 0) return candidates[0]
  }
  // Fall back to the site's order: the list is newest-first, so "next" is one earlier in the list.
  return chapters[index - 1] ?? null
}

/** The chapter before this one, same ordering rules as nextChapter. */
function previousChapter(chapters: SourceChapter[], currentUrl: string): SourceChapter | null {
  const index = chapters.findIndex((chapter) => chapter.url === currentUrl)
  if (index < 0) return null
  const current = chapters[index]
  if (current.number != null) {
    const candidates = chapters
      .filter((chapter) => chapter.number != null && chapter.number < current.number!)
      .sort((a, b) => b.number! - a.number!)
    if (candidates.length > 0) return candidates[0]
  }
  return chapters[index + 1] ?? null
}

/**
 * Read one chapter of a web source: its images through the manga://web/ proxy,
 * page by page. The upscaler can later wrap each image element (the seam is the
 * per-page <img> carrying data-page).
 */
export function SourceReaderView({ sourceId, mangaUrl, chapterUrl, page }: SourceReaderProps) {
  const { back, replace, navigate } = useNav()
  const [images, setImages] = useState<string[] | null>(null)
  const [chapters, setChapters] = useState<SourceChapter[] | null>(null)
  const [current, setCurrent] = useState(page)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // The chapter's page images.
  useEffect(() => {
    if (!hasBackend()) return
    let cancelled = false
    setLoading(true)
    setError(null)
    window.mangaShelf
      .sourceChapterPages(sourceId, chapterUrl)
      .then((result) => {
        if (cancelled) return
        if (result.ok) {
          setImages(result.value.images)
          setCurrent(Math.min(Math.max(1, page), Math.max(1, result.value.images.length)))
        } else {
          setImages(null)
          setError(result.message)
        }
      })
      .catch((cause) => {
        if (cancelled) return
        setImages(null)
        setError(cause instanceof Error ? cause.message : 'The source could not be reached.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [sourceId, chapterUrl, page])

  // The work's chapter list, for chapter navigation. The main process caches it briefly,
  // so this is usually free when arriving from the work page.
  useEffect(() => {
    if (!hasBackend()) return
    let cancelled = false
    window.mangaShelf
      .sourceManga(sourceId, mangaUrl)
      .then((result) => {
        if (cancelled) return
        if (result.ok) setChapters(result.value.chapters)
      })
      .catch(() => {
        // Chapter navigation stays hidden; reading still works.
      })
    return () => {
      cancelled = true
    }
  }, [sourceId, mangaUrl])

  const goToPage = useCallback((next: number) => {
    const total = images?.length ?? 0
    if (total === 0) return
    const clamped = Math.min(Math.max(1, next), total)
    setCurrent(clamped)
    replace({ name: 'source-reader', sourceId, mangaUrl, chapterUrl, page: clamped })
  }, [images, replace, sourceId, mangaUrl, chapterUrl])

  // Arrow keys flip pages; ArrowLeft is "next", matching the app's reader.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      if (event.key === 'ArrowLeft') {
        event.preventDefault()
        goToPage(current + 1)
      } else if (event.key === 'ArrowRight') {
        event.preventDefault()
        goToPage(current - 1)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [current, goToPage])

  if (!hasBackend()) return <p className="boot-status">Sources need the desktop app.</p>

  const openChapter = (chapter: SourceChapter) => navigate({
    name: 'source-reader',
    sourceId,
    mangaUrl,
    chapterUrl: chapter.url,
    page: 1
  })
  const currentChapter = chapters?.find((chapter) => chapter.url === chapterUrl)
  const next = chapters ? nextChapter(chapters, chapterUrl) : null
  const previous = chapters ? previousChapter(chapters, chapterUrl) : null
  const total = images?.length ?? 0

  return (
    <>
      <div className="source-reader-bar">
        <button type="button" className="back" id="source-reader-back" onClick={back}>
          <span aria-hidden="true">&#8592;</span> Back
        </button>
        <h1 className="section-title" id="source-reader-title">{currentChapter?.title ?? 'Chapter'}</h1>
        <div className="source-reader-nav">
          {previous && (
            <button type="button" className="reader-control small" onClick={() => openChapter(previous)}>
              &#8592; Previous chapter
            </button>
          )}
          {next && (
            <button type="button" className="reader-control small" onClick={() => openChapter(next)}>
              Next chapter &#8594;
            </button>
          )}
        </div>
      </div>

      {loading && <p className="boot-status" role="status" aria-live="polite">Loading the chapter…</p>}
      {error && !loading && <p className="fatal-text" role="alert">{error}</p>}

      {images && !loading && (
        <>
          <div className="source-reader-stage">
            {/* The upscaler seam: one element per page, addressed by data-page. */}
            <img
              key={current}
              className="source-reader-image"
              data-page={current}
              src={webImageSrc(images[current - 1])}
              alt={`Page ${current} of ${total}`}
              draggable={false}
            />
          </div>
          <div className="source-reader-pager">
            <button
              type="button"
              className="reader-control small"
              disabled={current <= 1}
              onClick={() => goToPage(current - 1)}
            >
              &#8592; Previous page
            </button>
            <span className="micro">Page {current} of {total}</span>
            <button
              type="button"
              className="reader-control small"
              disabled={current >= total}
              onClick={() => goToPage(current + 1)}
            >
              Next page &#8594;
            </button>
          </div>
        </>
      )}
    </>
  )
}