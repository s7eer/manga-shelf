/** The field at the top of the calendar. While somebody types, what is known here answers; Enter asks AniList for everything else. */
import { useState, useEffect } from 'react'

interface Props { words: string; onType(words: string): void; onSearch(words: string): void }

export function CalendarSearch({ words, onType, onSearch }: Props) {
  const [text, setText] = useState(words)
  useEffect(() => setText(words), [words])
  return (
    <form className="field site-search" role="search" onSubmit={(event) => { event.preventDefault(); onSearch(text.trim()) }}>
      <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" /><path d="m13 13 4.5 4.5" /></svg>
      <input
        id="calendar-search" type="search" dir="auto" value={text} placeholder="Find any manga, manhwa or manhua" aria-label="Find any manga, manhwa or manhua"
        onChange={(event) => { setText(event.target.value); onType(event.target.value) }}
        onKeyDown={(event) => { if (event.key === 'Escape' && text) { event.preventDefault(); event.stopPropagation(); setText(''); onType('') } }}
      />
      {text && <button type="button" className="field-clear" onClick={() => { setText(''); onType('') }}>Clear</button>}
    </form>
  )
}
