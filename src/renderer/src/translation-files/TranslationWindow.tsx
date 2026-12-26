/** The window of translation files is fetched when somebody first wants something of it: most days nobody does. */
import { lazy, Suspense, useEffect, useState } from 'react'
import { onFirstWish } from './wishes'

const Fetched = lazy(() => import('./TranslationFiles').then((file) => ({ default: file.TranslationFiles })))

export function TranslationWindow(props: { adding: boolean }) {
  const [wanted, setWanted] = useState(false)
  useEffect(() => onFirstWish(() => setWanted(true)), [])
  return wanted ? <Suspense fallback={null}><Fetched {...props} /></Suspense> : null
}
