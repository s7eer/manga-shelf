import type { Route } from '../state/nav'

/** The reader for novels. */
export function NovelView({ route }: {
  route: Extract<Route, { name: 'novel' }>
  fullscreen: boolean
  setFullscreen: (on: boolean) => void
}) {
  return <p className="boot-status" role="status">Novel {route.chapterKey}</p>
}
