/**
 * Asking other people's servers politely: one question at a time for each of them, a pause in between, and silence for
 * as long as one asks for it. No Electron here; the connection is handed in.
 */
import { classifyError, LookupError } from '../lookup'
import { textUpTo } from '../read-up-to'

export type CalendarFetch = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal: AbortSignal }) => Promise<Response>

export interface AskerOptions {
  fetch: CalendarFetch
  now?: () => number
  sleep?: (ms: number) => Promise<void>
  timeoutMs?: number
  /** Between two questions to the same server. */
  gapMs?: (host: string) => number
}

/** Names the app, and nothing about the person. */
const USER_AGENT = 'MangaShelf/1.0'
/** The largest of the pages has 700 KB. */
const MOST_LETTERS = 3_000_000
/** How long a server is left alone when it says "too many" without a time. */
const REST_MS = 60 * 60_000

export interface Answer { status: number; text: string }

/** Several servers are asked side by side, each of them one question after the other: so the first of every server come first, then the second. */
export function inTurns<T>(questions: readonly T[], serverOf: (question: T) => string): T[] {
  const turns = new Map<string, number>()
  return questions.map((question) => { const server = serverOf(question); const turn = turns.get(server) ?? 0; turns.set(server, turn + 1); return { question, turn } })
    .sort((a, b) => a.turn - b.turn).map(({ question }) => question)
}

export class PoliteAsker {
  private readonly now: () => number
  private readonly sleep: (ms: number) => Promise<void>
  private readonly queues = new Map<string, Promise<unknown>>()
  private readonly endedAt = new Map<string, number>()
  private readonly stopped = new AbortController()
  /** Servers that want to be left alone, and until when. */
  readonly resting = new Map<string, number>()

  constructor(private readonly options: AskerOptions) {
    this.now = options.now ?? Date.now
    this.sleep = options.sleep ?? ((ms) => new Promise((done) => { setTimeout(done, ms) }))
  }

  /**
   * One question. A connection that fails throws a LookupError; any answer of the server is handed back with its status.
   * `enough`: nothing is read after this is found in the answer.
   */
  ask(url: string, body?: unknown, enough?: Pick<RegExp, 'test'>): Promise<Answer> {
    const { host } = new URL(url)
    const turn = (this.queues.get(host) ?? Promise.resolve()).then(() => this.once(host, url, body, enough))
    this.queues.set(host, turn.catch(() => undefined))
    return turn
  }

  private async once(host: string, url: string, body: unknown, enough?: Pick<RegExp, 'test'>): Promise<Answer> {
    if ((this.resting.get(host) ?? 0) > this.now()) throw new LookupError('rate-limited')
    const gap = this.options.gapMs?.(host) ?? 2000
    const wait = Math.min(gap, (this.endedAt.get(host) ?? -Infinity) + gap - this.now())
    if (wait > 0) await this.sleep(wait)
    if (this.stopped.signal.aborted) throw new LookupError('cancelled')
    const late = AbortSignal.timeout(this.options.timeoutMs ?? 20_000)
    try {
      const response = await this.options.fetch(url, {
        method: body === undefined ? 'GET' : 'POST', signal: AbortSignal.any([late, this.stopped.signal]),
        headers: { 'User-Agent': USER_AGENT, Accept: body === undefined ? 'text/html,application/json' : 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) })
      })
      if (response.status === 429 || response.status === 503) {
        const after = Number(response.headers.get('retry-after'))
        this.resting.set(host, this.now() + (Number.isFinite(after) && after > 0 ? Math.min(after * 1000, 24 * 3600_000) : REST_MS))
        throw new LookupError('rate-limited')
      }
      return { status: response.status, text: await textUpTo(response, MOST_LETTERS, enough) }
    } catch (error) {
      if (this.stopped.signal.aborted) throw new LookupError('cancelled')
      if (late.aborted) throw new LookupError('timeout')
      throw error instanceof LookupError ? error : new LookupError(classifyError(error))
    } finally {
      this.endedAt.set(host, this.now())
    }
  }

  /** The app closes: nothing is asked any more, and what is on its way is let go. */
  stop(): void { this.stopped.abort() }
}
