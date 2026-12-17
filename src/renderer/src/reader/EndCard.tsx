interface Props {
  /** Extra classes for the box's place in the spread (" is-solo", " is-left", …). */
  placement: string
  width: number
  height: number
  rtl: boolean
  /** The next chapter's label, or null at the end of the series. */
  nextLabel: string | null
  /** Text before "Continue reading" (e.g. "Volume 3 · "). */
  detail?: string
  /** Shown when there is no next chapter. */
  lastTitle?: string
  onNext(): void
}

/** The "End of chapter" card of the paged modes; a click continues into the next chapter. */
export function EndCard({ placement, width, height, rtl, nextLabel, detail = '', lastTitle = 'End of series', onNext }: Props) {
  return (
    <button type="button" className={`page-button end-card${placement}`}
      style={{ width, height }}
      disabled={!nextLabel}
      onClick={onNext}
      aria-label={nextLabel ? `End of chapter. Continue to ${nextLabel}` : lastTitle}>
      <span className="end-inner">
        <span className="eyebrow">End of chapter</span>
        {nextLabel ? (
          <>
            <strong className="end-title">{nextLabel} <span aria-hidden="true">{rtl ? '←' : '→'}</span></strong>
            <span className="micro">{detail}Continue reading</span>
          </>
        ) : (
          <strong className="end-title">{lastTitle}</strong>
        )}
      </span>
    </button>
  )
}
