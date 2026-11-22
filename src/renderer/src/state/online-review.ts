const listeners = new Set<(seriesId: string) => void>()

/** Open the online review panel for a series from anywhere (e.g. a notice action). */
export function openOnlineReview(seriesId: string): void {
  for (const listener of listeners) listener(seriesId)
}

/** App listens once and renders the review dialog for the requested series. */
export function onOpenOnlineReview(listener: (seriesId: string) => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
