/**
 * Can anybody see the window just now? A note that comes while it is minimised would run out unseen, so it waits. The page
 * itself does not always notice that its window was minimised: the main process says so.
 */
let isMinimized = false
let listening = false
const listeners = new Set<() => void>()
const tell = (): void => { for (const listener of listeners) listener() }

/** Hear when the window is hidden or comes up again. Answers how to stop that. */
export function onSight(listener: () => void): () => void {
  if (!listening) {
    listening = true
    document.addEventListener('visibilitychange', tell)
    // Not in the preview in a browser.
    if (window.mangaShelf) window.mangaShelf.onMinimizedChange((now) => { isMinimized = now; tell() })
  }
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export const isInSight = (): boolean => !isMinimized && document.visibilityState === 'visible'
