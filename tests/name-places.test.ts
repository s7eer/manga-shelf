/** A short name that is corrected in the names book, and is an ordinary word in Arabic as well. */
import { describe, expect, it } from 'vitest'
import { respelled } from '../src/shared/respell'
import { shielded, unshielded } from '../src/shared/name-places'
import type { NovelTranslation } from '../src/shared/novel'
import { textHash } from '../src/shared/text-hash'
import type { KnownName } from '../src/shared/translate'

/** A chapter as it was translated: [what the book says, its Arabic]. Paragraph 0 is its name. */
function chapter(lines: [string, string][], names: Record<string, string>): { kept: NovelTranslation; texts: string[] } {
  const texts = lines.map(([text]) => text)
  return { texts, kept: { version: 1, count: lines.length - 1, paragraphs: Object.fromEntries(lines.map(([, arabic], n) => [n, arabic])), marks: Object.fromEntries(texts.map((text, n) => [n, textHash(text)])), names } }
}
const correct = ({ kept, texts }: ReturnType<typeof chapter>, ...book: KnownName[]): string[] => Object.values(unshielded(respelled(shielded(kept, book, texts), book)).paragraphs)

const gate = chapter([
  ['Chapter 1: The Gate', 'الفصل 1: البوابة'],
  ['Hu stood before the gate and said nothing.', 'وقف هو أمام البوابة ولم يقل شيئًا.'],
  ['“He is the one I told you about,” said Lu.', 'قال لو: «هو الذي حدّثتك عنه».'],
  ['If he opens the gate, nobody will stop him.', 'لو فتح البوابة فلن يوقفه أحد، وهو يعلم ذلك.'],
  ['He was tired, and he knew that the night was long.', 'كان متعبًا، وهو يعرف أن الليل طويل. لو عاد الآن لنام، لكن هو من اختار هذا الطريق.']
], { Hu: 'هو', Lu: 'لو' })

describe('a corrected name that is a word as well', () => {
  it('keeps a short name that is a word too where the book does not say it', () => {
    const salem = chapter([
      ['', ''], ['Salem came back.', 'عاد سالم.'], ['The road is safe.', 'الطريق سالم.'], ['He felt safe.', 'شعر أنه سالم.']
    ], { Salem: 'سالم' })
    expect(correct(salem, { name: 'Salem', written: 'سليم', gender: 'm' }))
      .toEqual(['', 'عاد سليم.', 'الطريق سالم.', 'شعر أنه سالم.'])
  })
  it('is corrected where the book says the name, and "he" stays "he"', () => {
    expect(correct(gate, { name: 'Hu', written: 'هوو', gender: 'm' }, { name: 'Lu', written: 'لو', gender: 'm' })).toEqual([
      'الفصل 1: البوابة', 'وقف هوو أمام البوابة ولم يقل شيئًا.', 'قال لو: «هو الذي حدّثتك عنه».', 'لو فتح البوابة فلن يوقفه أحد، وهو يعلم ذلك.',
      'كان متعبًا، وهو يعرف أن الليل طويل. لو عاد الآن لنام، لكن هو من اختار هذا الطريق.'
    ])
    // Both at once.
    expect(correct(gate, { name: 'Hu', written: 'هوو', gender: 'm' }, { name: 'Lu', written: 'لوو', gender: 'm' }).slice(1, 4)).toEqual(['وقف هوو أمام البوابة ولم يقل شيئًا.', 'قال لوو: «هو الذي حدّثتك عنه».', 'لو فتح البوابة فلن يوقفه أحد، وهو يعلم ذلك.'])
  })
  it('in one paragraph with both it is the one that stands about there', () => {
    const both = (text: string, arabic: string, names: Record<string, string>, name: string, now: string): string => correct(chapter([['', ''], [text, arabic]], names), { name, written: now, gender: 'm' })[1]
    expect(both('“Hu, he will not come back,” the old man said.', '«يا هو، لن يعود هو» قال العجوز.', { Hu: 'هو' }, 'Hu', 'هوو')).toBe('«يا هوو، لن يعود هو» قال العجوز.')
    expect(both('Give it to me, or give it to Li.', 'أعطه لي، أو أعطه لـ لي.', { Li: 'لي' }, 'Li', 'لِي يان')).toBe('أعطه لي، أو أعطه لـ لِي يان.')
    expect(both('In the house nobody was awake but Fei.', 'في البيت لم يكن أحد مستيقظًا إلا في.', { Fei: 'في' }, 'Fei', 'فاي')).toBe('في البيت لم يكن أحد مستيقظًا إلا فاي.')
    expect(both('Kan was tired. He was hungry, and it was late.', 'كان كان متعبًا. كان جائعًا، وكان الوقت متأخرًا.', { Kan: 'كان' }, 'Kan', 'كاان')).toMatch(/^(?:كاان كان|كان كاان) متعبًا\. كان جائعًا، وكان الوقت متأخرًا\.$/)
  })
  it('nothing is known of a paragraph the site has changed since', () => {
    const { kept, texts } = gate
    const changed = texts.with(3, 'If he opens the door, nobody will stop him.')
    expect(correct({ kept, texts: changed }, { name: 'Hu', written: 'هوو', gender: 'm' })[3]).toBe('لو فتح البوابة فلن يوقفه أحد، وهو يعلم ذلك.')
  })
})

