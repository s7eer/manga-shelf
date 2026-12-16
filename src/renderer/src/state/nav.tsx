import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import type { SourceId } from '../../../shared/sources'

export type Route =
  | { name: 'library' }
  | { name: 'shelf'; seriesId: string }
  | { name: 'detail'; seriesId: string; volume: number }
  | { name: 'reader'; seriesId: string; chapterKey: string; page: number; variant: string | null }
  | { name: 'sources'; sourceId?: SourceId }
  | { name: 'source-manga'; sourceId: SourceId; url: string }
  | { name: 'source-reader'; sourceId: SourceId; mangaUrl: string; chapterUrl: string; page: number }

export interface Entry {
  id: number
  route: Route
  scrollY: number
  shelfX?: number
  focusKey?: string
}

export interface Transition {
  back: boolean
  /** Bounding box of the spine a volume was opened from (book flight). */
  source?: DOMRect
}

interface NavValue {
  entry: Entry
  stack: Entry[]
  transition: Transition | null
  navigate(route: Route, options?: { focusKey?: string; source?: DOMRect }): void
  replace(route: Route): void
  back(): void
  home(): void
}

const NavContext = createContext<NavValue | null>(null)

const focusKeyOfActive = (): string | undefined =>
  (document.activeElement?.closest('[data-focus-key]') as HTMLElement | null)?.dataset.focusKey

export function NavProvider({ children }: { children: ReactNode }) {
  const nextId = useRef(1)
  const [stack, setStack] = useState<Entry[]>([{ id: 0, route: { name: 'library' }, scrollY: 0 }])
  const [transition, setTransition] = useState<Transition | null>(null)

  const navigate = useCallback((route: Route, options: { focusKey?: string; source?: DOMRect } = {}) => {
    const scroller = document.querySelector('.shelf-scroll')
    setStack((old) => {
      const current = { ...old[old.length - 1] }
      current.scrollY = window.scrollY
      current.focusKey = options.focusKey ?? focusKeyOfActive()
      if (current.route.name === 'shelf' && scroller) current.shelfX = scroller.scrollLeft
      return [...old.slice(0, -1), current, { id: nextId.current++, route, scrollY: 0 }]
    })
    setTransition({ back: false, source: options.source })
  }, [])

  const replace = useCallback((route: Route) => {
    setStack((old) => [...old.slice(0, -1), { ...old[old.length - 1], route }])
  }, [])

  const back = useCallback(() => {
    setStack((old) => (old.length > 1 ? old.slice(0, -1) : old))
    setTransition({ back: true })
  }, [])

  const home = useCallback(() => {
    setStack((old) => (old.length > 1 ? old.slice(0, 1) : old))
    setTransition({ back: true })
  }, [])

  const value = useMemo<NavValue>(() => ({
    entry: stack[stack.length - 1], stack, transition, navigate, replace, back, home
  }), [stack, transition, navigate, replace, back, home])

  return <NavContext.Provider value={value}>{children}</NavContext.Provider>
}

export function useNav(): NavValue {
  const value = useContext(NavContext)
  if (!value) throw new Error('useNav outside NavProvider')
  return value
}
