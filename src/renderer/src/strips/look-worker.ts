import { lookAt, type LookAsk, type LookedAt } from './look-at'

/** Looks at covers beside the window (see look-beside.ts): a wall that is scrolled brings hundreds. */

export type LookRequest = { id: number; ask: LookAsk } | { id: number; ask: null }
export type LookAnswer = { id: number; looked: LookedAt } | { id: number; error: string }

const here = self as unknown as { onmessage: ((event: MessageEvent<LookRequest>) => void) | null; postMessage(answer: LookAnswer, moved?: Transferable[]): void }
const underway = new Map<number, AbortController>()

here.onmessage = ({ data: { id, ask } }) => {
  if (!ask) return underway.get(id)?.abort()
  const control = new AbortController()
  underway.set(id, control)
  void lookAt(ask, control.signal)
    .then((looked) => here.postMessage({ id, looked }, looked.copies.map(({ bytes }) => bytes.buffer)), (error: unknown) => here.postMessage({ id, error: String(error) }))
    .finally(() => underway.delete(id))
}
