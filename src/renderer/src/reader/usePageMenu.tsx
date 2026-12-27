import { useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from 'react'
import { inSentence } from '../../../shared/next-up'
import { isOnlyOpened } from '../../../shared/opened'
import type { MenuItem } from '../components/menu-item'
import { showNotice } from '../components/Notices'
import { PopMenu } from '../components/PopMenu'
import { friendlyMessage } from '../pdf/sources'
import { hasBackend, useLibrary } from '../state/library'
import { useNav } from '../state/nav'
import { mending, type Bubble } from '../translate/mending'
import type { PageReader } from '../translate/page-image'
import { translationStore, type ChapterTitle } from '../translate/store'
import { keptLine } from '../translate/turned-lines'
import { WriteBubble } from '../translate/WriteBubble'
import { bubbleAt } from './bubble-at'
import { followMouse, mouse } from './mouse-place'
import { compose, encode, wholePage, type Piece } from './page-picture'
import { roundShare } from './strip-math'
import type { PageTurning } from './usePageTurning'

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
  /** What a chapter is called, for the names in its translation. */
  titleOf(chapter: string | null): ChapterTitle
  /** Translates one page of the chapter that is open again; not there while that is being translated. */
  onTranslateAgain?(page: number): void
  /** What a saved picture is called, without its page. */
  nameOf(chapter: string | null): string
  /** The part of the shelf whose cover it can become, and what that is called there. */
  coverOf(chapter: string | null): { seriesId: string; volume: number; called: string } | null
  isBookmarked(page: number, chapter: string | null, at?: MarkAt): boolean
  onBookmark?(page: number, chapter: string | null, at?: MarkAt): void
  turning: PageTurning
}

/** Read downwards: how far down the page the mouse is, and how much of the page half a window is. */
interface MarkAt {
  share: number
  reach: number
}

/** Where the translation of a page lies in the window; it is as large as the page. */
const layerOf = (root: HTMLElement | null, page: number, chapter: string | null): HTMLElement | null => {
  const within = chapter === null ? root : root?.querySelector(`[data-chapter="${CSS.escape(chapter)}"]`)
  return within?.querySelector<HTMLElement>(`.page-translate[data-page="${page}"][data-state="ready"]`) ?? null
}

interface Meant { bubble: Bubble; chapter: string | null; x: number; y: number }

