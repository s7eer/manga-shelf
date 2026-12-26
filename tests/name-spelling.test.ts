/** Two ways of writing one name in Arabic: another spelling, another form of a word, or another word. */
import { describe, expect, it } from 'vitest'
import { difference, isInLetters, isSameWord, latinWords, saysEnough } from '../src/shared/name-spelling'
import { isAlsoWord, isOrdinaryWord } from '../src/shared/ordinary-words'

describe('a name in Arabic letters', () => {
  it('is not the name when an ordinary word has the same consonants', () => {
    for (const [name, word] of [['Sama', 'سماء'], ['Dara', 'دار']]) expect([name, word, isInLetters(name, word)]).toEqual([name, word, false])
  })
  it('is told from one that was translated', () => {
    const letters = 'Tokio/توكيو/طوكيو, Marek Dovan/ماريك دوفان/مارك دوفان, Guthred/غوثريد/جوثرد/قوثريد, Charlotte/شارلوت/تشارلوت, Catherine/كاثرين/كاترين, Johan/يوهان/جوهان, George/جورج, Tsubaki/تسوباكي, ' +
      'Shinji/شينجي/شينغي, Vance/فانس, Xiao Ming/شياو مينغ/سياو مينج, Baek Jinho/بيك جينهو/بايك جين هو, Choi/تشوي, Rei/ري/راي, Aoi/أوي, Ren-san/رين-سان, Mrs. Spencer/مسز سبنسر, D’Arval/دارفال, Al-Rashid/الرشيد, Alan/آلان, Elena/إلينا/الينا, Zoë/زوي, General/الجنرال'
    for (const entry of letters.split(', ')) { const [name, ...ways] = entry.split('/'); for (const way of ways) expect([way, isInLetters(name, way)]).toEqual([way, true]) }
    const words = 'The Ledger/السجل/الدفتر, Rain/مطر, Rose/وردة, Moon/قمر, King/الملك, Joker/المهرج, Captain/قائد, Hunters/الصيادون, Blade of Dusk/نصل الغسق, Strength/القوة, Level/المستوى, Demon King/ملك الشياطين, White Tower/البرج الأبيض'
    for (const entry of words.split(', ')) { const [name, ...ways] = entry.split('/'); for (const way of ways) expect([way, isInLetters(name, way)]).toEqual([way, false]) }
    // Nothing can be said of a name in other letters.
    expect(isInLetters('坂本', 'ساكاموتو')).toBe(false)
  })
  it('has words, and what only joins them is none', () => {
    expect(latinWords('Undercroft of Saint Orla')).toEqual(['Undercroft', 'Saint', 'Orla'])
    expect(latinWords('The Ledger')).toEqual(['Ledger'])
    expect(latinWords('Ren-san')).toEqual(['Ren', 'san'])
  })
})

describe('an ordinary word', () => {
  it('does not identify a name by itself', () => {
    for (const word of ['سَمَاء', 'دار', 'مطر', 'بحر', 'قمر', 'شمس', 'نجم', 'سيف', 'طريق', 'جدار', 'حرب', 'سلام', 'نور', 'أحمر', 'حصان', 'ذراع', 'أخت', 'طبيب', 'كبير', 'ركض']) {
      expect(saysEnough(word), word).toBe(false)
    }
  })
  it('is known however its vowels and its alif are written, and with whoever is meant at its end', () => {
    for (const word of ['هو', 'هُوَ', 'إلى', 'الى', 'علي', 'إلينا', 'فيك', 'أنا', 'الآن', 'لولا', 'بيتي']) expect([word, isOrdinaryWord(word)]).toEqual([word, true])
    // Anne, Annie and Lina are nothing else, and Amir only in a story with princes.
    for (const word of ['آن', 'آني', 'لينا', 'أمير', 'توكيو']) expect([word, isOrdinaryWord(word)]).toEqual([word, false])
    expect([isAlsoWord('أمير'), isAlsoWord('هو'), isAlsoWord('آن')]).toEqual([true, true, false])
  })
})

