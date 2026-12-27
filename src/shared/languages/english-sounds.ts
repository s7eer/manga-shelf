/** Sounds that are lettered in one word, in English (renderer/src/translate/sounds.ts). */

/** Most short words are said ("Stop!", "Run!"), so a sound has to be known. */
const SOUNDS = new Set(('agh argh augh aah ack ahh bam bang beep boing bonk boom bump buzz chomp clack clang clank clap clash clatter click clink clonk clop crack crackle crash creak crunch ' +
  'ding dong drip fizz flap flick fwip fwoosh gah gasp glug grr gulp gwah hack haha hehe hic hiss honk huff kaboom klang knock koff kyaa munch patter pff pft phew ping pitter plop poof pop pow puff ' +
  'rattle ring rip roar rumble rustle screech shing shh sizzle skid skreee slam slap slash slurp smack snap sniff sniffle snore sob splash splat splosh squeak squeal squelch squish stomp swish swoosh ' +
  'tap thud thump thunk thwack tick tock toot twang ugh urgh vroom wham whack wheeze whirr whoosh whump yelp zap zip zoom').split(' '))
/** A letter three times, the same three times (HAHAHA), or no vowel at all (KRSH). Two of the same can be a name (Nana). */
const DRAWN_OUT = /(\p{L})\1{2}|^(\p{L}{2,4})\2{2,}$|^[^aeiouy]{3,}$/u

/** One word that asks nothing and trails off nowhere, and that is a sound. */
export function isEnglishSound(text: string): boolean {
  const word = text.replace(/\P{L}/gu, '').toLowerCase()
  return !!word && !/[\s…?]|\.{2}/.test(text.trim()) && (SOUNDS.has(word) || DRAWN_OUT.test(word))
}
