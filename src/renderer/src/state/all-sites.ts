/**
 * One search over every site. Sites answer at their own pace, so results grow
 * as they arrive; the same work found on several sites becomes one entry.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { SourceChapter, SourceId, SourceInfo } from '../../../shared/sources'
import { nameKey } from '../../../shared/title-key'
import { mergeResults, type FoundWork, type SiteAnswer } from './all-sites-merge'

export interface AllSitesSearch {
  query: string
  results: FoundWork[]
  asked: number
  answered: number
  /** Sites that answered with at least one work. */
  had: number
  failed: SourceInfo[]
  search(query: string): void
}

/** What was searched last, so coming back from a work shows the same results. */
let memory: { query: string; answers: Partial<Record<SourceId, SiteAnswer>> } | null = null

export function useAllSitesSearch(sources: SourceInfo[]): AllSitesSearch {
  const [query, setQuery] = useState(memory?.query ?? '')
  const [answers, setAnswers] = useState(memory?.answers ?? {})
  const run = useRef(0)
  const able = sources.filter((source) => source.hasSearch)

  useEffect(() => () => { run.current++ }, [])

  const search = useCallback((next: string) => {
    const words = next.trim()
    const id = ++run.current
    memory = { query: words, answers: {} }
    setQuery(words)
    setAnswers({})
    if (!words) return
    for (const source of sources.filter((entry) => entry.hasSearch)) {
      void window.mangaShelf.searchSource(source.id, words)
        .then((result): SiteAnswer => (result.ok ? { items: result.value.items } : result.error === 'not-found' ? { items: [] } : { failed: true }))
        .catch((): SiteAnswer => ({ failed: true }))
        .then((answer) => {
          if (run.current !== id) return
          setAnswers((old) => {
            const all = { ...old, [source.id]: answer }
            memory = { query: words, answers: all }
            return all
          })
        })
    }
  }, [sources])

  return {
    query,
    // In the order they answered: a site that comes in late never moves the ones already shown.
    results: query ? mergeResults(query, Object.keys(answers) as SourceId[], answers) : [],
    asked: query ? able.length : 0,
    answered: Object.keys(answers).length,
    had: Object.values(answers).filter((answer) => answer && 'items' in answer && answer.items.length > 0).length,
    failed: able.filter((source) => { const answer = answers[source.id]; return !!answer && 'failed' in answer }),
    search
  }
}

export interface OtherPlace {
  source: SourceInfo
  url: string
  chapters: SourceChapter[]
  /** The chapter being read, when this site has it. */
  same: SourceChapter | null
}

/** The same work on the other sites, with its chapter list; places with more chapters first. A novel is only found among novels. */
export function useOtherSites(sources: SourceInfo[], from: SourceId, title: string, chapter: number | null, novel: boolean) {
  const [places, setPlaces] = useState<OtherPlace[]>([])
  const [state, setState] = useState<'idle' | 'looking' | 'done'>('idle')
  const run = useRef(0)
  useEffect(() => () => { run.current++ }, [])
  useEffect(() => { run.current++; setPlaces([]); setState('idle') }, [title, from])

  const look = useCallback(async () => {
    const id = ++run.current
    setPlaces([])
    setState('looking')
    await Promise.all(sources.filter((source) => source.hasSearch && source.id !== from).map(async (source) => {
      try {
        const found = await window.mangaShelf.searchSource(source.id, title, novel ? 'novel' : undefined)
        const match = found.ok ? found.value.items.find((item) => (item.kind === 'novel') === novel && nameKey(item.title) === nameKey(title)) : undefined
        if (!match) return
        const work = await window.mangaShelf.sourceManga(source.id, match.url)
        if (!work.ok || !work.value.chapters.length || run.current !== id) return
        const { chapters } = work.value
        const same = chapter === null ? null : chapters.find((entry) => entry.number === chapter && !entry.locked) ?? null
        setPlaces((old) => [...old, { source, url: match.url, chapters, same }].sort((a, b) => Number(!!b.same) - Number(!!a.same) || b.chapters.length - a.chapters.length))
      } catch { /* this site did not answer; the others still count */ }
    }))
    if (run.current === id) setState('done')
  }, [sources, from, title, chapter, novel])

  return { places, state, look }
}
