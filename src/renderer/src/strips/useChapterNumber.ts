/** One observer for the window. Rows drawn ahead of the scroll position do not count. */
import { useLayoutEffect, useState, type RefObject } from 'react'
import type { StripWork } from './strip-rows'

interface Card { url: string; show(number: string): void }
const cards = new Map<Element, Card>()
const visible = new Map<Element, Card>()
let observer: IntersectionObserver | undefined
let unsubscribe: (() => void) | undefined
let last = ''
/** Numbers that came, for a strip that is drawn again: a row far from the screen is taken away. */
const came = new Map<string, string>()
const MOST = 3000

function report(): void {
  const urls = document.hidden ? [] : [...new Set([...visible.values()].map(({ url }) => url))]
  const key = urls.join('\n')
  if (key === last) return
  last = key
  window.mangaShelf.visibleWorks(urls)
}

function watch(): IntersectionObserver {
  unsubscribe = window.mangaShelf.onChapterNumber((url, number) => {
    came.delete(url)
    came.set(url, number)
    if (came.size > MOST) came.delete(came.keys().next().value!)
    for (const card of visible.values()) if (card.url === url) card.show(number)
  })
  document.addEventListener('visibilitychange', report)
  return new IntersectionObserver((changes) => {
    for (const { target, isIntersecting, intersectionRatio } of changes) {
      const card = cards.get(target)
      if (card && isIntersecting && intersectionRatio > 0) visible.set(target, card)
      else visible.delete(target)
    }
    report()
  }, { threshold: 0.001 })
}

export function useChapterNumber(ref: RefObject<HTMLElement | null>, { workUrl, number }: StripWork): string | null {
  const [kept, setKept] = useState<{ url: string; number: string }>()
  useLayoutEffect(() => {
    const element = ref.current
    if (!element || !workUrl || number) return
    cards.set(element, { url: workUrl, show: (value) => setKept({ url: workUrl, number: value }) })
    observer ??= watch()
    observer.observe(element)
    return () => {
      observer?.unobserve(element)
      cards.delete(element)
      if (visible.delete(element)) report()
      if (cards.size) return
      observer?.disconnect()
      observer = undefined
      unsubscribe?.()
      last = ''
      document.removeEventListener('visibilitychange', report)
    }
  }, [ref, workUrl, number])
  return number ?? (kept && kept.url === workUrl ? kept.number : (workUrl && came.get(workUrl)) || null)
}
