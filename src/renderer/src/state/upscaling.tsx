import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { pagesCalled } from '../../../shared/pages-called'
import type { UpscaleJobState, UpscalePdfPageRequest } from '../../../shared/types'
import { showNotice } from '../components/Notices'
import { openDocument } from '../pdf/documents'
import { pageRenderer } from '../pdf/renderer'
import { friendlyMessage } from '../pdf/sources'
import { firstReading } from './first-reading'
import { hasBackend, useLibrary } from './library'

/** PDF scans are 1 pt = 1 px; never render a page bigger than this on its long edge. */
const MAX_UPSCALE_EDGE = 6000
/** Drop the extraction document after this long without a page request. */
const PDF_IDLE_MS = 20_000
const ACTIVE = new Set<UpscaleJobState['status']>(['queued', 'running', 'paused'])

export const isActiveUpscaleJob = (job: UpscaleJobState): boolean => ACTIVE.has(job.status)

/** About a finished edition: pages in it that could not be opened, and are as they were. */
export const keptAsTheyWere = ({ status, failedPages = [] }: UpscaleJobState): string | null =>
  (status === 'done' && failedPages.length ? `${pagesCalled(failedPages)} could not be opened and ${failedPages.length > 1 ? 'were left as they are' : 'was left as it is'}.` : null)

interface UpscalingContextValue {
  jobs: UpscaleJobState[]
  /** The running job, if any. */
  active: UpscaleJobState | undefined
  panelOpen: boolean
  setPanelOpen(open: boolean): void
  startChapter(seriesId: string, chapterKey: string): Promise<UpscaleJobState>
  /** Queue several chapters; returns how many were added. Throws when none could start. */
  startMany(seriesId: string, chapterKeys: string[]): Promise<number>
  cancel(id: string): Promise<void>
  retry(id: string): Promise<void>
  /** True while this chapter is queued or upscaling. */
  busyFor(seriesId: string, chapterKey: string): boolean
}

const UpscalingContext = createContext<UpscalingContextValue | null>(null)

interface ExtractionDocument {
  url: string
  doc: PDFDocumentProxy
  timer?: number
}

