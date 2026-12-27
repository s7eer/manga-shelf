import { useEffect, useRef, useState } from 'react'
import { ANILIST_DEVELOPER_URL, ANILIST_PIN_REDIRECT, type AniListStatus, type AniListSyncState } from '../../../shared/anilist'
import type { ComicVineStatus } from '../../../shared/online'
import { plural } from '../components/common'
import { useLibrary } from '../state/library'

/** The optional accounts. Keys and logins are stored encrypted by the main process. */
export function AccountsPane() {
  const { syncAniListProgress } = useLibrary()
  return (
    <div>
      <h2>Accounts</h2>
      <p className="set-lead">Both are optional.</p>
      <ComicVineKeySection />
      <AniListSection onConnected={syncAniListProgress} />
    </div>
  )
}

/** Optional ComicVine key: stored encrypted by the main process; only "is one saved" comes back. */
function ComicVineKeySection() {
  const [status, setStatus] = useState<ComicVineStatus | null>(null)
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [good, setGood] = useState(false)

  useEffect(() => {
    void window.mangaShelf.getComicVineStatus().then(setStatus).catch(() => setStatus({ keySet: false, secureStorage: false }))
  }, [])

  const report = (text: string, ok: boolean) => { setMessage(text); setGood(ok) }

  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    try {
      await work()
    } catch (cause) {
      console.error('ComicVine key action failed', cause)
      report('Something went wrong. Try again.', false)
    } finally {
      setBusy(false)
    }
  }

  const save = () => run(async () => {
    const result = await window.mangaShelf.saveComicVineKey(key)
    if (!result.ok) return report(result.message, false)
    setStatus(result.value); setKey('')
    report('Key saved.', true)
  })

  const test = () => run(async () => {
    const typed = key.trim()
    if (!typed && !status?.keySet) return report('Paste your key first.', false)
    report('Testing…', true)
    const result = await window.mangaShelf.testComicVineKey(typed || null)
    if (!result.ok) return report(result.message, false)
    if (!typed) return report('The saved key works.', true)
    const saved = await window.mangaShelf.saveComicVineKey(typed)
    if (!saved.ok) return report(`The key works, but: ${saved.message}`, false)
    setStatus(saved.value); setKey('')
    report('The key works and is saved.', true)
  })

  const remove = () => run(async () => {
    setStatus(await window.mangaShelf.removeComicVineKey())
    report('Key removed.', true)
  })

  return (
    <section className="settings-section" aria-labelledby="comicvine-title">
      <h3 id="comicvine-title">ComicVine</h3>
      <p className="dialog-note">
        More covers than AniList has.{' '}
        <button type="button" className="link-button" onClick={() => window.mangaShelf.openComicVineSignup()} data-testid="get-key">Get a free key</button>
      </p>
      <p className="micro" data-testid="key-status">
        {status === null ? '' : status.keySet ? 'A key is saved.' : 'No key saved yet.'}
        {status && !status.secureStorage ? " This computer can't store the key securely, so it can't be saved." : ''}
      </p>
      <input type="password" className="key-input" value={key} placeholder={status?.keySet ? 'Paste a new key to replace it' : 'Paste your ComicVine API key'}
        autoComplete="off" spellCheck={false} aria-label="ComicVine API key" data-testid="comicvine-key"
        onChange={(e) => setKey(e.target.value)} />
      <div className="settings-row">
        <button type="button" className="reader-control" onClick={() => void test()} disabled={busy} data-testid="test-key">Test key</button>
        <button type="button" className="reader-control" onClick={() => void save()} disabled={busy || !key.trim()} data-testid="save-key">Save key</button>
        {status?.keySet && <button type="button" className="reader-control" onClick={() => void remove()} disabled={busy}>Remove key</button>}
      </div>
      {message && <p className={good ? 'micro' : 'dialog-error'} role="status" data-testid="key-message">{message}</p>}
    </section>
  )
}

/**
 * AniList account (optional): the reader makes an AniList app once, approves it in the
 * browser, and pastes the token back. The token is encrypted like the ComicVine key.
 */
