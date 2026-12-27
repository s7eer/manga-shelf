/**
 * A value that is read at the start and then followed by events. An event can arrive before the answer
 * to a read, and the answer is then older than what came: once an event was heard, the answer is dropped.
 */
export interface FirstReading<T> {
  /** An event came, and is newer than the answer to any read that began before it. */
  heard(value: T): void
  /** The answer to the read made at the start. Used only while no event came and the screen is still there. */
  answered(value: T): boolean
  /** Starts a read now: its answer is used only while no event came since and no later read began. */
  asking(): (value: T) => boolean
  /** The screen is gone: nothing is applied any more. */
  stop(): void
  readonly stopped: boolean
}

export function firstReading<T>(apply: (value: T) => void): FirstReading<T> {
  let heard = 0
  let asked = 0
  let stopped = false
  return {
    heard(value) { if (stopped) return; heard++; apply(value) },
    answered(value) {
      if (stopped || heard > 0) return false
      apply(value)
      return true
    },
    asking() {
      const at = heard, mine = ++asked
      return (value) => {
        if (stopped || heard !== at || mine !== asked) return false
        apply(value)
        return true
      }
    },
    stop() { stopped = true },
    get stopped() { return stopped }
  }
}
