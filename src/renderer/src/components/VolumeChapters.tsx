/** The chapters of the chosen volume, each on a leaning plate. */
import { useState } from 'react'
import { pageWords, type NextUp } from '../../../shared/next-up'
import type { Chapter, Series } from '../../../shared/types'
import type { Volume } from '../../../shared/volumes'
import type { WayBack } from '../../../shared/way-back'
import { variantLabel } from '../../../shared/scan-rules'
import { UPSCALED_VARIANT_NAME } from '../../../shared/variants'
import type { AnimeMarks } from '../anime/anime-marks'
import { PlateFlag } from '../anime/AnimeFlag'
import { useMarking } from '../library/chapter-marks'
import { markEntries } from '../library/mark-entries'
import { hasBackend, readSet, useLibrary } from '../state/library'
import { useUpscaling } from '../state/upscaling'
import { markId } from '../translation-files/translated-marks'
import { TranslatedMark, chapterEntries } from '../translation-files/menu'
import { plural } from './common'
import { PlaceLeft } from '../reader/WayBackButton'
import { Icon } from './icons'
import type { MenuItem } from './menu-item'
import { PopMenu, type MenuPlace } from './PopMenu'
import { plateOf } from '../volumes/chapter-plate'

interface Props {
  series: Series
  volume: Volume
  /** What comes next in the work, when it is in this volume: the page reading stopped at, or the chapter after it. */
  next: NextUp | null
  /** The other place where somebody has read: its chapter says so, and opens there. */
  left: WayBack | null
  /** The last chapter whose name may be read: the one that comes next. */
  reached: string
  /** Where the anime stops, by the keys of the chapters. */
  anime: AnimeMarks
  /** Its files can be enlarged. */
  upscaling: boolean
  openChapter(chapterKey: string, page: number, variant: string | null, focusKey: string, share?: number): void
  upscaleChapter(chapterKey: string): Promise<void>
}

export function VolumeChapters({ series, volume, next, left, reached, anime, upscaling, openChapter, upscaleChapter }: Props) {
  const { library } = useLibrary()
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
  const canUpscale = (chapter: Chapter): boolean => hasBackend() && upscaling && chapter.kind !== 'text' && (!series.web || !!chapter.absolutePath)
  /** In the menu, and not on the row: there it lay on the page count, just where one presses to go on reading. */
  const upscaleEntries = (chapter: Chapter): MenuItem[] => {
    if (!canUpscale(chapter)) return []
    if (busyFor(series.id, chapter.key)) return [{ label: 'Upscaling…', disabled: true, run: () => undefined }]
    const again = chapter.variants.some((variant) => variant.name === UPSCALED_VARIANT_NAME)
    return [{ label: again ? 'Upscale again' : 'Upscale', testId: `upscale-chapter-${chapter.key}`, run: () => void upscaleChapter(chapter.key) }]
  }
  /** Names of chapters further on than the next one can tell too much. */
  const order = new Map(series.chapters.map((chapter, index) => [chapter.key, index]))
  const from = order.get(reached) ?? -1
  const hasEditions = volume.chapters.some((chapter) => chapter.variants.length > 0)
  return (
    <>
      <ol className={`chapters is-plates${hasEditions ? ' has-editions' : ''}`} id="chapters">
        {volume.chapters.map((chapter) => {
          const active = next?.chapter.key === chapter.key
          /** Reading stopped inside it; otherwise it is only the next one. */
          const inside = active && next.step === 'resume'
          const back = !active && left?.inside && left.chapterKey === chapter.key ? left : null
          const isRead = read.has(chapter.key)
          const isNew = newChapters.has(chapter.key)
          const isBusy = busyFor(series.id, chapter.key)
          const focusKey = `chapter-${chapter.key}`
          const flag = anime.get(chapter.key), plate = plateOf(chapter), pages = chapter.pageCount ? plural(chapter.pageCount, 'page') : null
          const covered = !!plate.name && !isRead && !active && !back && (order.get(chapter.key) ?? 0) > from
          const state = isBusy ? 'Upscaling…' : inside ? pageWords(next) : active ? 'Next' : back ? null : isRead ? null : isNew ? null : 'Not read'
          return (
            <li key={chapter.key} className={`chapter-row${active ? ' is-active' : ''}${isRead ? ' is-read' : ''}${covered ? ' is-covered' : ''}`}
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
                title={pages ?? undefined}
                aria-label={`${covered ? `${plate.number ? `${plate.before} ${plate.number}` : 'A chapter'}, its name is covered` : chapter.label}${pages ? `, ${pages}` : ''}${isRead ? ', read' : ''}${isNew ? ', new' : ''}${inside ? ', resume here' : active ? ', next' : back ? `, back to ${back.inside}` : ''}`}
                onClick={() => (back ? openChapter(chapter.key, back.page, back.variant, focusKey, back.share) : openChapter(chapter.key, inside ? next.page : 1, editionOf(chapter.key), focusKey))}
              >
                <span className="chapter-label">
                  {plate.number && <><span className="sr-only">{plate.before} </span><b className="chapter-no">{plate.number}</b></>}
                  <TranslatedMark id={markId(series, chapter)} />
                  {plate.name && <span className="chapter-name"><bdi>{plate.name}</bdi></span>}
                </span>
                <span className="chapter-end" aria-hidden="true">
                  <span className="chapter-pages" data-testid={isBusy ? `upscaling-chapter-${chapter.key}` : undefined}>
                    {state ?? (back ? <PlaceLeft inside={back.inside} /> : isRead ? <><b className="chapter-check">&#10003;</b> Read</> : <b className="chapter-new" data-testid={`chapter-new-${chapter.key}`}>New</b>)}
                  </span>
                </span>
              </button>
              {chapter.variants.length > 0 && (
                <span className="chapter-editions">
                  {chapter.variants.map((variant) => (
                    <button
                      key={variant.name}
                      type="button"
                      className="chapter-variant"
                      data-focus-key={`${focusKey}-${variant.name}`}
                      aria-label={`${chapter.label}, ${variantLabel(variant.name)} edition`}
                      onClick={() => openChapter(chapter.key, inside && next.variant === variant.name ? next.page : back?.variant === variant.name ? back.page : 1, variant.name, `${focusKey}-${variant.name}`)}
                    >
                      {variantLabel(variant.name)}
                    </button>
                  ))}
                </span>
              )}
              <button
                type="button" className="chapter-more" data-testid={`chapter-more-${chapter.key}`} data-focus-key={`${focusKey}-more`}
                aria-haspopup="menu" aria-expanded={menu?.key === chapter.key} aria-label={`More for ${chapter.label}`} title={canUpscale(chapter) ? 'Mark as read, upscale' : 'Mark as read'}
                onClick={(event) => {
                  const at = { below: event.currentTarget.getBoundingClientRect() }
                  setMenu((open) => (open?.key === chapter.key ? null : { key: chapter.key, at }))
                }}
              ><Icon name="more" size={18} /></button>
              {flag && <PlateFlag mark={flag} />}
            </li>
          )
        })}
      </ol>
      {menu && chosen && <PopMenu label={chosen.label} at={menu.at} items={[...markEntries(series, chosen, read, mark), ...upscaleEntries(chosen), ...chapterEntries(series, chosen)]} onClose={() => setMenu(null)} />}
    </>
  )
}
