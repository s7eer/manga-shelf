import { useState } from 'react'
import { Icon } from '../components/icons'
import { PopMenu, type MenuPlace } from '../components/PopMenu'
import { useOpened } from './OpenedFiles'

/** In the bar of the reader, for files that were opened from outside: the others that came with this one, and the way into the library. */
export function KeepOnShelf() {
  const { beside, isOnlyOpen, keep, keeping } = useOpened()
  const [at, setAt] = useState<MenuPlace | null>(null)
  const more = beside.length - 1
  return (
    <>
      {isOnlyOpen && <span hidden data-only-open />}
      {more > 0 && (
        <button type="button" className="reader-box opened-more has-menu" id="opened-more" aria-haspopup="menu" aria-expanded={at !== null}
          onClick={(event) => { const below = event.currentTarget.getBoundingClientRect(); setAt((open) => (open ? null : { below })) }}>{more} more</button>
      )}
      {at && <PopMenu label="Opened together" at={at} items={beside.map(({ name, isOpen, open }) => ({ label: name, checked: isOpen, run: () => { if (!isOpen) open() } }))} onClose={() => setAt(null)} />}
      {keeping === 'done' ? <p className="reader-box keep-on-shelf is-kept" role="status"><Icon name="check" size={18} /><span>On the shelf</span></p>
        : keep && (
          <button type="button" className="reader-box keep-on-shelf" id="keep-on-shelf" title="Keep on the shelf" disabled={keeping === 'now'} onClick={keep}>
            <Icon name="books" size={18} /><span>Keep on the shelf</span>
          </button>
        )}
    </>
  )
}
