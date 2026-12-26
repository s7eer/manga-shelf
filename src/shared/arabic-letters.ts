/** What is always right in Arabic, whatever a line says. Nothing here needs to understand it. */

/** Letters of Persian that look like Arabic ones in some places of a word and not in others. */
const PERSIAN: Record<string, string> = { ی: 'ي', ک: 'ك' }

/**
 * Quotation marks that stand twice. A quotation can begin or end inside another one, so of « and » only those go that have none to go with, and none in
 * a line that has only one kind: its quotation goes on in another bubble.
 */
function quotedOnce(text: string): string {
  const once = text.replace(/([“”"])\1+/g, '$1'), begins = once.split('«').length - 1, ends = once.split('»').length - 1
  if (!begins || !ends || begins === ends) return once
  return once.replace(ends > begins ? /»»+/g : /««+/g, (marks) => marks[0].repeat(Math.max(1, marks.length - Math.abs(ends - begins))))
}

/** A line with Arabic letters only, and each quotation mark once. */
export const inArabicLetters = (text: string): string => quotedOnce(text.replace(/[یک]/g, (letter) => PERSIAN[letter]))
