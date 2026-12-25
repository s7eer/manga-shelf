/**
 * The works that are not in the issue on sale, where its page names them: "※『はじめの一歩』、『あひるの空』は作者体調不良のため、
 * 『ガチアクタ』は作者取材のため休載となります。" Two houses write it, each in one sentence of names and reasons. One that says anything
 * else beside it is not believed at all: what stands before the comma there may be in the issue. Pure.
 */

const CLOSES: Readonly<Record<string, string>> = { '『': '』', '「': '」' }
const MOST_LETTERS = 120

/** The name in the quotes that open here. It may have quotes of its own: 「君の「ギザ歯」が見てみたい。」 */
function nameAt(words: string, at: number): string | null {
  const [open, close] = [words[at], CLOSES[words[at]]]
  if (!close) return null
  let depth = 0
  for (let end = at; end < words.length && end < at + MOST_LETTERS; end++) {
    if (words[end] === open) depth++
    else if (words[end] === close && --depth === 0) return words.slice(at + 1, end)
  }
  return null
}

/** One sentence from its first name on. Null when it says something else. */
function namesOf(words: string, at: number): string[] | null {
  const names: string[] = []
  for (;;) {
    for (let name = nameAt(words, at); name; name = nameAt(words, at)) {
      names.push(name.trim())
      at += name.length + 2
      at += /^[ 、・]*/.exec(words.slice(at, at + 5))![0].length
    }
    // "は作者取材のため、", and either the next names or the word for a break.
    const said = /^は ?(?:[^『』「」、。]{1,30}のため[、 ]*)?(休載(?:いたします|となります|します|です))?/.exec(words.slice(at, at + 60))
    if (!said || !names.length) return null
    if (said[1]) return names
    at += said[0].length
    if (!CLOSES[words[at]]) return null
  }
}

/** `words`: what the page says of the issue on sale, and nothing of the next one. */
export function absentIn(words: string): string[] {
  for (const { 0: { length }, index } of words.matchAll(/※ ?(?:今月号の ?|今号の ?)?(?=[『「])/g)) {
    const names = namesOf(words, index + length)
    if (names) return names
  }
  return []
}
