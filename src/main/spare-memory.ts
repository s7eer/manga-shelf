/**
 * Clears away what this process no longer needs. With plenty of memory in the PC V8 lets some two hundred megabytes gather before it
 * does so by itself: pages of sites that were read, covers that were handed on. Told to save all the time (--optimize-for-size, as the
 * window is) it would clear without a pause and use half as much of the processor again.
 */
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'

const MB = 1024 * 1024
const LOOK_MS = 700
/** It is done when so much has gathered, and with less than that once nothing more comes. */
const MUCH = 64 * MB, SOME = 16 * MB, STILL = 2 * MB

export interface SpareMemoryOptions {
  /** Bytes in use now, with what nobody needs any more. */
  used(): number
  clear(): void
}

/** What is known after each look, and whether it is time to clear. Apart from the clock, so that it can be tried. */
export class SpareMemory {
  /** So much was in use when it was cleared last. Never yet: what the start leaves behind counts as well. */
  private base = 0
  private last = 0

  constructor(private readonly options: SpareMemoryOptions) {}

  look(): void {
    const now = this.options.used()
    // V8 has done it by itself.
    this.base = Math.min(this.base, now)
    const gathered = now - this.base, isStill = Math.abs(now - this.last) < STILL
    this.last = now
    if (gathered <= (isStill ? SOME : MUCH)) return
    this.options.clear()
    this.base = this.last = this.options.used()
  }
}

/** Begins for this process, and goes on until it ends. */
export function clearSpareMemory(): void {
  setFlagsFromString('--expose-gc')
  const collect = runInNewContext('gc') as (how: { type: 'major'; flavor: 'last-resort' }) => void
  const spare = new SpareMemory({
    used: () => { const { heapUsed, external } = process.memoryUsage(); return heapUsed + external },
    // This way what is free goes back to Windows, too.
    clear: () => collect({ type: 'major', flavor: 'last-resort' })
  })
  setInterval(() => spare.look(), LOOK_MS).unref()
}
