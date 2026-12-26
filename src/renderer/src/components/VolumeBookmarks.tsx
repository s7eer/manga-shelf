/** The places somebody marked in the chosen volume. */
import { markWords } from '../../../shared/bookmarks'
import { variantLabel } from '../../../shared/scan-rules'
import type { Series } from '../../../shared/types'
import type { Volume } from '../../../shared/volumes'
import { useLibrary } from '../state/library'

interface Props {
  series: Series
  volume: Volume
  openChapter(chapterKey: string, page: number, variant: string | null, focusKey: string, share?: number): void
}

export function VolumeBookmarks({ series, volume, openChapter }: Props) {
  const { library, removeBookmark } = useLibrary()
  const order = new Map(volume.chapters.map((chapter, index) => [chapter.key, index]))
  const marks = [...(library.bookmarks[series.id] ?? [])]
    .filter((entry) => order.has(entry.chapterKey))
    .sort((a, b) => order.get(a.chapterKey)! - order.get(b.chapterKey)! || a.page - b.page || (a.share ?? 0) - (b.share ?? 0))
  if (!marks.length) return null
  return (
    <section className="bookmarks-of" aria-labelledby="bookmarks-heading">
      <h2 id="bookmarks-heading">Bookmarks</h2>
      <ol className="chapters bookmarks" id="bookmarks">
        {marks.map((entry) => {
          const chapter = volume.chapters[order.get(entry.chapterKey)!]
          const variantName = entry.variant ? variantLabel(entry.variant) : null
          const focusKey = `bookmark-${entry.id}`
          const where = markWords(chapter, entry)
          const said = where.replace(/^Page/, 'page')
          return (
            <li key={entry.id} className="chapter-row">
              <button
                type="button"
                className="chapter-button"
                data-focus-key={focusKey}
                aria-label={`${chapter.label}, ${said}${variantName ? `, ${variantName} edition` : ''}`}
                onClick={() => openChapter(entry.chapterKey, entry.page, entry.variant, focusKey, entry.share)}
              >
                <span className="chapter-label"><bdi>{chapter.label}</bdi><span className="bookmark-where"> &#183; {where}{variantName ? ` · ${variantName}` : ''}</span></span>
              </button>
              <button
                type="button"
                className="bookmark-remove"
                aria-label={`Remove bookmark for ${chapter.label}, ${said}`}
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
  )
}
