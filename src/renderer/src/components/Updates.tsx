import { useEffect, useState } from 'react'
import type { UpdateSnapshot, UpdateStatus } from '../../../shared/types'
import { hasBackend } from '../state/library'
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

function UpdateAction({ status }: { status: UpdateStatus }) {
  if (status.kind !== 'ready' && status.kind !== 'available') return null
  const act = () => {
    const work = status.kind === 'ready' ? window.mangaShelf.restartForUpdate() : window.mangaShelf.openUpdateRelease()
    void work.catch(() => showNotice(status.kind === 'ready'
      ? 'Could not restart Manga Shelf. Try again, or close the app to install the update.'
      : 'Could not open the release page. Try again in a moment.'))
  }
  return (
    <button type="button" className="reader-control small" onClick={act}>
      {status.kind === 'ready' ? 'Restart now' : 'Open release page'}
    </button>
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
      setError('Could not save your update preference. Try again in a moment.')
    } finally {
      setSaving(false)
    }
  }
  const check = () => {
    setError('')
    void window.mangaShelf.checkForUpdate().catch(() => setError('Could not check for updates. Try again in a moment.'))
  }
  return (
    <section className="settings-section" aria-labelledby="update-settings-title">
      <h3 id="update-settings-title" className="review-head">Updates</h3>
      <p className="micro">Current version {snapshot.currentVersion}</p>
      <label className="check settings-row">
        <input type="checkbox" checked={snapshot.automatic} disabled={saving || status.kind === 'disabled'}
          onChange={(event) => void changeAutomatic(event.target.checked)} />
        Check for updates automatically
      </label>
      <div className="folder-row">
        <button type="button" className="reader-control small" onClick={check}
          disabled={status.kind === 'disabled' || status.kind === 'ready'}>
          Check now
        </button>
        <UpdateAction status={status} />
      </div>
      <p className="micro" data-testid="update-status" role="status">{statusText(status)}</p>
      {error && <p className="dialog-error" role="alert">{error}</p>}
    </section>
  )
}
