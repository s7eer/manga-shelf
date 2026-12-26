/**
 * Three hundred chapters wait in the evening, and a PC that sleeps after some idle minutes, as most do, has five of them
 * in the morning. So it is kept awake while there is work, as browsers do it for a download. The screen may go dark. On a
 * battery nothing is kept awake: a laptop that is empty in the morning is worse than one that has to go on.
 */
import type { SourceDownloadJobState } from '../shared/sources'

/** What Electron's powerSaveBlocker does. */
export interface Blocker {
  start(type: 'prevent-app-suspension'): number
  stop(id: number): void
}

export class StayAwake {
  private readonly work = new Set<string>()
  private held: number | null = null

  constructor(private readonly blocker: Blocker, private readonly isOnBattery: () => boolean) {}

  /** This kind of work goes on, or has ended. */
  want(kind: string, on: boolean): void {
    if (on) this.work.add(kind)
    else this.work.delete(kind)
    this.powerChanged()
  }

  /** The plug was pulled, or put in. */
  powerChanged(): void {
    const hold = this.work.size > 0 && !this.isOnBattery()
    if (hold && this.held === null) this.held = this.blocker.start('prevent-app-suspension')
    else if (!hold && this.held !== null) {
      this.blocker.stop(this.held)
      this.held = null
    }
  }
}

/** With a site that has brought nothing for this long the PC may sleep: its chapters go on when it wakes up. */
const SILENT_MS = 30 * 60_000

/** Says of each new state of the downloads whether there is anything to stay awake for. */
export function bringsSomething(now: () => number = Date.now): (jobs: readonly SourceDownloadJobState[]) => boolean {
  let last = ''
  let since = now()
  return (jobs) => {
    const active = jobs.filter((job) => job.status === 'queued' || job.status === 'running')
    const state = `${active.length} ${jobs.reduce((sum, job) => sum + job.pagesDone, 0)}`
    if (state !== last) [last, since] = [state, now()]
    return active.length > 0 && now() - since < SILENT_MS
  }
}
