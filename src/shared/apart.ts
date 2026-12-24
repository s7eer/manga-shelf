/** Letters that run from right to left. */
const RTL_LETTERS = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/

/**
 * A name inside an English line that is one piece of text. Without these marks the numbers behind an Arabic name
 * jump to its other side: "الفصل 1 · 4% read" is shown with the 4 before the name. In the page itself `<bdi>` does the same.
 */
export const apart = (name: string): string => (RTL_LETTERS.test(name) ? `\u2068${name}\u2069` : name)
