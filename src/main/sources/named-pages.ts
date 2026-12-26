/**
 * The pages of a chapter as the data of its page names them: `"pages":["/storage/chapters/7/pages/1.webp",…]`. Such a site
 * draws two pictures and adds the others while somebody reads, but the whole list is there from the start.
 */
import { isRealImageUrl, statedSize } from './base'

const LIST = /(?:pages|images|(?:chapter|page|image)_?(?:images|pages|urls|list))\\?"\s*:\s*\[/gi
const ADDRESS = /\\?"((?:https?:(?:\\?\/){2}|\\?\/)(?:[^"\\\s]|\\\/|\\u0026)+?\.(?:jpe?g|png|webp|avif)(?:\?(?:[^"\\\s]|\\\/|\\u0026)*)?)\\?"/gi
const SIZES = /(?:page|image)_?(?:meta|sizes|dimensions)\\?"\s*:\s*\[/gi
const SIZE = /\\?"width\\?"\s*:\s*(\d+)\s*,\s*\\?"height\\?"\s*:\s*(\d+)/gi
/** A list ends sooner than this. In broken data it never does. */
const LONGEST = 1_000_000
const FEWEST = 3

export interface NamedPages {
  images: string[]
  sizes?: ReturnType<typeof statedSize>[]
}

/** What stands in the brackets that open right before `from`. */
function inBrackets(code: string, from: number): string {
  const end = Math.min(code.length, from + LONGEST)
  let at = from
  for (let depth = 1; at < end; at++) {
    if (code[at] === '[') depth++
    else if (code[at] === ']' && --depth === 0) break
  }
  return code.slice(from, at)
}

const bare = (url: string): string => url.split('?')[0]

/**
 * How the names in the data become addresses: "/storage/chapters/7/pages/1.webp" is shown as "https://cdn.a.com/chapters/7/pages/1.webp".
 * The longest end that both have in common says it. What is before it names a place and no chapter: "/pages/1.webp" alone is in all of them.
 * Null when no picture of the page is the first of the list.
 */
function placeOf(name: string, shown: readonly string[]): ((name: string) => string) | null {
  const parts = bare(name).split('/').filter(Boolean)
  for (let from = 0; from <= parts.length - 2 && !parts.slice(0, from).some((part) => /\d/.test(part)); from++) {
    const end = `/${parts.slice(from).join('/')}`
    const own = shown.find((url) => bare(url).endsWith(end))
    if (!own) continue
    const before = bare(own).slice(0, -end.length)
    const cut = from ? `/${parts.slice(0, from).join('/')}` : ''
    return (other) => before + (other.startsWith(`${cut}/`) ? other.slice(cut.length) : other)
  }
  return null
}

const COUNTED = /\bpages\s*=\s*\[(?=\s*\{\s*"page_image")/
/** So many pages the chapter has: `var pages = [{"page_image":"01.png",…},…]` stands on the pages of a common reader. Null where nothing says so. */
export function countedPages(scripts: readonly string[]): number | null {
  for (const code of scripts) {
    const start = COUNTED.exec(code)
    if (start) return inBrackets(code, start.index + start[0].length).match(/"page_image"/g)?.length ?? null
  }
  return null
}

/** The longest list that begins with a picture the page shows: it can name the pages of other chapters too. */
export function namedPages(scripts: readonly string[], shown: readonly string[]): NamedPages | null {
  const first = new Set(shown.map(bare))
  let best: NamedPages | null = null
  for (const code of scripts) for (const start of code.matchAll(LIST)) {
    const names = [...inBrackets(code, start.index + start[0].length).matchAll(ADDRESS)].map(([, name]) => name.replace(/\\\//g, '/').replace(/\\u0026/g, '&'))
    if (names.length < FEWEST || names.length <= (best?.images.length ?? 0)) continue
    const place = /^\/(?!\/)/.test(names[0]) ? placeOf(names[0], shown) : (name: string): string => (name.startsWith('//') ? `https:${name}` : name)
    const images = place ? [...new Set(names.map(place))].filter(isRealImageUrl) : []
    if (images.length < FEWEST || !first.has(bare(images[0]))) continue
    const sizes = [...code.slice(start.index).matchAll(SIZES)].slice(0, 1).flatMap(({ index, 0: found }) => [...inBrackets(code, start.index + index + found.length).matchAll(SIZE)].map(([, width, height]) => statedSize(width, height)))
    best = { images, ...(sizes.length === images.length ? { sizes } : {}) }
  }
  return best
}
