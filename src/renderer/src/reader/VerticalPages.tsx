import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode, type Ref, type RefObject } from 'react'
import type { FitMode } from '../../../shared/types'
import { peekPageSize, type PageSize } from '../pdf/renderer'
import { prefersReducedMotion } from '../state/motion'
import { DEFAULT_SIZE, verticalBox } from './layout'
import { PageCanvas } from './PageCanvas'
import { EnhancedLayer } from './EnhancedLayer'
import type { ChapterInfo } from './useChapter'

export interface VerticalApi {
  go(direction: 1 | -1): void
  goTo(page: number): void
}

interface Props {
  /** The chapter: its identity (url), page count and wide pages. */
  info: Pick<ChapterInfo, 'url' | 'pageCount' | 'wide'>
  sizeTick: number
  available: { width: number; height: number }
  fit: FitMode
  zoom: number
  retryToken: number
  startPage: number
  viewport: RefObject<HTMLDivElement | null>
  apiRef: Ref<VerticalApi>
  nextLabel: string | null
  onPage(page: number): void
  onLastPageSeen(): void
  onNextChapter(): void
  onPreviousChapter(): void
  onPageError(error: unknown): void
  /** Lay enhanced copies over the pages ("Enhance while reading"). */
  enhance?: boolean
  /** Laid over a page of a library chapter (its translation). */
  overlay?(page: number): ReactNode
  /** Shown at the end when there is no next chapter. */
  lastNote?: string
  /** A page's known size; defaults to the PDF/archive size cache. */
  sizeOf?: (page: number) => PageSize | undefined
  /** What a page box shows when it is near the viewport; defaults to its canvas plus enhanced copy. */
  renderPage?: (page: number, box: { width: number; height: number }, priority: number) => ReactNode
}

/** Top of an element in the scroller's content coordinates (rather than page-relative `offsetTop`). */
function contentTop(rootTop: number, scrollTop: number, element: Element): number {
  return element.getBoundingClientRect().top - rootTop + scrollTop
}

