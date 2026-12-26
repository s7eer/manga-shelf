/**
 * What still has to go into the library before it is written for the last time. A reader that does not save its
 * place at every step says it here when the window closes. A `beforeunload` listener of its own would come too
 * late: the window calls its listeners in the order they were added, and the library's is there from the start.
 */
const waiting = new Set<() => void>()

/** `say` is called when the window closes, before the library is written; a setting can be sent off here as well. The answer takes it back. */
export function beforeLastSave(say: () => void): () => void {
  waiting.add(say)
  return () => { waiting.delete(say) }
}

export function sayLastWords(): void {
  for (const say of [...waiting]) {
    try { say() } catch (error) { console.error('Something could not be kept when the window closed', error) }
  }
}
