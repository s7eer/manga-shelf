/** The chosen volume's chapters, and its bookmarks. */
import type { Progress, Series } from '../../../shared/types'
import type { Volume } from '../../../shared/volumes'
import { variantLabel } from '../../../shared/scan-rules'
import { UPSCALED_VARIANT_NAME } from '../../../shared/variants'
import { hasBackend, readSet, useLibrary } from '../state/library'
import { useUpscaling } from '../state/upscaling'
import { plural } from './common'

interface Props {
  series: Series
  volume: Volume
  /** The reading position, when it is in this volume. */
  bookmark: Progress | null
  openChapter(chapterKey: string, page: number, variant: string | null, focusKey: string): void
  upscaleChapter(chapterKey: string): Promise<void>
}

export function VolumeChapters({ series, volume, bookmark, openChapter, upscaleChapter }: Props) {
  const { library, removeBookmark } = useLibrary()
  const { busyFor } = useUpscaling()
  const read = readSet(library, series.id)
  const newChapters = new Set(series.newChapters ?? [])
  const chapterOrder = new Map(volume.chapters.map((chapter, index) => [chapter.key, index]))
  const volumeBookmarks = [...(library.bookmarks[series.id] ?? [])]
    .filter((entry) => chapterOrder.has(entry.chapterKey))
    .sort((a, b) => ((chapterOrder.get(a.chapterKey) ?? 0) - (chapterOrder.get(b.chapterKey) ?? 0)) || a.page - b.page)
  return (
    <>
        <ol className="chapters" id="chapters">
          {volume.chapters.map((chapter) => {
            const active = bookmark?.chapterKey === chapter.key
            const isRead = read.has(chapter.key)
            const isNew = newChapters.has(chapter.key)
            const focusKey = `chapter-${chapter.key}`
            return (
              <li key={chapter.key} className={`chapter-row${active ? ' is-active' : ''}${isRead ? ' is-read' : ''}`}>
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
                    {active
                      ? <span className="chapter-pages">Page {bookmark!.page}{chapter.pageCount ? ` of ${chapter.pageCount}` : ''}</span>
                      : chapter.pageCount ? <span className="chapter-pages">{chapter.pageCount} pages</span> : null}
                  </span>
                </button>
                {hasBackend() && !series.web && chapter.kind !== 'text' && (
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
    </>
  )
}
