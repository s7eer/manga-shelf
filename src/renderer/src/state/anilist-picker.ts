const listeners = new Set<(seriesId: string) => void>()

/** Open the "Choose the right AniList entry" picker for a series from anywhere. */
export function openAniListPicker(seriesId: string): void {
  for (const listener of listeners) listener(seriesId)
}

/** App listens once and renders the picker dialog for the requested series. */
export function onOpenAniListPicker(listener: (seriesId: string) => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
