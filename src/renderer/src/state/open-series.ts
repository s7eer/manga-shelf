/** A tiny event channel: notices outside the navigation tree can ask to open a series. */
type Listener = (seriesId: string) => void

const listeners = new Set<Listener>()

export function requestOpenSeries(seriesId: string): void {
  for (const listener of listeners) listener(seriesId)
}

export function onRequestOpenSeries(listener: Listener): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
