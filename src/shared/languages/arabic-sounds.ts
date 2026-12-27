/** Sounds that are lettered in one word, in Arabic (renderer/src/translate/sounds.ts). */

/** What people say in one word is as short as a sound, so it has to be known. */
const SAID = ('أنا أنت أنتم نحن هو هي هم نعم أجل كلا بلى هيا مت موت جيد لكن أمي أبي أخي أختي آسف تعال اسمع انظر انتظر توقف خذ قف اذهب اخرس حاضر فهمت حسنا شكرا مهلا ' +
  'تبا رائع صحيح مذهل غريب هراء هدوء').split(' ')
/** Up to so many letters a word can be a sound as it is. A longer one is drawn out, or says the same twice. */
const SHORT = 4
const DRAWN_OUT = /(\p{L})\1|(\p{L}{2,3})\2|[اوي]ه$/u
/** The article, the tanween and the ending of a noun: no sound has them. */
const OF_LANGUAGE = /^ال|ً|ة$/u

/** One word that asks nothing and trails off nowhere, and that is none of those people say. `leaning`: words a row should not end with. */
export function arabicSounds(leaning: readonly string[]): (text: string) => boolean {
  const known = new Set([...leaning, ...SAID])
  return (text) => {
    const said = text.replace(/[^\p{L}\p{M}]/gu, ''), word = said.replace(/\p{M}/gu, '')
    if (!word || /[\s…؟?]|\.{2}/.test(text.trim()) || known.has(word) || OF_LANGUAGE.test(said)) return false
    return word.length <= SHORT || DRAWN_OUT.test(word)
  }
}
