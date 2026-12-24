import { useSyncExternalStore } from 'react'

/**
 * How much of a strip chapter has gone by, 0 to 1. It changes on every frame while scrolling, so only the
 * slider and the number beside it listen; the reader around them is not drawn again for it.
 */
export class Through {
  private value = 0
  private readonly listeners = new Set<() => void>()

  get = (): number => this.value

  set = (value: number): void => {
    if (value === this.value) return
    this.value = value
    for (const listener of this.listeners) listener()
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
}

/** The whole percent of it; drawn again only when that changes. */
export const usePercent = (through: Through): number => useSyncExternalStore(through.subscribe, () => Math.round(through.get() * 100))
