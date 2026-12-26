import { useEffect, useState, type RefObject } from 'react'

/** One observer for all rows. What came near once stays: its pictures are here. */
let observer: IntersectionObserver | null = null
const waiting = new WeakMap<Element, () => void>()
const watch = (): IntersectionObserver => (observer ??= new IntersectionObserver((entries) => {
  for (const { isIntersecting, target } of entries) if (isIntersecting) { waiting.get(target)?.(); observer!.unobserve(target) }
}, { rootMargin: '75% 0px' }))

/** Has this come within three quarters of a window's height of the screen? Pictures are only asked for then. */
export function useNear(ref: RefObject<Element | null>): boolean {
  const [near, setNear] = useState(false)
  useEffect(() => {
    const element = ref.current
    if (near || !element) return
    waiting.set(element, () => setNear(true))
    watch().observe(element)
    return () => { waiting.delete(element); observer?.unobserve(element) }
  }, [near, ref])
  return near
}
