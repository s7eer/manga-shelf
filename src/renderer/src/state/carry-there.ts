import { useEffect, useRef } from 'react'
import { movedTexts } from '../../../shared/moved-texts'
import type { Series } from '../../../shared/types'

let carried: Promise<unknown> = Promise.resolve()
/** Done when every kept translation lies where it is looked for now. */
export const translationsCarried = (): Promise<unknown> => carried

/** Takes the translations of novels along with every change of the library that moves a chapter, also with one that is undone. */
export function useCarriedTranslations(series: readonly Series[]): void {
  const before = useRef(series)
  useEffect(() => {
    const moved = movedTexts(before.current, series)
    before.current = series
    if (!moved.length || !window.mangaShelf) return
    carried = carried.then(() => window.mangaShelf.carryNovelTranslations(moved)).catch((error) => console.error('Kept translations could not be taken along', error))
  }, [series])
}
