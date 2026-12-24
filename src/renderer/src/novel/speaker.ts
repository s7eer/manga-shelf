/**
 * Reading aloud with the voices of Windows, one sentence at a time. It knows
 * nothing of the page: what comes next and what a sentence says is asked of the
 * script, what is being said is told to the listener.
 */

/** One sentence: letters `start` to `end` of paragraph `n` (0 is the chapter's name) of a chapter. */
export interface Spoken {
  key: string
  n: number
  start: number
  end: number
}

/** A voice of Windows, as far as it matters here. */
export interface Voice {
  name: string
  lang: string
  voiceURI: string
  localService: boolean
}

/** What says a sentence (see mouth.ts). It reports its beginning and its end, also when it could not say it. */
export interface Mouth {
  say(text: string, voice: Voice, rate: number, on: { start(): void; end(): void }): void
  hush(): void
}

export interface Script {
  /** The sentence after or before one; null when there is none, 'wait' while its chapter is on its way. */
  beside(spoken: Spoken, step: 1 | -1): Spoken | null | 'wait'
  /** The first sentence from the beginning of a chapter on. */
  first(chapter: string): Spoken | null | 'wait'
  text(spoken: Spoken): string
  /** Language it is spoken in ("ar"). */
  lang(spoken: Spoken): string
  /** Null when Windows has no voice for that language. */
  voice(lang: string): Voice | null
}

export type SpeakerState = 'off' | 'playing' | 'paused' | 'waiting'
/** Why it stopped by itself: no voice for the language, or Windows says nothing. */
export type SpeakerTrouble = { reason: 'no-voice'; lang: string } | { reason: 'silent' } | null

export interface SpeakerStatus {
  state: SpeakerState
  at: Spoken | null
  trouble: SpeakerTrouble
  /** Set when the sleep timer ended the reading. */
  slept: boolean
}

/** Stop after so many minutes, at the end of the chapter, or not at all. */
export type Sleep = 15 | 30 | 45 | 'chapter' | null

/** How fast a voice sounds is not the number it is given: measured with the voices of Windows. */
export const RATES: Record<number, number> = { 0.75: 0.5, 1: 1, 1.25: 1.6, 1.5: 2.2, 2: 5 }

/** Slowest a voice reads, in letters a second: a sentence that takes three times as long has lost its end. */
const SLOW_LETTERS = 7

export class Speaker {
  private status: SpeakerStatus = { state: 'off', at: null, trouble: null, slept: false }
  /** Every sentence has a number of its own; what an earlier one still reports is not listened to. */
  private turn = 0
  private guard: ReturnType<typeof setTimeout> | undefined
  private speed = 1
  private sleep: Sleep = null
  private sleepAt = Infinity
  /** The timer ended it while the next chapter was still on its way: going on begins there. */
  private over = false
  /** The chapter it was sent to, while that one is still on its way. */
  private sentTo: string | null = null

  constructor(
    private readonly mouth: Mouth,
    private readonly script: Script,
    private readonly changed: (status: SpeakerStatus) => void,
    private readonly now: () => number = () => Date.now()
  ) {}

  get at(): Spoken | null { return this.status.at }
  get state(): SpeakerState { return this.status.state }

  play(spoken: Spoken): void {
    this.over = false
    this.say(spoken)
  }

  pause(): void {
    if (this.status.state !== 'playing' && this.status.state !== 'waiting') return
    this.quiet()
    this.tell({ state: 'paused' })
  }

  /** Go on with the sentence it stopped in, from its beginning. */
  resume(): void {
    const { at, state } = this.status
    if (!at || state !== 'paused') return
    if (this.sentTo) this.enter(this.sentTo)
    else if (this.over) { this.over = false; this.onward() } else this.say(at)
  }

  toggle(): void {
    if (this.status.state === 'paused') this.resume()
    else this.pause()
  }

  /** A sentence on or back. While paused it only moves. */
  step(step: 1 | -1): void {
    const { at, state } = this.status
    if (!at || state === 'off') return
    const next = this.script.beside(at, step)
    if (next === 'wait' || !next) return
    this.over = false
    this.sentTo = null
    if (state === 'paused') this.tell({ at: next })
    else this.say(next)
  }

  /** To the beginning of another chapter, also of one that is still on its way. While paused it only moves. */
  go(chapter: string): void {
    const { state } = this.status
    if (state === 'off') return
    this.over = false
    if (state !== 'paused') { this.enter(chapter); return }
    const first = this.script.first(chapter)
    this.sentTo = first === 'wait' ? chapter : null
    if (first && first !== 'wait') this.tell({ at: first })
  }

