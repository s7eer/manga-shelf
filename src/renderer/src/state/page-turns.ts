import { useCallback, useMemo, useSyncExternalStore } from 'react'
import { chapterSourceUrl } from '../../../shared/source-url'
import { readTurned, turnAt, type Turn } from '../../../shared/turned-pages'
import type { Chapter, Series } from '../../../shared/types'

/**
 * Which pages are turned, by the address of their chapter: that of its file, or its page on a site. Whoever shows a page, measures it or draws it asks
 * here, so that nobody has to be told. The library keeps it (PageFacts), and the reader puts it here when it opens a work.
 */

interface Entry {
  turned: string
  /** The work it is kept with; null for a chapter that has no place in the library yet. */
  work: string | null
}
type Hears = (url: string, pages: number[]) => void

class PageTurns {
  private readonly entries = new Map<string, Entry>()
  private readonly listeners = new Set<() => void>()
  private readonly hearers = new Set<Hears>()
  /** Changes that nobody was told of yet. */
  private readonly untold: [url: string, pages: number[]][] = []

  /** One digit for each page (turned-pages.ts); undefined while nothing of this chapter is turned. */
  of = (url: string | undefined): string | undefined => (url === undefined ? undefined : this.entries.get(url)?.turned)
  at = (url: string, page: number): Turn => turnAt(this.of(url), page)
  /** Turned, and not kept with a work yet. */
  isEarly = (url: string): boolean => this.entries.get(url)?.work === null

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
  /** Hears which pages of which chapter are turned otherwise now. */
  hear(hearer: Hears): () => void {
    this.hearers.add(hearer)
    return () => { this.hearers.delete(hearer) }
  }

  private put(url: string, turned: string | undefined, work: string | null): void {
    const before = this.of(url)
    if (turned) this.entries.set(url, { turned, work })
    else this.entries.delete(url)
    if (before === turned) return
    const count = Math.max(before?.length ?? 0, turned?.length ?? 0)
    this.untold.push([url, Array.from({ length: count }, (_, index) => index + 1).filter((page) => turnAt(before, page) !== turnAt(turned, page))])
  }

  /** Somebody turned pages. `work`: the one it is kept with, or null. */
  choose(url: string, turned: string, work: string | null): void {
    this.put(url, turned || undefined, work)
    this.tell()
  }

  /** What the library knows of a work. Nobody is told before `tell`: this is called while the window is being drawn. */
  read(work: string, chapters: readonly (readonly [url: string, facts: Pick<Chapter, 'turned' | 'pageCount'>])[]): void {
    const here = new Map(chapters.flatMap(([url, { turned, pageCount }]) => { const known = readTurned(turned, pageCount); return known ? [[url, known] as const] : [] }))
    for (const [url, entry] of [...this.entries]) if (entry.work === work && !here.has(url)) this.put(url, undefined, work)
    for (const [url, turned] of here) this.put(url, turned, work)
  }

  tell(): void {
    if (!this.untold.length) return
    for (const [url, pages] of this.untold.splice(0)) for (const hear of [...this.hearers]) hear(url, pages)
    for (const listener of [...this.listeners]) listener()
  }
}

export const pageTurns = new PageTurns()

/** How the pages of a chapter are turned; undefined when none of them is, or when it is about another number of pages. */
export function useTurned(url: string | undefined, pageCount?: number): string | undefined {
  const turned = useSyncExternalStore(pageTurns.subscribe, useCallback(() => pageTurns.of(url), [url]))
  return useMemo(() => readTurned(turned, pageCount), [turned, pageCount])
}
export const usePageTurn = (url: string, page: number): Turn => useSyncExternalStore(pageTurns.subscribe, () => pageTurns.at(url, page))

/** The addresses of the chapters of a work with their facts; those of a site by their page there. */
export const addressesOf = ({ web, rootPath, chapters }: Series): [url: string, facts: Pick<Chapter, 'turned' | 'pageCount'>][] =>
  chapters.flatMap((chapter) => (web ? [chapter] : [chapter, ...chapter.variants]).flatMap((file): [string, Pick<Chapter, 'turned' | 'pageCount'>][] =>
    (file.turned ? [[web ? file.file : chapterSourceUrl(rootPath, file.file, file.kind, file.absolutePath), file]] : [])))