/** Continuous vertical scroll; only pages near the viewport are rendered. */
export function VerticalPages({ info, sizeTick, available, fit, zoom, retryToken, startPage, viewport, apiRef, nextLabel, onPage, onLastPageSeen, onNextChapter, onPreviousChapter, onPageError, enhance = false, overlay, lastNote = 'You reached the end of the series.', sizeOf: sizeOfProp, renderPage }: Props) {
  const [near, setNear] = useState<Set<number>>(() => new Set([startPage]))
  const items = useRef(new Map<number, HTMLDivElement>())
  const offsets = useRef(new Map<number, number>())
  const endRef = useRef<HTMLDivElement>(null)
  const current = useRef(startPage)
  const pages = Array.from({ length: info.pageCount }, (_, i) => i + 1)
  const sizeOf = sizeOfProp ?? ((page: number) => peekPageSize(info.url, page))
  const fallback = sizeOf(1) ?? DEFAULT_SIZE
  void sizeTick

  const scrollToElement = (element: Element | null | undefined) => {
    const root = viewport.current
    if (!root || !(element instanceof HTMLElement)) return
    // Smooth scrolling would be cancelled by the size-anchoring correction mid-flight.
    // Use it only once every page size is known, when no boxes can resize under us.
    const complete = pages.every((page) => !!sizeOf(page))
    const behavior = prefersReducedMotion() || !complete ? 'auto' : 'smooth'
    const top = contentTop(root.getBoundingClientRect().top, root.scrollTop, element)
    root.scrollTo({ top: top - 8, behavior })
  }

  useImperativeHandle(apiRef, () => ({
    go(direction) {
      const root = viewport.current
      if (!root) return
      const atEnd = root.scrollTop + root.clientHeight >= root.scrollHeight - 4
      if (direction > 0 && (atEnd || current.current > info.pageCount)) { onNextChapter(); return }
      if (direction < 0 && (root.scrollTop <= 0 || current.current <= 1)) { onPreviousChapter(); return }
      const target = current.current + direction
      if (target > info.pageCount) scrollToElement(endRef.current)
      else scrollToElement(items.current.get(Math.max(1, target)))
    },
    goTo(page) {
      scrollToElement(items.current.get(Math.min(info.pageCount, Math.max(1, page))))
    }
  }))

  // Start at the requested page.
  useLayoutEffect(() => {
    const element = items.current.get(startPage)
    const root = viewport.current
    if (root && element) {
      root.scrollTop = contentTop(root.getBoundingClientRect().top, root.scrollTop, element) - 8
    }
    current.current = startPage
    offsets.current.clear()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info.url])

  // Placeholder boxes grow to the real page size as it arrives. Keep the page the
  // reader is looking at fixed: remember each page's offset, and when a resize batch
  // changes the anchor page's offset, move the scroll position by the same amount.
  // The browser's own anchoring is switched off for this container (styles/polish.css)
  // so one change is never corrected twice.
  useLayoutEffect(() => {
    const root = viewport.current
    if (!root) return
    const remember = () => {
      const top = root.getBoundingClientRect().top
      const scrollTop = root.scrollTop
      for (const [page, element] of items.current) offsets.current.set(page, contentTop(top, scrollTop, element))
      if (endRef.current) offsets.current.set(info.pageCount + 1, contentTop(top, scrollTop, endRef.current))
    }
    const observer = new ResizeObserver(() => {
      const page = current.current
      const anchor = page > info.pageCount ? endRef.current : items.current.get(page)
      const known = offsets.current.get(page)
      const top = anchor ? contentTop(root.getBoundingClientRect().top, root.scrollTop, anchor) : 0
      if (anchor && known !== undefined && top !== known) root.scrollTop += top - known
      remember()
    })
    for (const element of items.current.values()) observer.observe(element)
    if (endRef.current) observer.observe(endRef.current)
    return () => observer.disconnect()
  }, [viewport, info.url, info.pageCount])

  useEffect(() => {
    const root = viewport.current
    if (!root) return
    const observer = new IntersectionObserver((entries) => {
      setNear((old) => {
        const next = new Set(old)
        for (const entry of entries) {
          const page = Number((entry.target as HTMLElement).dataset.page)
          if (entry.isIntersecting) next.add(page)
          else next.delete(page)
        }
        return next
      })
    }, { root, rootMargin: '150% 0px' })
    for (const element of items.current.values()) observer.observe(element)
    return () => observer.disconnect()
  }, [viewport, info.url, info.pageCount])

  useEffect(() => {
    const root = viewport.current
    if (!root) return
    let frame = 0
    const onScroll = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const top = root.getBoundingClientRect().top
        const scrollTop = root.scrollTop
        const probe = scrollTop + root.clientHeight * 0.35
        let page = 1
        for (const [number, element] of items.current) if (contentTop(top, scrollTop, element) <= probe && number > page) page = number
        const end = endRef.current
        if (end && contentTop(top, scrollTop, end) <= scrollTop + root.clientHeight * 0.6) page = info.pageCount + 1
        if (page !== current.current) {
          current.current = page
          onPage(page)
        }
        const last = items.current.get(info.pageCount)
        if (last && contentTop(top, scrollTop, last) < scrollTop + root.clientHeight) onLastPageSeen()
      })
    }
    root.addEventListener('scroll', onScroll, { passive: true })
    onScroll()
    return () => { root.removeEventListener('scroll', onScroll); cancelAnimationFrame(frame) }
  }, [viewport, info.url, info.pageCount, onPage, onLastPageSeen])

  return (
    <div className="vertical-pages">
      {pages.map((page) => {
        const size = sizeOf(page) ?? (info.wide.has(page) ? { width: fallback.width * 2, height: fallback.height } : fallback)
        const box = verticalBox(size, available, fit, zoom)
        return (
          <div
            key={page}
            data-page={page}
            className="page-button vpage"
            style={{ width: box.width, height: box.height }}
            ref={(element) => {
              if (element) items.current.set(page, element)
              else items.current.delete(page)
            }}
            aria-label={`Page ${page}`}
            role="img"
          >
            {near.has(page) && (renderPage
              ? renderPage(page, box, Math.abs(page - current.current))
              : <>
                <PageCanvas url={info.url} page={page} width={box.width} priority={Math.abs(page - current.current)} retryToken={retryToken} onError={onPageError} />
                <EnhancedLayer sourceUrl={info.url} page={page} enabled={enhance} />
                {overlay?.(page)}
              </>)}
            <span className="folio" aria-hidden="true">Page {page}</span>
          </div>
        )
      })}
      <div ref={endRef} className="vertical-end">
        <p className="eyebrow">End of chapter</p>
        {nextLabel ? (
          <button type="button" className="button" onClick={onNextChapter}>{nextLabel} <span aria-hidden="true">&#8594;</span></button>
        ) : (
          <p className="micro">{lastNote}</p>
        )}
      </div>
    </div>
  )
}
