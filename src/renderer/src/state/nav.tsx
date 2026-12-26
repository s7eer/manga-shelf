import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import type { SourceId, SourceMangaSummary } from '../../../shared/sources'

export type SettingsSection = 'translation' | 'look' | 'reading' | 'library' | 'upscaling' | 'accounts' | 'updates' | 'about'

/** What a list says of a work: with it the page of the work stands before its site has answered. */
export type ListedWork = Pick<SourceMangaSummary, 'title' | 'thumbnail' | 'kind'>

export type Route =
  | { name: 'library' }
  /**
   * One series; `volume` is the one pulled out of the shelf (absent = where reading stopped). `next`: the chapter that came
   * next when the reader was opened from it. Once reading goes on in another volume, that one is pulled out.
   */
  | { name: 'shelf'; seriesId: string; volume?: number; next?: string }
  /** `share`: how far down the page, for a place in a chapter that is read downwards. */
  | { name: 'reader'; seriesId: string; chapterKey: string; page: number; variant: string | null; share?: number }
  /** `find`: words to look for on every site at once. */
  /** `missing`: the sites that works of the library come from, and that are not here, are laid open. */
  | { name: 'sources'; sourceId?: SourceId; find?: string; missing?: true }
  | { name: 'calendar' }
  | { name: 'settings'; section?: SettingsSection }
  /** `others`: somebody wants to read it elsewhere, so the other sites are asked at once. */
  | { name: 'source-manga'; sourceId: SourceId; url: string; others?: true; listed?: ListedWork }
  | { name: 'source-reader'; sourceId: SourceId; mangaUrl: string; chapterUrl: string; page: number; share?: number }
  /** A novel's chapter, from a file or a site; `paragraph` starts at 1 (kept in Progress.page). */
  | { name: 'novel'; seriesId: string; chapterKey: string; paragraph: number }

/** A page of its own over the whole window: it handles Escape and full screen itself. */
export const isReading = (route: Route): boolean =>
  route.name === 'reader' || route.name === 'source-reader' || route.name === 'novel'

export interface Entry {
  id: number
  route: Route
  scrollY: number
  focusKey?: string
}

export interface Transition {
  back: boolean
}

interface NavValue {
  entry: Entry
  stack: Entry[]
  transition: Transition | null
  navigate(route: Route, options?: { focusKey?: string }): void
  replace(route: Route): void
  /** Also the pages on the way back lead elsewhere: a work went to another site, and its old page is none any more. */
  rewrite(change: (route: Route) => Route): void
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

  const navigate = useCallback((route: Route, options: { focusKey?: string } = {}) => {
    setStack((old) => {
      const current = { ...old[old.length - 1] }
      current.scrollY = window.scrollY
      current.focusKey = options.focusKey ?? focusKeyOfActive()
      return [...old.slice(0, -1), current, { id: nextId.current++, route, scrollY: 0 }]
    })
    setTransition({ back: false })
  }, [])

  const replace = useCallback((route: Route) => {
    setStack((old) => [...old.slice(0, -1), { ...old[old.length - 1], route }])
  }, [])

  const rewrite = useCallback((change: (route: Route) => Route) => {
    setStack((old) => old.map((entry) => { const route = change(entry.route); return route === entry.route ? entry : { ...entry, route } }))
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
    entry: stack[stack.length - 1], stack, transition, navigate, replace, rewrite, back, home
  }), [stack, transition, navigate, replace, rewrite, back, home])

  return <NavContext.Provider value={value}>{children}</NavContext.Provider>
}

export function useNav(): NavValue {
  const value = useContext(NavContext)
  if (!value) throw new Error('useNav outside NavProvider')
  return value
}
