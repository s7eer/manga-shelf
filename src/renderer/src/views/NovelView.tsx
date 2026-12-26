import { NovelReader } from '../novel/NovelReader'
import { useLibrary } from '../state/library'
import type { Route } from '../state/nav'

/** The reader for novels. */
export function NovelView({ route, fullscreen, setFullscreen }: {
  route: Extract<Route, { name: 'novel' }>
  fullscreen: boolean
  setFullscreen: (on: boolean) => void
}) {
  const { library } = useLibrary()
  const series = library.series.find((entry) => entry.id === route.seriesId)
  if (!series?.chapters.some((chapter) => chapter.key === route.chapterKey)) return <p className="micro">This chapter is no longer in your library.</p>
  // Read on another site from now on (state/move-work.ts), it opens anew: the text is another one.
  return <NovelReader key={series.web?.url} series={series} route={route} fullscreen={fullscreen} setFullscreen={setFullscreen} />
}
