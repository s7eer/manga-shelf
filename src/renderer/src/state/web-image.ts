/** Widths a cover is given in: for a strip of a wall, for a card, and for a large place. */
export const COPY = { strip: 240, card: 480, large: 720 } as const

/**
 * Wrap a remote image URL so it loads through the manga://web/ proxy, which
 * the CSP allows. Never put a raw https URL in an <img> — the CSP blocks it.
 * With `width` (how wide it is shown) a far larger picture comes as a smaller copy.
 * Only these widths: any number would also accept the index of `urls.map(webImageSrc)`.
 */
export function webImageSrc(url: string, width?: (typeof COPY)[keyof typeof COPY]): string {
  return `manga://web/${encodeURIComponent(url)}${width ? `?w=${width}` : ''}`
}

/** The cover of a card for a place that is only so wide, in dots of the screen: the copy for strips where that is sharp enough. */
export function forWidth(src: string, dots: number): string {
  return src.endsWith(`?w=${COPY.card}`) && dots <= COPY.strip * 1.05 ? src.replace(/\d+$/, String(COPY.strip)) : src
}
