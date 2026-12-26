/** A tiny event channel: files that somebody wants in the library, for the dialog that adds them. */
type Listener = (paths: string[]) => void

const listeners = new Set<Listener>()

export function requestAdding(paths: string[]): void {
  for (const listener of listeners) listener(paths)
}

export function onRequestAdding(listener: Listener): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
