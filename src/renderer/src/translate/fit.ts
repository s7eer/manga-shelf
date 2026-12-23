/** Choosing the size and line breaks of the lettering. No drawing here, so tests can use it. */

const FAMILY = '"Readex Pro", "Segoe UI", sans-serif'
/** Line height, as a share of the size. */
export const LINE = 1.32
/** Sizes on a page 1600 pixels tall. */
const LARGEST = 30
const SMALLEST = 9

export const fontOf = (size: number): string => `600 ${size}px ${FAMILY}`

/** Break text into lines no wider than `width`; null when a single word does not fit. */
export function wrap(text: string, width: number, measure: (part: string) => number): string[] | null {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(' ')) {
    const longer = line ? `${line} ${word}` : word
    if (measure(longer) <= width) { line = longer; continue }
    if (!line || measure(word) > width) return null
    lines.push(line)
    line = word
  }
  if (line) lines.push(line)
  return lines
}

/** The largest size at which the text fits its rectangle, and its lines there. */
export function fit(text: string, width: number, height: number, measureAt: (size: number) => (part: string) => number): { size: number; lines: string[] } {
  for (let size = LARGEST; size > SMALLEST; size -= 0.5) {
    if (size * LINE > height && size > SMALLEST + 1) continue
    const lines = wrap(text, width, measureAt(size))
    if (lines && lines.length * size * LINE <= height) return { size, lines }
  }
  return { size: SMALLEST, lines: wrap(text, width * 1.4, measureAt(SMALLEST)) ?? [text] }
}
