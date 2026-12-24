import { useCallback, useEffect, useRef, useState } from 'react'
import type { LibraryCopy } from '../../../shared/types'
import { plural } from '../components/common'
import { showNotice } from '../components/Notices'
import { hasBackend, useLibrary } from '../state/library'
import { Item, SaveError, useSaving } from './parts'

const WHY: Record<LibraryCopy['why'], string> = {
  recent: 'a little earlier',
  day: 'before that day’s changes',
  update: 'before an update',
  replaced: 'before you went back to a copy',
  aside: 'put aside because it could not be opened then'
}

const count = (number: number, word: string): string => plural(number, word).replace(/^\d+/, number.toLocaleString('en-US'))
const dayOf = (at: number): string => new Date(at).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
const timeOf = (at: number): string => new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })

/** The older copies of the library. Choosing one asks first; what is there now is kept as a copy. */
export function LibraryCopyList() {
  const { goBackToCopy } = useLibrary()
  const [copies, setCopies] = useState<LibraryCopy[] | null>(null)
  const [chosen, setChosen] = useState<string | null>(null)
  const { saving, error, save } = useSaving()
  const look = useCallback(async () => setCopies(await window.mangaShelf.listLibraryCopies()), [])
  useEffect(() => {
    if (hasBackend()) void save(look)
  }, [save, look])
  // The reason stands above the list, and the row that was pressed can be far below.
  const reason = useRef<HTMLDivElement>(null)
  useEffect(() => { if (error) reason.current?.scrollIntoView({ block: 'center' }) }, [error])

  const goBack = (copy: LibraryCopy) => save(async () => {
    try {
      await goBackToCopy(copy.id)
    } catch (cause) {
      // The copies may have moved on since the list was made: what can be chosen now is shown beside the reason.
      setChosen(null)
      await look().catch(() => {})
      throw cause
    }
    // The shelf is as old as the copy, and so is the list of each work: nothing that came later is added again by itself.
    showNotice(`Your library is as it was on ${dayOf(copy.savedAt)}. What you had before is in the list of copies. For what came later, “Rescan folder” finds newer chapters and “Add” brings back a work.`)
  })

  return (
    <div className="set-copies" data-testid="library-copies-list">
      <div ref={reason}><SaveError error={error} /></div>
      {copies === null && !error && <p className="micro" role="status">Looking for copies&#8230;</p>}
      {copies?.length === 0 && <p className="micro">There is no older copy yet. The first one is made the next time something changes.</p>}
      {copies?.map((copy) => (
        <div className="set-folder" key={copy.id} data-testid="library-copy" data-why={copy.why}>
          <div>
            <p className="set-copy-day">{dayOf(copy.savedAt)}, {timeOf(copy.savedAt)}</p>
            <p className="micro">{count(copy.works, 'work')} &#183; {count(copy.chapters, 'chapter')} &#183; {WHY[copy.why]}</p>
          </div>
          {copy.open ? <p className="micro set-copy-open" data-testid="library-copy-open">Open now</p> : chosen !== copy.id
            ? <button type="button" className="reader-control small" disabled={saving} data-testid="library-copy-choose" onClick={() => setChosen(copy.id)}>Go back to this</button>
            : (
              <div className="set-confirm" role="group" aria-label="Confirm going back to this copy">
                <p>Your shelf, reading places and marks will be as they were then. What you have now is kept as a copy for at least two weeks, so you can come back. Your manga files are not touched.</p>
                <div className="set-check">
                  <button type="button" className="button" disabled={saving} data-testid="library-copy-confirm" onClick={() => void goBack(copy)}>{saving ? 'Going back…' : 'Go back'}</button>
                  <button type="button" className="reader-control" disabled={saving} onClick={() => setChosen(null)}>Cancel</button>
                </div>
              </div>
            )}
        </div>
      ))}
    </div>
  )
}

/** The place of the copies in Settings, Library. They are read only when somebody wants to see them. */
export function LibraryCopies() {
  const [open, setOpen] = useState(false)
  return (
    <Item title="Go back to an older copy" testId="library-copies"
      text="Manga Shelf keeps copies of your library: one for each of the last days, and one from before each update. They help when something was removed by mistake or a list looks wrong."
      side={<button type="button" className="reader-control" disabled={!hasBackend()} aria-expanded={open} data-testid="show-library-copies" onClick={() => setOpen(!open)}>{open ? 'Hide copies' : 'Show copies'}</button>}>
      {open && <LibraryCopyList />}
    </Item>
  )
}
