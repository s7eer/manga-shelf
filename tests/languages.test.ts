/**
 * What Arabic is today, byte for byte: prompts, schemas, messages, file names and saved files.
 * The same values must stay equal after another language joins.
 */
import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { NOVEL_SCHEMA, novelPrompt, novelText, type NovelQuestion } from '../src/main/novel/prompt'
import { mark, novelFileName, NovelTranslator } from '../src/main/novel/translate'
import { comicFileName, Translator } from '../src/main/translate'
import { ANSWER_SCHEMA, PAGE_BY_PAGE_SCHEMA, chatgptMessage, chatgptPrompt, claudeArgs, claudeMessage, claudePrompt, type Question } from '../src/main/translate-prompt'
import { WorkNames } from '../src/main/work-names'
import { translationFileName, writeTranslationFile, type TranslationFile } from '../src/shared/translation-file'
import { DEFAULT_TRANSLATE_PREFS, STYLES, type TranslateStyle } from '../src/shared/translate-prefs'
import type { ChapterTranslation } from '../src/shared/translate'
import type { NovelTranslation } from '../src/shared/novel'

const tile = { width: 1000, height: 1600, jpeg: new Uint8Array([1, 2, 3]) }
const notes = 'Keep honorifics.'
/** Rules out of a file, as scripts/try-words.mjs gives them. */
const tried = '- One item per bubble. box = [left, top, right, bottom] {box}.\n- Never guess: {box}.'
const mend = { box: [0.1, 0.2, 0.3, 0.4] as [number, number, number, number], lines: ['قال سالم'], bad: 0, after: ['ثم'], tried: ['قال سليم'] }
const pageNames = [{ name: 'Tokio', written: 'توكيو', gender: 'm' as const }, { name: 'Mira', written: 'ميرا', gender: 'f' as const }, { name: 'Kai', written: 'كاي' }]
const questionBase = { title: 'Berserk, Chapter 1', tiles: [tile], context: ['مرحبا'], names: pageNames }
const novelQuestion: NovelQuestion = {
  title: 'Berserk, Chapter 1', paragraphs: ['Hello there.', 'A second line.'], before: ['«قبل»'], after: 'What comes next.',
  names: [{ name: 'Salem', written: 'سالم', gender: 'm' }], teller: { name: 'Salem', gender: 'm' }, notes
}
const doc: ChapterTranslation = {
  version: 1, pageCount: 2,
  pages: { 1: [{ box: [0.1, 0.1, 0.3, 0.2], text: 'مرحبا' }, { box: [0.2, 0.6, 0.6, 0.7], text: 'كيف حالك؟' }], 2: [] }
}
const keptNovel: NovelTranslation = { version: 1, count: 2, paragraphs: { 0: 'الفصل 1', 1: 'مرحبا' }, marks: { 1: 'a1' }, names: { Salem: 'سالم' } }
const friendsFile: TranslationFile = {
  language: 'ar', title: 'Berserk', also: ['Beruseruku'], anilist: 30002, site: { id: 'custom:site.com', url: 'https://site.com/berserk/' },
  names: [{ name: 'Guts', written: 'غاتس', gender: 'm' }],
  chapters: [
    { kind: 'pages', number: 307, name: 'Chapter 307', url: 'https://site.com/berserk/307/', shapes: [0.7031, 0.7032], translation: doc },
    { kind: 'text', number: 12, name: 'Chapter 12: Home', translation: keptNovel }
  ]
}

const sha = (text: string): string => createHash('sha256').update(text).digest('hex')

