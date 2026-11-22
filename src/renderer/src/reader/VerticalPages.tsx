import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref, type RefObject } from 'react'
import type { FitMode } from '../../../shared/types'
import { peekPageSize } from '../pdf/renderer'
import { prefersReducedMotion } from '../state/motion'
import { DEFAULT_SIZE, verticalBox } from './layout'
import { PageCanvas } from './PageCanvas'
import type { ChapterInfo } from './useChapter'

export interface VerticalApi {
  go(direction: 1 | -1): void
  goTo(page: number): void
}

interface Props {
  info: ChapterInfo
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
}

/** Continuous vertical scroll; only pages near the viewport are rendered. */
export function VerticalPages({ info, sizeTick, available, fit, zoom, retryToken, startPage, viewport, apiRef, nextLabel, onPage, onLastPageSeen, onNextChapter, onPreviousChapter, onPageError }: Props) {
  const [near, setNear] = useState<Set<number>>(() => new Set([startPage]))
  const items = useRef(new Map<number, HTMLDivElement>())
  const endRef = useRef<HTMLDivElement>(null)
  const current = useRef(startPage)
  const pages = Array.from({ length: info.pageCount }, (_, i) => i + 1)
  const fallback = peekPageSize(info.url, 1) ?? DEFAULT_SIZE
  void sizeTick

  const scrollToElement = (element: Element | null | undefined) => {
    const root = viewport.current
    if (!root || !(element instanceof HTMLElement)) return
    root.scrollTo({ top: element.offsetTop - 8, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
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
    if (root && element) root.scrollTop = element.offsetTop - 8
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info.url])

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
        const probe = root.scrollTop + root.clientHeight * 0.35
        let page = 1
        for (const [number, element] of items.current) if (element.offsetTop <= probe && number > page) page = number
        const end = endRef.current
        if (end && end.offsetTop <= root.scrollTop + root.clientHeight * 0.6) page = info.pageCount + 1
        if (page !== current.current) {
          current.current = page
          onPage(page)
        }
        const last = items.current.get(info.pageCount)
        if (last && last.offsetTop < root.scrollTop + root.clientHeight) onLastPageSeen()
      })
    }
    root.addEventListener('scroll', onScroll, { passive: true })
    onScroll()
    return () => { root.removeEventListener('scroll', onScroll); cancelAnimationFrame(frame) }
  }, [viewport, info.url, info.pageCount, onPage, onLastPageSeen])

  return (
    <div className="vertical-pages">
      {pages.map((page) => {
        const size = peekPageSize(info.url, page) ?? (info.wide.has(page) ? { width: fallback.width * 2, height: fallback.height } : fallback)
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
            {near.has(page) && <PageCanvas url={info.url} page={page} width={box.width} priority={Math.abs(page - current.current)} retryToken={retryToken} onError={onPageError} />}
            <span className="folio" aria-hidden="true">Page {page}</span>
          </div>
        )
      })}
      <div ref={endRef} className="vertical-end">
        <p className="eyebrow">End of chapter</p>
        {nextLabel ? (
          <button type="button" className="button" onClick={onNextChapter}>{nextLabel} <span aria-hidden="true">&#8594;</span></button>
        ) : (
          <p className="micro">You reached the end of the series.</p>
        )}
      </div>
    </div>
  )
}