function AniListSection({ onConnected }: { onConnected: () => void }) {
  const [status, setStatus] = useState<AniListStatus | null>(null)
  const [clientId, setClientId] = useState('')
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [good, setGood] = useState(false)
  /** Somebody has changed the field already: an answer on its way must not write over it. */
  const typed = useRef(false)
  /** The last news of syncing, kept even if it came before the first status. */
  const sync = useRef<AniListSyncState | null>(null)

  useEffect(() => {
    void window.mangaShelf.getAniListStatus().then((value) => {
      const heard = sync.current
      setStatus((old) => old ?? (heard ? {
        ...value, pendingSync: heard.pending, lastSyncError: heard.lastError, lastSyncedAt: heard.lastSyncedAt
      } : value))
      if (!typed.current) setClientId(value.clientId ?? '')
    }).catch(() => setStatus({
      clientId: null, connected: false, userName: null, secureStorage: false, pendingSync: 0, lastSyncError: null, lastSyncedAt: null
    }))
  }, [])

  // Pending count and retry errors arrive from the main process while the page is open.
  useEffect(() => {
    return window.mangaShelf.onAniListSync((state) => {
      sync.current = state
      setStatus((old) => old && {
        ...old,
        pendingSync: state.pending,
        lastSyncError: state.lastError,
        lastSyncedAt: state.lastSyncedAt
      })
    })
  }, [])

  const report = (text: string, ok: boolean) => { setMessage(text); setGood(ok) }

  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    try {
      await work()
    } catch (cause) {
      console.error('AniList account action failed', cause)
      report('Something went wrong. Try again.', false)
    } finally {
      setBusy(false)
    }
  }

  const saveClient = () => run(async () => {
    const result = await window.mangaShelf.saveAniListClientId(clientId.trim())
    if (!result.ok) return report(result.message, false)
    setStatus(result.value)
    report('Client ID saved. Now open the approval page.', true)
  })

  const authorize = () => run(async () => {
    const result = await window.mangaShelf.openAniListAuthorize()
    if (!result.ok) return report(result.message, false)
    report('Approve Manga Shelf in your browser, then paste the token it shows here.', true)
  })

  const connect = () => run(async () => {
    const result = await window.mangaShelf.connectAniList(token.trim())
    if (!result.ok) return report(result.message, false)
    setStatus(result.value)
    setToken('')
    onConnected()
    report(`Signed in as ${result.value.userName ?? 'your AniList account'}.`, true)
  })

  const disconnect = () => run(async () => {
    setStatus(await window.mangaShelf.disconnectAniList())
    setToken('')
    report('Signed out.', true)
  })

  const syncLine = status?.connected
    ? status.lastSyncError === 'unauthorized'
      ? 'AniList did not accept the saved sign-in. Sign out and sign in again to resume syncing.'
      : status.pendingSync > 0
        ? `${plural(status.pendingSync, 'progress update')} waiting to sync${status.lastSyncError === 'offline' ? ' — you are offline' : ''}.`
        : status.lastSyncedAt
          ? `Progress sync is up to date.${status.lastSyncError ? ' The last attempt failed and will be retried.' : ''}`
          : 'Progress sync is ready.'
    : ''

  return (
    <section className="settings-section" aria-labelledby="anilist-title">
      <h3 id="anilist-title">AniList</h3>
      <p className="dialog-note">
        Keeps your list on AniList up to date as you read. Create an app at{' '}
        <button type="button" className="link-button" onClick={() => window.mangaShelf.openExternal(ANILIST_DEVELOPER_URL)} data-testid="anilist-developer">
          anilist.co/settings/developer
        </button>{' '}
        with the redirect URL <code>{ANILIST_PIN_REDIRECT}</code>, then paste its client ID here.
        {' '}The client ID is the number that page shows for your app.
      </p>
      <div className="add-label">
        <span>App client ID</span>
        <div className="folder-row">
          <input type="text" inputMode="numeric" className="key-input" value={clientId} placeholder="For example 12345"
            aria-label="AniList app client ID" data-testid="anilist-client-id" autoComplete="off" spellCheck={false}
            onChange={(event) => { typed.current = true; setClientId(event.target.value.replace(/[^0-9]/g, '')) }} />
          <button type="button" className="reader-control" onClick={() => void saveClient()} disabled={busy || !clientId.trim()} data-testid="anilist-save-client">
            Save
          </button>
        </div>
      </div>
      <p className="micro" data-testid="anilist-status">
        {status === null ? '' : status.connected ? `Signed in as ${status.userName ?? 'your AniList account'}.` : 'Not signed in.'}
        {status && !status.secureStorage ? " This computer can't store the sign-in securely, so AniList sync can't be used." : ''}
      </p>
      {status?.connected ? (
        <div className="settings-row">
          <button type="button" className="reader-control" onClick={() => void disconnect()} disabled={busy} data-testid="anilist-disconnect">
            Sign out
          </button>
          <span className="micro" data-testid="anilist-pending">{syncLine}</span>
        </div>
      ) : (
        <>
          <div className="settings-row">
            <button type="button" className="reader-control" onClick={() => void authorize()} disabled={busy || !status?.clientId} data-testid="anilist-authorize">
              Open AniList approval page
            </button>
          </div>
          <input type="password" className="key-input" value={token} placeholder="Paste the token AniList shows"
            aria-label="AniList token" data-testid="anilist-token" autoComplete="off" spellCheck={false}
            onChange={(event) => setToken(event.target.value)} />
          <div className="settings-row">
            <button type="button" className="reader-control" onClick={() => void connect()} disabled={busy || !token.trim()} data-testid="anilist-connect">
              Sign in to AniList
            </button>
          </div>
        </>
      )}
      {message && <p className={good ? 'micro' : 'dialog-error'} role="status" data-testid="anilist-message">{message}</p>}
    </section>
  )
}
