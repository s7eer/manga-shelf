import { widthOf } from './day-page'
import { cssVars } from '../components/common'
import { TOWN } from '../drawn/ink'
import { Slice } from '../drawn/Slice'
import { bringBackBackup } from '../state/backup'
import { hasBackend } from '../state/library'
import { useNav } from '../state/nav'
import { useSourceList } from '../state/sources'

/** How wide its name can get, in letters of one size: they stand a little closer than they are cut. */
const WIDE = widthOf('Manga') - 0.02 * 5

/** Home before the first work is there: a book that is open and not printed yet. Files can be dropped anywhere on the window. `isAlone`: no library stands under it, with a button of its own to add works. */
export function Welcome({ onAdd, isAlone }: { onAdd: () => void; isAlone: boolean }) {
  const { navigate } = useNav(), { sources } = useSourceList()
  return (
    <div className="first-page first-day" data-testid="first-day">
      <div className="first-day-scene"><Slice src={TOWN} /></div>
      <EmptyBook />
      <div className="first-words">
        <h1 id="hero-title" style={cssVars({ '--wide': WIDE })}><span>Manga</span> <span>Shelf</span></h1>
        <div className="first-actions">
          <button type="button" className="button" id={isAlone ? 'add' : undefined} onClick={onAdd} data-focus-key="hero-add" data-testid="welcome-add">Add your files</button>
          {hasBackend() && (
            <div>
              <button type="button" className="reader-control" onClick={() => navigate({ name: 'sources' }, { focusKey: 'hero-sites' })} data-focus-key="hero-sites" data-testid="welcome-sites">{sources.length ? 'Open Sites' : 'Add a site'}</button>
              <button type="button" className="reader-control" onClick={() => bringBackBackup()} data-focus-key="hero-backup" data-testid="welcome-backup">Restore a backup&#8230;</button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/** One page of paper from its outer edge to the fold. */
const Paper = ({ id, from }: { id: string; from: 'left' | 'right' }) => (
  <linearGradient id={id} x1={from === 'left' ? 0 : 1} x2={from === 'left' ? 1 : 0}>
    <stop offset="0" className="paper-side" /><stop offset=".4" className="paper-middle" /><stop offset=".9" className="paper-side" /><stop offset="1" className="paper-fold" />
  </linearGradient>
)
/** Frames without a drawing, and one balloon that says what belongs in them. */
const EmptyBook = () => (
  <div className="first-day-book" aria-hidden="true">
    <svg viewBox="0 0 1420 1000">
      <defs><Paper id="paper-left" from="left" /><Paper id="paper-right" from="right" /></defs>
      <path className="paper-foot" d="M0 990H1420M0 982H1420" strokeWidth="4" /><rect width="710" height="980" fill="url(#paper-left)" /><rect x="710" width="710" height="980" fill="url(#paper-right)" />
      <path className="frames" d="M50 46H652V420L50 470ZM50 500L330 477L300 934H50ZM362 474L652 450V934H332ZM768 46H1370V560L768 620ZM768 650L1370 590V934H768Z" />
      <g className="balloon"><path d="M960 420l-70 120l130 -92Z" /><ellipse cx="1069" cy="300" rx="246" ry="156" /><path d="M968 414l-52 86l98 -66Z" stroke="none" /></g>
      <text x="1069" y="290">Drop your</text><text x="1069" y="362">files here</text>
    </svg>
  </div>
)
