/**
 * Texts from before UTF-8: Japanese in Shift-JIS or EUC-JP, Chinese in GBK or Big5, Korean in CP949, Russian in
 * windows-1251 and its three rivals. No file says which one it is in, and nearly every one of them can be read with the
 * tables of the others: what comes out are letters, only never the ones that language is made of. So a text is read
 * with each of them, and it is the one in which its commonest letters are common.
 */
interface Alphabet {
  encoding: string
  /** The letters that make up most of a text in it. */
  common: ReadonlySet<string>
  /** That share of all letters beyond ASCII they have to be. A text has about twice as many, a wrong reading a tenth. */
  least: number
  /** That share of all letters has to lie beyond ASCII at all: French with an accent here and there is no Russian. */
  beyond: number
}

const set = (letters: string): ReadonlySet<string> => new Set(letters)
const range = (from: number, to: number): string => Array.from({ length: to - from + 1 }, (_, index) => String.fromCodePoint(from + index)).join('')
const KANA = set(range(0x3041, 0x3096) + range(0x30a1, 0x30fa) + 'ー')
const SIMPLIFIED = set('的一是不了在人有我他这个们中来上大为和国地到以说时要就出会可也你对生能而子那得于着下自之年过发后作里用道行所然家种事成方多经么去法学如都同现当没动面起看定天分还进好小部其些主样理心她本前开但因只从想实')
const TRADITIONAL = set('的一是不了在人有我他這個們中來上大為和國地到以說時要就出會可也你對生能而子那得於著下自之年過發後作裡用道行所然家種事成方多經麼去法學如都同現當沒動面起看定天分還進好小部其些主樣理心她本前開但因只從想實')
const KOREAN = set('이다는을가고에의도하지은한를그나아사어자리로서라기인해있들게니보수었대거면말일시했만정스으전것까여와내안')
const RUSSIAN = set('оеаинтсрвлкм')

/** Signs of two bytes, and alphabets of one. */
const WIDE = { beyond: 0.1 }
const NARROW = { beyond: 0.4 }
const ALPHABETS: Alphabet[] = [
  { encoding: 'shift_jis', common: KANA, least: 0.25, ...WIDE },
  { encoding: 'euc-jp', common: KANA, least: 0.25, ...WIDE },
  { encoding: 'gb18030', common: SIMPLIFIED, least: 0.16, ...WIDE },
  { encoding: 'big5', common: TRADITIONAL, least: 0.16, ...WIDE },
  { encoding: 'euc-kr', common: KOREAN, least: 0.22, ...WIDE },
  ...['windows-1251', 'koi8-r', 'iso-8859-5', 'ibm866'].map((encoding) => ({ encoding, common: RUSSIAN, least: 0.45, ...NARROW }))
]

/** So much of a file says what all of it is in. */
const SAMPLE = 64 * 1024
/** What a table has no letter for. A file that was damaged has a few of them. */
const MOST_WRONG = 0.02
// eslint-disable-next-line no-control-regex
const WRONG = /[\ufffd\ue000-\uf8ff\u0080-\u009f]/g
// eslint-disable-next-line no-control-regex
const FOREIGN = /[^\u0000-\u007f]/gu

/** From the line on in which the first letter beyond ASCII stands: a line cannot begin in the middle of a letter. */
function sampleOf(bytes: Uint8Array): Uint8Array {
  const first = bytes.findIndex((byte) => byte > 0x7f)
  const line = first < 0 ? 0 : bytes.lastIndexOf(0x0a, first) + 1
  return bytes.subarray(line, line + SAMPLE)
}

/** How well a text reads in each of them: 1 and more is that language. */
export function readings(bytes: Uint8Array): { encoding: string; value: number }[] {
  const sample = sampleOf(bytes)
  return ALPHABETS.map(({ encoding, common, least, beyond }) => {
    const text = new TextDecoder(encoding).decode(sample)
    const letters = text.match(FOREIGN) ?? []
    if (letters.length <= (text.match(/[a-z]/gi)?.length ?? 0) * beyond / (1 - beyond) || (text.match(WRONG)?.length ?? 0) > letters.length * MOST_WRONG) return { encoding, value: 0 }
    return { encoding, value: letters.filter((letter) => common.has(letter)).length / letters.length / least }
  }).sort((a, b) => b.value - a.value)
}

/** The old alphabet a text is written in, or null when it is none of these. */
export function oldAlphabet(bytes: Uint8Array): string | null {
  const [best] = readings(bytes)
  return best.value >= 1 ? best.encoding : null
}
