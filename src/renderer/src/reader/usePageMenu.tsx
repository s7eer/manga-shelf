import { useCallback, useState, type MouseEvent, type ReactNode, type RefObject } from 'react'
import { inSentence } from '../../../shared/next-up'
import { isOnlyOpened } from '../../../shared/opened'
import type { MenuItem } from '../components/menu-item'
import { showNotice } from '../components/Notices'
import { PopMenu } from '../components/PopMenu'
import { friendlyMessage } from '../pdf/sources'
import { hasBackend, useLibrary } from '../state/library'
import type { PageReader } from '../translate/page-image'
import { compose, encode, wholePage, type Piece } from './page-picture'
import { roundShare } from './strip-math'

interface Options {
  viewport: RefObject<HTMLElement | null>
  /** A strip has no pages to a person: its picture is what the window shows, across the pieces. */
  strip: boolean
  /**
   * What the menu needs of a chapter. In a strip the page under the mouse may be of the one after the one that is open;
   * null is the one that is open.
   */
  readerOf(chapter: string | null): PageReader | null
  /** Enhanced copies are what shows. */
  enhanced: boolean
  /** The page being read, for the menu key. */
  page: number
  /** What a saved picture is called, without its page. */
  nameOf(chapter: string | null): string
  /** The part of the shelf whose cover it can become, and what that is called there. */
  coverOf(chapter: string | null): { seriesId: string; volume: number; called: string } | null
  isBookmarked(page: number, chapter: string | null, at?: MarkAt): boolean
  onBookmark?(page: number, chapter: string | null, at?: MarkAt): void
}

/** Read downwards: how far down the page the mouse is, and how much of the page half a window is. */
interface MarkAt {
  share: number
  reach: number
}

/** What the window shows of the strip, from top to bottom. */
function inWindow(root: HTMLElement, readerOf: Options['readerOf'], enhanced: boolean): Piece[] {
  const { top, bottom } = root.getBoundingClientRect()
  return [...root.querySelectorAll<HTMLElement>('.vpage')].flatMap((box) => {
    const at = box.getBoundingClientRect()
    const from = Math.max(at.top, top)
    const to = Math.min(at.bottom, bottom)
    const reader = to - from >= 1 ? readerOf(box.closest<HTMLElement>('[data-chapter]')?.dataset.chapter ?? null) : null
    return reader ? [{ reader, enhanced, page: Number(box.dataset.page), from: (from - at.top) / at.height, to: (to - at.top) / at.height }] : []
  })
}

/** The menu of the page under the mouse: copy it, save it, make it a cover, keep the place. */
export function usePageMenu(options: Options): { menu: ReactNode; onContextMenu(event: MouseEvent): void } {
  const { viewport, strip, readerOf, enhanced, nameOf, coverOf, isBookmarked, onBookmark } = options
  const { setCustomCover } = useLibrary()
  const [open, setOpen] = useState<{ at: { x: number; y: number }; page: number; chapter: string | null; mark?: MarkAt } | null>(null)

  const onContextMenu = (event: MouseEvent) => {
    const root = viewport.current
    const target = event.target as Element
    if (!root || !hasBackend() || target.closest('input, .chapter-panel, .all-pages, .reader-tools, .reader-chrome, .reader-bottom')) return
    event.preventDefault()
    const box = target.closest<HTMLElement>('[data-page]')
    // The menu key has no place of its own: the page being read, in the middle of the window.
    const byKey = event.clientX <= 0 && event.clientY <= 0
    if (!box && !byKey && target !== document.body && !root.contains(target)) return
    const frame = box?.matches('.vpage') ? box.getBoundingClientRect() : null
    setOpen({
      at: byKey ? { x: window.innerWidth / 2, y: window.innerHeight / 3 } : { x: event.clientX, y: event.clientY },
      page: Number(box?.dataset.page) || options.page,
      chapter: box?.closest<HTMLElement>('[data-chapter]')?.dataset.chapter ?? null,
      ...(frame?.height ? { mark: { share: roundShare((event.clientY - frame.top) / frame.height), reach: root.clientHeight / 2 / frame.height } } : {})
    })
  }

  const close = useCallback(() => setOpen(null), [])
  const items = (page: number, chapter: string | null, mark?: MarkAt): MenuItem[] => {
    const root = viewport.current
    const reader = readerOf(chapter)
    if (!root || !reader) return []
    const place = coverOf(chapter)
    // Files that are only open have no shelf, and so no cover.
    const cover = place && !isOnlyOpened({ id: place.seriesId }) ? place : null
    const whole: Piece = { reader, page, from: 0, to: 1, enhanced }
    // Taken now: the strip may have moved on by the time the picture is ready.
    const seen = strip ? inWindow(root, readerOf, enhanced) : [whole]
    const attempt = (work: () => Promise<string | null>) => () => {
      void work().then((done) => { if (done) showNotice(done) }).catch((error) => showNotice(friendlyMessage(error)))
    }
    return [
      { testId: 'page-copy', label: strip ? 'Copy this part' : 'Copy picture', run: attempt(async () => {
        await window.mangaShelf.copyPicture(await encode(await compose(seen), 'image/png'))
        return 'Copied.'
      }) },
      { testId: 'page-save', label: strip ? 'Save this part…' : 'Save picture…', run: attempt(async () => {
        const picture = strip ? await encode(await compose(seen), 'image/jpeg') : await wholePage(whole)
        return await window.mangaShelf.savePicture(`${nameOf(chapter)}, page ${page}`, picture) ? 'Saved.' : null
      }) },
      ...(cover ? [{ testId: 'page-cover', label: `Use as cover of ${inSentence(cover.called)}`, run: attempt(async () => {
        const { seriesId, volume, called } = cover
        setCustomCover(seriesId, volume, await window.mangaShelf.coverFromPicture(seriesId, volume, await encode(await compose(seen), 'image/jpeg')))
        return `This is the cover of ${inSentence(called)} now.`
      }) }] : []),
      ...(onBookmark ? [{ testId: 'page-bookmark', label: isBookmarked(page, chapter, mark) ? 'Remove bookmark' : 'Bookmark this page', run: () => onBookmark(page, chapter, mark) }] : [])
    ]
  }

  const choices = open ? items(open.page, open.chapter, open.mark) : []
  return { menu: open && choices.length > 0 && <PopMenu label="This page" at={open.at} items={choices} onClose={close} />, onContextMenu }
}