describe('what is written otherwise', () => {
  it('is another spelling: right to correct on any page, and only in the words that differ', () => {
    expect(difference('Tokio', 'طوكيو', 'توكيو')).toEqual({ everywhere: true, words: [['Tokio', 'طوكيو', 'توكيو']] })
    expect(difference('Marek Dovan', 'مارك دوفان', 'ماريك دوفان')).toEqual({ everywhere: true, words: [['Marek', 'مارك', 'ماريك']] })
    expect(difference('Lady Marek', 'السيدة مارك', 'السيدة ماريك')).toEqual({ everywhere: true, words: [['Marek', 'مارك', 'ماريك']] })
    // Not word beside word.
    expect(difference('Baek Jinho', 'بايك جين هو', 'بيك جينهو')).toEqual({ everywhere: true, words: [['Baek Jinho', 'بايك جين هو', 'بيك جينهو']] })
    // Only the signs differ.
    expect(difference('Gilded Company', 'الفرقة المذهبة', 'الفرقة المذهّبة')).toEqual({ everywhere: true, words: [['Gilded Company', 'الفرقة المذهبة', 'الفرقة المذهّبة']] })
    // A person whose name is in other letters.
    expect(difference('坂本', 'سكاموتو', 'ساكاموتو', true)).toEqual({ everywhere: true, words: [['坂本', 'سكاموتو', 'ساكاموتو']] })
  })
  it('stays whole where a word of it is an ordinary one', () => {
    expect(difference('Hu Wei', 'هو وي', 'هوو وي')).toEqual({ everywhere: true, words: [['Hu Wei', 'هو وي', 'هوو وي']] })
    // Alone it may be the word on any other page.
    expect(difference('Hu', 'هو', 'هوو')).toEqual({ everywhere: false, words: [['Hu', 'هو', 'هوو']] })
    expect(difference('Kat', 'قط', 'كات')).toMatchObject({ everywhere: false })
    // A prince is no Amir.
    expect(difference('Amir', 'أمير', 'آمير', true)).toMatchObject({ everywhere: false })
    expect(difference('Amir Vale', 'أمير فيل', 'أميير فيل', true)).toMatchObject({ everywhere: true, words: [['Amir Vale', 'أمير فيل', 'أميير فيل']] })
  })
  it('is another wording: right to correct where the name was just translated', () => {
    expect(difference('Blade of Dusk', 'سيف الشفق', 'نصل الغسق')).toEqual({ everywhere: false, words: [['Blade of Dusk', 'سيف الشفق', 'نصل الغسق']] })
    expect(difference('The Order', 'الجماعة', 'الرابطة')).toEqual({ everywhere: false, words: [['The Order', 'الجماعة', 'الرابطة']] })
    expect(difference('Rain', 'مطر', 'رين', true)).toEqual({ everywhere: false, words: [['Rain', 'مطر', 'رين']] })
  })
  it('is a form of the word, and right in its sentence', () => {
    for (const [name, from, to] of [['Ledger', 'سجل', 'السجل'], ['Captain', 'قائدة', 'قائد'], ['Hunters', 'الصيادين', 'الصيادون'], ['General', 'جنرال', 'الجنرال'], ['Elder Hunters', 'الصيادين الكبار', 'الصيادون الكبار'], ['Keeper of the Bell', 'حارس الجرس', 'حارسة الجرس']]) {
      expect([from, difference(name, from, to, true), isSameWord(from, to)]).toEqual([from, null, true])
    }
    expect(isSameWord('الجماعة', 'الرابطة')).toBe(false)
  })
  it('is left alone where the words around it would no longer fit, or where nobody can say', () => {
    // A tower is a man in Arabic, a fortress a woman.
    expect(difference('White Tower', 'القلعة البيضاء', 'البرج الأبيض')).toBeNull()
    expect(difference('Big Brother', 'أخي الكبير', 'الأخ الأكبر', true)).toBeNull()
    // Any ledger can be called so.
    expect(difference('The Ledger', 'دفتر', 'السجل')).toBeNull()
    expect(difference('Mother', 'أمي', 'الأم', true)).toBeNull()
    expect(difference('坂本', 'مطر', 'ساكاموتو', true)).toBeNull()
    expect(difference('Tokio', 'توكيو', 'توكيو')).toBeNull()
  })
})
