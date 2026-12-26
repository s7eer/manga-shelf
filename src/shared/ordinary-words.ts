/** Arabic words that stand on every page. A name can be written like one of them: Hu is "هو", which is "he" as well. */
const WORDS = new Set(('هو هي هم هما هن انا انت انتم نحن انه انها ما ماذا من في على الى عن ان اذ اذا لو لي لا لم لن لما لك له لها لنا لهم بي به بها بك بنا كي كل كم كما كن كان كانت كون بل ثم قد هل او ام اي يا ها هنا هناك هذا هذه ذلك تلك ' +
  'الذي التي حتى مع عند بعد قبل بين تحت فوق دون سوى غير حين حال شيء شان يوم ليل نور نار ماء ريح ظل بيت باب يد عين سن مال ملك سيد اب اخ ابن بن بنت رجل قال راى راي جاء عاد كاد نام قام سار مات فان لان لين نعم كلا جدا فقط الان مرة منذ').split(' '))

/** Is it one of them, however its vowels and its alif are written? */
export const isOrdinaryWord = (text: string): boolean => WORDS.has(text.replace(/[\p{M}\u0640]/gu, '').replace(/[أإآٱ]/g, 'ا'))
