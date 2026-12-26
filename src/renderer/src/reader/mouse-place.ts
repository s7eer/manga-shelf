/** Where the mouse is: a key can mean the bubble or the page under it. */
export const mouse = { x: -1, y: -1 }
const follow = ({ clientX, clientY }: PointerEvent): void => { mouse.x = clientX; mouse.y = clientY }

/** Returns what ends it. */
export function followMouse(): () => void {
  window.addEventListener('pointermove', follow, { passive: true })
  return () => window.removeEventListener('pointermove', follow)
}

/** A page of the reader. In a strip it can be of the chapter after the one that is open; null is the one that is open. */
export interface PageOf {
  page: number
  chapter: string | null
}

const chapterOf = (element: Element): string | null => element.closest<HTMLElement>('[data-chapter]')?.dataset.chapter ?? null

/** The page under the mouse; null while it is on none, or on something that lies over it. */
export function pageUnderMouse(root: HTMLElement | null): PageOf | null {
  if (!root || !document.documentElement.matches(':hover')) return null
  const box = document.elementFromPoint(mouse.x, mouse.y)?.closest<HTMLElement>('.page-button[data-page]')
  return box && root.contains(box) ? { page: Number(box.dataset.page), chapter: chapterOf(box) } : null
}
