/** Where a long English word may take a hyphen when a bubble is narrow. Arabic never comes here. */

/** A place to part a word: after `at` characters; `hyphen` adds one where the word has none already. */
export interface Cut {
  at: number
  hyphen: boolean
}

const VOWELS = new Set(['a', 'e', 'i', 'o', 'u'])
const DIGRAPHS = new Set(['th', 'ch', 'sh', 'ph', 'ck', 'ng', 'qu'])
const HYPHENS = new Set(['-', '‐', '–', '—'])

const letters = (text: string): number => (text.match(/\p{L}/gu) ?? []).length
const isLetter = (letter: string | undefined): boolean => !!letter && /[a-z]/i.test(letter)

function inNames(word: string, names: readonly string[]): boolean {
  const bare = word.toLocaleLowerCase().replace(/[^\p{L}'-]/gu, '')
  for (const name of names) {
    const whole = name.toLocaleLowerCase().trim()
    if (!whole) continue
    if (whole === word.toLocaleLowerCase() || whole === bare) return true
    if (whole.split(/\s+/u).some((part) => part === bare || part.split(/[-‐–—]+/u).includes(bare))) return true
  }
  return false
}

/**
 * Where this word may be parted with a hyphen, or null when it may not: seven letters or more, at least three letters on
 * each side, never inside th, ch, sh, ph, ck, ng, qu and never in a name. A hyphen or a compound it already has comes
 * first, then two consonants with a vowel on both sides, then one consonant between two vowels.
 */
export function cutOf(word: string, names: readonly string[] = []): Cut | null {
  if (letters(word) < 7 || inNames(word, names)) return null
  const lower = word.toLocaleLowerCase()
  const found: { at: number; kind: number; hyphen: boolean }[] = []
  for (let at = 1; at < word.length; at++) {
    if (letters(word.slice(0, at)) < 3 || letters(word.slice(at)) < 3) continue
    const [before, after] = [lower[at - 1], lower[at]]
    if (DIGRAPHS.has(`${before}${after}`)) continue
    if (HYPHENS.has(before)) { found.push({ at, kind: 0, hyphen: false }); continue }
    if (isLetter(before) && isLetter(word[at]) && /[a-z]/.test(word[at - 1]) && /[A-Z]/.test(word[at])) {
      found.push({ at, kind: 0, hyphen: true })
      continue
    }
    if (at >= 2 && at + 1 < word.length && VOWELS.has(lower[at - 2]) && isLetter(before) && !VOWELS.has(before) && isLetter(after) && !VOWELS.has(after) && VOWELS.has(lower[at + 1])) {
      found.push({ at, kind: 1, hyphen: true })
      continue
    }
    if (VOWELS.has(before) && isLetter(after) && !VOWELS.has(after) && at + 1 < word.length && VOWELS.has(lower[at + 1])) {
      found.push({ at, kind: 2, hyphen: true })
    }
  }
  if (!found.length) return null
  found.sort((one, two) => one.kind - two.kind || Math.abs(one.at - word.length / 2) - Math.abs(two.at - word.length / 2))
  const [{ at, hyphen }] = found
  return { at, hyphen }
}
