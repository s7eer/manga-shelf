/**
 * "Download" on a work's page: the next ten chapters, everything from the reading
 * place on, or all of it. Chapters that are saved or queued are not offered again;
 * those the library has in a folder of its own only by a choice that says so.
 */
import { useMemo, useRef } from 'react'
import type { SourceChapter } from '../../../shared/sources'
import { downloadChoices } from '../sites/download-choices'
import { useChapterJobs } from './SourceMangaDownloads'

interface DownloadMenuProps {
  /** Every chapter, oldest-first. */
  ascending: SourceChapter[]
  /** Address of the first chapter that is still to be read; null = nothing was read. */
  start: string | null
  saved: ReadonlySet<string>
  /** Chapters the library has in a folder of the same name. */
  inFolder: ReadonlySet<string>
  download(chapters: SourceChapter[]): Promise<void>
}

export function SourceMangaDownloadMenu({ ascending, start, saved, inFolder, download }: DownloadMenuProps) {
  const jobs = useChapterJobs()
  const menu = useRef<HTMLDetailsElement>(null)
  const choices = useMemo(() => downloadChoices(ascending, start, (url) => {
    const job = jobs.get(url)
    return saved.has(url) || job?.status === 'queued' || job?.status === 'running' || (job?.status === 'done' && !job.workUrl)
  }, inFolder), [ascending, start, saved, inFolder, jobs])

  if (ascending.length === 0) return null
  if (!choices.length) {
    const all = ascending.every((chapter) => saved.has(chapter.url) || jobs.get(chapter.url)?.status === 'done')
    return <button type="button" className="reader-control" disabled title={all ? 'Every chapter is on this computer' : 'Every chapter is saved or on its way'}>{all ? 'All saved' : 'All queued'}</button>
  }
  return (
    <details className="more-menu" ref={menu} data-testid="download-menu">
      <summary className="reader-control">Download</summary>
      <div className="more-items">
        {choices.map((choice) => (
          <button
            key={choice.id} type="button" className="reader-control" data-testid={`download-${choice.id}`}
            onClick={() => { menu.current?.removeAttribute('open'); void download(choice.chapters) }}
          >{choice.label}</button>
        ))}
      </div>
    </details>
  )
}
