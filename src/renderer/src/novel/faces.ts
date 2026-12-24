/**
 * The book faces, chosen from what this PC has: nothing is downloaded. Windows only brings its good
 * Arabic book faces along with the Arabic language; without them Times New Roman has Naskh letters of its own.
 */

export interface Face {
  /** For CSS: the face, and what stands in for letters it does not have. */
  family: string
  /** How much larger it is set, so an alef looks as tall in every face. */
  scale: number
  /** Width of an average letter, in letter sizes before `scale`. */
  letter: number
}

const NASKH = ['Sakkal Majalla', 'Traditional Arabic', 'Arabic Typesetting', 'Simplified Arabic']
const SERIF = ['Georgia', 'Cambria', 'Constantia', 'Palatino Linotype']
/** Japanese, Chinese and Korean book faces that Windows may have, before the plain ones. */
const EASTERN = '"Yu Mincho", "MS Mincho", SimSun, Batang, serif'

const ARABIC_LETTERS = 'أبجدهوزحطي'
const LATIN_LETTERS = 'abcdefghij'
const ARABIC_LINE = 'وحملت الشمعة ووضعت يدي على مقبض الباب ونظرت إلى القبو مرة واحدة قبل أن أنام'
const LATIN_LINE = 'I took the candle and put my hand on the handle of the door for one last look'
/** Height of an alef in Times New Roman, the measure for the others. */
const ALEF = 0.73

let known: { arabic: Face; latin: Face } | null = null

/** Measured once: drawing with a face that is missing falls back, and then measures the same as the fallback does. */
export function bookFaces(): { arabic: Face; latin: Face } {
  if (known) return known
  const context = document.createElement('canvas').getContext('2d')
  const width = (font: string, text: string): number => {
    context!.font = `100px ${font}`
    return context!.measureText(text).width
  }
  const installed = (face: string, letters: string): boolean =>
    ['monospace', 'sans-serif', 'serif'].every((fallback) => Math.abs(width(`"${face}", ${fallback}`, letters) - width(fallback, letters)) > 0.5)
  const naskh = context && NASKH.find((face) => installed(face, ARABIC_LETTERS))
  const serif = (context && SERIF.find((face) => installed(face, LATIN_LETTERS))) ?? 'Georgia'
  const latinFamily = `"${serif}", "Times New Roman", ${EASTERN}`
  const arabicFamily = naskh ? `"${naskh}", "Times New Roman", serif` : '"Times New Roman", serif'
  let scale = 1
  if (naskh) {
    context.font = `100px "${naskh}"`
    const alef = context.measureText('ا').actualBoundingBoxAscent / 100
    if (alef > 0.2) scale = Math.min(1.6, Math.max(1, Math.round((ALEF / alef) * 20) / 20))
  }
  const letter = (family: string, line: string): number => (context ? width(family, line) / line.length / 100 : 0.42)
  known = {
    arabic: { family: arabicFamily, scale, letter: letter(arabicFamily, ARABIC_LINE) },
    latin: { family: latinFamily, scale: 1, letter: letter(latinFamily, LATIN_LINE) }
  }
  return known
}
