import { prefersReducedMotion } from '../state/motion'

/** One step, such as Space. */
const STEP_MS = 260
/** Held, a key moves this many windows a second. */
const WINDOWS_PER_SECOND = 1.25
/** How quickly it gets to that speed, and comes to rest again. */
const EASE_MS = 90
/** A key that is only tapped still moves this far (px). */
const TAP = 96

const easeOut = (t: number): number => 1 - (1 - t) ** 3

export interface Spot {
  left: number
  top: number
}

/**
 * Moves the reader's window over the pages: steps that ease out, and a steady run for as long as a key is held.
 * The browser's own smooth scrolling does neither well: every key press starts it anew, and it ends as soon as
 * the place is corrected because pictures above came or went.
 */
export class Glide {
  private frame = 0
  private last = 0
  private step: { from: Spot; to: Spot; start: number } | null = null
  private run: { direction: 1 | -1 | 0; speed: number; top: number; from: number } | null = null
  /** Where the last frame put the window, to notice when something else moved it. */
  private left: number | null = null

  /** `moved` is told in the same frame: the scroll event comes only with the next one. */
  constructor(private readonly element: () => HTMLElement | null, private readonly moved: () => void = () => {}) {}

  get moving(): boolean { return this.frame !== 0 }

  /** Where the window will come to rest: a second Space goes on from there. */
  goal(): Spot {
    const element = this.element()
    return this.step?.to ?? { left: element?.scrollLeft ?? 0, top: element?.scrollTop ?? 0 }
  }

  to(spot: Partial<Spot>): void {
    const element = this.element()
    if (!element) return
    const here = { left: element.scrollLeft, top: element.scrollTop }
    const to = {
      left: spot.left ?? here.left,
      top: Math.min(element.scrollHeight - element.clientHeight, Math.max(0, spot.top ?? here.top))
    }
    this.run = null
    if (prefersReducedMotion()) {
      this.stop()
      element.scrollTo(to)
      return
    }
    this.step = { from: here, to, start: performance.now() }
    this.go()
  }

  /** Run up or down until `release`. */
  hold(direction: 1 | -1): void {
    const element = this.element()
    if (!element) return
    this.step = null
    const { scrollTop: top } = element
    this.run = { direction, speed: this.run?.speed ?? 0, top, from: top }
    this.go()
  }

  release(): void {
    const run = this.run
    if (!run?.direction) return
    // A tap: too short to have got anywhere.
    if (Math.abs(run.top - run.from) < TAP) this.to({ top: run.from + run.direction * TAP })
    else run.direction = 0
  }

  /** What is above grew or shrank by this much, and the window went with it. */
  shift(by: number): void {
    if (this.step) { this.step.from.top += by; this.step.to.top += by }
    if (this.run) { this.run.top += by; this.run.from += by }
    if (this.left !== null) this.left += by
  }

  stop(): void {
    cancelAnimationFrame(this.frame)
    this.frame = 0
    this.step = null
    this.run = null
    this.left = null
  }

  private go(): void {
    if (this.frame) return
    this.last = performance.now()
    this.left = null
    this.frame = requestAnimationFrame(this.tick)
  }

  private readonly tick = (now: number): void => {
    this.frame = 0
    const element = this.element()
    // Somebody took over: the wheel, or a drag of the scroll bar.
    if (!element || (this.left !== null && Math.abs(element.scrollTop - this.left) > 2)) { this.stop(); return }
    const passed = Math.min(64, Math.max(0, now - this.last))
    this.last = now
    let resting = false
    if (this.step) {
      const { from, to, start } = this.step
      const part = Math.min(1, Math.max(0, (now - start) / STEP_MS))
      element.scrollTo({ left: from.left + (to.left - from.left) * easeOut(part), top: from.top + (to.top - from.top) * easeOut(part) })
      resting = part === 1
    } else if (this.run) {
      const run = this.run
      const wanted = run.direction * element.clientHeight * WINDOWS_PER_SECOND
      run.speed += (wanted - run.speed) * (1 - Math.exp(-passed / EASE_MS))
      const furthest = element.scrollHeight - element.clientHeight
      run.top = Math.min(furthest, Math.max(0, run.top + run.speed * passed / 1000))
      element.scrollTop = run.top
      resting = !run.direction && Math.abs(run.speed) < 12
    }
    if (resting || (!this.step && !this.run)) { this.stop(); this.moved(); return }
    this.left = element.scrollTop
    this.frame = requestAnimationFrame(this.tick)
    this.moved()
  }
}
