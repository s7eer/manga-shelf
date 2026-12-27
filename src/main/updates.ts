import type { AppUpdater, NsisUpdater, ProgressInfo, UpdateDownloadedEvent } from 'electron-updater'
import type { UpdateSnapshot, UpdateStatus } from '../shared/types'

export const UPDATE_STARTUP_DELAY_MS = 15_000
export const UPDATE_INTERVAL_MS = 6 * 60 * 60 * 1000

interface UpdateBackend extends Pick<AppUpdater, 'checkForUpdates' | 'downloadUpdate'>, Pick<NsisUpdater, 'install'> {
  on(event: 'download-progress', listener: (info: ProgressInfo) => void): void
  on(event: 'update-downloaded', listener: (info: UpdateDownloadedEvent) => void): void
}

interface Options {
  currentVersion: string
  automatic: boolean
  portable: boolean
  updater?: UpdateBackend
  unavailableReason?: string
  startupDelayMs?: number
  onChange(snapshot: UpdateSnapshot): void
}

export function isPortable(env: NodeJS.ProcessEnv): boolean {
  return !!env.PORTABLE_EXECUTABLE_DIR
}

function checkFailure(error: unknown): string {
  const detail = error instanceof Error ? error.message : ''
  if (/timed?\s*out|timeout/i.test(detail)) return 'The update server took too long to respond. Try again in a moment.'
  if (/ERR_(?:INTERNET_DISCONNECTED|NETWORK_CHANGED|NAME_NOT_RESOLVED|CONNECTION_REFUSED|CONNECTION_RESET|ADDRESS_UNREACHABLE)|ECONNREFUSED|ENOTFOUND/i.test(detail)) {
    return 'Could not connect to the update server. Check your internet connection and try again.'
  }
  return 'Could not check for updates. Check your connection or try again in a moment.'
}

export class Updates {
  private snapshot: UpdateSnapshot
  private startupTimer?: ReturnType<typeof setTimeout>
  private interval?: ReturnType<typeof setInterval>
  private checking = false
  private reportFailure = false
  private dismissedVersion?: string

  constructor(private readonly options: Options) {
    this.snapshot = {
      currentVersion: options.currentVersion,
      automatic: options.automatic,
      status: options.updater
        ? { kind: 'idle' }
        : { kind: 'disabled', message: options.unavailableReason ?? 'Update checks are not available in this version.' }
    }
    options.updater?.on('download-progress', ({ percent }) => {
      const status = this.snapshot.status
      if (status.kind !== 'downloading' || !Number.isFinite(percent)) return
      const rounded = Math.max(0, Math.min(100, Math.round(percent)))
      if (status.percent !== rounded) this.setStatus({ ...status, percent: rounded })
    })
    options.updater?.on('update-downloaded', ({ version }) => {
      if (this.snapshot.status.kind === 'downloading') this.setStatus({ kind: 'ready', version, dismissed: false })
    })
  }

  get(): UpdateSnapshot {
    return this.snapshot
  }

  start(): void {
    if (!this.options.updater || !this.snapshot.automatic || this.startupTimer || this.interval) return
    this.startupTimer = setTimeout(() => {
      this.startupTimer = undefined
      this.interval = setInterval(() => { void this.check(false) }, UPDATE_INTERVAL_MS)
      void this.check(false)
    }, this.options.startupDelayMs ?? UPDATE_STARTUP_DELAY_MS)
  }

  stop(): void {
    clearTimeout(this.startupTimer)
    clearInterval(this.interval)
    this.startupTimer = undefined
    this.interval = undefined
  }

  setAutomatic(automatic: boolean): void {
    this.snapshot = { ...this.snapshot, automatic }
    this.options.onChange(this.snapshot)
    if (automatic) this.start()
    else this.stop()
  }

  async check(manual: boolean): Promise<void> {
    const { updater, portable } = this.options
    const previous = this.snapshot.status
    if (!updater || previous.kind === 'ready' || (!manual && !this.snapshot.automatic)) return
    if (this.checking) {
      this.reportFailure ||= manual
      return
    }
    this.checking = true
    this.reportFailure = manual
    this.setStatus({ kind: 'checking' })
    try {
      const result = await updater.checkForUpdates()
      if (!result) throw new Error('Update check unavailable')
      if (!result.isUpdateAvailable) {
        this.setStatus({ kind: 'up-to-date' })
        return
      }
      const { version } = result.updateInfo
      if (portable) {
        const dismissed = this.dismissedVersion === version
        this.setStatus({ kind: 'available', version, dismissed })
        return
      }
      this.setStatus({ kind: 'downloading', percent: 0 })
      await updater.downloadUpdate(result.cancellationToken)
    } catch (error) {
      const downloading = this.snapshot.status.kind === 'downloading'
      const message = downloading
        ? 'Could not download the update. Check your internet connection and try again.'
        : checkFailure(error)
      const quietStatus = previous.kind === 'available' ? previous : { kind: 'idle' } as const
      this.setStatus(this.reportFailure ? { kind: 'failed', message } : quietStatus)
    } finally {
      this.checking = false
    }
  }

  dismiss(): void {
    const status = this.snapshot.status
    if (status.kind === 'ready' || status.kind === 'available') {
      this.dismissedVersion = status.version
      this.setStatus({ ...status, dismissed: true })
    }
  }

  installOnQuit(restart: boolean): boolean {
    if (this.snapshot.status.kind !== 'ready' || !this.options.updater) return false
    // The app has already closed its windows and flushed their final saves.
    // NSIS runs silently and launches the new version only on an explicit restart.
    return this.options.updater.install(true, restart)
  }

  private setStatus(status: UpdateStatus): void {
    this.snapshot = { ...this.snapshot, status }
    this.options.onChange(this.snapshot)
  }
}
