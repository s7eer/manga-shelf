/**
 * The check of a site that is to be added, or that has moved. It takes a minute or more on a real site and goes on when
 * the dialog is closed: whoever opens the dialog again finds the check, or what came of it.
 */
import { useSyncExternalStore } from 'react'
import type { SiteCheck, SiteStep, SiteStepState } from '../../../shared/sites'

export interface RunningCheck {
  /** The site that gets a new address; null = a new site. */
  moving: string | null
  address: string
  steps: Partial<Record<SiteStep, SiteStepState>>
  checking: boolean
  result: SiteCheck | null
  /** It ended without any answer. */
  broken: boolean
}

const none = (moving: string | null, address = ''): RunningCheck => ({ moving, address, steps: {}, checking: false, result: null, broken: false })

let current = none(null)
/** Only the check that was started last may say anything. */
let run = 0
const listeners = new Set<() => void>()
const change = (next: Partial<RunningCheck>): void => {
  current = { ...current, ...next }
  for (const listener of listeners) listener()
}

export async function startSiteCheck(moving: string | null, address: string): Promise<void> {
  const mine = ++run
  const say = (next: Partial<RunningCheck>): void => { if (mine === run) change(next) }
  change({ ...none(moving, address), checking: true })
  const off = window.mangaShelf.onSiteCheckStep((step, state) => say({ steps: { ...current.steps, [step]: state } }))
  try {
    say({ checking: false, result: await window.mangaShelf.checkSite(address, moving ?? undefined) })
  } catch {
    say({ checking: false, broken: true })
  } finally {
    off()
  }
}

/** Its result was used, or seen and left. One that still runs goes on. */
export function forgetSiteCheck(address = ''): void {
  if (!current.checking) change(none(current.moving, address))
}

/** Nobody wants to know any more: another address can be checked at once. */
export function stopSiteCheck(): void {
  run++
  change(none(current.moving, current.address))
}

/** The check for this site, or an empty one. */
export function useSiteCheck(moving: string | null): RunningCheck {
  const check = useSyncExternalStore((listener) => { listeners.add(listener); return () => { listeners.delete(listener) } }, () => current)
  return check.moving === moving ? check : none(moving)
}
