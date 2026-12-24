/**
 * Every page of the app but Home, fetched when it is needed: with them comes most of the code, and pdf.js alone is a third
 * of it. Once Home is calm they are fetched one after another, so opening one waits for nothing.
 */
import { lazy, Suspense, useState, type ComponentType } from 'react'

const fetches: (() => Promise<unknown>)[] = []

function later<Props extends object>(load: () => Promise<ComponentType<Props>>): ComponentType<Props> {
  let view: ComponentType<Props> | null = null
  const fetched = async () => {
    view = await load()
    return { default: view }
  }
  const Waiting = lazy(fetched)
  fetches.push(fetched)
  return function Later(props: Props) {
    // One that is here is drawn at once; React gives a lazy one a moment even then. Which of the two is settled when the
    // page opens: changing over later would start the page anew under the reader's hands.
    const [Here] = useState(() => view)
    return Here ? <Here {...props} /> : <Suspense fallback={null}><Waiting {...props} /></Suspense>
  }
}

export const SeriesView = later(() => import('./SeriesView').then((file) => file.SeriesView))
export const SourcesView = later(() => import('./SourcesView').then((file) => file.SourcesView))
export const CalendarView = later(() => import('./CalendarView').then((file) => file.CalendarView))
export const SourceMangaView = later(() => import('./SourceMangaView').then((file) => file.SourceMangaView))
export const ReaderView = later(() => import('./ReaderView').then((file) => file.ReaderView))
export const SourceReaderView = later(() => import('./SourceReaderView').then((file) => file.SourceReaderView))
export const SettingsView = later(() => import('./SettingsView').then((file) => file.SettingsView))
export const NovelView = later(() => import('./NovelView').then((file) => file.NovelView))

/** Fetch the pages now that Home is there, in the order they are likely to be opened. */
export function fetchViews(): () => void {
  let stopped = false
  const next = async (index: number): Promise<void> => {
    if (stopped || !fetches[index]) return
    // A page that cannot be fetched now is fetched again when it is opened, and says there what is wrong.
    await fetches[index]().catch(() => {})
    window.requestIdleCallback(() => void next(index + 1), { timeout: 2000 })
  }
  const calm = window.requestIdleCallback(() => void next(0), { timeout: 4000 })
  return () => { stopped = true; window.cancelIdleCallback(calm) }
}
