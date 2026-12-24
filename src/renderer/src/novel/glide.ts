import { prefersReducedMotion } from '../state/motion'

/** Held, a key moves this many windows a second, as in the strip reader. */
const WINDOWS_PER_SECOND = 1.25

/**
 * Smooth scrolling by a distance, or for as long as a key is held. Every frame moves a share of what is left, from
 * wherever the page is: text above that gets its real height on the way, or a
 * held key that adds more, never throws it off (the browser's own smooth scroll
 * is cancelled by both).
 */
export class Glide {
  private left = 0
  private run: { way: 1 | -1; speed: number; gone: number; least: number } | null = null
  private rest = 0
  private frame = 0
  private last = 0

  constructor(private readonly root: HTMLElement, private readonly pace = 85) {}

  get moving(): boolean { return this.frame !== 0 }

  /** So many pixels more, on top of what is still to go. Turning round drops what was left the other way. */
  by(distance: number): void {
    this.to(Math.sign(distance) === Math.sign(this.left) ? this.left + distance : distance)
  }

  /** So many pixels from where the page is now. */
  to(distance: number): void {
    // A window that is not seen draws no frames: what is read aloud there is followed all the same.
    if (prefersReducedMotion() || document.hidden) { this.stop(); this.root.scrollTop += distance; return }
    this.run = null
    this.left = distance
    this.go()
  }

  /** On or back until `release`. `least` is how far a key goes that is only tapped, `again` that the keyboard repeats it. */
  hold(way: 1 | -1, least: number, again: boolean): void {
    if (this.run?.way === way) return
    if (prefersReducedMotion() && !again) { this.stop(); this.root.scrollTop += way * least; return }
    this.run = { way, speed: this.run?.speed ?? 0, gone: again ? least : 0, least }
    this.left = 0
    this.go()
  }

  /** The key was let go of: a tap goes its few lines, a run comes to rest from the speed it has. */
  release(): void {
    if (!this.run) return
    const { way, speed, gone, least } = this.run
    this.run = null
    this.left = gone < least ? way * (least - gone) : (speed * this.pace) / 1000
  }

  stop(): void {
    cancelAnimationFrame(this.frame)
    this.frame = 0
    this.left = 0
    this.run = null
  }

  private go(): void {
    if (this.frame) return
    this.last = performance.now()
    this.rest = 0
    this.frame = requestAnimationFrame(this.step)
  }

  /** How far this frame goes. */
  private next(passed: number): number {
    const part = 1 - Math.exp(-passed / this.pace)
    if (this.run) {
      this.run.speed += (this.run.way * WINDOWS_PER_SECOND * this.root.clientHeight - this.run.speed) * part
      const move = (this.run.speed * passed) / 1000
      this.run.gone += Math.abs(move)
      return move
    }
    const move = Math.abs(this.left) < 1 ? this.left : this.left * part
    this.left -= move
    return move
  }

  private step = (now: number): void => {
    const move = this.next(Math.min(50, Math.max(1, now - this.last)))
    this.last = now
    // Whole pixels only: letters stay sharp, and nothing is lost to rounding.
    const whole = Math.trunc(this.rest + move)
    this.rest += move - whole
    if (whole) {
      const before = this.root.scrollTop
      this.root.scrollTop = before + whole
      if (this.root.scrollTop === before) { this.stop(); return }
    }
    if (!this.run && Math.abs(this.left) < 0.5) { this.stop(); return }
    this.frame = requestAnimationFrame(this.step)
  }
}
