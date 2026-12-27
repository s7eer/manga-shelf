import type { LookAsk, LookedAt } from './look-at'
import type { LookAnswer, LookRequest } from './look-worker'

/** Covers are opened and looked at beside the window, so that it goes on scrolling meanwhile. */

/** Without a cover for so long, the helper goes. */
const IDLE_MS = 20_000

let worker: Worker | null = null
/** It could not start here: the window does it itself. */
let isBroken = false
let going = 0
let count = 0
const waiting = new Map<number, { resolve(looked: LookedAt): void; reject(error: Error): void }>()

function helper(): Worker {
  if (worker) return worker
  try {
    worker = new Worker(new URL('./look-worker.ts', import.meta.url), { type: 'module' })
  } catch (error) {
    isBroken = true
    throw error
  }
  worker.onmessage = ({ data }: MessageEvent<LookAnswer>) => {
    const one = waiting.get(data.id)
    waiting.delete(data.id)
    if ('looked' in data) one?.resolve(data.looked)
    else one?.reject(new Error(data.error))
  }
  worker.onerror = (event) => {
    event.preventDefault()
    isBroken = true
    dismiss()
  }
  return worker
}
function dismiss(): void {
  worker?.terminate()
  worker = null
  for (const { reject } of waiting.values()) reject(new Error('The helper for covers has stopped.'))
  waiting.clear()
}

function askHelper(ask: LookAsk, signal: AbortSignal): Promise<LookedAt> {
  const id = ++count, one = helper(), send = (request: LookRequest): void => one.postMessage(request)
  window.clearTimeout(going)
  const stop = (): void => send({ id, ask: null })
  signal.addEventListener('abort', stop, { once: true })
  return new Promise<LookedAt>((resolve, reject) => {
    waiting.set(id, { resolve, reject })
    send({ id, ask })
  }).finally(() => {
    signal.removeEventListener('abort', stop)
    if (!waiting.size) { window.clearTimeout(going); going = window.setTimeout(dismiss, IDLE_MS) }
  })
}

export async function lookBeside(ask: LookAsk, signal: AbortSignal): Promise<LookedAt> {
  if (!isBroken) {
    try {
      return await askHelper(ask, signal)
    } catch (error) {
      if (!isBroken || signal.aborted) throw error
    }
  }
  return (await import('./look-at')).lookAt(ask, signal)
}
