/** The chosen volume's chapters, and its bookmarks. */
import { useState } from 'react'
import { markWords } from '../../../shared/bookmarks'
import { pageWords, type NextUp } from '../../../shared/next-up'
import type { Chapter, Series } from '../../../shared/types'
import type { Volume } from '../../../shared/volumes'
import type { WayBack } from '../../../shared/way-back'
import { variantLabel } from '../../../shared/scan-rules'
import { UPSCALED_VARIANT_NAME } from '../../../shared/variants'
import { useMarking } from '../library/chapter-marks'
import { markEntries } from '../library/mark-entries'
import { hasBackend, readSet, useLibrary } from '../state/library'
import { useUpscaling } from '../state/upscaling'
import { plural } from './common'
import { PlaceLeft } from '../reader/WayBackButton'
import { Icon } from './icons'
import type { MenuItem } from './menu-item'
import { PopMenu, type MenuPlace } from './PopMenu'

interface Props {
  series: Series
  volume: Volume
  /** What comes next in the work, when it is in this volume: the page reading stopped at, or the chapter after it. */
  next: NextUp | null
  /** The other place where somebody has read: its chapter says so, and opens there. */
  left: WayBack | null
  /** Its files can be enlarged. */
  upscaling: boolean
  openChapter(chapterKey: string, page: number, variant: string | null, focusKey: string, share?: number): void
  upscaleChapter(chapterKey: string): Promise<void>
}

export function VolumeChapters({ series, volume, next, left, upscaling, openChapter, upscaleChapter }: Props) {
  const { library, removeBookmark } = useLibrary()
  const { busyFor } = useUpscaling()
  const mark = useMarking(series.id)
  const [menu, setMenu] = useState<{ key: string; at: MenuPlace } | null>(null)
  /** By its key: page counts come in and files are added while the menu is open. */
  const chosen = menu && series.chapters.find((chapter) => chapter.key === menu.key)
  const read = readSet(library, series.id)
  const place = library.progress[series.id]
  /** The edition a chapter was read in last, also when it was finished. */
  const editionOf = (key: string): string | null => (place?.chapterKey === key ? place.variant : series.preferredVariants?.[key] ?? null)
  const newChapters = new Set(series.newChapters ?? [])
  const chapterOrder = new Map(volume.chapters.map((chapter, index) => [chapter.key, index]))
  const volumeBookmarks = [...(library.bookmarks[series.id] ?? [])]
    .filter((entry) => chapterOrder.has(entry.chapterKey))
    .sort((a, b) => ((chapterOrder.get(a.chapterKey) ?? 0) - (chapterOrder.get(b.chapterKey) ?? 0)) || a.page - b.page || (a.share ?? 0) - (b.share ?? 0))
  const canUpscale = (chapter: Chapter): boolean => hasBackend() && upscaling && chapter.kind !== 'text' && (!series.web || !!chapter.absolutePath)
  /** In the menu, and not on the row: there it lay on the page count, just where one presses to go on reading. */
  const upscaleEntries = (chapter: Chapter): MenuItem[] => {
    if (!canUpscale(chapter)) return []
    if (busyFor(series.id, chapter.key)) return [{ label: 'Upscaling…', disabled: true, run: () => undefined }]
    const again = chapter.variants.some((variant) => variant.name === UPSCALED_VARIANT_NAME)
    return [{ label: again ? 'Upscale again' : 'Upscale', testId: `upscale-chapter-${chapter.key}`, run: () => void upscaleChapter(chapter.key) }]
  }
  return (
    <>
        <ol className="chapters" id="chapters">
          {volume.chapters.map((chapter) => {
            const active = next?.chapter.key === chapter.key
            /** Reading stopped inside it; otherwise it is only the next one. */
            const inside = active && next.step === 'resume'
            const back = !active && left?.inside && left.chapterKey === chapter.key ? left : null
            const isRead = read.has(chapter.key)
            const isNew = newChapters.has(chapter.key)
            const focusKey = `chapter-${chapter.key}`
            return (
              <li key={chapter.key} className={`chapter-row${active ? ' is-active' : ''}${isRead ? ' is-read' : ''}`}
                onContextMenu={(event) => {
                  event.preventDefault()
                  // The menu key on the keyboard sends no place of its own.
                  setMenu({ key: chapter.key, at: event.button === 2 ? { x: event.clientX, y: event.clientY } : { below: event.currentTarget.getBoundingClientRect() } })
                }}>
                <button
                  type="button"
                  className="chapter-button"
                  data-chapter={chapter.key}
                  data-focus-key={focusKey}
                  aria-label={`${chapter.label}${chapter.pageCount ? `, ${chapter.pageCount} pages` : ''}${isRead ? ', read' : ''}${inside ? ', resume here' : active ? ', next' : back ? `, back to ${back.inside}` : ''}`}
                  onClick={() => (back ? openChapter(chapter.key, back.page, back.variant, focusKey, back.share) : openChapter(chapter.key, inside ? next.page : 1, editionOf(chapter.key), focusKey))}
                >
                  <span className="chapter-label">
                    {chapter.label}
                    {isNew && <b className="chapter-new" data-testid={`chapter-new-${chapter.key}`}>New</b>}
                    {isRead && <b className="chapter-check" aria-hidden="true">&#10003;</b>}
                  </span>
                  <span className="chapter-end" aria-hidden="true">
                    {busyFor(series.id, chapter.key)
                      ? <span className="chapter-pages" data-testid={`upscaling-chapter-${chapter.key}`}>Upscaling…</span>
                      : active
                        ? <span className="chapter-pages">{inside ? pageWords(next) : 'Next'}</span>
                        : back ? <span className="chapter-pages"><PlaceLeft inside={back.inside} /></span>
                        : chapter.pageCount ? <span className="chapter-pages">{chapter.pageCount} pages</span> : null}
                  </span>
                </button>
                {chapter.variants.map((variant) => (
                  <button
                    key={variant.name}
                    type="button"
                    className="chapter-variant"
                    data-focus-key={`${focusKey}-${variant.name}`}
                    aria-label={`${chapter.label}, ${variantLabel(variant.name)} version`}
                    onClick={() => openChapter(chapter.key, inside && next.variant === variant.name ? next.page : back?.variant === variant.name ? back.page : 1, variant.name, `${focusKey}-${variant.name}`)}
                  >
                    {variantLabel(variant.name)}
                  </button>
                ))}
                <button
                  type="button" className="chapter-more" data-testid={`chapter-more-${chapter.key}`} data-focus-key={`${focusKey}-more`}
                  aria-haspopup="menu" aria-expanded={menu?.key === chapter.key} aria-label={`More for ${chapter.label}`} title={canUpscale(chapter) ? 'Mark as read, upscale' : 'Mark as read'}
                  onClick={(event) => {
                    const at = { below: event.currentTarget.getBoundingClientRect() }
                    setMenu((open) => (open?.key === chapter.key ? null : { key: chapter.key, at }))
                  }}
                ><Icon name="more" size={18} /></button>
              </li>
            )
          })}
        </ol>
        {menu && chosen && <PopMenu label={chosen.label} at={menu.at} items={[...markEntries(series, chosen, read, mark), ...upscaleEntries(chosen)]} onClose={() => setMenu(null)} />}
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
                      <span className="chapter-label">
                        {chapter.label} &#183; {where}{variantName ? ` · ${variantName}` : ''}
                      </span>
                      <span className="chapter-end" aria-hidden="true"><span className="chapter-go">&#8594;</span></span>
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
        )}
    </>
  )
}
