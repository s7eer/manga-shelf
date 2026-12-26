/**
 * Wrap a remote image URL so it loads through the manga://web/ proxy, which
 * the CSP allows. Never put a raw https URL in an <img> — the CSP blocks it.
 * With `width` (how wide it is shown) a far larger picture comes as a smaller copy.
 * Only these widths: any number would also accept the index of `urls.map(webImageSrc)`.
 */
export function webImageSrc(url: string, width?: 480 | 720): string {
  return `manga://web/${encodeURIComponent(url)}${width ? `?w=${width}` : ''}`
}
