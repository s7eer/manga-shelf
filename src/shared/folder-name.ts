/**
 * A name for a folder. It is cut first and tidied afterwards: a space or a dot at its end, as after the 80th letter of a
 * long title, makes a folder that Explorer can neither open nor delete.
 */
export function safeFolderName(value: string, fallback: string): string {
  const name = value
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
    .replace(/[\ud800-\udbff]$/, '')
    .replace(/[. ]+$/, '')
  return !name || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name) ? fallback : name
}
