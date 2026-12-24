/**
 * Picture addresses written inside a page's scripts. An address is taken whole
 * first and looked at afterwards, so every letter is read once: one long address
 * with many slashes and no picture in it used to stop the app for minutes.
 */

/** From "https:" to the first letter an address cannot hold. In JSON a slash is written "\/". */
const ADDRESS = /https?:(?:\\?\/){2}(?:[^"'\s<>()\\]|\\\/)+/gi
const PICTURE_ENDING = /\.(?:jpe?g|png|webp|avif)/gi
/** What may follow the ending: "?v=2", "?fit=(max)". */
const QUERY = /\?[^"'\s<>\\]*/y

export function imageAddresses(code: string): string[] {
  const found: string[] = []
  for (const { 0: address, index } of code.matchAll(ADDRESS)) {
    let end = 0
    for (const ending of address.matchAll(PICTURE_ENDING)) end = ending.index + ending[0].length
    if (!end) continue
    QUERY.lastIndex = index + end
    const query = QUERY.exec(code)?.[0] ?? ''
    found.push((address.slice(0, end) + query).replace(/\\\//g, '/').replace(/\\u0026/g, '&'))
  }
  return found
}