describe('any other corrected name', () => {
  const eris = chapter([
    ['', ''], ['Eris laughed. “Come on!”', 'ضحكت ايريس. «هيا!»'], ['She took his hand, and Eris smiled.', 'أمسكت ايريس بيده، وابتسمت ايريس.'], ['She was right.', 'كانت ايريس محقة.'], ['Nobody answered.', 'لم يجب أحد.']
  ], { Eris: 'ايريس' })
  it('is corrected everywhere: Arabic says a name where the book only says "she"', () => {
    expect(correct(eris, { name: 'Eris', written: 'إيريس', gender: 'f' })).toEqual(['', 'ضحكت إيريس. «هيا!»', 'أمسكت إيريس بيده، وابتسمت إيريس.', 'كانت إيريس محقة.', 'لم يجب أحد.'])
  })
  it('is corrected everywhere although the book calls them by another name, or by a part of theirs', () => {
    const rudeus = chapter([['', ''], ['Rudeus looked up. “Teacher?”', 'رفع رودي غراي رأسه. «معلمتي؟»'], ['The boy said nothing.', 'لم يقل رودي غراي شيئًا.'], ['“Rudy!”', '«رودي غراي!»']], { 'Rudeus Greyrat': 'رودي غراي' })
    expect(correct(rudeus, { name: 'Rudeus Greyrat', written: 'روديوس غريرات', gender: 'm' }).slice(1)).toEqual(['رفع روديوس غريرات رأسه. «معلمتي؟»', 'لم يقل روديوس غريرات شيئًا.', '«روديوس غريرات!»'])
    const wei = chapter([['', ''], ['Wei left. “In the morning,” he said.', 'خرج في، وقال: «في الصباح».']], { 'Hu Wei': 'في' })
    expect(correct(wei, { name: 'Hu Wei', written: 'هو وِي', gender: 'm' })[1]).toBe('خرج هو وِي، وقال: «في الصباح».')
  })
  it('is corrected everywhere, short as it is, when it is the name in Arabic letters', () => {
    const iskel = chapter([['', ''], ['Iskel said nothing.', 'لم تقل إسكل شيئًا.'], ['She counted her arrows.', 'كانت إسكل تعدّ سهامها.'], ['She was fast.', 'كانت إسكل سريعة.']], { Iskel: 'إسكل' })
    expect(correct(iskel, { name: 'Iskel', written: 'إيسكل', gender: 'f' }).slice(1)).toEqual(['لم تقل إيسكل شيئًا.', 'كانت إيسكل تعدّ سهامها.', 'كانت إيسكل سريعة.'])
  })
  it('that turns out to be a word stays one where the book does not say the name', () => {
    const rain = chapter([
      ['', ''], ['Rain looked out of the window.', 'نظر مطر من النافذة.'], ['The rain had not stopped for days.', 'لم يتوقف مطر الشتاء منذ أيام.'], ['More rain, more mud.', 'مطر آخر، ووحل آخر.'], ['There was no rain on the island.', 'لم يكن في الجزيرة مطر.']
    ], { Rain: 'مطر' })
    expect(correct(rain, { name: 'Rain', written: 'رين', gender: 'm' })).toEqual(['', 'نظر رين من النافذة.', 'لم يتوقف مطر الشتاء منذ أيام.', 'مطر آخر، ووحل آخر.', 'لم يكن في الجزيرة مطر.'])
  })
  it('of a thing is corrected where the thing is spoken of', () => {
    const ledger = chapter([
      ['', ''], ['He opened the Ledger. The Ledger was empty.', 'فتح الدفتر. كان الدفتر فارغًا.'], ['She wrote it into her notebook.', 'كتبتها في الدفتر.'], ['“Give it to the Ledger.”', '«أعطها للدفتر.»']
    ], { 'The Ledger': 'الدفتر' })
    expect(correct(ledger, { name: 'The Ledger', written: 'السجل' })).toEqual(['', 'فتح السجل. كان السجل فارغًا.', 'كتبتها في الدفتر.', '«أعطها للسجل.»'])
  })
  it('is known in a book that writes no spaces, and in one from before there were marks', () => {
    const { kept, texts } = chapter([['', ''], ['胡站在門前，什麼也沒說。', 'وقف هو أمام البوابة.'], ['他知道今晚很長。', 'هو يعرف أن الليل طويل.']], { 胡: 'هو' })
    const { marks: _marks, ...old } = kept
    for (const one of [kept, old]) expect(correct({ kept: one, texts }, { name: '胡', written: 'هوو', gender: 'm' })).toEqual(['', 'وقف هوو أمام البوابة.', 'هو يعرف أن الليل طويل.'])
  })
  it('changes nothing when nothing was corrected', () => {
    const { kept, texts } = gate
    expect(shielded(kept, [{ name: 'Hu', written: 'هو' }], texts)).toBe(kept)
    expect(shielded({ ...kept, names: {} }, [{ name: 'Hu', written: 'هوو' }], texts)).toEqual({ ...kept, names: {} })
  })
})
