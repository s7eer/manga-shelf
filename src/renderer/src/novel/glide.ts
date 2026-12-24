import { prefersReducedMotion } from '../state/motion'

/**
 * Smooth scrolling by a distance. Every frame moves a share of what is left, from
 * wherever the page is: text above that gets its real height on the way, or a
 * held key that adds more, never throws it off (the browser's own smooth scroll
 * is cancelled by both).
 */
export class Glide {
  private left = 0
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
    this.left = distance
    if (this.frame) return
    this.last = performance.now()
    this.rest = 0
    this.frame = requestAnimationFrame(this.step)
  }

  stop(): void {
    cancelAnimationFrame(this.frame)
    this.frame = 0
    this.left = 0
  }

  private step = (now: number): void => {
    const passed = Math.min(50, Math.max(1, now - this.last))
    this.last = now
    const move = Math.abs(this.left) < 1 ? this.left : this.left * (1 - Math.exp(-passed / this.pace))
    this.left -= move
    // Whole pixels only: letters stay sharp, and nothing is lost to rounding.
    const whole = Math.trunc(this.rest + move)
    this.rest += move - whole
    if (whole) {
      const before = this.root.scrollTop
      this.root.scrollTop = before + whole
      if (this.root.scrollTop === before) { this.stop(); return }
    }
    if (Math.abs(this.left) < 0.5) { this.stop(); return }
    this.frame = requestAnimationFrame(this.step)
  }
}
