/** One's own sites as a file, for another computer or for somebody else: one sees which ones go into it. */
import { useEffect, useId, useRef, useState } from 'react'
import { presentError } from '../../../shared/errors'
import type { SitesToSave } from '../../../shared/list-look'
import { showNotice } from '../components/Notices'
import { GroupHead } from './ListedSites'
import { LANGUAGE_NAME, namesInLine } from './names'

export function SaveSites({ onSaved }: { onSaved(): void }) {
  const label = useId()
  const [own, setOwn] = useState<SitesToSave | null>(null)
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const go = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (own) go.current?.focus() }, [own])
  useEffect(() => { void window.mangaShelf.sitesToSave().then(setOwn).catch((cause) => setError(presentError(cause).message)) }, [])
  const sites = own?.sites ?? [], wanted = sites.filter(({ id }) => !left.has(id))
  const save = async (): Promise<void> => {
    setBusy(true)
    setError('')
    try {
      const file = await window.mangaShelf.saveSites(wanted.map(({ id }) => id))
      if (file) {
        showNotice(`${wanted.length} ${wanted.length === 1 ? 'site is' : 'sites are'} in “${file}”.`, [{ label: 'Show', run: () => window.mangaShelf.showSavedSites() }])
        onSaved()
      }
    } catch (cause) {
      setError(presentError(cause).message)
    } finally {
      setBusy(false)
    }
  }
  const toggle = (id: string): void => setLeft((old) => { const next = new Set(old); if (!next.delete(id)) next.add(id); return next })
  return (
    <form className="listed" data-testid="save-sites" onSubmit={(event) => { event.preventDefault(); void save() }}>
      <p className="dialog-note listed-note">Only the sites, nothing about you.</p>
      <div className="listed-rows">
        {own && !sites.length && <p className="dialog-note">There is none that can go into a file.</p>}
        {sites.length > 0 && (
          <section role="group" aria-labelledby={label}>
            <GroupHead id={label} title="Your sites" all={sites.length > 1 ? { count: sites.length, isAll: wanted.length === sites.length, onAll: (on) => setLeft(new Set(on ? [] : sites.map(({ id }) => id))) } : undefined} />
            <ul>
              {sites.map(({ id, name, host, language, novels }) => (
                <li key={id} data-testid="site-to-save" data-site={id}>
                  <label className="listed-site">
                    <span className="listed-mark"><input type="checkbox" checked={!left.has(id)} disabled={busy} onChange={() => toggle(id)} /></span>
                    <span className="listed-words"><b><bdi>{name}</bdi></b><small><bdi>{host}</bdi></small></span>
                    <span className="listed-end">{LANGUAGE_NAME[language]}{novels && ', novels'}</span>
                  </label>
                </li>
              ))}
            </ul>
          </section>
        )}
        {own && own.left.length > 0 && <p className="dialog-note" data-testid="save-left">Not included: <bdi>{namesInLine(own.left)}</bdi>. {own.left.length === 1 ? 'It is' : 'They are'} only reachable on your local network.</p>}
      </div>
      {error && <p className="dialog-error" role="alert">{error}</p>}
      <div className="site-actions">
        <button type="submit" className="button" ref={go} disabled={busy || !wanted.length} data-testid="save-sites-go">{wanted.length ? `Save ${wanted.length} ${wanted.length === 1 ? 'site' : 'sites'}…` : 'Choose sites'}</button>
      </div>
    </form>
  )
}
