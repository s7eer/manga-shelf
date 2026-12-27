import { useEffect, useState, type RefObject } from 'react'

/**
 * Two observers for all rows. One comes near within three quarters of a window's height, and has gone far again only beyond twice
 * that height, so that somebody who scrolls back and forth does not have it drawn each time.
 */
const NEAR = '75% 0px', FAR = '200% 0px'
const told = new WeakMap<Element, (near: boolean) => void>()
const watching = (margin: string, hears: (entry: IntersectionObserverEntry) => void): (() => IntersectionObserver) => {
  let observer: IntersectionObserver | undefined
  return () => (observer ??= new IntersectionObserver((entries) => entries.forEach(hears), { rootMargin: margin }))
}
const near = watching(NEAR, ({ isIntersecting, target }) => { if (isIntersecting) told.get(target)?.(true) })
// Where the keyboard is stays: without it the next key would begin at the head of the page.
const far = watching(FAR, ({ isIntersecting, target }) => { if (!isIntersecting && !target.contains(document.activeElement)) told.get(target)?.(false) })

/** Is this near the screen? Pictures are only asked for then, and given back when it is far away again: a wall has hundreds. `stays`: it never goes again. */
export function useNear(ref: RefObject<Element | null>, stays = false): boolean {
  const [isNear, setNear] = useState(false)
  useEffect(() => {
    const element = ref.current
    if (!element || (stays && isNear)) return
    told.set(element, setNear)
    near().observe(element)
    if (!stays) far().observe(element)
    return () => { told.delete(element); near().unobserve(element); far().unobserve(element) }
  }, [ref, stays, stays && isNear])
  return isNear
}
