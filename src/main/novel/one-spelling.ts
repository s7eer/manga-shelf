import { shielded, unshielded } from '../../shared/name-places'
import type { NovelTranslation } from '../../shared/novel'
import { respelled, says, type Named } from '../../shared/respell'
import type { KnownName } from '../../shared/translate'

/** A part as it was translated. */
export interface TranslatedPart {
  paragraphs: readonly string[]
  originals: readonly string[]
  /** The names that went along with the question, those that came with the answer, and which of these the names book has otherwise. */
  told: readonly KnownName[]
  said: readonly KnownName[]
  wrong: readonly Named[]
}

/**
 * The part with its names as the names book has them now. A short name can be a word as well ("هو" is Hu, and "he"): the
 * original says where the name is meant (shared/name-places.ts). `names`: how each of them is written in it.
 */
export function inOneSpelling({ paragraphs, originals, told, said, wrong }: TranslatedPart, book: readonly Named[]): { paragraphs: string[]; names: KnownName[] } {
  const text = paragraphs.join('\n')
  const now = new Map(book.map((entry) => [entry.name, entry]))
  /** Told how to write a name, an answer may still write it as it was before the person corrected it. */
  const asWritten = (entry: KnownName): KnownName => {
    const { arabic, ways } = now.get(entry.name) ?? { ...entry, ways: [] }
    return { ...entry, arabic: entry.arabic === arabic ? ways.find((way) => says(text, way)) ?? arabic : entry.arabic }
  }
  /** "قائدة" beside "قائد" in the book is right in its sentence, and nothing to be corrected. */
  const isForm = ({ name, arabic }: KnownName): boolean => (now.get(name)?.arabic ?? arabic) !== arabic && !wrong.some((entry) => entry.name === name)
  const written = [...told.map(asWritten), ...said.filter((entry) => !isForm(entry))]
  const part: NovelTranslation = {
    version: 1, count: originals.length, paragraphs: Object.fromEntries(paragraphs.map((line, at) => [at + 1, line])), names: Object.fromEntries(written.map(({ name, arabic }) => [name, arabic]))
  }
  const right = [...book, ...wrong]
  const { paragraphs: lines, names = {} } = unshielded(respelled(shielded(part, right, ['', ...originals]), right))
  return { paragraphs: paragraphs.map((_line, at) => lines[at + 1]), names: written.map((entry) => ({ ...entry, arabic: names[entry.name] })) }
}
