/**
 * Reader steps. A step is what is on screen at once.
 * `pages` lists 1-based page numbers in reading order (first page read first).
 * `end` marks the "End of chapter" card; in spread mode it fills the empty
 * slot next to a lone final page, otherwise it is its own step.
 */
export interface Step {
  pages: number[]
  end: boolean
}

export interface StepOptions {
  mode: 'spread' | 'single'
  /** Shift the pairing of the first run by one (page 1 shown alone). */
  offset: boolean
}

export function buildSteps(pageCount: number, widePages: Iterable<number>, options: StepOptions): Step[] {
  const wide = new Set(widePages)
  const steps: Step[] = []
  if (pageCount <= 0) return [{ pages: [], end: true }]

  if (options.mode === 'single') {
    for (let page = 1; page <= pageCount; page++) steps.push({ pages: [page], end: false })
    steps.push({ pages: [], end: true })
    return steps
  }

  let page = 1
  let firstRun = true
  while (page <= pageCount) {
    if (wide.has(page)) {
      steps.push({ pages: [page], end: false })
      page += 1
      firstRun = false
      continue
    }
    if (options.offset && firstRun && page === 1) {
      steps.push({ pages: [1], end: false })
      page += 1
      firstRun = false
      continue
    }
    if (page + 1 <= pageCount && !wide.has(page + 1)) {
      steps.push({ pages: [page, page + 1], end: false })
      page += 2
    } else {
      steps.push({ pages: [page], end: false })
      page += 1
    }
    firstRun = false
  }

  const last = steps[steps.length - 1]
  if (last.pages.length === 1 && !wide.has(last.pages[0])) last.end = true
  else steps.push({ pages: [], end: true })
  return steps
}

export function stepIndexForPage(steps: readonly Step[], page: number): number {
  const index = steps.findIndex((step) => step.pages.includes(page))
  if (index >= 0) return index
  return page > 1 ? Math.max(0, steps.length - 1) : 0
}

/** "Pages 5–6 of 19" / "Page 7 of 19" / "End of chapter" */
export function stepCounter(step: Step, pageCount: number): string {
  if (!step.pages.length) return 'End of chapter'
  const sorted = [...step.pages].sort((a, b) => a - b)
  if (sorted.length === 1) return `Page ${sorted[0]} of ${pageCount}`
  return `Pages ${sorted[0]}–${sorted[sorted.length - 1]} of ${pageCount}`
}

export const isWide = (width: number, height: number): boolean => width > height * 1.05
