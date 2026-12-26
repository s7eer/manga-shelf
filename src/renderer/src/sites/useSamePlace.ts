import { useEffect, useLayoutEffect, useRef } from 'react'
import type { Room } from '../strips/strip-rows'

/** Strips begin to be seen under the line that stays at the head of the window. */
const HEAD = 60

/**
 * The window gets another size, and all rows are laid out anew: the work that stood first on the screen stays where it is. Gives
 * its key, because its new row has to be drawn at once.
 */
export function useSamePlace(room: Room): () => string | undefined {
  const held = useRef<{ key: string; top: number } | null>(null)
  useEffect(() => {
    // Heard before the room is measured (useRoom.ts), while the old rows are still there.
    const hold = () => {
      if (held.current || window.scrollY < window.innerHeight / 4) return
      for (const row of document.querySelectorAll('.sites-rows .lean-row')) {
        if (row.getBoundingClientRect().bottom < HEAD) continue
        const strip = [...row.querySelectorAll<HTMLElement>('.lean[data-focus-key]')].find((one) => one.getBoundingClientRect().top > HEAD)
        if (strip) { held.current = { key: strip.dataset.focusKey!, top: strip.getBoundingClientRect().top }; return }
      }
    }
    window.addEventListener('resize', hold, true)
    return () => window.removeEventListener('resize', hold, true)
  }, [])
  useLayoutEffect(() => {
    const one = held.current
    held.current = null
    const strip = one && document.querySelector(`.sites-rows [data-focus-key="${CSS.escape(one.key)}"]`)
    if (strip) window.scrollBy(0, strip.getBoundingClientRect().top - one.top)
  }, [room])
  return () => held.current?.key
}