/** The bubble at a point of the window. `anyway`: the nearest one that can be seen, however far it is. */
function meantAt(root: HTMLElement, x: number, y: number, { readerOf, titleOf }: Pick<Options, 'readerOf' | 'titleOf'>, anyway = false): Meant | null {
  const view = root.getBoundingClientRect()
  let best: (Meant & { away: number }) | null = null
  for (const layer of root.querySelectorAll<HTMLElement>('.page-translate[data-state="ready"]')) {
    const at = layer.getBoundingClientRect(), chapter = layer.closest<HTMLElement>('[data-chapter]')?.dataset.chapter ?? null, page = Number(layer.dataset.page)
    if (!at.width || at.bottom < view.top || at.top > view.bottom || (!anyway && (x < at.left || x > at.right || y < at.top || y > at.bottom))) continue
    const reader = readerOf(chapter)
    if (!reader) continue
    const patches = translationStore.overlay(reader.sourceUrl, page) ?? []
    const isSeen = (top: number, bottom: number): boolean => at.top + bottom * at.height > view.top && at.top + top * at.height < view.bottom
    const lines = (translationStore.chapter(reader.sourceUrl).doc?.pages[page] ?? []).filter(({ box }) => isSeen(box[1], box[3]))
      .map((line) => ({ line, words: patches.find((patch) => patch.line.box.join() === line.box.join())?.words }))
    const found = bubbleAt(lines, (x - at.left) / at.width, (y - at.top) / at.height, at.width, at.height, anyway)
    if (found && (!best || found.away < best.away)) best = { bubble: { reader, page, line: keptLine(found.line), title: titleOf(chapter), language: translationStore.language() }, chapter, x, y, away: found.away }
  }
  return best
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

/** The menu of the page under the mouse: mend a bubble of its translation, copy it, save it, rotate it, make it a cover, keep the place. */
export function usePageMenu(options: Options): { menu: ReactNode; onContextMenu(event: MouseEvent): void } {
  const { viewport, strip, readerOf, enhanced, nameOf, coverOf, isBookmarked, onBookmark, onTranslateAgain, turning } = options
  const { setCustomCover } = useLibrary()
  const [open, setOpen] = useState<{ at: { x: number; y: number }; page: number; chapter: string | null; mark?: MarkAt; bubble: Bubble | null } | null>(null)
  const [writing, setWriting] = useState<{ bubble: Bubble; chapter: string | null; draft?: string } | null>(null)
  const { navigate } = useNav()

  useEffect(() => {
    const end = followMouse()
    mending.onSettings(() => navigate({ name: 'settings', section: 'translation' }))
    return () => { end(); mending.mean(null) }
  }, [navigate])

  const openMenu = (event: { target: EventTarget | null; button: number; clientX: number; clientY: number; preventDefault(): void }) => {
    const root = viewport.current
    const target = event.target as Element
    if (!root || !hasBackend() || target.closest('input, .chapter-panel, .all-pages, .reader-tools, .reader-chrome, .reader-bottom')) return
    event.preventDefault()
    const box = target.closest<HTMLElement>('[data-page]')
    // The menu key gives the place of whatever has the keyboard, or none: it means the bubble under the mouse, or the page being read.
    const byKey = event.button < 0 || (event.clientX <= 0 && event.clientY <= 0)
    if (!box && !byKey && target !== document.body && !root.contains(target)) return
    const frame = box?.matches('.vpage') ? box.getBoundingClientRect() : null
    const meant = byKey ? meantAt(root, mouse.x, mouse.y, options) ?? meantAt(root, window.innerWidth / 2, window.innerHeight / 2, options, true) : meantAt(root, event.clientX, event.clientY, options)
    const bubble = meant?.bubble ?? null
    mending.mean(bubble)
    setOpen({
      at: byKey ? meant ? { x: meant.x, y: meant.y } : { x: window.innerWidth / 2, y: window.innerHeight / 3 } : { x: event.clientX, y: event.clientY },
      page: (byKey && bubble?.page) || Number(box?.dataset.page) || options.page,
      chapter: byKey && meant ? meant.chapter : box?.closest<HTMLElement>('[data-chapter]')?.dataset.chapter ?? null,
      bubble,
      ...(frame?.height ? { mark: { share: roundShare((event.clientY - frame.top) / frame.height), reach: root.clientHeight / 2 / frame.height } } : {})
    })
  }

  // Until something in the reader was pressed, what is around it has the keyboard, and the menu key is heard there.
  const latest = useRef(openMenu)
  latest.current = openMenu
  useEffect(() => {
    const around = (event: globalThis.MouseEvent) => {
      const reader = viewport.current?.closest('.reader')
      if (event.button < 0 && !event.defaultPrevented && event.target instanceof Element && event.target.contains(reader ?? null)) latest.current(event)
    }
    document.addEventListener('contextmenu', around)
    return () => document.removeEventListener('contextmenu', around)
  }, [viewport])

  const close = useCallback(() => { mending.mean(null); setOpen(null) }, [])
  const items = ({ page, chapter, mark, bubble }: NonNullable<typeof open>): MenuItem[] => {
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
    // Nothing here says a word of translations where a page has none, or the original shows.
    const isTranslated = translationStore.showing() && !!translationStore.chapter(reader.sourceUrl).doc?.pages[page]?.length
    const isWaiting = !!bubble && mending.waits(bubble)
    const mends: MenuItem[] = isTranslated ? [
      ...(bubble ? [
        { testId: 'bubble-fix', label: isWaiting ? 'Fixing this bubble…' : 'Fix this bubble', disabled: isWaiting, run: () => mending.fix(bubble) },
        { testId: 'bubble-write', label: 'Write it myself', disabled: isWaiting, run: () => setWriting({ bubble, chapter }) },
        ...(mending.isMended(bubble) && !isWaiting ? [{ testId: 'bubble-back', label: 'Back to translation', run: () => void mending.toTranslation(bubble).catch((error) => showNotice(friendlyMessage(error))) }] : [])
      ] : []),
      ...(onTranslateAgain && reader.sourceUrl === readerOf(null)?.sourceUrl ? [{ testId: 'page-translate-again', label: strip ? 'Translate this part again' : 'Translate this page again', run: () => onTranslateAgain(page) }] : [])
    ] : []
    return [
      ...mends,
      { testId: 'page-copy', apart: mends.length > 0, label: strip ? 'Copy this part' : 'Copy picture', run: attempt(async () => {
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
        return `This is now the cover of ${inSentence(called)}.`
      }) }] : []),
      { testId: 'page-rotate', apart: true, label: 'Rotate page', run: () => turning.turn({ page, chapter }) },
      ...(turning.isTurned({ page, chapter }) ? [{ testId: 'page-put-back', label: 'Put it back', run: () => turning.putBack({ page, chapter }) }] : []),
      ...(onBookmark ? [{ testId: 'page-bookmark', label: isBookmarked(page, chapter, mark) ? 'Remove bookmark' : 'Bookmark this page', run: () => onBookmark(page, chapter, mark) }] : [])
    ]
  }

  const choices = open ? items(open) : []
  return {
    menu: <>
      {open && choices.length > 0 && <PopMenu label="This page" at={open.at} items={choices} onClose={close} />}
      {writing && <WriteBubble key={writing.draft} bubble={writing.bubble} draft={writing.draft} frame={() => layerOf(viewport.current, writing.bubble.page, writing.chapter)?.getBoundingClientRect() ?? null}
        onClose={() => setWriting(null)} onAgain={(draft) => setWriting({ ...writing, draft })} />}
    </>,
    onContextMenu: openMenu
  }
}
