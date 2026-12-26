/** Letters that run from right to left. */
const RTL_LETTERS = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/

/**
 * A name inside an English line that is one piece of text. Without these marks the numbers behind an Arabic name
 * jump to its other side: "الفصل 1 · 4% read" is shown with the 4 before the name. In the page itself `<bdi>` does the same.
 */
export const apart = (name: string): string => (RTL_LETTERS.test(name) ? `\u2068${name}\u2069` : name)

/** A folder as a sentence names it: "D:\\…\\Manga\\Naruto". Whole paths take three lines, and their last names say which one it is. */
export function shortPath(path: string): string {
  const [, start = '', rest] = /^(\\\\[^\\]+\\|[a-z]:\\)?(.*)$/i.exec(path)!
  const names = rest.split('\\').filter(Boolean)
  return `${start}${names.length > 3 ? '…\\' : ''}${names.slice(names.length > 3 ? -2 : 0).map(apart).join('\\')}`
}
