/** Pages by their numbers: "Page 7", "Pages 3, 7 and 12", or only how many there are when they are too many to name. */
export function pagesCalled(pages: readonly number[]): string {
  const sorted = [...pages].sort((a, b) => a - b)
  if (sorted.length === 1) return `Page ${sorted[0]}`
  return sorted.length > 5 ? `${sorted.length} pages` : `Pages ${sorted.slice(0, -1).join(', ')} and ${sorted.at(-1)}`
}
