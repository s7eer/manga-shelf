// Novels for the end-to-end suites: chapters as the main process gives them (NovelText), written into a folder that
// stands in for book files and sites (MANGA_SHELF_FAKE_NOVEL), and a library that has them on its shelf.
// The little story is our own.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { makePng } from './fixtures.mjs'

export const ARABIC = [
  'كان البحر هادئًا تلك الليلة، هادئًا أكثر مما ينبغي.',
  'صعد سالم درجات المنارة كما يصعدها منذ عشرين سنة: يعدّها في سرّه، ويتوقف عند الدرجة المئة ليسمع الريح. لم تكن هناك ريح.',
  '«هل أشعلتَ المصباح؟» نادت ليان من الأسفل.',
  '«أشعلته قبل المغرب.»',
  '«إذن لماذا أرى البحر مظلمًا؟»',
  'وضع يده على الزجاج البارد. كان المصباح مشتعلًا، وكان ضوؤه يخرج من النافذة ويمتدّ فوق الماء، ثم ينقطع فجأة، كأن أحدًا وقف في طريقه.',
  'لم يقل شيئًا. نزل درجة، ثم عاد وصعدها.',
  'في المكان الذي ينقطع فيه الضوء، كانت سفينة. سفينة قديمة، شراعها أبيض، لا يتحرك منها شيء. لم يرها تدخل الخليج، ولم يسمع لها جرسًا، ولم يكن في دفتر الميناء اسم سفينة تنتظر الليلة.',
  'قالت ليان وهي تلهث عند آخر الدرج: «أبي... هذه سفينتك. السفينة التي في الصورة.»',
  'نظر إليها طويلًا قبل أن يجيب. كانت الصورة معلّقة في المطبخ منذ وُلدت، وكان قد قال لها كل شيء عنها إلا اسمها.',
  '«لا تنزلي إلى الشاطئ الليلة. مهما سمعتِ.»',
  '«ومهما رأيتُ؟»',
  'أطفأ المصباح.',
  'في الظلام صار للبحر صوت آخر، أقرب، كأنه يتنفس تحت الأرض. ومن السفينة، ببطء، ارتفع ضوء صغير واحد، وبدأ يعدّ معه الدرجات.'
]

export const ENGLISH = [
  'The sea was calm that night, calmer than it had any right to be.',
  'Salem climbed the lighthouse stairs the way he had climbed them for twenty years: counting under his breath, stopping at the hundredth step to listen to the wind. There was no wind.',
  '“Did you light the lamp?” Layan called from below.',
  '“I lit it before sunset.”',
  '“Then why does the sea look dark to me?”',
  'He laid his hand on the cold glass. The lamp was burning, and its light went out through the window and ran across the water, and then it stopped, all at once, as if somebody were standing in its way.',
  'He said nothing. He went down one step, and came back up.',
  'Where the light ended there was a ship. An old ship with a white sail, and nothing on it moved. He had not seen her enter the bay, he had heard no bell, and there was no name in the harbour book for tonight.',
  '“Father...” Layan was out of breath at the top of the stairs. “That is your ship. The one in the picture.”',
  'He looked at her for a long time before he answered. The picture had hung in the kitchen since she was born, and he had told her everything about it except its name.',
  '“Do not go down to the beach tonight. Whatever you hear.”',
  '“And whatever I see?”',
  'He put out the lamp.',
  'In the dark the sea had another voice, a nearer one, as if it were breathing under the ground. And from the ship, slowly, one small light rose and began to count the steps with him.'
]

const picture = (width, height, color) => `data:image/png;base64,${makePng(width, height, color).toString('base64')}`

/** A chapter of `count` paragraphs out of the story, with a heading, a picture and pauses. Every tenth paragraph names itself, so a test can find it. */
export function storyChapter({ number, count = 60, arabic = false, title, pictures = false }) {
  const lines = arabic ? ARABIC : ENGLISH
  const name = title ?? (arabic ? `الفصل ${number}: ليلة بلا ريح` : `Chapter ${number}: A Night Without Wind`)
  const blocks = [{ k: 'h', t: name }]
  for (let n = 2; n <= count; n++) {
    const line = lines[(n - 2) % lines.length]
    if (n % 10 === 0) blocks.push({ k: 'p', t: arabic ? `هذه هي الفقرة رقم ${n} من الفصل ${number}. ${line}` : `This is paragraph ${n} of chapter ${number}. ${line}` })
    else blocks.push({ k: 'p', t: line, ...(n === 8 ? { m: [[0, 12, 'i']] } : n === 15 ? { m: [[0, 8, 'b']] } : {}) })
    if (n % 14 === 1 && n < count) blocks.push({ k: 'break' })
    if (pictures && n === 6) blocks.push({ k: 'img', src: picture(900, 1300, [70, 90, 130]), alt: 'The lighthouse', w: 900, h: 1300 })
    if (pictures && n === 20) blocks.push({ k: 'img', src: picture(1200, 700, [140, 90, 60]) })
  }
  return { title: name, blocks, lang: arabic ? 'ar' : 'en', dir: arabic ? 'rtl' : 'ltr' }
}

/** Write chapters into the stand-in's folder, by id. */
export function writeChapters(folder, chapters) {
  mkdirSync(folder, { recursive: true })
  for (const [id, text] of Object.entries(chapters)) writeFileSync(join(folder, `${id}.json`), JSON.stringify(text))
}

/** A series of the library whose chapters are read from the stand-in. `files` maps a chapter to its book file. */
export function novelSeries({ id, title, folder, chapters, book = () => 'Book.epub', ...rest }) {
  return {
    id, title, rootPath: folder, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1_700_000_000_000,
    workKind: { kind: 'novel', from: 'file' },
    chapters: chapters.map(({ id: chapterId, label }, index) => ({ key: String(index + 1), number: index + 1, label, file: `${book(index)}#${chapterId}`, kind: 'text', variants: [] })),
    ...rest
  }
}

export function writeLibrary(userData, series, more = {}) {
  mkdirSync(userData, { recursive: true })
  writeFileSync(join(userData, 'library.json'), JSON.stringify({
    version: 1, series, progress: {}, read: {}, bookmarks: {}, readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 }, followed: [], ...more
  }))
}
