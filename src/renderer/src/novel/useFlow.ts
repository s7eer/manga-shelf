import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { novelRefKey, type NovelRef } from '../../../shared/novel'
import type { Chapter, Series } from '../../../shared/types'
import { friendlyMessage } from '../pdf/sources'
import { hasBackend } from '../state/library'
import type { Laid } from './laid'
import { novelRefOf, readChapter } from './texts'

/** One chapter in the column. */
export interface Item {
  chapter: Chapter
  ref: NovelRef
  /** The chapter's name for its kept translation. */
  id: string
  /** Null while its text is on the way, or when it could not be read (see `error`). */
  laid: Laid | null
  error: string | null
}

export interface Flow {
  items: Item[]
  /** The text of a chapter that is on the page. One that has only just come is not there yet. */
  laidOf(key: string): Laid | null
  /** The chapter after or before another one, in the book's order. */
  beside(key: string, step: 1 | -1): Chapter | undefined
  /** Let the next chapter follow under the last one. */
  more(): void
  /** Put the chapter before the first one above it, as soon as its text is here. */
  before(): void
  /** Show this chapter instead of those that are open, unless it is one of them. One that did not come is asked for again. */
  open(key: string): void
  /** Let go of chapters that are far away. */
  release(far: (key: string) => boolean): void
  retry(key: string): void
}

/** A chapter above that did not come is asked for again after this long, and not with every turn of the wheel. */
const AGAIN_MS = 20_000

/** The chapters that follow each other in the column. There is always at least one. */
export function useFlow(series: Series, first: string): Flow {
  const [keys, setKeys] = useState<string[]>([first])
  const [, changed] = useReducer((count: number) => count + 1, 0)
  const held = useRef(new Map<string, Laid>())
  const errors = useRef(new Map<string, { message: string; at: number }>())
  const asking = useRef(new Set<string>())
  const order = useMemo(() => new Map(series.chapters.map((chapter, index) => [chapter.key, index])), [series.chapters])
  const items = keys.flatMap((key): Item[] => {
    const chapter = series.chapters[order.get(key) ?? -1]
    if (!chapter) return []
    const ref = novelRefOf(series, chapter)
    return [{ chapter, ref, id: novelRefKey(ref), laid: held.current.get(key) ?? null, error: errors.current.get(key)?.message ?? null }]
  })
  const latest = useRef({ series, keys, order, items })
  latest.current = { series, keys, order, items }

  const load = useCallback((key: string, then?: () => void): void => {
    const { series: work, order: places } = latest.current
    const chapter = work.chapters[places.get(key) ?? -1]
    if (!chapter || !hasBackend()) return
    if (held.current.has(key)) { then?.(); return }
    if (asking.current.has(key)) return
    asking.current.add(key)
    errors.current.delete(key)
    void readChapter(novelRefOf(work, chapter), chapter.label)
      .then((laid) => { held.current.set(key, laid) }, (error) => { errors.current.set(key, { message: friendlyMessage(error), at: performance.now() }) })
      .finally(() => { asking.current.delete(key); then?.(); changed() })
  }, [])

  useEffect(() => {
    for (const key of keys) if (!errors.current.has(key)) load(key)
    for (const key of [...held.current.keys()]) if (!keys.includes(key)) held.current.delete(key)
  }, [keys, load])

  const beside = useCallback((key: string, step: 1 | -1): Chapter | undefined => {
    const { series: work, order: places } = latest.current
    const at = places.get(key)
    return at === undefined ? undefined : work.chapters[at + step]
  }, [])

  const laidOf = useCallback((key: string): Laid | null => latest.current.items.find(({ chapter }) => chapter.key === key)?.laid ?? null, [])

  const actions = useMemo(() => ({
    beside,
    laidOf,
    more: () => {
      const last = latest.current.keys[latest.current.keys.length - 1]
      const next = laidOf(last) ? beside(last, 1) : undefined
      if (next) setKeys((now) => (now[now.length - 1] === last ? [...now, next.key] : now))
    },
    before: () => {
      const top = latest.current.keys[0]
      const previous = beside(top, -1)
      const failed = previous && errors.current.get(previous.key)
      if (previous && (!failed || performance.now() - failed.at > AGAIN_MS)) load(previous.key, () => {
        // A chapter that cannot be read is left out here; the contents still lead to it and say why.
        if (held.current.has(previous.key)) setKeys((now) => (now[0] === top ? [previous.key, ...now] : now))
      })
    },
    open: (key: string) => {
      load(key)
      setKeys((now) => (now.includes(key) ? now : [key]))
      changed()
    },
    release: (far: (key: string) => boolean) => {
      const { keys: all } = latest.current
      let from = 0
      let to = all.length
      while (from < to - 1 && far(all[from])) from++
      while (to - 1 > from && far(all[to - 1])) to--
      if (from || to < all.length) setKeys((now) => (now === all ? all.slice(from, to) : now))
    },
    retry: (key: string) => { load(key); changed() }
  }), [beside, laidOf, load])

  return { ...actions, items }
}
