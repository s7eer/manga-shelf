/** What counts as a fault of a lettered line, from what page.mjs and judge.mjs found out about it. */
const words = (text) => /[\u0620-\u064a0-9a-z]/i.test(text)
export const FAULTS = {
  'old letters left': (line) => !line.kept && (line.left > 0 || line.pieces > 0),
  'outline or drawing painted over': (line) => line.hurt > 40,
  'white box over a drawing': (line) => line.boxed,
  'letters cut off': (line) => line.missing || line.lost > 1,
  'runs into the outline or the drawing': (line) => line.share > 0.5 && line.over > 0.03,
  'nearly touches the outline or the drawing': (line) => line.share > 0.5 && !line.rim && line.near < 0.2,
  'tiny': (line) => line.size < 13.5 && words(line.text),
  'dots or a mark, tiny': (line) => line.size < 13.5 && !words(line.text),
  'far smaller than the original': (line) => line.tall > 30 && line.size * 0.7 < line.tall * 0.5,
  'beside its place': (line) => Math.hypot(line.away?.[0] ?? 0, line.away?.[1] ?? 0) > 0.025
}

export function summary(pages) {
  const names = [...new Set(pages.map(({ chapter }) => chapter))]
  const row = (label, cells) => `${label.padEnd(44)}${cells.map((cell) => String(cell).padStart(14)).join('')}`
  const count = (test, chapter) => pages.filter((page) => !chapter || page.chapter === chapter).flatMap(({ lines }) => lines).filter(test).length
  const times = pages.map(({ ms }) => ms).sort((a, b) => a - b)
  // Of a made-up page it is known what it looks like without its letters.
  const known = pages.flatMap(({ page, lines }) => lines.filter(({ off }) => off !== undefined).map((line) => ({ page, ...line })))
  const mean = (part) => known.reduce((sum, line) => sum + line[part], 0) / known.length
  const place = (label, off, wrong) => `${label.padEnd(52)}${off.toFixed(1).padStart(8)}${`${(wrong * 100).toFixed(1)} %`.padStart(10)}`
  return [
    row('', ['all', ...names]),
    row('pages', [pages.length, ...names.map((name) => pages.filter(({ chapter }) => chapter === name).length)]),
    row('lines', [count(() => true), ...names.map((name) => count(() => true, name))]),
    ...Object.entries(FAULTS).map(([label, test]) => row(label, [count(test), ...names.map((name) => count(test, name))])),
    `milliseconds for a page: half of them under ${times[times.length >> 1]}, the slowest ${times.at(-1)}`,
    ...(known.length ? ['', 'without the old letters, next to the page as it was drawn: steps of grey off, and pixels that are wrong',
      ...known.map(({ page, name, off, wrong }) => place(`${page}: ${name}`, off, wrong)), place('all', mean('off'), mean('wrong'))] : [])
  ].join('\n')
}