async function snapshots(): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  const add = (name: string, value: unknown): void => { out[name] = sha(typeof value === 'string' ? value : JSON.stringify(value)) }
  const wording = (style: TranslateStyle, withNotes: boolean): Pick<Question, 'style' | 'notes'> => ({ style, notes: withNotes ? notes : '' })

  for (const style of STYLES) {
    for (const withNotes of [false, true]) {
      const w = wording(style, withNotes)
      const tag = `${style}:${withNotes ? 'notes' : 'plain'}`
      add(`page:claude:${tag}`, claudePrompt(w))
      add(`page:chatgpt:${tag}`, chatgptPrompt(w))
      add(`page:claude:pageByPage:${tag}`, claudePrompt(w, true))
      add(`trial:claude:${tag}`, claudePrompt({ ...w, rules: tried }))
      add(`trial:chatgpt:${tag}`, chatgptPrompt({ ...w, rules: tried }))
      add(`mend:claude:${tag}`, claudePrompt({ ...w, mend }))
      add(`mend:chatgpt:${tag}`, chatgptPrompt({ ...w, mend }))
    }
  }
  add('claudeArgs:false', claudeArgs({ style: 'balanced', notes: '' }))
  add('claudeArgs:true', claudeArgs({ style: 'balanced', notes: '' }, true))
  add('schema:ANSWER', ANSWER_SCHEMA)
  add('schema:PAGE_BY_PAGE', PAGE_BY_PAGE_SCHEMA)
  add('schema:NOVEL', NOVEL_SCHEMA)

  const question: Question = { ...questionBase, style: 'balanced', notes: '' }
  add('message:claude', claudeMessage(question))
  add('message:chatgpt', chatgptMessage(question))
  add('message:claude:mend', claudeMessage({ ...question, mend }))
  add('message:chatgpt:mend', chatgptMessage({ ...question, mend }))
  add('message:claude:notes', claudeMessage({ ...question, notes }))
  add('message:chatgpt:notes', chatgptMessage({ ...question, notes }))

  add('novel:prompt:plain', novelPrompt(''))
  add('novel:prompt:notes', novelPrompt(notes))
  const novel = novelText(novelQuestion)
  add('novel:system', novel.system)
  add('novel:message', novel.message)
  add('novel:again', novelText({ ...novelQuestion, again: 'Answer again.' }).message)
  add('novel:message:empty', novelText({ ...novelQuestion, before: [], after: '', names: [], teller: null }).message)

  add('name:chapter', comicFileName({ language: 'ar', sourceUrl: 'https://site.test/work/1', pageCount: 12 }, '100:200'))
  add('name:chapter:site', comicFileName({ language: 'ar', sourceUrl: 'https://site.test/work/1', pageCount: 12 }, ''))
  add('name:novel', novelFileName('site:x:https://site.test/work/1'))
  add('mark:novel', mark('site:x:https://site.test/work/1'))

  add('name:friends', translationFileName(friendsFile))
  add('friends:write', writeTranslationFile(friendsFile))

  const folder = mkdtempSync(join(tmpdir(), 'manga-lang-'))
  try {
    const chapterDir = join(folder, 'chapter')
    const translator = new Translator({
      directory: chapterDir, engines: {} as never, choice: { get: () => null, set: () => {} },
      prefs: { get: () => DEFAULT_TRANSLATE_PREFS, set: () => {} }, fileStamp: async () => '100:200'
    })
    await translator.save({ language: 'ar', sourceUrl: 'https://site.test/work/1', pageCount: 2 }, doc)
    const chapterName = readdirSync(chapterDir)[0]
    add('name:chapter:translator', chapterName)
    add('saved:chapter', readFileSync(join(chapterDir, chapterName), 'utf8'))

    const namesDir = join(folder, 'names')
    const names = new WorkNames(namesDir)
    await names.add('Berserk', 'chapter-1', [{ name: 'Guts', written: 'غاتس', gender: 'm' }, { name: 'Kaska', written: 'كاسكا' }], { teller: { name: 'Guts', gender: 'm' }, text: 'غاتس وكاسكا' })
    await names.set('Berserk', 'Guts', 'غتس')
    const bookName = readdirSync(namesDir)[0]
    add('name:names-book', bookName)
    add('saved:names-book', readFileSync(join(namesDir, bookName), 'utf8'))

    const novelsDir = join(folder, 'novels')
    const novels = new NovelTranslator({
      directory: novelsDir, engines: {} as never, names: new WorkNames(join(folder, 'names2')),
      choice: { get: () => null, set: () => {} }, notes: () => ''
    })
    const chapter = 'site:x:https://site.test/work/1'
    await novels.save(chapter, keptNovel)
    add('saved:novel', readFileSync(join(novelsDir, novelFileName(chapter)), 'utf8'))
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
  return out
}

