/** The lists of sites that are kept: what waits in each, and the way to it. */
import { useState } from 'react'
import type { KeptSiteList } from '../../../shared/list-look'
import { newsWords } from './list-words'

export function KeptLists({ lists, disabled, onOpen }: { lists: readonly KeptSiteList[]; disabled: boolean; onOpen(address: string): void }) {
  /** One that is to go: nobody finds its address again by itself. */
  const [asked, setAsked] = useState<string | null>(null)
  if (!lists.length) return null
  return (
    <section className="kept-lists" aria-labelledby="kept-lists-title" data-testid="kept-lists">
      <h3 id="kept-lists-title">Your site lists</h3>
      <ul>
        {lists.map((list) => {
          const { address, name, place } = list, news = newsWords(list)
          return asked === address ? (
            <li key={address} className="kept-list">
              <span className="listed-words"><b>Remove <bdi>{name}</bdi>?</b><small>Your sites stay.</small></span>
              <button type="button" className="reader-control small" autoFocus data-testid="forget-list-confirm" onClick={() => { setAsked(null); void window.mangaShelf.keepSiteList(address, false) }}>Remove</button>
              <button type="button" className="reader-control small" onClick={() => setAsked(null)}>Cancel</button>
            </li>
          ) : (
            <li key={address} className="kept-list">
              <button type="button" className="kept-list-open" disabled={disabled} data-testid="kept-list" onClick={() => onOpen(address)}>
                <span className="listed-words"><b><bdi>{name}</bdi></b><small><bdi>{place}</bdi></small></span>
                {news && <span className={`listed-end${list.fresh + list.others ? ' is-news' : ''}`}>{news}</span>}
              </button>
              <button type="button" className="icon-button" aria-label={`Remove ${name}`} data-testid="forget-list" onClick={() => setAsked(address)}>&#215;</button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
