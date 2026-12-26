/** "Back to chapter 818, page 4": there only while somebody is somewhere else than where they read. */
export function WayBackButton({ words, title, className, onBack }: { words: string; title?: string; className: string; onBack(): void }) {
  return (
    <button type="button" className={`way-back ${className}`} id="way-back" data-focus-key="way-back" title={title} onClick={onBack}>
      <i aria-hidden="true" /><span>{words}</span>
    </button>
  )
}

/** The same place at the end of its row in a list of chapters, "Page 4": the chapter opens there. */
export function PlaceLeft({ inside }: { inside: string }) {
  return <span className="place-left"><i aria-hidden="true" />{inside.charAt(0).toUpperCase() + inside.slice(1)}</span>
}
