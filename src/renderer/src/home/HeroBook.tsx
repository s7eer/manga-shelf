import type { OpenBook } from './useOpenBook'

/**
 * A book lying open at the last two pages that were read. The page read last is
 * the one that lifts towards the reader; under it is only blank paper, so the
 * next page stays a surprise. Which side it is on follows the reading direction.
 */
export function HeroBook({ book, rtl, label, onOpen }: { book: OpenBook; rtl: boolean; label: string; onOpen: () => void }) {
  const page = (url: string | null) => url && <img src={url} alt="" draggable={false} />
  return (
    <button type="button" className={`hero-book${rtl ? '' : ' is-ltr'}`} id="hero-book" aria-label={label} data-focus-key="hero-book" onClick={onOpen}>
      <span className="hero-book-body" aria-hidden="true">
        <span className="hero-book-board" />
        <span className="hero-book-block is-near" />
        <span className="hero-book-block is-far" />
        <span className="hero-leaf is-near">{page(book.earlier)}</span>
        <span className="hero-leaf is-far is-blank" />
        <span className="hero-leaf is-far is-turning">{page(book.latest)}</span>
        <span className="hero-book-ribbon" />
      </span>
    </button>
  )
}
