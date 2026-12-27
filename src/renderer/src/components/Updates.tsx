import { useEffect, useState } from 'react'
import type { UpdateSnapshot, UpdateStatus } from '../../../shared/types'
import { hasBackend } from '../state/library'
import { SwitchItem } from '../settings/parts'
import { showNotice } from './Notices'

export function useUpdates(): UpdateSnapshot | null {
  const [snapshot, setSnapshot] = useState<UpdateSnapshot | null>(null)
  useEffect(() => {
    if (!hasBackend()) return
    let receivedStatus = false
    let disposed = false
    const unsubscribe = window.mangaShelf.onUpdateStatus((status) => {
      receivedStatus = true
      setSnapshot(status)
    })
    void window.mangaShelf.getUpdateStatus().then((status) => {
      if (!receivedStatus && !disposed) setSnapshot(status)
    }).catch(() => {
      if (!disposed) showNotice('Could not read the update status.')
    })
    return () => {
      disposed = true
      unsubscribe()
    }
  }, [])
  return snapshot
}

function statusText(status: UpdateStatus): string {
  switch (status.kind) {
    case 'disabled': return status.message
    case 'idle': return 'Ready to check for updates.'
    case 'checking': return 'Checking for updates…'
    case 'up-to-date': return 'You’re up to date.'
    case 'downloading': return `Downloading ${status.percent}%`
    case 'ready': return `Update ready · Version ${status.version}`
    case 'available': return `A new version is available · Version ${status.version}`
    case 'failed': return status.message
  }
}

/** `next`: it is what the screen is for, not one offer among others. */
function UpdateAction({ status, next = false }: { status: UpdateStatus; next?: boolean }) {
  if (status.kind !== 'ready' && status.kind !== 'available') return null
  const act = () => {
    const work = status.kind === 'ready' ? window.mangaShelf.restartForUpdate() : window.mangaShelf.openUpdateRelease()
    void work.catch(() => showNotice(status.kind === 'ready'
      ? 'Could not restart Manga Shelf. Try again, or close the app to install the update.'
      : 'Could not open the release page. Try again in a moment.'))
  }
  return (
    <button type="button" className={next ? 'button' : 'reader-control small'} onClick={act}>
      {status.kind === 'ready' ? 'Restart now' : 'Open release page'}
    </button>
  )
}

/** For somebody who cannot go on without the update: one button that gets it, and what is happening. */
export function UpdateNeeded({ status }: { status: UpdateStatus }) {
  const busy = status.kind === 'checking' || status.kind === 'downloading'
  const there = status.kind === 'ready' || status.kind === 'available'
  const text = status.kind === 'up-to-date' ? 'No newer version was found yet. Try again later.' : status.kind === 'idle' ? '' : statusText(status)
  return (
    <div className="fatal-actions" data-testid="update-needed">
      {there ? <UpdateAction status={status} next /> : (
        <button type="button" className="button" id="get-update" disabled={busy || status.kind === 'disabled'}
          onClick={() => { void window.mangaShelf.checkForUpdate().catch(() => showNotice('Could not check for updates. Try again in a moment.')) }}>Get the update</button>
      )}
      <p className="fatal-text" role="status">{text}</p>
    </div>
  )
}

export function UpdateBanner({ status }: { status: Extract<UpdateStatus, { kind: 'ready' | 'available' }> }) {
  return (
    <div className="app-notice" data-testid="update-banner">
      <span role="status">{status.kind === 'ready' ? 'Update ready' : 'A new version is available'}</span>
      <UpdateAction status={status} />
      <button type="button" className="reader-control small" onClick={() => {
        void window.mangaShelf.dismissUpdate().catch(() => showNotice('Could not dismiss the update. Try again.'))
      }}>Later</button>
    </div>
  )
}

export function UpdateSettings({ snapshot }: { snapshot: UpdateSnapshot }) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const { status } = snapshot
  const changeAutomatic = async (on: boolean) => {
    setSaving(true)
    setError('')
    try {
      await window.mangaShelf.setAutoUpdate(on)
    } catch {
      setError('Could not save this update setting. Try again in a moment.')
    } finally {
      setSaving(false)
    }
  }
  const check = () => {
    setError('')
    void window.mangaShelf.checkForUpdate().catch(() => setError('Could not check for updates. Try again in a moment.'))
  }
  return (
    <section aria-labelledby="update-settings-title">
      <h2 id="update-settings-title">Updates</h2>
      <p className="set-lead">Current version {snapshot.currentVersion}</p>
      <SwitchItem title="Check for updates automatically" text="New versions are downloaded and wait for you to restart."
        checked={snapshot.automatic} disabled={saving || status.kind === 'disabled'} onChange={changeAutomatic} />
      <div className="set-item">
      <div className="set-check">
        <button type="button" className="reader-control small" onClick={check}
          disabled={status.kind === 'disabled' || status.kind === 'ready'}>
          Check now
        </button>
        <UpdateAction status={status} />
      </div>
      <p className="micro" data-testid="update-status" role="status">{statusText(status)}</p>
      </div>
      {error && <p className="dialog-error" role="alert">{error}</p>}
    </section>
  )
}
