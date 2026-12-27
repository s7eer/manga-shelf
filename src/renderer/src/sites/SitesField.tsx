/** The field at the head of the page: a work is looked for on every site, or on the ones that are chosen. */
import { useEffect, useState } from 'react'

export function SitesField({ query, where, onSearch }: { query: string; /** "Hazelwood", "3 sites". Null = every site. */ where: string | null; onSearch(query: string): void }) {
  const [text, setText] = useState(query)
  useEffect(() => setText(query), [query])
  const label = where ? `Find a series on ${where}` : 'Find a series'
  return (
    <form className="field sites-field" role="search" onSubmit={(event) => { event.preventDefault(); onSearch(text.trim()) }}>
      {/* Somebody who has typed presses it like a button. With the keyboard it is Enter. */}
      <svg className="field-look" viewBox="0 0 20 20" aria-hidden="true" onClick={(event) => event.currentTarget.closest('form')!.requestSubmit()}><circle cx="8.5" cy="8.5" r="5.5" /><path d="m13 13 4.5 4.5" /></svg>
      <input id="site-search" type="search" dir="auto" value={text} placeholder={label} aria-label={label} onChange={(event) => setText(event.target.value)} />
      {(text || query) && <button type="button" className="field-clear" onClick={() => { setText(''); onSearch('') }}>Clear</button>}
    </form>
  )
}