export function UpscalingProvider({ children }: { children: ReactNode }) {
  const { library, ready, applyUpscaledEdition } = useLibrary()
  const [jobs, setJobs] = useState<UpscaleJobState[]>([])
  const [panelOpen, setPanelOpen] = useState(false)
  const applied = useRef(new Set<string>())
  /** Jobs that were seen at work: only their end is news. */
  const watched = useRef(new Set<string>())
  const pdfBusy = useRef(0)
  const lastReading = useRef<boolean | null>(null)

  const reportReading = useCallback(() => {
    if (!hasBackend()) return
    const busy = pdfBusy.current > 0 || pageRenderer.isBusy()
    if (lastReading.current === busy) return
    lastReading.current = busy
    window.mangaShelf.setUpscaleReading(busy)
  }, [])

  const upsert = useCallback((job: UpscaleJobState) => {
    setJobs((previous) => [...previous.filter((item) => item.id !== job.id), job])
  }, [])

  /* ---------- job list ---------- */
  useEffect(() => {
    if (!hasBackend()) return
    const reading = firstReading<UpscaleJobState[]>(setJobs)
    void window.mangaShelf.getUpscaleJobs()
      .then(reading.answered)
      .catch((error) => console.warn('Could not read the upscale queue', error))
    const off = window.mangaShelf.onUpscaleJobs(reading.heard)
    return () => {
      reading.stop()
      off()
    }
  }, [])

  // A finished chapter becomes the "Upscaled" edition of that chapter.
  useEffect(() => {
    if (!ready) return
    for (const job of jobs) {
      if (isActiveUpscaleJob(job)) watched.current.add(job.id)
      if (job.status !== 'done') continue
      const note = watched.current.delete(job.id) ? keptAsTheyWere(job) : null
      if (note) showNotice(`${job.chapterLabel}: ${note}`)
      const key = `${job.id}|${job.outputDir}|${job.pageCount ?? ''}`
      if (applied.current.has(key)) continue
      applied.current.add(key)
      applyUpscaledEdition(job.seriesId, job.chapterKey, job.outputDir, job.pageCount ?? undefined)
    }
  }, [jobs, ready, applyUpscaledEdition])

  // Pause the GPU job while pages are being rendered for the reader. Without a job nothing is looked at.
  const working = jobs.some((job) => job.status === 'queued' || job.status === 'running' || job.status === 'paused')
  useEffect(() => {
    if (!hasBackend() || !working) return
    const timer = window.setInterval(reportReading, 250)
    reportReading()
    return () => window.clearInterval(timer)
  }, [reportReading, working])

  /* ---------- PDF page extraction ---------- */
  useEffect(() => {
    if (!hasBackend()) return
    let extraction: ExtractionDocument | null = null
    let disposed = false

    const destroy = () => {
      const current = extraction
      extraction = null
      if (!current) return
      if (current.timer) window.clearTimeout(current.timer)
      void current.doc.loadingTask.destroy().catch(() => {})
    }

    const getDocument = async (url: string): Promise<PDFDocumentProxy> => {
      if (extraction && extraction.url !== url) {
        const old = extraction
        extraction = null
        if (old.timer) window.clearTimeout(old.timer)
        await old.doc.loadingTask.destroy().catch(() => {})
      }
      if (!extraction) {
        const opened = await openDocument(url)
        if (disposed) {
          await opened.doc.loadingTask.destroy().catch(() => {})
          throw new Error('The window is not available.')
        }
        extraction = { url, doc: opened.doc }
      }
      const current = extraction
      if (current.timer) {
        window.clearTimeout(current.timer)
        current.timer = undefined
      }
      return current.doc
    }

    const idleLater = () => {
      const current = extraction
      if (!current) return
      if (current.timer) window.clearTimeout(current.timer)
      current.timer = window.setTimeout(() => {
        if (extraction !== current) return
        destroy()
      }, PDF_IDLE_MS)
    }

    const renderPage = async (request: UpscalePdfPageRequest): Promise<void> => {
      pdfBusy.current++
      try {
        const doc = await getDocument(request.sourceUrl)
        const page = await doc.getPage(request.page)
        try {
          const base = page.getViewport({ scale: 1 })
          // Native pixel size (these scans are 1 pt = 1 px), capped at 6000 px.
          let scale = Math.min(1, MAX_UPSCALE_EDGE / Math.max(base.width, base.height))
          if (!Number.isFinite(scale) || scale <= 0) scale = 1
          const viewport = page.getViewport({ scale })
          const canvas = document.createElement('canvas')
          canvas.width = Math.max(1, Math.round(viewport.width))
          canvas.height = Math.max(1, Math.round(viewport.height))
          const context = canvas.getContext('2d', { alpha: false, willReadFrequently: true })
          if (!context) throw new Error('Could not prepare this page for upscaling.')
          context.fillStyle = '#ffffff'
          context.fillRect(0, 0, canvas.width, canvas.height)
          await page.render({ canvas, canvasContext: context, viewport, background: '#ffffff' }).promise
          const blob = await new Promise<Blob | null>((resolveBlob) => canvas.toBlob(resolveBlob, 'image/png'))
          canvas.width = 0
          canvas.height = 0
          if (!blob) throw new Error('This page could not be turned into an image.')
          await window.mangaShelf.provideUpscalePage(request.requestId, doc.numPages, new Uint8Array(await blob.arrayBuffer()))
        } finally {
          page.cleanup()
        }
      } catch (error) {
        if (!disposed) window.mangaShelf.failUpscalePage(request.requestId, friendlyMessage(error))
      } finally {
        pdfBusy.current = Math.max(0, pdfBusy.current - 1)
        idleLater()
        reportReading()
      }
    }

    const off = window.mangaShelf.onUpscalePageRequest((request) => {
      void renderPage(request)
    })
    window.mangaShelf.upscaleReady()
    return () => {
      disposed = true
      off()
      destroy()
    }
  }, [reportReading])

  /* ---------- actions ---------- */
  const startChapter = useCallback(async (seriesId: string, chapterKey: string): Promise<UpscaleJobState> => {
    if (!hasBackend()) throw new Error('Upscaling works only in the desktop app.')
    // The main process resolves the chapter from library.json; make sure a just-added
    // series is there before it looks.
    await window.mangaShelf.saveLibrary(library)
    const job = await window.mangaShelf.startChapterUpscale(seriesId, chapterKey)
    upsert(job)
    return job
  }, [library, upsert])

  const startMany = useCallback(async (seriesId: string, chapterKeys: string[]): Promise<number> => {
    let added = 0
    let firstError: unknown = null
    for (const key of chapterKeys) {
      try {
        await startChapter(seriesId, key)
        added++
      } catch (error) {
        firstError ??= error
      }
    }
    if (!added && firstError) throw firstError
    if (added) showNotice(`${added} ${added === 1 ? 'chapter' : 'chapters'} waiting to be upscaled.`)
    return added
  }, [startChapter])

  const cancel = useCallback(async (id: string) => {
    try {
      await window.mangaShelf.cancelUpscale(id)
    } catch (error) {
      showNotice(friendlyMessage(error))
    }
  }, [])

  const retry = useCallback(async (id: string) => {
    try {
      const job = await window.mangaShelf.retryUpscale(id)
      upsert(job)
    } catch (error) {
      showNotice(friendlyMessage(error))
    }
  }, [upsert])

  const busyFor = useCallback(
    (seriesId: string, chapterKey: string) =>
      jobs.some((job) => job.seriesId === seriesId && job.chapterKey === chapterKey && isActiveUpscaleJob(job)),
    [jobs]
  )

  const value = useMemo<UpscalingContextValue>(() => ({
    jobs,
    active: jobs.find((job) => job.status === 'running') ?? jobs.find((job) => job.status === 'queued'),
    panelOpen,
    setPanelOpen,
    startChapter,
    startMany,
    cancel,
    retry,
    busyFor
  }), [jobs, panelOpen, startChapter, startMany, cancel, retry, busyFor])

  return <UpscalingContext.Provider value={value}>{children}</UpscalingContext.Provider>
}

export function useUpscaling(): UpscalingContextValue {
  const value = useContext(UpscalingContext)
  if (!value) throw new Error('useUpscaling outside UpscalingProvider')
  return value
}
