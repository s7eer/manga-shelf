/**
 * Cutting a paragraph into what is said in one go. Sentence by sentence, starting
 * anywhere, going one back and lighting what is being read are all simple.
 */

export type Span = [start: number, end: number]

/** A sentence longer than this is cut at a comma near its middle, or at a space. */
const LONGEST = 260
const PAUSES = /[,;:،؛–—]\s|…\s?/g

const segmenters = new Map<string, Intl.Segmenter>()
function segmenter(lang: string): Intl.Segmenter {
  let known = segmenters.get(lang)
  if (!known) segmenters.set(lang, (known = new Intl.Segmenter(lang, { granularity: 'sentence' })))
  return known
}

/** Where to cut a long sentence: after the pause nearest its middle, else at a space, else in the middle. */
function cut(text: string): number {
  const middle = text.length / 2
  const nearest = (places: number[]): number | undefined =>
    places.filter((at) => at > text.length * 0.2 && at < text.length * 0.8).sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0]
  return nearest([...text.matchAll(PAUSES)].map((match) => match.index + match[0].length))
    ?? nearest([...text.matchAll(/\s+/g)].map((match) => match.index + match[0].length)) ?? Math.floor(middle)
}

function shorten([start, end]: Span, text: string): Span[] {
  if (end - start <= LONGEST) return [[start, end]]
  const at = start + cut(text.slice(start, end))
  return [...shorten([start, at], text), ...shorten([at, end], text)]
}

/** The sentences of a paragraph, without the spaces around them. What has nothing to say in it (a row of stars) is left out. */
export function sentencesOf(text: string, lang: string): Span[] {
  const spans: Span[] = []
  for (const { segment, index } of segmenter(lang).segment(text)) {
    for (const [start, end] of shorten([index, index + segment.length], text)) {
      const said = text.slice(start, end)
      const from = start + (said.length - said.trimStart().length)
      const to = end - (said.length - said.trimEnd().length)
      if (/[\p{L}\p{N}]/u.test(said)) spans.push([from, to])
      // A closing quote or a dash alone belongs to the sentence before it.
      else if (spans.length && to > from) spans[spans.length - 1][1] = to
    }
  }
  return spans
}

/**
 * The language a text is spoken in ("ar", "en", "ja"), from its own letters first: books often do not
 * say, or say it wrong. What the book says decides between languages that share their letters.
 */
export function languageOf(text: string, said: string | null): string {
  const claimed = said?.toLowerCase().split(/[-_]/)[0] ?? ''
  const sample = text.slice(0, 4000)
  const count = (letters: RegExp): number => sample.match(letters)?.length ?? 0
  const all = count(/\p{L}/gu)
  if (!all) return claimed || 'en'
  const most = (letters: RegExp): boolean => count(letters) / all > 0.4
  if (most(/[\u0600-\u06ff\u0750-\u077f\ufb50-\ufdff\ufe70-\ufeff]/g)) return ['fa', 'ur', 'ku', 'ps'].includes(claimed) || (!claimed && count(/[پچژگ]/g) / all > 0.02) ? claimed || 'fa' : 'ar'
  if (most(/[\u0590-\u05ff]/g)) return 'he'
  if (count(/[\u3040-\u30ff]/g) / all > 0.1) return 'ja'
  if (most(/[\uac00-\ud7af]/g)) return 'ko'
  if (most(/[\u3400-\u9fff]/g)) return 'zh'
  if (most(/[\u0400-\u04ff]/g)) return ['uk', 'bg', 'sr'].includes(claimed) ? claimed : 'ru'
  return claimed && !['ar', 'fa', 'ur', 'he', 'ja', 'ko', 'zh', 'ru'].includes(claimed) && /^[a-z]{2,3}$/.test(claimed) ? claimed : 'en'
}

/** The name of a language in English, for "no Arabic voice". */
export function languageName(lang: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(lang) ?? lang
  } catch {
    return lang
  }
}