  private enter(chapter: string): void {
    const first = this.script.first(chapter)
    if (first === 'wait') { this.sentTo = chapter; this.quiet(); this.tell({ state: 'waiting', slept: false }) }
    else if (first) this.say(first)
    else this.stop()
  }

  stop(): void {
    this.quiet()
    this.sentTo = null
    this.sleep = null
    this.sleepAt = Infinity
    this.tell({ state: 'off', at: null, trouble: null, slept: false })
  }

  /** The next chapter arrived, or a voice was added: go on where it could not. */
  poke(): void {
    if (this.sentTo) this.go(this.sentTo)
    else if (this.status.state === 'waiting') this.onward()
    else if (this.status.trouble?.reason === 'no-voice' && this.status.at && this.script.voice(this.status.trouble.lang)) this.say(this.status.at)
  }

  /** A new speed or voice holds from the sentence that is being read. */
  setSpeed(speed: number): void {
    if (this.speed === speed) return
    this.speed = speed
    this.again()
  }

  again(): void {
    if (this.status.state === 'playing' && this.status.at) this.say(this.status.at)
  }

  setSleep(sleep: Sleep): void {
    this.sleep = sleep
    this.sleepAt = typeof sleep === 'number' ? this.now() + sleep * 60_000 : Infinity
  }

  private tell(change: Partial<SpeakerStatus>): void {
    this.status = { ...this.status, ...change }
    this.changed(this.status)
  }

  private quiet(): void {
    this.turn++
    clearTimeout(this.guard)
    this.mouth.hush()
  }

  private say(spoken: Spoken): void {
    this.quiet()
    this.sentTo = null
    const lang = this.script.lang(spoken)
    const voice = this.script.voice(lang)
    // Without a voice Windows "reads" a text in no time and reports no error.
    if (!voice) { this.tell({ state: 'paused', at: spoken, trouble: { reason: 'no-voice', lang }, slept: false }); return }
    const turn = this.turn
    const text = this.script.text(spoken)
    let started = false
    const ended = (): void => {
      if (turn !== this.turn) return
      // An end without a beginning: the sound is off or the voice is gone. Going on would race through the book.
      if (!started) { this.quiet(); this.tell({ state: 'paused', trouble: { reason: 'silent' } }); return }
      this.onward()
    }
    this.guard = setTimeout(() => { started = true; ended() }, (text.length / SLOW_LETTERS / Math.min(1, this.speed)) * 3000 + 8000)
    this.tell({ state: 'playing', at: spoken, trouble: null, slept: false })
    this.mouth.say(text, voice, RATES[this.speed] ?? 1, { start: () => { started = true }, end: ended })
  }

  /** The sentence is over: the next one, unless it is time to sleep. */
  private onward(): void {
    const at = this.status.at
    if (!at) return
    const next = this.script.beside(at, 1)
    const chapterOver = next === null || next === 'wait' || next.key !== at.key
    if (this.now() >= this.sleepAt || (this.sleep === 'chapter' && chapterOver)) {
      this.quiet()
      this.sleep = null
      this.sleepAt = Infinity
      // Going on later begins with what comes next.
      this.over = next === 'wait'
      this.tell({ state: 'paused', at: next && next !== 'wait' ? next : at, slept: true })
      return
    }
    if (next === 'wait') { this.quiet(); this.tell({ state: 'waiting', slept: false }); return }
    if (next) this.say(next)
    else this.stop()
  }
}

/** The voices that can read a language, the best first: those Windows calls natural, then those that need no connection. */
export function voicesFor<T extends Voice>(lang: string, voices: readonly T[]): T[] {
  const rank = (voice: Voice): number => (/natural/i.test(voice.name) ? 0 : voice.localService ? 1 : 2)
  return voices.filter((voice) => voice.lang.toLowerCase().split(/[-_]/)[0] === lang).sort((a, b) => rank(a) - rank(b))
}

/** "Microsoft Naayf - Arabic (Saudi Arabia)" is Naayf. */
export const voiceName = (voice: Pick<Voice, 'name'>): string =>
  voice.name.replace(/^Microsoft\s+/i, '').replace(/\s+(?:Desktop|Mobile)?\s*(?:Online\s*)?(?:\(Natural\))?\s*-\s.*$/i, '').trim() || voice.name