/** Snapshots of Arabic: every prompt, schema, message, file name and saved file. */
const TODAY: Record<string, string> = {
  'page:claude:balanced:plain': 'dfbcc8966ed8eed61e5e2e6cf075e975749ef187fc9049807d64f47a263dd2c5',
  'page:chatgpt:balanced:plain': 'a83fd541f0c670babe1d5cc1d6e40c9b64458362b8e81f9c4801e1efffab0601',
  'page:claude:pageByPage:balanced:plain': 'd7aeb7bde8b65a828ee97038642e8f3c90669050b1b5d2e06ad5661362539887',
  'trial:claude:balanced:plain': 'fab264bcc0ae44eed5a97e96525d87bb368733d4f901f6b78043f104b97e8ffc',
  'trial:chatgpt:balanced:plain': 'bf02a1fbbb4ecc06d8a57e30951298540bfb5174a298674fc4ff4e57a750b658',
  'mend:claude:balanced:plain': 'b16c2e1ce0f844206ab739a9a9c3e15ad15df50da6500173ec122fdf457d185e',
  'mend:chatgpt:balanced:plain': '1317d80b4cf2ab927ed08dc4b1d66abaf35f27c4ca4e453f651db07599af33bf',
  'page:claude:balanced:notes': 'd93389077dfee00ad4527eb0c7f8701782110c4a9f37357c5549446532b94d6e',
  'page:chatgpt:balanced:notes': '1500dbb3cb4bf4e4db489741213e6901fecf9e7704e71431a36fe19a148576ab',
  'page:claude:pageByPage:balanced:notes': '2fb76432df4eb8e145bc6ba59667246878c58bec3ad35aa3fcda3643df791abf',
  'trial:claude:balanced:notes': 'a6934a311d2358b50cb80e4c725613d0234780f957e577c02a9737f2c9b3704e',
  'trial:chatgpt:balanced:notes': '17978cd4bf7554b3ca8daaebb97f7fe74ff959c67d701a9912f6200ebb40e4c7',
  'mend:claude:balanced:notes': '6010d7068bd05b1e9ae32bbb1dbcadf36709ca886af68114bef0f42541328eb8',
  'mend:chatgpt:balanced:notes': '5d0f25fcb42e067c625428b0bbb606112fdb38c308757b2d66ab0c332e1eaf2a',
  'page:claude:close:plain': '588522e003a8e84130bbcd300afd2302194bd6a109f9548320ecee7217e01325',
  'page:chatgpt:close:plain': '6d49f0dc09bf43345b1da79a32e97b2cf146db4a1ecd07754b5d22750a59f6c4',
  'page:claude:pageByPage:close:plain': '0cee4cdb85976c346a692c0b4c85b3bb40bd9456bc870b1b459c0551be0dde6d',
  'trial:claude:close:plain': 'f1b2e713dcf977eaf15b0e135f8268bd26f6d2b13a45a9080741dc056bcd4ac0',
  'trial:chatgpt:close:plain': 'ac191740c129d9160be5c5cfd2fb67a784922123b38563a5e91b2545791d0fec',
  'mend:claude:close:plain': '5db3ca335842c7dc42710f9ed4abddf7d827c07f93c9d1ef1b3cbc8d22692ca0',
  'mend:chatgpt:close:plain': 'ea87b66edba1a11677bc43d4b01bbd63060b98a31905cb407b473ef35e01d357',
  'page:claude:close:notes': '770a701ba55fe2df501aec7ba2971a39535652e8fedfeef53d47f1cd7cf28abd',
  'page:chatgpt:close:notes': '424caa7824ee31bff20090d47e238e6bf45efe0759484b16a2e05214cbd656f5',
  'page:claude:pageByPage:close:notes': '7639d4208b531debacc2b1a27de4ab65ee2e5d2e8b8b7407389ea4b4d087b7a0',
  'trial:claude:close:notes': '30ee50e90adf5f268a9225402baf7a3adc006d5a2b3b1c23308cc70df6d2bd18',
  'trial:chatgpt:close:notes': '9b0b753e49bc2c551ec25fb7d6ee8aacefbfffebb60224d39cc41289c88b4e79',
  'mend:claude:close:notes': '431c3ad719269461365d04329427466609fa6c30b86d435a5c1aa7f5bb4a3ff6',
  'mend:chatgpt:close:notes': '52fa944220da03c089380c77027c2a6777757ee47984d23b2f2289ee68e86e55',
  'page:claude:action:plain': 'a3a1de3bd5a9773035359e8abac2d4ad670f8f61d2778777193f8095fdc62dff',
  'page:chatgpt:action:plain': '0c6989217054a822733dc550554d7dd98f7cefe3cded224af59c8807b8ee925d',
  'page:claude:pageByPage:action:plain': 'cdf865c01a4c615de860bdb5652f422b0db6580bca29dc98177479a38c0675bd',
  'trial:claude:action:plain': '944af41881551a2a3033b2cd0868d6392e303b7d97a6fad86636992418ef7320',
  'trial:chatgpt:action:plain': 'f0e40bb4f5d6f17da01ff4c425c207d9c4e57aae495f46ed54088ed233377cfb',
  'mend:claude:action:plain': '090889ce1b7bdf4b8feddfb08670d66ffedc47c4ebab93bb68a61cd420d81bcf',
  'mend:chatgpt:action:plain': 'ecab6c4cfea24fad2717df74dc1effb8a8d6efebf260830f5b410753196a6daf',
  'page:claude:action:notes': '63aa399053557be38cd9169e94b68f770d685d9ad1c1de76d30c505f8788af2d',
  'page:chatgpt:action:notes': 'f0c0b4c2fad193f2089071675108278979b96299e7bfcbfbf8ed483b8bfe43cf',
  'page:claude:pageByPage:action:notes': 'd29ae1a5024a0d7b4426df0a29b8380fff43b13064d63b677bedd8da5f12812f',
  'trial:claude:action:notes': '255fb480bb2743a0ae77f5bd4ffd87b7c093577d3e5242a28d4b093eacd7d29b',
  'trial:chatgpt:action:notes': '5b2969bc2a695ca44fe34efa6557da572fb102b6c7a7ee532e255029f8203053',
  'mend:claude:action:notes': '5517a5d1d045fe1834364e453ef1c6a5ed4b75726e24b4b7f5059ca45f1d9ffb',
  'mend:chatgpt:action:notes': 'cced292722f625839651180add29aa1135379c7a7b90f1d43732af1a8b4d2cf4',
  'page:claude:drama:plain': '0a00ccb212e7f98c5ec967132e396ba292f4e0bbbe5c869732d699df52634b8f',
  'page:chatgpt:drama:plain': 'c3d57f72067a74113424797cf3f39c6ba752ef4acbefed4a0cebf8624c8ff97a',
  'page:claude:pageByPage:drama:plain': '9870b28876b527a02d604652d731bc88ff70f8877fc4a6bb126c0ce751622ada',
  'trial:claude:drama:plain': '6efa0fa7edae72f4f413e1b6692a16d1231313e3c0e65156fdd8752c3315e304',
  'trial:chatgpt:drama:plain': 'b28bd77e739d3ea0bc1376a68533ca1d8b930b41d49292b0468aa481f9324431',
  'mend:claude:drama:plain': '72f3bef3dfe52b0994ac6f53398605bd79401242544f059ac462d068e753759f',
  'mend:chatgpt:drama:plain': '8955bccece9bddc5b64767fa520a54f69af510ef0471e31066aba760d13da589',
  'page:claude:drama:notes': 'fcf38d6b3c1165706ac8facf5f17855e01fcada4b0a29ae3fad3814cceb12f18',
  'page:chatgpt:drama:notes': '1823df1d52a69b7c5d18051a3b5a3d10696faac887736d70e6dc55227a1192fd',
  'page:claude:pageByPage:drama:notes': '80d60f406dd92f6b7c6fd67798f1db1e7ca0e7d8c2a5537d965126cb243d5fd3',
  'trial:claude:drama:notes': '55125af2ce57c2e7e68a5229a92f10dc2d76e1ad3e75b93794a6e30237b5dc87',
  'trial:chatgpt:drama:notes': '3e3ebf9add083ed90ecd66a04e383606d15a723e9fa359d02fe65e5702d47f02',
  'mend:claude:drama:notes': 'e40c839d72e967f1bcfd01a07f09e0e29bc7a6dd389a6f6105f926333683ea0b',
  'mend:chatgpt:drama:notes': 'f86f41be1708799236d371c3adbf030298e65456b6194b35340afa6406351c21',
  'page:claude:saudi:plain': 'eac4e475e105c34243a23ed37e582e6b11bd1b5094ac7bbedcd345bfe4c0e06d',
  'page:chatgpt:saudi:plain': '695895c56248fa301c27a3a156f169608ec78f45dcfdc8130f15ea4caf25a733',
  'page:claude:pageByPage:saudi:plain': '1cb26c0bef58ee14c96e25c36821dfe572b8c0101673ae11de1534b0cb4c86ad',
  'trial:claude:saudi:plain': '7216557f6099f876a1007408a4205484ad1156ce76a2f76730e573473f6959b2',
  'trial:chatgpt:saudi:plain': '49e16bbf62a2d0cc255ec8ca816f3605d353fd6a9e54b5aee04a250b10ea4b6a',
  'mend:claude:saudi:plain': '0ce5f2ec0065767bee33f846baa12282c8c4187659e43ec156a5cb3274e36ace',
  'mend:chatgpt:saudi:plain': '66c37ccfd3352725ab2a6fe257b36c9a6bd9dbae0c4a81a940b884c5e99c3c60',
  'page:claude:saudi:notes': 'f5a94368edd4fecb3fcd6b511f9278c35550397494734c8208d790c5ef6156b7',
  'page:chatgpt:saudi:notes': 'f20104c709f54b7b4054b28fc3001d499deafdcd13b8b8b7afd2c2efc26dd02a',
  'page:claude:pageByPage:saudi:notes': '39738d81aefe8f5d518585f0471d11cba4ea8c5152f1f5d219823b5fec740afa',
  'trial:claude:saudi:notes': 'cb016ed45c529733d371b74d1e26925bacb3ea118dc6e789b4b53016a0bd0da1',
  'trial:chatgpt:saudi:notes': '8346301298b9bca8df411b51893937d7b9124e1e39c7b06b098bd7c70f1bd25d',
  'mend:claude:saudi:notes': 'eb9fdd19957fe01f01d9fefe0af226273a590d687f1faab61550c94fcbb4f689',
  'mend:chatgpt:saudi:notes': 'dedee0a286c4d8642dbcbfec455219fe59fce26766162747e44b987e04aa7b50',
  'claudeArgs:false': '5a45172718b76e6bfc52978f355b2dc4965b30bf4caaa35dbdf270b67ff8be1c',
  'claudeArgs:true': 'c8069b0be0a437785615c7dd9540f3ff93a53fe0b4c5e2dec304b25b443fc901',
  'schema:ANSWER': 'f724afc41e8886ee30363437d7a2cede3c6e9d957cc55ba4eabc6eb49cc44c14',
  'schema:PAGE_BY_PAGE': 'e37adec208d61cbf0d42bfe483d821008f038eaa3ff98a7b60f651fab48cb03a',
  'schema:NOVEL': '07f17e92bb98be65111b95eb1dbebb7c7446fcc2a97da49d77e1205a24e15949',
  'message:claude': 'd39963a846b7670a7676c78dbd1f9ceb65b939dc218d7b4c8f435454a47ae736',
  'message:chatgpt': '0bde15f94ec0d55f42718940fed2404fb76a4667b70eb6434e5b15874f3b01e2',
  'message:claude:mend': 'b366d86162808cf763f250671fde7b441bdeb8bc9a6ed7fd827e054f1ee519ee',
  'message:chatgpt:mend': '3609ab310911e9569549faf33efe99e43c3503d1115cf0f24b2f6b3b4cc24ae2',
  'message:claude:notes': 'd39963a846b7670a7676c78dbd1f9ceb65b939dc218d7b4c8f435454a47ae736',
  'message:chatgpt:notes': '0bde15f94ec0d55f42718940fed2404fb76a4667b70eb6434e5b15874f3b01e2',
  'novel:prompt:plain': '90b83e6b68ead96150355c2d8dac164aa82f8260525468a1f850ceadbc59e9cc',
  'novel:prompt:notes': '3390078265512a213b558a76564095927d56414f6693cfe3f3831c619f118519',
  'novel:system': '3390078265512a213b558a76564095927d56414f6693cfe3f3831c619f118519',
  'novel:message': '009d0a72b5085bbf2089167f66b662cf63512d6956c9aedee67cf086bc911026',
  'novel:again': '1c7d3ec2e910ec7118af648b5b5efcc7a59c44b81c5ad340dfe832325f7b1328',
  'novel:message:empty': '2a68623838f06ed9cedfd3e49e4d52eb45245dab3a4f1fcdd2fbd7a43c33e4d3',
  'name:chapter': '2f87e6d04f4ad412e7fec3aeb8213af1f8622a9f686a64d0d8d63522f61c565b',
  'name:chapter:site': '63c829be13c140cb0422c89a83dabaed7277492fd8115c5201dbaf004988e714',
  'name:novel': '8330d99f571ee78db4aa6bcbc8b3d674af8053351e27f9f35e621584232ed668',
  'mark:novel': '34a9745b698269af8a76d37a14ecf0ee202f34ea343774068f91403d945a4b56',
  'name:friends': 'defc94e77caae7f128e4e51f34555cd66ecfbf24f6c32e33e734b3ec9f70dd8b',
  'friends:write': '310d5f84705e7d94bf3e8c512c5f43f0aba7991993606e677ac1231cc0c60bbb',
  'name:chapter:translator': '81176ca42a2067de24524226eecfe9d22b8a88f7f8bb92fa369d77c9f48a9dc3',
  'saved:chapter': '0717cf91c25ba9180e6efdf1ed1c4118723f62140b1c09223af17f91bd3581b3',
  'name:names-book': 'c3efc151c2ea4ae68afe2174cdbabe4ec2ec397492a18f0c4753e8ce2162d23a',
  'saved:names-book': '5526aed01a865c197a000716e49203d9290c77bb1aa1302035827ce81c4c7c01',
  'saved:novel': 'ce8a632f5cef0198300c90305e65fd6d4a633fd07c68b2830856fc8c8fe5a180'
}

describe('Arabic stays as it was', () => {
  it('writes every prompt, schema, message, file name and saved file as today', async () => {
    expect(await snapshots()).toEqual(TODAY)
  })
})
