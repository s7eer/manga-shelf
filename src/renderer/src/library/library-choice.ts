/** What was chosen in the library. The tab and the order stay for good; a search and a shelf until the app is closed. */
import { useCallback, useState } from 'react'
import { isWorkKind, type WorkKind } from '../../../shared/kinds'
import { SORTS, type Shelf, type Sort } from './arrange-works'

export interface LibraryChoice {
  kind: WorkKind | null
  sort: Sort
  shelf: Shelf | null
  query: string
}

const KEY = 'manga-shelf:library'

function read(): LibraryChoice {
  let saved: Partial<Record<keyof LibraryChoice, unknown>> = {}
  try { saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {} } catch { /* as if nothing was chosen yet */ }
  const sort = SORTS.find((entry) => entry === saved.sort)
  return { kind: isWorkKind(saved.kind) ? saved.kind : null, sort: sort ?? 'read', shelf: null, query: '' }
}

/** Kept outside the page, so coming back from a work finds the library as it was. */
let current: LibraryChoice | null = null

export function useLibraryChoice(): [LibraryChoice, (change: Partial<LibraryChoice>) => void] {
  const [choice, setChoice] = useState(() => (current ??= read()))
  const change = useCallback((next: Partial<LibraryChoice>) => {
    current = { ...(current ?? read()), ...next }
    setChoice(current)
    try { localStorage.setItem(KEY, JSON.stringify({ kind: current.kind, sort: current.sort })) } catch { /* only kept until the app closes */ }
  }, [])
  return [choice, change]
}
