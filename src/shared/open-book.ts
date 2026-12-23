/** The two pages the book on Home lies open at, as pictures (JPEG). Null is an empty sheet. */
export interface OpenBookPages {
  /** What they were made from; another key means they are out of date. */
  key: string
  /** The page read last. */
  latest: Uint8Array
  /** The page before it. */
  earlier: Uint8Array | null
}

/** Largest picture kept for one page. */
export const OPEN_BOOK_MAX_BYTES = 2 * 1024 * 1024

const picture = (value: unknown): value is Uint8Array => value instanceof Uint8Array && value.length > 0 && value.length <= OPEN_BOOK_MAX_BYTES

/** Checked pages, or null when they are not usable. */
export function readOpenBook(value: unknown): OpenBookPages | null {
  const pages = value as Partial<OpenBookPages> | null
  if (!pages || typeof pages !== 'object' || typeof pages.key !== 'string' || pages.key.length > 4000 || !picture(pages.latest)) return null
  if (pages.earlier !== null && !picture(pages.earlier)) return null
  return { key: pages.key, latest: pages.latest, earlier: pages.earlier }
}
